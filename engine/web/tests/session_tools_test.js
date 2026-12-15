'use strict';

// Кнопки окна сеанса: шторка, Ctrl+Alt+Del (состояние службы) и рисование поверх экрана.
const assert = require('node:assert/strict');
const test = require('node:test');
const {
  parsePrivacyStatus,
  parseServiceStatus,
  parseAnnotationStatus,
  privacyCommand,
  toUnitPoint,
  createTools,
  MAX_POINTS,
  HELLO_TIMEOUT_MS,
} = require('../session_tools.js');

test('разбирает состояние шторки от программы клиента', () => {
  assert.deepEqual(
    parsePrivacyStatus({ type: 10, privacy_status: { state: 3, supported: true } }),
    { supported: true, state: 'on' },
  );
  assert.deepEqual(
    parsePrivacyStatus({ type: 10, privacy_status: { state: 1, supported: true } }),
    { supported: true, state: 'off' },
  );
  assert.deepEqual(
    parsePrivacyStatus({ type: 10, privacy_status: { state: 0, supported: false } }),
    { supported: false, state: 'unsupported' },
  );
  assert.equal(
    parsePrivacyStatus({ type: 10, privacy_status: { state: 9, supported: true } }),
    null,
  );
  assert.equal(parsePrivacyStatus({ type: 10 }), null);
  assert.equal(parsePrivacyStatus({ type: 5, service_status: { available: true } }), null);
});

test('разбирает состояние службы Windows (нужна для Ctrl+Alt+Del)', () => {
  assert.equal(parseServiceStatus({ type: 5, service_status: { available: true } }), true);
  assert.equal(parseServiceStatus({ type: 5, service_status: { available: false } }), false);
  assert.equal(parseServiceStatus({ type: 5, service_status: {} }), null);
  assert.equal(parseServiceStatus({ type: 10 }), null);
});

test('разбирает ответ программы клиента про рисование', () => {
  assert.equal(
    parseAnnotationStatus({ type: 'annotation_status', version: 1, supported: true }),
    true,
  );
  assert.equal(
    parseAnnotationStatus({ type: 'annotation_status', version: 1, supported: false }),
    false,
  );
  assert.equal(
    parseAnnotationStatus({ type: 'annotation_status', version: 2, supported: true }),
    null,
  );
  assert.equal(parseAnnotationStatus({ type: 'annotation', version: 1, supported: true }), null);
});

test('команда шторки не блокирует мышь и клавиатуру клиента', () => {
  assert.deepEqual(privacyCommand(true), {
    type: 9,
    privacy_command: { flag: 1, block_local_input: false },
  });
  assert.deepEqual(privacyCommand(false), {
    type: 9,
    privacy_command: { flag: 2, block_local_input: false },
  });
});

test('точка на видео переводится в доли картинки экрана', () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 };
  assert.deepEqual(toUnitPoint(100, 50, rect), [0, 0]);
  assert.deepEqual(toUnitPoint(300, 150, rect), [1, 1]);
  assert.deepEqual(toUnitPoint(200, 75, rect), [0.5, 0.25]);
  assert.deepEqual(toUnitPoint(50, 400, rect), [0, 1], 'за краем прижимается к краю');
  assert.equal(toUnitPoint(10, 10, { left: 0, top: 0, width: 0, height: 0 }), null);
});

function harness() {
  const sent = [];
  const timers = [];
  const tools = createTools({
    send: (message) => {
      sent.push(message);
      return true;
    },
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: (id) => {
      if (timers[id - 1]) timers[id - 1].fn = null;
    },
  });
  return { tools, sent, timers };
}

test('сначала спрашивает программу клиента, умеет ли она рисовать', () => {
  const { tools, sent, timers } = harness();
  tools.setDrawing(true);
  assert.deepEqual(sent, [{ type: 'annotation', version: 1, op: 'hello' }]);
  assert.equal(tools.snapshot().drawing.active, true);
  assert.equal(tools.snapshot().drawing.supported, null);
  assert.equal(timers[0].ms, HELLO_TIMEOUT_MS);
  tools.receive({ type: 'annotation_status', version: 1, supported: true });
  assert.deepEqual(tools.snapshot().drawing, { active: true, supported: true });
});

