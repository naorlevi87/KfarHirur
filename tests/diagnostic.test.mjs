import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { randomBytes, createHash } from 'node:crypto';
import { createProbe } from '../server/grow/probe.js';
import { inspectDelivery } from '../server/grow/schema.js';

const secret = randomBytes(32).toString('hex');
const auth = { authorization: 'Bearer ' + secret };
const host = 'www.kfarhirur.com';
const url = '/api/grow/fundraising';
const body = '{"data":{"transactionId":"never-store-this","payerName":"secretname","transactionToken":"secret","sum":90,"unknown":4,"paymentLinkId":"3228720"}}';
function setup(mode = 'observed', options = {}) {
  let time = 1000;
  const saved = new Map();
  const cache = () => ({
    get: k => saved.get(k), delete: k => saved.delete(k),
    set: (k, v, o) => { assert.ok(o.ttl > 0 && o.ttl <= 600); saved.set(k, v); },
  });
  const window = {
    from: time, until: time + 600000, mode,
    operatorDigest: createHash('sha256').update(secret).digest('hex'),
  };
  const dependencies = { window, cache, now: () => time, ...options };
  // The two functions run independently and share only the configured cache.
  const { control } = createProbe(dependencies);
  const { fundraising } = createProbe(dependencies);
  async function admin(method, headers = auth) {
    const req = { method, headers: { host, ...headers }, url: '/api/grow/diagnostic' };
    const res = { setHeader() {}, end(s) { this.data = JSON.parse(s); } };
    await control(req, res);
    assert.equal(res.data.verified, false);
    assert.equal(res.data.counted, false);
    return { status: res.statusCode, ...res.data };
  }
  async function post(content = body, headers = {}, path = url) {
    const req = typeof content === 'string' ? Readable.from([Buffer.from(content)]) : content;
    Object.assign(req, { method: 'POST', headers: { host, 'content-type': 'application/json', ...headers }, url: path });
    const res = { setHeader() {}, end(s) { this.data = JSON.parse(s); } };
    await fundraising(req, res);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.data, { acceptingPayments: false, counted: false, result: 'unverified_delivery_rejected' });
    return req.readableDidRead;
  }
  return { admin, post, saved, advance: ms => { time += ms; } };
}

test('standby and malformed configurations never read a payload or access storage', async () => {
  for (const window of [null, {}, { mode: 'observed', from: 1, until: 600002, operatorDigest: 'a'.repeat(64) }]) {
    let calls = 0;
    const { post, admin } = setup('observed', { window, cache: () => { calls++; } });
    assert.equal(await post(), false);
    assert.equal((await admin('PUT')).status, 410);
    assert.equal(calls, 0);
  }
});

test('same public path before, during and after observation, protected control only', async () => {
  const { admin, post, saved } = setup();
  assert.equal(await post(), false);
  assert.equal((await admin('PUT', {})).status, 403);
  assert.equal((await admin('PUT', { ...auth, host: 'other.invalid' })).status, 404);
  assert.equal((await admin('PUT')).status, 200);
  assert.equal((await admin('GET', {})).status, 403);
  assert.equal((await admin('POST')).status, 410);
  assert.equal(await post(body, {}, url + '?ref=old'), false);
  assert.equal(await post(body, { host: 'other.invalid' }), false);
  assert.equal(await post(), true);
  const report = { received: true, format: 'json', fields: ['transactionId', 'paymentLinkId', 'sum'] };
  assert.deepEqual((await admin('GET')).report, report);
  assert.doesNotMatch(JSON.stringify([...saved]), /never-store|payerName|secret|90,|transactionToken|unknown/);
  assert.equal(await post('{"status":"retry"}'), false);
  assert.deepEqual((await admin('GET')).report, report);
  assert.equal((await admin('DELETE', {})).status, 403);
  assert.equal((await admin('DELETE')).status, 200);
  assert.equal(await post(), false);
  assert.equal((await admin('GET')).status, 410);
  assert.equal((await admin('PUT')).status, 409);
  assert.equal([...saved.keys()].some(k => k.endsWith(':report')), false);
});

