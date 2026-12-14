"use strict";

// Default mouse mode: a computer with a mouse works in the browser window
// (absolute pointer, no capture and no Esc to leave); touch devices keep the
// touchpad-style relative mode. An explicit choice is always remembered.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../control.js"), "utf8");
const STORAGE_KEY = "virtualoff.mouseMode";

function surface() {
  return {
    style: {},
    addEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 500, width: 1000, height: 500 }),
    closest: () => null,
    contains() { return false; },
  };
}

function initialMode({ finePointer, stored }) {
  const storage = new Map(stored ? [[STORAGE_KEY, stored]] : []);
  const elements = { video: surface(), "video-container": surface() };
  const document = Object.assign(surface(), {
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [],
  });
  const window = {
    matchMedia: (query) => ({ matches: query === "(pointer: fine)" ? finePointer : false }),
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
    },
    PointerEvent: function PointerEvent() {},
  };
  vm.runInNewContext(source, { window, document, console, Date });
  return window.VirtualoffControl.state.mobileControlMode;
}

test("a computer with a mouse starts in absolute mode", () => {
  assert.equal(initialMode({ finePointer: true }), "absolute");
});

test("a touch device starts in relative (touchpad) mode", () => {
  assert.equal(initialMode({ finePointer: false }), "relative");
});

test("a remembered choice wins over the device default", () => {
  assert.equal(initialMode({ finePointer: true, stored: "relative" }), "relative");
  assert.equal(initialMode({ finePointer: false, stored: "absolute" }), "absolute");
});

test("an unknown stored value falls back to the device default", () => {
  assert.equal(initialMode({ finePointer: true, stored: "bogus" }), "absolute");
  assert.equal(initialMode({ finePointer: false, stored: "bogus" }), "relative");
});
