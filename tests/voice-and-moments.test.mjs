import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveTimelineItem } from '../src/data/timeline/resolveTimelineItem.js';
import { readingProgress, paperScroll } from '../src/app/ArtScene.js';
import { layoutTimelineLabels } from '../src/features/timeline/timelineUtils.js';
import { ITEM_GRADE_CONFIG } from '../src/features/timeline/timelineData.js';
import { publishedMoment } from '../src/features/timeline/publishedMoment.js';

test('the same slice stays in view for two voices of different lengths', () => {
  const view = { top: 78, height: 766 };
  const from = { top: -122, height: 1166 };
  const to = { top: -1122, height: 3166 };
  assert.equal(readingProgress(from, view), 0.5);
  assert.equal(readingProgress(to, view), 0.5);
  assert.equal(readingProgress({ ...from, top: 345 }, view), 0);
  assert.equal(readingProgress({ ...from, top: -800 }, view), 1);
  assert.equal(readingProgress({ top: 100, height: 500 }, view), 0.5);
  assert.equal(readingProgress({ top: 78.4, height: 500 }, view), 0);
  assert.equal(readingProgress({ top: 343.6, height: 500 }, view), 1);
  assert.equal(paperScroll({ scrollTop: 1300, dataset: { paperOffset: '-1000' } }), 300);
});

test('the leftmost timeline labels on a narrow phone resolve the edge together', () => {
  const items = [
    { x: 130, y: 188 },
    { x: 39, y: 175 },
  ].map((p, id) => ({ ...p, id, grade: 1, tx: 0, ty: -1, content: { title: 'כותרת' } }));
  const view = {
    width: 320,
    height: 580,
    x: 0,
    y: 0,
    widths: new Map([
      [0, 52],
      [1, 48],
    ]),
  };
  const slots = layoutTimelineLabels(items, 1, ITEM_GRADE_CONFIG, view);
  const a = slots.get(0),
    b = slots.get(1);
  assert.ok(a.visible && b.visible);
  assert.equal(b.side, 1);
  assert.ok(a.side === 1 || Math.abs(items[0].y + a.dy - items[1].y - b.dy) > 20);
});

test('public copy determines the quote and sign transcript, and other moments are left intact', () => {
  const photo = (name) => ({
    type: 'image',
    url: 'https://kfar-hirur-memory-lab.naorlevi87.chatgpt.site/memory-media/' + name + '.webp',
  });
  const story = { type: 'text', text: 'פתיחה\n\nעוד פסקה\n\n״ציטוט מתעדכן״' };
  const sign = { type: 'text', text: 'השלט ליד הקופה\n\nתמלול' };
  const blocks = [story, photo('GOPR1027'), photo('GOPR1032'), photo('GOPR1033-detail'), sign];
  const moment = publishedMoment(blocks);
  assert.equal(moment.quote, '״ציטוט מתעדכן״');
  assert.equal(moment.cover.url, '/memory-media/GOPR1032.webp');
  assert.equal(moment.blocks[1].gallery.length, 2);
  assert.equal(moment.blocks.at(-1).transcript, sign.text);
  assert.equal(publishedMoment([story]).blocks[0], story);
  assert.deepEqual(publishedMoment([photo('other'), sign]).blocks, [photo('other'), sign]);
});

test('empty media slots do not make a short moment a full-page gallery', () => {
  const item = {
    date: '2020-06-01',
    timeline_item_blocks: [
      {block_type: 'text', content: {naor: {text: 'פתיחה'}, shay: {text: 'סיפור'}}},
      {block_type: 'image', content: {naor: {}, shay: {url: '/photo.jpg'}}},
      {block_type: 'facebook', content: {naor: {url: ' '}}},
      {block_type: 'text', content: {naor: {text: '.'}}},
    ],
  };
  const naor = resolveTimelineItem(item, 'naor');
  const shay = resolveTimelineItem(item, 'shay');
  assert.deepEqual(naor.blocks, [{type: 'text', text: 'פתיחה'}]);
  assert.deepEqual(shay.blocks.map(b => b.type), ['text', 'image']);
  assert.equal(shay.content.text, 'סיפור');
  assert.equal(publishedMoment(shay.blocks).cover.url, '/photo.jpg');
});

test('switching voices never supplies a hidden moment or a hidden block as the other face', () => {
  const item = {
    date: '2020-06-01',
    visibility: 'naor_only',
    timeline_item_blocks: [
      {block_type: 'text', visibility: 'naor_only', content: {naor: {text: 'פרק'}}},
    ],
  };
  assert.equal(resolveTimelineItem(item, 'shay'), null);
  assert.equal(resolveTimelineItem(item, 'naor').content.text, 'פרק');
  assert.deepEqual(resolveTimelineItem({...item, visibility: 'both'}, 'shay').blocks, []);
});

test('label placement leaves zoom controls clear after panning', () => {
  const item = { id: 1, x: 127, y: 335, grade: 1, tx: 0, ty: 1, content: {title: 'רגע'} };
  const view = {x: -37, y: 90, width: 320, height: 490, widths: new Map([[1, 74]]),
    controls: {left: 16, right: 60, top: 326, bottom: 466}};
  const slot = layoutTimelineLabels([item], 1, ITEM_GRADE_CONFIG, view).get(1);
  assert.ok(slot.visible);
  assert.equal(slot.side, 1);
});

test('one published story supports two palettes without duplicate copy or a preview media host', () => {
  const block = (block_type, fields, visibility = 'both') =>
    ({block_type, visibility, content: {naor: fields}});
  const photo = name => block('image', {url: 'https://www.kfarhirur.com/memory-media/' + name + '.webp'});
  const raw = {
    visibility: 'both', naor_title: 'קופת הדאנה', date: '2014-11-29',
    timeline_item_blocks: [
      block('text', {text: 'פתיחה\n\n״שורה מהשלט״'}),
      photo('GOPR1027'), photo('GOPR1032'), photo('GOPR1033-detail'),
      block('text', {text: 'השלט ליד הקופה\n\nמה?'}),
    ],
  };
  const shay = resolveTimelineItem(raw, 'shay');
  assert.deepEqual(shay, resolveTimelineItem(raw, 'naor'));
  const story = publishedMoment(shay.blocks);
  assert.equal(story.blocks[1].gallery.length, 2);
  assert.equal(story.cover.url, '/memory-media/GOPR1032.webp');
  assert.ok(story.blocks.at(-1).transcript);
  assert.equal(resolveTimelineItem({...raw, visibility:'naor_only'}, 'shay'), null);
  raw.timeline_item_blocks[1].visibility = 'naor_only';
  assert.equal(resolveTimelineItem(raw, 'shay').blocks.length, 4);
});

test('ink on different parts of a title follows the local mask and reverses smoothly', async () => {
  const { inkLevel } = await import('../src/app/PaperInk.js');
  const frames = Array.from({length: 101}, (_, n) => n/100);
  const f = frames.map(t => inkLevel(.5,t,.18,'naor'));
  const reverse = frames.map(t => inkLevel(.5,t,.18,'shay'));
  assert.equal(f[0], 0);
  assert.ok(f.at(-1)>0);
  assert.deepEqual(f, reverse.reverse());
  assert.ok(new Set(f).size>10);
  assert.ok(f.every((level,i) => !i || level >= f[i-1]));
  assert.ok(inkLevel(.25,.5,.18,'naor')>inkLevel(.75,.5,.18,'naor'));
});