test('only operator sees a generic arrival bit for rejected requests, with no new storage', async () => {
  const { admin, post, saved } = setup();
  await admin('PUT');
  assert.equal((await admin('GET')).requestSeen, false);
  await post('{"transactionId":"private","signature":"private"}', { 'x-signature': 'private' });
  assert.deepEqual(await admin('GET'), {
    status: 200, requestSeen: true, report: null, verified: false, counted: false,
  });
  assert.deepEqual([...saved.values()], ['active', 1]);
  assert.equal((await admin('GET', {})).requestSeen, undefined);
  await post('{"paymentLinkId":"3228720","signature":"private","hmac":"private"}',
    { 'x-signature': 'private', 'x-arbitrary': 'private' });
  const result = await admin('GET');
  assert.deepEqual(result.report, {
    received: true, format: 'json', fields: ['paymentLinkId', 'signature', 'hmac'],
    signatureHeaderPresent: true,
  });
  assert.equal(result.verified, false);
  assert.doesNotMatch(JSON.stringify([...saved]), /private|arbitrary/);
  await admin('DELETE');
  assert.deepEqual([...saved.values()], ['revoked']);
  assert.equal((await admin('GET')).requestSeen, undefined);
});

test('simulation requires explicit marker and drops real deliveries', async () => {
  const { admin, post } = setup('synthetic');
  await admin('PUT');
  assert.equal(await post(), false);
  assert.equal(await post(body, { 'x-kh-simulation': '1' }), true);
  assert.equal((await admin('GET')).report.received, true);
});

test('JSON, form and multipart retain only known keys for one explicit page', async () => {
  const data = new FormData();
  data.set('transactionId', 'private');
  data.set('paymentLinkId', '3228720');
  data.set('cardSuffix', '0000');
  const form = new Response(data);
  for (const [content, type, format, fields] of [
    [JSON.stringify({ paymentLinkId: 3228720, note: '"paymentLinkId":123', data: { sum: 1 } }),
      'application/json', 'json', ['paymentLinkId', 'sum']],
    ['data%5BpaymentLinkId%5D=3228720&data%5Bsum%5D=1&payerPhone=no',
      'application/x-www-form-urlencoded', 'form', ['paymentLinkId', 'sum']],
    ['data=' + encodeURIComponent('{"paymentLinkId":"3228720","statusCode":"x"}'),
      'application/x-www-form-urlencoded', 'form', ['paymentLinkId', 'statusCode']],
    [await form.text(), form.headers.get('content-type'), 'multipart', ['transactionId', 'paymentLinkId']],
  ]) {
    const { admin, post } = setup();
    await admin('PUT');
    await post('{"paymentLinkId":"0","transactionId":"test"}');
    assert.equal((await admin('GET')).report, null);
    await post(content, { 'content-type': type });
    assert.deepEqual((await admin('GET')).report, { received: true, format, fields });
  }
});

async function assertNoSample(content, type) {
  const { admin, post, saved } = setup();
  await admin('PUT');
  await post(content, { 'content-type': type });
  assert.equal((await admin('GET')).report, null);
  // Only the window flag and content-independent request budget may exist.
  assert.deepEqual([...saved.values()], ['active', 1]);
  await post();
  assert.deepEqual((await admin('GET')).report.fields, ['transactionId', 'paymentLinkId', 'sum']);
}

test('unscoped, malformed and ambiguous JSON leave no sample, including escaped duplicate keys', async () => {
  for (const content of [
    '{"transactionId":"private","sum":5}',
    '{"paymentLinkProcessId":3228720,"paymentLinkId":null}',
    '{"data":{"paymentLinkProcessId":3228720,"transactionId":"private"}}',
    '{"paymentLinkId":0,"paymentLinkId":"3228720"}',
    '{"paymentLinkId":0,"paymentLink\\u0049d":"3228720"}',
    '{"data":{"paymentLinkId":0},"data":{"paymentLinkId":3228720}}',
    '{"paymentLinkId":3228720,"data":{"paymentLinkId":3228720}}',
    '{"paymentLinkId":3228720,"data":{"paymentLinkId":1}}',
    '{"paymentLinkId":3228720,"data[paymentLinkId]":"1"}',
    '{"paymentLinkId":3228720.00000000001}',
    '{"paymentLinkId":" 3228720"}',
    '{"paymentLinkId":["3228720"]}',
    '{"other":{"paymentLinkId":3228720},"statusCode":1}',
  ]) await assertNoSample(content, 'application/json');
});

