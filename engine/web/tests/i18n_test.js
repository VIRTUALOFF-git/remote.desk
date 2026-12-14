"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const i18nSource = read("i18n.js");
const CJK = /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/; // CJK punctuation, ideographs, full-width forms

function load(stored) {
  const storage = new Map(stored ? [["webclient.lang", stored]] : []);
  const window = {
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
  };
  vm.runInNewContext(i18nSource, { window });
  return { I18N: window.I18N, storage };
}

test("defaults to Russian and honours a stored English choice", () => {
  assert.equal(load().I18N.lang, "ru");
  assert.equal(load("en").I18N.lang, "en");
  assert.equal(load("zh").I18N.lang, "ru");
});

test("translates with placeholders and falls back to the key", () => {
  const { I18N } = load();
  assert.equal(I18N.t("connect.button"), "Подключиться");
  assert.equal(I18N.t("connect.version", { version: "1.2" }), "версия 1.2");
  assert.equal(I18N.t("missing.key"), "missing.key");
  assert.equal(I18N.t("fm.items", {}), "Элементов: {count}");
});

test("setLang switches language, persists it and rejects unknown codes", () => {
  const { I18N, storage } = load();
  assert.equal(I18N.setLang("en"), true);
  assert.equal(I18N.lang, "en");
  assert.equal(storage.get("webclient.lang"), "en");
  assert.equal(I18N.t("connect.button"), "Connect");
  assert.equal(I18N.setLang("zh"), false);
  assert.equal(I18N.lang, "en");
});

test("every entry has non-empty Russian and English text without CJK and matching placeholders", () => {
  const { I18N } = load();
  const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const key of I18N.keys()) {
    const entry = I18N.entry(key);
    for (const lang of ["ru", "en"]) {
      assert.equal(typeof entry[lang], "string", `${key}.${lang}`);
      assert.ok(entry[lang].length > 0, `${key}.${lang} is empty`);
      assert.ok(!CJK.test(entry[lang]), `${key}.${lang} contains CJK`);
    }
    assert.deepEqual(names(entry.ru), names(entry.en), `${key} placeholders differ`);
  }
});

test("every key referenced by the page and scripts exists in the dictionary", () => {
  const { I18N } = load();
  const html = read("index.html");
  const used = new Set();
  for (const [, key] of html.matchAll(/data-i18n="([^"]+)"/g)) used.add(key);
  for (const [, spec] of html.matchAll(/data-i18n-attr="([^"]+)"/g))
    for (const part of spec.split(";")) used.add(part.split(":")[1].trim());
  const scripts = ["web_client.js", "session_controls.js", "file_manager.js", "file_browser.js",
    "file_transfer.js", "file_download.js", "clipboard.js", "control.js", "display_resolutions.js"];
  const call = /\b(?:tr|uiText|I18N\.t)\(\s*"([\w.]+)"/g;
  // Any "group.name" string literal is treated as a dictionary key (keys may be chosen by a ternary).
  const keyLiteral = /"([a-z]+\.[A-Za-z]+)"/g;
  for (const file of scripts) {
    const source = read(file);
    for (const [, key] of source.matchAll(call)) used.add(key);
    for (const [, key] of source.matchAll(keyLiteral)) used.add(key);
  }
  const storageKey = (key) => key.startsWith("virtualoff."); // localStorage names, not interface text
  const missing = [...used].filter((key) => !storageKey(key) && !I18N.has(key));
  assert.deepEqual(missing, []);
  assert.ok(used.size > 100, `expected many keys, found ${used.size}`);
});

test("the page loads i18n.js before the other application scripts", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]).filter((src) => !src.startsWith("vendor/"));
  const deferred = new Set(["sponsors.js"]);
  assert.equal(scripts.filter((src) => !deferred.has(src))[0], "i18n.js");
  assert.match(html, /<html lang="ru">/);
});
