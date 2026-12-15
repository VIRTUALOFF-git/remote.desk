"use strict";

// Консоль инженера открывает просмотрщик как /control?id=123456789:
// поле ID заполняется само, курсор встаёт в поле пароля.
// Пароль через адрес не принимается никогда.
const assert = require("node:assert/strict");
const test = require("node:test");
const { readPrefillId, applyPrefill } = require("../prefill.js");

test("берёт ID из адреса и убирает пробелы и дефисы", () => {
  assert.equal(readPrefillId("?id=123456789"), "123456789");
  assert.equal(readPrefillId("?id=123%20456%20789"), "123456789");
  assert.equal(readPrefillId("?id=123-456-789"), "123456789");
});

test("пустой или чужой адрес — ничего не заполняем", () => {
  assert.equal(readPrefillId(""), "");
  assert.equal(readPrefillId("?foo=1"), "");
  assert.equal(readPrefillId("?id="), "");
});

test("отбрасывает всё, что не похоже на ID устройства", () => {
  assert.equal(readPrefillId("?id=abc123"), "");
  assert.equal(readPrefillId("?id=<script>"), "");
  assert.equal(readPrefillId("?id=12345"), "", "слишком короткий");
  assert.equal(readPrefillId(`?id=${"1".repeat(13)}`), "", "слишком длинный");
});

function fakeForm() {
  const events = [];
  const idInput = { value: "", dispatchEvent: (event) => events.push(event.type) };
  const pwdInput = { value: "", focused: false, focus() { this.focused = true; } };
  return { idInput, pwdInput, events };
}

test("заполняет поле ID, сообщает об этом форме и ставит курсор в пароль", () => {
  const form = fakeForm();
  const ok = applyPrefill("?id=987654321", form.idInput, form.pwdInput, (type) => ({ type }));
  assert.equal(ok, true);
  assert.equal(form.idInput.value, "987654321");
  assert.deepEqual(form.events, ["input"]);
  assert.equal(form.pwdInput.focused, true);
});

test("пароль из адреса не подставляется", () => {
  const form = fakeForm();
  applyPrefill("?id=987654321&pwd=123456&password=123456", form.idInput, form.pwdInput, (type) => ({ type }));
  assert.equal(form.pwdInput.value, "");
});

test("без ID в адресе форма не трогается", () => {
  const form = fakeForm();
  const ok = applyPrefill("", form.idInput, form.pwdInput, (type) => ({ type }));
  assert.equal(ok, false);
  assert.equal(form.idInput.value, "");
  assert.deepEqual(form.events, []);
  assert.equal(form.pwdInput.focused, false);
});

// Пароль приходит из консоли через sessionStorage вкладки (не через адрес),
// читается один раз и сразу стирается.
const { readHandoff, whenEnabled, HANDOFF_KEY, HANDOFF_TTL_MS } = require("../prefill.js");

function fakeStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    removeItem: (key) => map.delete(key),
    has: (key) => map.has(key),
  };
}

const handoff = (data) => ({ [HANDOFF_KEY]: JSON.stringify(data) });

test("берёт пароль, переданный консолью для этого же ID, и стирает его", () => {
  const storage = fakeStorage(handoff({ id: "987654321", pwd: "ab12cd", at: 1_000 }));
  assert.equal(readHandoff(storage, "987654321", 2_000), "ab12cd");
  assert.equal(storage.has(HANDOFF_KEY), false);
});

test("не берёт пароль для другого ID, просроченный или испорченный — и всё равно стирает", () => {
  const other = fakeStorage(handoff({ id: "111111111", pwd: "ab12cd", at: 1_000 }));
  assert.equal(readHandoff(other, "987654321", 2_000), "");
  assert.equal(other.has(HANDOFF_KEY), false);

  const stale = fakeStorage(handoff({ id: "987654321", pwd: "ab12cd", at: 1_000 }));
  assert.equal(readHandoff(stale, "987654321", 1_000 + HANDOFF_TTL_MS + 1), "");

  const broken = fakeStorage({ [HANDOFF_KEY]: "{не json" });
  assert.equal(readHandoff(broken, "987654321", 2_000), "");
  assert.equal(broken.has(HANDOFF_KEY), false);

  const wrongLength = fakeStorage(handoff({ id: "987654321", pwd: "123", at: 1_000 }));
  assert.equal(readHandoff(wrongLength, "987654321", 2_000), "");
});

test("без хранилища или без записи — пароля нет", () => {
  assert.equal(readHandoff(null, "987654321", 0), "");
  assert.equal(readHandoff(fakeStorage(), "987654321", 0), "");
  const throwing = { getItem() { throw new Error("blocked"); }, removeItem() {} };
  assert.equal(readHandoff(throwing, "987654321", 0), "");
});