test('form and multipart reject missing, repeated and conflicting IDs before storing a sample', async () => {
  for (const pairs of [
    [['sum', '22'], ['transactionId', 'private']],
    [['paymentLinkId', '3228720'], ['paymentLinkId', '3228720']],
    [['paymentLinkId', '0'], ['data[paymentLinkId]', '3228720']],
    [['paymentLinkId', '3228720'], ['data', '{"paymentLinkId":1}']],
    [['paymentLinkId', '3228720'], ['data', '{"other":{"paymentLinkId":1}}']],
    [['data', '{"sum":1}'], ['data', '{"paymentLinkId":3228720}']],
    [['data', '{"paymentLinkId":1,"paymentLinkId":3228720}']],
  ]) {
    await assertNoSample(new URLSearchParams(pairs).toString(), 'application/x-www-form-urlencoded');
    const form = new FormData();
    for (const [key, value] of pairs) form.append(key, value);
    const response = new Response(form);
    await assertNoSample(await response.text(), response.headers.get('content-type'));
  }
});

test('size, invalid schema and type limits apply even without content length', async () => {
  const { admin, post } = setup();
  await admin('PUT');
  for (const [content, headers, code] of [
    ['a'.repeat(16385), {}, 413], [body, { 'content-length': '16385' }, 413],
    ['{}', {}, 422], ['{', {}, 400], [body, { 'content-type': 'text/html' }, 415],
  ]) {
    const req = Readable.from([Buffer.from(content)]);
    req.headers = { 'content-type': 'application/json', ...headers };
    await assert.rejects(inspectDelivery(req), { code });
    await post(content, headers);
    assert.equal((await admin('GET')).report, null);
  }
  const req = Readable.from([Buffer.alloc(10000), Buffer.alloc(10000)]);
  req.headers = { 'content-type': 'application/json' };
  await assert.rejects(inspectDelivery(req), { code: 413 });
});

test('shared budget limits parsing attempts and cache errors never acknowledge a delivery', async () => {
  const { admin, post } = setup();
  await admin('PUT');
  for (let i = 0; i < 10; i++) assert.equal(await post('{}'), true);
  assert.equal(await post(), false);
  const failed = setup('observed', { cache() { throw Error('private'); } });
  assert.equal(await failed.post(), false);
  assert.equal((await failed.admin('GET')).status, 503);
});

test('hard cutoff beats cached state, even if TTL cleanup is delayed', async () => {
  const { admin, post, advance } = setup();
  await admin('PUT');
  await post();
  advance(600000);
  assert.equal(await post(), false);
  assert.equal((await admin('GET')).status, 410);
  assert.equal((await admin('PUT')).status, 410);
});

test('revocation or expiry during streaming prevents storage', async () => {
  for (const action of ['revoke', 'expire']) {
    const { admin, post, advance, saved } = setup();
    await admin('PUT');
    const stream = Readable.from((async function* () {
      yield Buffer.from(body.slice(0, 10));
      if (action === 'expire') advance(600000);
      else await admin('DELETE');
      yield Buffer.from(body.slice(10));
    })());
    assert.equal(await post(stream), true);
    assert.equal([...saved.keys()].some(k => k.endsWith(':report')), false);
  }
});

test('HTTP responses reveal neither the sample nor the state of the window', async t => {
  const { createServer, request } = await import('node:http');
  const saved = new Map();
  const probe = createProbe({
    window: { from: 0, until: 600000, mode: 'observed', operatorDigest: createHash('sha256').update(secret).digest('hex') },
    now: () => 1000,
    cache: () => ({ get: k => saved.get(k), set: (k, v) => saved.set(k, v), delete: k => saved.delete(k) }),
  });
  const server = createServer((req, res) => req.url === url ? probe.fundraising(req, res) : probe.control(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  function send(method) {
    const post = method === 'POST';
    return new Promise((resolve, reject) => {
      const req = request({
        method, hostname: '127.0.0.1', port: server.address().port,
        path: post ? url : '/api/grow/diagnostic',
        headers: { host, 'content-type': 'application/json', ...(post ? {} : auth) },
      }, async res => {
        let content = '';
        for await (const chunk of res) content += chunk;
        resolve([res.statusCode, res.headers['cache-control'], content]);
      });
      req.on('error', reject);
      req.end(post ? body : undefined);
    });
  }
  const standby = await send('POST');
  assert.equal(standby[0], 403);
  assert.equal(standby[1], 'private, no-store');
  assert.equal(saved.size, 0);
  assert.equal((await send('PUT'))[0], 200);
  assert.deepEqual(await send('POST'), standby);
  const result = await send('GET');
  assert.deepEqual(JSON.parse(result[2]).report, { received: true, format: 'json', fields: ['transactionId', 'paymentLinkId', 'sum'] });
  assert.equal((await send('DELETE'))[0], 200);
  assert.deepEqual(await send('POST'), standby);
  assert.equal((await send('GET'))[0], 410);
});
