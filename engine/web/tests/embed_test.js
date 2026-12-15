'use strict';

// Окно сеанса консоли встраивает просмотрщик (/control/?id=…&embed=1)
// и управляет им сообщениями. Здесь — разбор команд и сводка состояния.
const assert = require('node:assert/strict');
const test = require('node:test');
const {
  isEmbedded,
  startsViewOnly,
  parseCommand,
  applyCommand,
  buildSnapshot,
  SAS_ACTION,
} = require('../embed.js');

test('встроенный режим включается только флагом embed=1', () => {
  assert.equal(isEmbedded('?id=123456789&embed=1'), true);
  assert.equal(isEmbedded('?id=123456789'), false);
  assert.equal(isEmbedded('?embed=0'), false);
  assert.equal(isEmbedded(''), false);
});

test('режим просмотра можно включить ещё до подключения флагом view=1', () => {
  assert.equal(startsViewOnly('?id=1&embed=1&view=1'), true);
  assert.equal(startsViewOnly('?id=1&embed=1'), false);
  assert.equal(startsViewOnly('?view=yes'), false);
});

test('принимает только известные команды консоли', () => {
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'viewOnly', value: true }), {
    command: 'viewOnly',
    value: true,
  });
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'page', value: 'files' }), {
    command: 'page',
    value: 'files',
  });
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'display', value: 1 }), {
    command: 'display',
    value: 1,
  });
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'ctrlAltDel' }), {
    command: 'ctrlAltDel',
  });
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'disconnect' }), {
    command: 'disconnect',
  });
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'closePanel' }), {
    command: 'closePanel',
  });
});

test('отбрасывает чужие и испорченные сообщения', () => {
  assert.equal(parseCommand(null), null);
  assert.equal(parseCommand('viewOnly'), null);
  assert.equal(parseCommand({ command: 'disconnect' }), null, 'без подписи консоли');
  assert.equal(parseCommand({ source: 'vo-console', command: 'eval' }), null);
  assert.equal(parseCommand({ source: 'vo-console', command: 'viewOnly', value: 'yes' }), null);
  assert.equal(parseCommand({ source: 'vo-console', command: 'page', value: 'disconnect' }), null);
  assert.equal(parseCommand({ source: 'vo-console', command: 'display', value: -1 }), null);
  assert.equal(parseCommand({ source: 'vo-console', command: 'display', value: 1.5 }), null);
  assert.equal(parseCommand({ source: 'vo-console', command: 'display', value: 64 }), null);
});

function fakeDeps() {
  const calls = [];
  const record =
    (name) =>
    (...args) =>
      calls.push([name, ...args]);
  return {
    calls,
    deps: {
      setViewOnly: record('setViewOnly'),
      showPage: record('showPage'),
      closePanel: record('closePanel'),
      send: record('send'),
      selectDisplay: record('selectDisplay'),
      disconnect: record('disconnect'),
    },
  };
}

test('команды доходят до нужных частей просмотрщика', () => {
  const { calls, deps } = fakeDeps();
  applyCommand({ command: 'viewOnly', value: true }, deps);
  applyCommand({ command: 'page', value: 'clipboard' }, deps);
  applyCommand({ command: 'closePanel' }, deps);
  applyCommand({ command: 'display', value: 2 }, deps);
  applyCommand({ command: 'disconnect' }, deps);
  assert.deepEqual(calls, [
    ['setViewOnly', true],
    ['showPage', 'clipboard'],
    ['closePanel'],
    ['selectDisplay', 2],
    ['disconnect'],
  ]);
});

test('Ctrl+Alt+Del уходит служебной командой ядра, а не нажатием клавиш', () => {
  const { calls, deps } = fakeDeps();
  applyCommand({ command: 'ctrlAltDel' }, deps);
  assert.deepEqual(calls, [['send', SAS_ACTION]]);
  assert.deepEqual(SAS_ACTION, { type: 6, service_command: { flag: 0 } });
});

test('пока виден стартовый экран — ждём пароль, текст подсказки передаём', () => {
  const snap = buildSnapshot({
    formVisible: true,
    mediaVisible: false,
    connected: false,
    feedback: 'Неверный пароль',
    tone: 'error',
  });
  assert.equal(snap.phase, 'form');
  assert.equal(snap.message, 'Неверный пароль');
  assert.equal(snap.tone, 'error');
});

test('видео открыто, канал ещё не готов — идёт подключение', () => {
  const snap = buildSnapshot({ formVisible: false, mediaVisible: true, connected: false });
  assert.equal(snap.phase, 'connecting');
});

test('на связи — отдаём живые показатели канала и список мониторов', () => {
  const snap = buildSnapshot({
    formVisible: false,
    mediaVisible: true,
    connected: true,
    viewOnly: false,
    stats: {
      route: 'relay',
      relay_protocol: 'tcp',
      rtt_ms: 38,
      fps: 29.6,
      width: 1920,
      height: 1080,
      received_bps: 4_250_000,
      protocol: 'tcp',
    },
    displays: [
      { value: '0', label: 'Display 0' },
      { value: '1', label: 'Display 1' },
      { value: '', label: 'Ждём изображение…' },
    ],
    display: '1',
  });
  assert.equal(snap.phase, 'connected');
  assert.deepEqual(snap.channel, {
    route: 'relay',
    rttMs: 38,
    fps: 30,
    resolution: '1920×1080',
    mbps: 4.3,
  });
  assert.deepEqual(snap.displays, [0, 1]);
  assert.equal(snap.display, 1);
  assert.equal(snap.viewOnly, false);
});

test('без статистики канал не выдумываем', () => {
  const snap = buildSnapshot({
    formVisible: false,
    mediaVisible: true,
    connected: true,
    stats: null,
    displays: [],
    display: '',
  });
  assert.equal(snap.channel, null);
  assert.deepEqual(snap.displays, []);
  assert.equal(snap.display, 0);
});

test('шторка и рисование включаются и выключаются командами консоли', () => {
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'privacy', value: true }), {
    command: 'privacy',
    value: true,
  });
  assert.deepEqual(parseCommand({ source: 'vo-console', command: 'draw', value: false }), {
    command: 'draw',
    value: false,
  });
  assert.equal(parseCommand({ source: 'vo-console', command: 'privacy', value: 1 }), null);
  assert.equal(parseCommand({ source: 'vo-console', command: 'draw' }), null);
  const calls = [];
  const deps = {
    setPrivacy: (v) => calls.push(['setPrivacy', v]),
    setDrawing: (v) => calls.push(['setDrawing', v]),
  };
  applyCommand({ command: 'privacy', value: true }, deps);
  applyCommand({ command: 'draw', value: true }, deps);
  assert.deepEqual(calls, [
    ['setPrivacy', true],
    ['setDrawing', true],
  ]);
});

test('сводка сообщает консоли про шторку, рисование и службу Windows', () => {
  const tools = {
    privacy: { supported: true, state: 'on' },
    drawing: { active: true, supported: true },
    service: false,
  };
  const snap = buildSnapshot({ formVisible: false, mediaVisible: true, connected: true, tools });
  assert.deepEqual(snap.privacy, { supported: true, state: 'on' });
  assert.deepEqual(snap.drawing, { active: true, supported: true });
  assert.equal(snap.service, false);
});

test('без сведений от программы клиента кнопки считаются недоступными', () => {
  const snap = buildSnapshot({ formVisible: false, mediaVisible: true, connected: true });
  assert.deepEqual(snap.privacy, { supported: false, state: 'unsupported' });
  assert.deepEqual(snap.drawing, { active: false, supported: null });
  assert.equal(snap.service, null);
});