test("с паролем из консоли форма заполняется полностью и подключение запускается само", () => {
  const form = fakeForm();
  const storage = fakeStorage(handoff({ id: "987654321", pwd: "ab12cd", at: 1_000 }));
  let connected = 0;
  const ok = applyPrefill("?id=987654321", form.idInput, form.pwdInput, (type) => ({ type }), {
    storage, now: 2_000, connect: () => { connected += 1; },
  });
  assert.equal(ok, true);
  assert.equal(form.pwdInput.value, "ab12cd");
  assert.equal(connected, 1);
});

test("без пароля из консоли подключение само не запускается", () => {
  const form = fakeForm();
  let connected = 0;
  applyPrefill("?id=987654321", form.idInput, form.pwdInput, (type) => ({ type }), {
    storage: fakeStorage(), now: 2_000, connect: () => { connected += 1; },
  });
  assert.equal(connected, 0);
  assert.equal(form.pwdInput.focused, true);
});

function fakeButton(disabled) {
  let callback = null;
  const button = { disabled };
  const Observer = class {
    constructor(cb) { callback = cb; }
    observe() {}
    disconnect() { callback = null; }
  };
  const enable = () => { button.disabled = false; callback?.(); };
  return { button, Observer, enable };
}

test("ждёт, пока кнопка подключения станет доступной, и срабатывает один раз", () => {
  const { button, Observer, enable } = fakeButton(true);
  let calls = 0;
  whenEnabled(button, () => { calls += 1; }, { Observer, setTimer: () => 0, clearTimer() {} });
  assert.equal(calls, 0);
  enable();
  enable();
  assert.equal(calls, 1);
});

test("если кнопка уже доступна — срабатывает сразу; по истечении ожидания — не срабатывает", () => {
  const ready = fakeButton(false);
  let calls = 0;
  whenEnabled(ready.button, () => { calls += 1; }, { Observer: ready.Observer, setTimer: () => 0, clearTimer() {} });
  assert.equal(calls, 1);

  const slow = fakeButton(true);
  let timeout = null;
  let late = 0;
  whenEnabled(slow.button, () => { late += 1; }, { Observer: slow.Observer, setTimer: (fn) => { timeout = fn; return 1; }, clearTimer() {} });
  timeout();
  slow.enable();
  assert.equal(late, 0);
});

// Служебный пропуск для прямого подключения к привязанному ПК: invite:<8 символов
// из алфавита кода>. Приходит только через sessionStorage, в форме не виден.
test("принимает служебный пропуск invite:<8 символов> и отбрасывает похожие", () => {
  const read = (pwd) => readHandoff(fakeStorage(handoff({ id: "987654321", pwd, at: 1_000 })), "987654321", 2_000);
  assert.equal(read("invite:AB23CD45"), "invite:AB23CD45");
  assert.equal(read("invite:ab23cd45"), "", "строчные — не наш алфавит");
  assert.equal(read("invite:AB23CD4"), "", "короче 8");
  assert.equal(read("invite:AB23CD456"), "", "длиннее 8");
  assert.equal(read("invite:AB23CD4O"), "", "буква O не входит в алфавит");
  assert.equal(read("invite:AB23CD1I"), "", "1 и I не входят в алфавит");
  assert.equal(read("pass:AB23CD45"), "");
});

function passForm() {
  const form = fakeForm();
  const attrs = {};
  const row = { hidden: false };
  form.pwdInput.setAttribute = (name, value) => { attrs[name] = value; };
  form.pwdInput.closest = (selector) => (selector === ".option" ? row : null);
  form.pwdInput.dispatchEvent = () => {};
  return { ...form, attrs, row };
}

test("с пропуском поле пароля скрывается, автозаполнение выключается, подключение запускается", () => {
  const form = passForm();
  let connected = 0;
  applyPrefill("?id=987654321", form.idInput, form.pwdInput, (type) => ({ type }), {
    storage: fakeStorage(handoff({ id: "987654321", pwd: "invite:AB23CD45", at: 1_000 })),
    now: 2_000,
    connect: () => { connected += 1; },
  });
  assert.equal(form.pwdInput.value, "invite:AB23CD45");
  assert.equal(form.row.hidden, true);
  assert.equal(form.attrs.autocomplete, "off");
  assert.equal(form.pwdInput.focused, false);
  assert.equal(connected, 1);
});

test("с обычным паролем поле пароля остаётся видимым", () => {
  const form = passForm();
  applyPrefill("?id=987654321", form.idInput, form.pwdInput, (type) => ({ type }), {
    storage: fakeStorage(handoff({ id: "987654321", pwd: "ab12cd", at: 1_000 })),
    now: 2_000,
    connect: () => {},
  });
  assert.equal(form.row.hidden, false);
});

