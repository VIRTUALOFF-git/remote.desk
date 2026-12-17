'use strict';

// The browser draws the remote cursor itself: the host sends the cursor shape
// and bitmap separately, so the pointer moves without waiting for video.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../remote_cursor.js'), 'utf8');
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';

function load() {
  const window = {};
  vm.runInNewContext(source, { window, Promise });
  return window.VirtualoffRemoteCursor;
}

function imageMessage(overrides = {}) {
  return {
    type: 20,
    image_id: '42',
    width: 32,
    height: 32,
    hotspot_x: 4,
    hotspot_y: 6,
    scale_factor: 1,
    encoding: 'png',
    data: PNG,
    ...overrides,
  };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('maps host cursor shapes to browser cursor keywords', () => {
  const { shapeKeyword } = load();
  assert.equal(shapeKeyword(0), 'default');
  assert.equal(shapeKeyword(3), 'pointer');
  assert.equal(shapeKeyword(7), 'text');
  assert.equal(shapeKeyword(28), 'nwse-resize');
  assert.equal(shapeKeyword(99), 'default');
  assert.equal(shapeKeyword('3'), 'default');
});

test('accepts a well-formed cursor image', () => {
  const { parseImage } = load();
  const image = parseImage(imageMessage());
  assert.equal(image.id, '42');
  assert.equal(image.url, `data:image/png;base64,${PNG}`);
  assert.deepEqual([image.width, image.height, image.hotspotX, image.hotspotY], [32, 32, 4, 6]);
});

test('rejects malformed or hostile cursor images', () => {
  const { parseImage } = load();
  for (const bad of [
    { type: 8 },
    { image_id: '0' },
    { image_id: 'abc' },
    { width: 0 },
    { width: 257 },
    { hotspot_x: 33 },
    { hotspot_y: -1 },
    { encoding: 'svg' },
    { data: 'abc") , url("https://evil' },
    { data: 'A'.repeat(64 * 1024 + 4) },
    { scale_factor: Number.NaN },
  ])
    assert.equal(parseImage(imageMessage(bad)), null, JSON.stringify(Object.keys(bad)));
  assert.equal(parseImage(null), null);
});

test('uses the bitmap at native size when it already fits', async () => {
  const { CursorImageCache } = load();
  const ready = [];
  const cache = new CursorImageCache({
    scale: () => assert.fail('no scaling needed'),
    onready: (id) => ready.push(id),
  });
  cache.add(imageMessage());
  await flush();
  assert.equal(cache.css('42'), `url("data:image/png;base64,${PNG}") 4 6`);
  assert.deepEqual(ready, ['42']);
});

test('scales high-DPI and oversized bitmaps to a logical cursor size', async () => {
  const { CursorImageCache } = load();
  const calls = [];
  const cache = new CursorImageCache({
    scale: (image, width, height) => {
      calls.push([width, height]);
      return Promise.resolve('data:image/png;base64,QUFB');
    },
  });
  cache.add(
    imageMessage({
      image_id: '7',
      width: 64,
      height: 64,
      hotspot_x: 10,
      hotspot_y: 20,
      scale_factor: 2,
    }),
  );
  cache.add(imageMessage({ image_id: '8', width: 256, height: 128, hotspot_x: 256, hotspot_y: 0 }));
  await flush();
  assert.deepEqual(calls, [
    [32, 32],
    [64, 32],
  ]);
  assert.equal(cache.css('7'), 'url("data:image/png;base64,QUFB") 5 10');
  assert.equal(cache.css('8'), 'url("data:image/png;base64,QUFB") 63 0');
});

test('keeps the cache bounded', async () => {
  const { CursorImageCache } = load();
  const cache = new CursorImageCache({ limit: 2 });
  for (const id of ['1', '2', '3']) cache.add(imageMessage({ image_id: id }));
  await flush();
  assert.equal(cache.css('1'), null);
  assert.ok(cache.css('2'));
  assert.ok(cache.css('3'));
});

test('chooses the local pointer for each host cursor state', async () => {
  const { CursorImageCache, cursorCss } = load();
  const cache = new CursorImageCache({});
  cache.add(imageMessage());
  await flush();
  const visible = { render_mode: 1, visible: true, shape: 7 };
  assert.equal(
    cursorCss({ ...visible, image_id: '42' }, cache),
    `url("data:image/png;base64,${PNG}") 4 6, text`,
  );
  // The bitmap has not arrived yet: show the matching standard cursor meanwhile.
  assert.equal(cursorCss({ ...visible, image_id: '77' }, cache), 'text');
  assert.equal(cursorCss({ ...visible }, cache), 'text');
  // Drawn into the picture by the application itself: avoid a double pointer.
  assert.equal(cursorCss({ render_mode: 2, visible: false, shape: 0 }, cache), 'none');
  // An application hid the pointer (video, typing).
  assert.equal(
    cursorCss({ render_mode: 3, hidden_reason: 1, visible: false, shape: 1 }, cache),
    'none',
  );
  // The host has no pointer at all, yet the engineer still needs one.
  assert.equal(
    cursorCss({ render_mode: 3, hidden_reason: 3, visible: false, shape: 1 }, cache),
    'default',
  );
  assert.equal(cursorCss({ render_mode: 4, visible: false, shape: 0 }, cache), 'default');
  assert.equal(cursorCss(null, cache), 'default');
});

test('the viewer shows its own pointer only once the host stops drawing it', async () => {
  const surface = () => ({
    style: {},
    addEventListener() {},
    closest: () => null,
    contains: () => false,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 500,
      width: 1000,
      height: 500,
    }),
  });
  const elements = { video: surface(), 'video-container': surface() };
  const document = Object.assign(surface(), {
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [],
  });
  const window = {
    matchMedia: () => ({ matches: true }),
    localStorage: { getItem: () => null, setItem() {} },
    PointerEvent: function PointerEvent() {},
  };
  vm.runInNewContext(source, { window, Promise });
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../control.js'), 'utf8'), {
    window,
    document,
    console,
    Date,
    TextDecoder,
  });
  const control = window.VirtualoffControl;
  control.setDataChannel({ readyState: 'open' });
  const video = elements.video;
  video.style.cursor = 'none'; // The pointer is over the picture.
  // An older host draws the cursor into the video and sends no bitmaps.
  control.receiveCursorState({ seq: 1, display_id: 0, render_mode: 1, visible: true, shape: 7 });
  assert.equal(video.style.cursor, 'none');
  assert.equal(control.videoCursor(), 'none');
  // A current host sends bitmaps: the pointer is drawn locally at once.
  control.receiveCursorState({
    seq: 2,
    display_id: 0,
    render_mode: 1,
    visible: true,
    shape: 7,
    image_id: '42',
  });
  assert.equal(video.style.cursor, 'text');
  let onMessage;
  control.attachCursorImageChannel({
    readyState: 'open',
    addEventListener: (type, fn) => {
      onMessage = fn;
    },
  });
  onMessage({ data: JSON.stringify(imageMessage()) });
  await flush();
  assert.equal(video.style.cursor, `url("data:image/png;base64,${PNG}") 4 6, text`);
  control.receiveCursorState({
    seq: 3,
    display_id: 0,
    render_mode: 3,
    hidden_reason: 1,
    visible: false,
    shape: 1,
  });
  assert.equal(video.style.cursor, 'none');
  // A new connection starts from the safe default again.
  control.setDataChannel({ readyState: 'open' });
  assert.equal(control.videoCursor(), 'none');
});
