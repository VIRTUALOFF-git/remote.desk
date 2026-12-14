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
