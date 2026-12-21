import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clipUrl, createClipPlayer } from '../src/pages/joinTeam/clipPlayer.js';

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const states = [];
  const video = Object.assign(new EventTarget(), {
    play: t.mock.fn(async () => {}), focus() {}, pause() {}, load() {},
    removeAttribute(name) { delete this[name]; },
  });
  const player = createClipPlayer(video, state => states.push(state));
  t.after(() => player.dispose());
  return { player, video, states };
}

test('no request before tap, synchronous play on tap, no stale timer', t => {
  const { player, video, states } = setup(t);
  assert.equal(video.src, undefined);
  assert.equal(video.play.mock.callCount(), 0);
  player.start();
  assert.equal(video.src, clipUrl);
  assert.equal(video.play.mock.callCount(), 1);
  video.dispatchEvent(new Event('playing'));
  t.mock.timers.tick(10000);
  assert.deepEqual(states, ['loading', 'playing']);
});

test('slow network shows a recovery option and can still start', t => {
  const { player, video, states } = setup(t);
  player.start();
  t.mock.timers.tick(7999);
  assert.equal(states.at(-1), 'loading');
  t.mock.timers.tick(1);
  assert.equal(states.at(-1), 'slow');
  video.dispatchEvent(new Event('playing'));
  assert.equal(states.at(-1), 'playing');
});

test('a rejected native request can retry as a complete MP4 and release it', async t => {
  const { player, video, states } = setup(t);
  player.start();
  video.error = { code: 4 };
  video.dispatchEvent(new Event('error'));
  assert.equal(states.at(-1), 'error');
  const bytes = readFileSync(new URL('../public' + clipUrl, import.meta.url));
  const originalFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, opts) => {
    assert.equal(url, clipUrl);
    assert.equal(opts.headers, undefined);
    return new Response(bytes, { headers: { 'Content-Type': 'video/mp4' } });
  });
  await player.retry();
  const blobUrl = video.src;
  assert.match(blobUrl, /^blob:/);
  assert.equal((await (await originalFetch(blobUrl)).arrayBuffer()).byteLength, bytes.length);
  video.dispatchEvent(new Event('playing'));
  assert.equal(states.at(-1), 'playing');
  player.dispose();
  await assert.rejects(originalFetch(blobUrl));
});

test('an HTML sign-in response is never played', async t => {
  const { player, video, states } = setup(t);
  t.mock.method(globalThis, 'fetch', async () => new Response('<html/>', {headers:{'Content-Type':'text/html'}}));
  await player.retry();
  assert.equal(states.at(-1), 'error');
  assert.equal(video.play.mock.callCount(), 0);
});

test('leaving cancels pending work and timeout', async t => {
  const { player, states } = setup(t);
  let signal;
  t.mock.method(globalThis, 'fetch', (url, opts) => {
    signal = opts.signal;
    return new Promise((_, reject) => signal.addEventListener('abort', reject));
  });
  const pending = player.retry();
  player.dispose();
  await pending;
  t.mock.timers.tick(12000);
  assert.ok(signal.aborted);
  assert.deepEqual(states, ['loading']);
});

test('when browser needs an extra gesture it prompts for play', async t => {
  const { player, video, states } = setup(t);
  video.play = () => Promise.reject(new DOMException('Tap required', 'NotAllowedError'));
  player.start();
  await Promise.resolve();
  assert.equal(states.at(-1), 'ready');
});