test('старая программа клиента молчит — рисование выключается как недоступное', () => {
  const { tools, timers } = harness();
  tools.setDrawing(true);
  timers[0].fn();
  assert.deepEqual(tools.snapshot().drawing, { active: false, supported: false });
  tools.setDrawing(true);
  assert.equal(tools.snapshot().drawing.active, false, 'второй раз не включается');
});

test('выключение рисования стирает пометки на экране клиента', () => {
  const { tools, sent } = harness();
  tools.receive({ type: 'annotation_status', version: 1, supported: true });
  tools.setDrawing(true);
  tools.setDrawing(false);
  assert.deepEqual(sent.at(-1), { type: 'annotation', version: 1, op: 'clear' });
  assert.equal(tools.snapshot().drawing.active, false);
});

test('линия уходит пачками точек с общим номером и признаком конца', () => {
  const { tools, sent } = harness();
  tools.receive({ type: 'annotation_status', version: 1, supported: true });
  tools.setDrawing(true);
  sent.length = 0;
  tools.beginStroke(1, [0.1, 0.1]);
  for (let i = 0; i < MAX_POINTS + 10; i += 1) tools.extendStroke([0.2, i / 1000]);
  tools.endStroke();
  assert.ok(sent.length >= 2);
  for (const message of sent) {
    assert.equal(message.type, 'annotation');
    assert.equal(message.op, 'stroke');
    assert.equal(message.display, 1);
    assert.equal(message.id, sent[0].id);
    assert.match(message.color, /^#[0-9A-F]{6}$/);
    assert.ok(message.points.length >= 1 && message.points.length <= MAX_POINTS);
  }
  assert.equal(sent.at(-1).done, true);
  assert.equal(
    sent.slice(0, -1).some((m) => m.done),
    false,
  );
  const total = sent.reduce((sum, m) => sum + m.points.length, 0);
  assert.ok(total >= MAX_POINTS + 11, 'ни одна точка не потеряна');
  tools.beginStroke(1, [0.5, 0.5]);
  tools.endStroke();
  assert.notEqual(sent.at(-1).id, sent[0].id, 'следующая линия — с новым номером');
});

test('без поддержки линии не отправляются', () => {
  const { tools, sent } = harness();
  tools.beginStroke(0, [0.1, 0.1]);
  tools.endStroke();
  assert.deepEqual(sent, []);
});

test('шторка и служба попадают в сводку для консоли', () => {
  const { tools, sent } = harness();
  assert.deepEqual(tools.snapshot().privacy, { supported: false, state: 'unsupported' });
  assert.equal(tools.snapshot().service, null);
  tools.receive({ type: 10, privacy_status: { state: 1, supported: true } });
  tools.receive({ type: 5, service_status: { available: false } });
  assert.deepEqual(tools.snapshot().privacy, { supported: true, state: 'off' });
  assert.equal(tools.snapshot().service, false);
  tools.setPrivacy(true);
  assert.deepEqual(sent.at(-1), privacyCommand(true));
});

test('новое подключение сбрасывает всё, что знали о прошлом ПК', () => {
  const { tools } = harness();
  tools.receive({ type: 10, privacy_status: { state: 3, supported: true } });
  tools.receive({ type: 'annotation_status', version: 1, supported: true });
  tools.reset();
  assert.deepEqual(tools.snapshot(), {
    privacy: { supported: false, state: 'unsupported' },
    drawing: { active: false, supported: null },
    service: null,
  });
});

test('чужие сообщения не считаются своими', () => {
  const { tools } = harness();
  assert.equal(tools.receive({ type: 8 }), false);
  assert.equal(tools.receive(null), false);
  assert.equal(tools.receive({ type: 10, privacy_status: { state: 3, supported: true } }), true);
});

test('канал ещё не открыт — рисование не включается и не считается недоступным', () => {
  const timers = [];
  const tools = createTools({
    send: () => false,
    setTimer: (fn) => timers.push(fn),
    clearTimer: () => {},
  });
  tools.setDrawing(true);
  assert.deepEqual(tools.snapshot().drawing, { active: false, supported: null });
  assert.equal(timers.length, 0);
});

test('поздний ответ после ожидания включает поддержку, но не само рисование', () => {
  const { tools, timers } = harness();
  tools.setDrawing(true);
  timers[0].fn();
  tools.receive({ type: 'annotation_status', version: 1, supported: true });
  assert.deepEqual(tools.snapshot().drawing, { active: false, supported: true });
});