// Вход по пропуску не удался (истёк, уже использован, сеть) — пропуск одноразовый,
// поэтому возвращаем обычное поле пароля, пустое.
const { restoreOnFailure } = require("../prefill.js");

function fakeFeedback() {
  let callback = null;
  const feedback = { dataset: {} };
  const Observer = class {
    constructor(cb) { callback = cb; }
    observe() {}
    disconnect() { callback = null; }
  };
  const say = (tone) => { feedback.dataset.tone = tone; callback?.(); };
  return { feedback, Observer, say, watching: () => callback !== null };
}

test("после ошибки входа по пропуску поле пароля снова видно и пустое", () => {
  const form = passForm();
  form.row.hidden = true;
  form.pwdInput.value = "invite:AB23CD45";
  const fb = fakeFeedback();
  restoreOnFailure(fb.feedback, form.pwdInput, fb.Observer);
  fb.say("info");
  assert.equal(form.row.hidden, true, "не ошибка — ничего не трогаем");
  fb.say("error");
  assert.equal(form.row.hidden, false);
  assert.equal(form.pwdInput.value, "");
  assert.equal(form.attrs.autocomplete, "current-password");
  assert.equal(fb.watching(), false, "следим только до первой ошибки");
});

test("без поля обратной связи или поля пароля — ничего не делает", () => {
  const fb = fakeFeedback();
  assert.doesNotThrow(() => restoreOnFailure(null, {}, fb.Observer));
  assert.doesNotThrow(() => restoreOnFailure(fb.feedback, null, fb.Observer));
});

test("connect узнаёт, что подключение идёт по пропуску", () => {
  const seen = [];
  for (const pwd of ["invite:AB23CD45", "ab12cd"]) {
    const form = passForm();
    applyPrefill("?id=987654321", form.idInput, form.pwdInput, (type) => ({ type }), {
      storage: fakeStorage(handoff({ id: "987654321", pwd, at: 1_000 })),
      now: 2_000,
      connect: (isPass) => seen.push(isPass),
    });
  }
  assert.deepEqual(seen, [true, false]);
});

// Нажатие «Подключиться» по пропуску: старая ошибка формы сбрасывается до нажатия
// (иначе новая ошибка с тем же видом могла бы пройти незамеченной), а сам пропуск
// после нажатия в поле не остаётся.
const { pressConnect } = require("../prefill.js");

function clickCounter(onClick) {
  return { clicks: 0, click() { this.clicks += 1; onClick?.(); } };
}

test("по пропуску: старая ошибка сброшена до нажатия, после нажатия поле пароля пустое", () => {
  const form = passForm();
  form.pwdInput.value = "invite:AB23CD45";
  const fb = fakeFeedback();
  fb.feedback.dataset.tone = "error";
  let seenAtClick = null;
  const button = clickCounter(() => {
    seenAtClick = { tone: fb.feedback.dataset.tone, pwd: form.pwdInput.value };
  });
  pressConnect(button, { isPass: true, feedback: fb.feedback, pwdInput: form.pwdInput, Observer: fb.Observer });
  assert.equal(button.clicks, 1);
  assert.deepEqual(seenAtClick, { tone: undefined, pwd: "invite:AB23CD45" }, "форма успевает прочитать пропуск при нажатии");
  assert.equal(form.pwdInput.value, "", "пропуск в DOM не держим");
  assert.equal(fb.watching(), true, "следим за ошибкой входа");
  form.row.hidden = true;
  fb.say("error");
  assert.equal(form.row.hidden, false, "новая ошибка возвращает поле пароля");
});

test("с обычным паролем ничего не стираем и за ошибкой не следим", () => {
  const form = passForm();
  form.pwdInput.value = "ab12cd";
  const fb = fakeFeedback();
  fb.feedback.dataset.tone = "error";
  const button = clickCounter();
  pressConnect(button, { isPass: false, feedback: fb.feedback, pwdInput: form.pwdInput, Observer: fb.Observer });
  assert.equal(button.clicks, 1);
  assert.equal(form.pwdInput.value, "ab12cd");
  assert.equal(fb.feedback.dataset.tone, "error");
  assert.equal(fb.watching(), false);
});

test("без поля обратной связи по пропуску всё равно нажимает и стирает пропуск", () => {
  const form = passForm();
  form.pwdInput.value = "invite:AB23CD45";
  const button = clickCounter();
  pressConnect(button, { isPass: true, feedback: null, pwdInput: form.pwdInput, Observer: null });
  assert.equal(button.clicks, 1);
  assert.equal(form.pwdInput.value, "");
});
