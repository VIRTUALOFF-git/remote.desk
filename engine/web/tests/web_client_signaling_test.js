"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../web_client.js"), "utf8");
const i18nSource = fs.readFileSync(path.join(__dirname, "../i18n.js"), "utf8");
const settle = () => new Promise(setImmediate);

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function createClient({ pwd = "123456", login = {} } = {}) {
  const messages = [];
  const errors = [];
  const peers = [];
  const sockets = [];
  const timers = new Map();
  let now = 0;
  let nextTimer = 0;
  const element = (value = "") => ({
    value, style: {}, dataset: {}, textContent: "",
    addEventListener() {}, setAttribute() {},
  });
  const elements = {
    "transmission-id": element("host-123"),
    "transmission-pwd": element(pwd),
    "connection-feedback": element(),
    connect: element(), disconnect: element(), media: element(),
  };

  class MockSocket extends EventTarget {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = MockSocket.OPEN;
    constructor() { super(); sockets.push(this); }
    send(payload) {
      const message = JSON.parse(payload);
      if (message.type === this.failType) throw new Error("Socket send failed");
      messages.push(message);
    }
    receive(message) {
      const event = new Event("message");
      event.data = JSON.stringify(message);
      this.dispatchEvent(event);
    }
    close() {
      this.readyState = 3;
      this.dispatchEvent(new Event("close"));
    }
  }

  class MockPeer extends EventTarget {
    iceGatheringState = "new";
    iceConnectionState = "new";
    localDescription = null;
    localDescriptionCalls = 0;
    constructor() { super(); peers.push(this); }
    async setRemoteDescription(description) { this.remoteDescription = description; }
    async createAnswer() {
      if (this.answerGate) await this.answerGate;
      return { type: "answer", sdp: "answer-without-candidates" };
    }
    async setLocalDescription(description) {
      this.localDescriptionCalls++;
      if (this.localGate) await this.localGate;
      this.localDescription = description;
      this.iceGatheringState = "gathering";
    }
    getSenders() { return []; }
    close() { this.iceConnectionState = "closed"; }
    candidate() {
      this.onicecandidate({ candidate: {
        candidate: "candidate:1 1 UDP 2122260223 192.0.2.1 50000 typ host",
        sdpMid: "0",
      } });
    }
  }

  const window = { VirtualoffControl: { setDataChannel() {} } };
  const context = vm.createContext({
    window,
    document: { getElementById: (id) => elements[id] || null, addEventListener() {} },
    WebSocket: MockSocket,
    RTCPeerConnection: MockPeer,
    console: { warn() {}, error: (...args) => errors.push(args) },
    setTimeout(callback, delay) {
      const id = ++nextTimer;
      timers.set(id, { callback, deadline: now + delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => ++nextTimer,
    clearInterval() {},
  });
  // The page loads i18n.js first; default language is Russian.
  vm.runInContext(i18nSource, context);
  vm.runInContext(source, context);
  const socket = sockets[0];
  socket.dispatchEvent(new Event("open"));
  socket.receive({ type: "login", user_id: "web-123", ...login });
  window.connect();

  return {
    window, socket, peers, messages, errors, elements,
    answers: () => messages.filter(({ type }) => type === "answer"),
    candidates: () => messages.filter(({ type }) => type === "new_candidate_mid"),
    offer() {
      socket.receive({ type: "offer", sdp: "remote-offer" });
      return peers.at(-1);
    },
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.deadline <= now && timers.delete(id)) timer.callback();
      }
    },
  };
}

test("sends answer while gathering continues and trickles later candidates", async () => {
  const c = createClient();
  const peer = c.offer();
  await settle();

  assert.equal(peer.iceGatheringState, "gathering");
  assert.deepEqual(c.answers(), [{
    type: "answer", transmission_id: "host-123", user_id: "web-123",
    remote_user_id: "host-123", sdp: "answer-without-candidates",
  }]);
  peer.candidate();
  assert.equal(c.candidates().length, 1);
  assert.equal(c.candidates()[0].mid, "0");

  // A slow/unreachable ICE server must not tear down an established path.
  peer.iceConnectionState = "connected";
  peer.dispatchEvent(new Event("iceconnectionstatechange"));
  c.advance(10001);
  await settle();
  assert.equal(peer.iceConnectionState, "connected");
  assert.equal(c.messages.some(({ type }) => type === "user_leave_transmission"), false);
  assert.deepEqual(c.errors, []);
});

for (const stage of ["answer", "local"]) {
  for (const reconnect of [false, true]) {
    test(`ignores a cancelled ${stage} operation, reconnect=${reconnect}`, async () => {
      const c = createClient();
      const peer = c.offer();
      const gate = deferred();
      peer[`${stage}Gate`] = gate.promise;
      await settle();
      c.window.disconnect();
      if (reconnect) {
        c.elements["transmission-id"].value = "host-456";
        c.window.connect();
        c.offer();
        await settle();
      }

      gate.resolve();
      await settle();
      peer.candidate();
      assert.equal(c.answers().length, reconnect ? 1 : 0);
      if (reconnect) assert.equal(c.answers()[0].transmission_id, "host-456");
      if (stage === "answer") assert.equal(peer.localDescriptionCalls, 0);
      assert.equal(c.candidates().length, 0);
      assert.deepEqual(c.errors, []);
    });
  }
}

test("only the current peer sends an answer or candidates after a replacement offer", async () => {
  const c = createClient();
  const oldPeer = c.offer();
  const gate = deferred();
  oldPeer.localGate = gate.promise;
  await settle();
  const newPeer = c.offer();
  await settle();
  gate.resolve();
  await settle();
  oldPeer.candidate();
  newPeer.candidate();
  assert.equal(c.answers().length, 1);
  assert.equal(c.candidates().length, 1);
});

test("a failed answer send reports failure and closes the peer", async () => {
  const c = createClient();
  c.socket.failType = "answer";
  const peer = c.offer();
  await settle();
  assert.equal(c.answers().length, 0);
  assert.equal(peer.iceConnectionState, "closed");
  assert.match(c.elements["connection-feedback"].textContent, /Не удалось подключиться/);
  assert.ok(c.errors.some(([message]) => message === "Failed to handle offer"));
});

test("the overall connection deadline still closes a peer that never connects", async () => {
  const c = createClient();
  const peer = c.offer();
  await settle();
  c.advance(20000);
  await settle();
  assert.equal(peer.iceConnectionState, "closed");
  assert.match(c.elements["connection-feedback"].textContent, /Время подключения истекло/);
});

// Прямое подключение к привязанному ПК: консоль передаёт служебный пропуск
// вида invite:<8 символов>, он уходит серверу целиком. Ручной ввод — 6 символов.
const joins = (c) => c.messages.filter(({ type }) => type === "join_transmission");

test("служебный пропуск из консоли отправляется целиком как ID@invite:КОД", () => {
  const c = createClient({ pwd: "invite:AB23CD45" });
  assert.equal(joins(c).length, 1);
  assert.equal(joins(c)[0].transmission_id, "host-123@invite:AB23CD45");
});

test("обычный пароль по-прежнему обрезается до 6 символов", () => {
  assert.equal(joins(createClient({ pwd: "123456" }))[0].transmission_id, "host-123@123456");
  assert.equal(joins(createClient({ pwd: "1234567" }))[0].transmission_id, "host-123@123456");
});

test("испорченный пропуск не считается ни пропуском, ни паролем", () => {
  for (const pwd of ["invite:ab23cd45", "invite:AB23CD4", "invite:AB23CD456", "invite:AB23CD4O"]) {
    const c = createClient({ pwd });
    const sent = joins(c).map(({ transmission_id: id }) => id);
    assert.ok(sent.every((id) => !id.includes("invite:")), pwd);
  }
});

// Согласие пользователя ПК: сервер ждёт ответа до 30 с, при отказе — понятный текст.
function consentClient() {
  const c = createClient({ pwd: "invite:AB23CD45", login: { join_delivery_version: 1 } });
  const join = joins(c)[0];
  return { ...c, requestId: join.request_id };
}

test("ожидание согласия: понятный текст и вход не обрывается раньше сервера", async () => {
  const c = consentClient();
  assert.ok(c.requestId, "join carries request_id");
  c.socket.receive({ type: "join_delivery", status: "waiting_consent", request_id: c.requestId,
                     transmission_id: "host-123" });
  const feedback = c.elements["connection-feedback"];
  assert.equal(feedback.textContent, "Ждём разрешения пользователя ПК…");
  assert.equal(feedback.dataset.tone, "info");
  c.advance(45000);
  await settle();
  assert.doesNotMatch(feedback.textContent, /Время подключения истекло/);
  c.advance(6000);
  await settle();
  assert.match(feedback.textContent, /Время подключения истекло/);
});

test("ожидание согласия по чужому запросу не меняет текст", () => {
  const c = consentClient();
  c.socket.receive({ type: "join_delivery", status: "waiting_consent", request_id: "other" });
  assert.notEqual(c.elements["connection-feedback"].textContent, "Ждём разрешения пользователя ПК…");
});

for (const [reason, text] of [
  ["consent_denied", "Пользователь отклонил подключение"],
  ["consent_timeout", "Пользователь не ответил за 30 секунд"],
  ["consent_join_failed", "Пользователь разрешил, но подключиться не удалось — попробуйте ещё раз"],
  ["consent_unsupported",
   "Программа на ПК не умеет спрашивать разрешение — обновите её или подключитесь по ID и паролю"],
]) {
  test(`отказ ${reason}: понятный текст и ошибка формы (поле пароля возвращается)`, () => {
    const c = consentClient();
    c.socket.receive({ type: "user_join_transmission", status: "failed", reason,
                       request_id: c.requestId });
    const feedback = c.elements["connection-feedback"];
    assert.equal(feedback.textContent, text);
    // prefill.js (restoreOnFailure) возвращает поле пароля по ошибке формы.
    assert.equal(feedback.dataset.tone, "error");
  });
}

test("неизвестная причина отказа даёт общий текст", () => {
  const c = consentClient();
  c.socket.receive({ type: "user_join_transmission", status: "failed", reason: "toString",
                     request_id: c.requestId });
  assert.match(c.elements["connection-feedback"].textContent, /Не удалось подключиться/);
});

test("session policy is remembered only for the current session", () => {
  const c = createClient();
  assert.equal(c.window.VirtualoffSessionNotice, null);
  const policy = { type: "session_policy", transmission_id: "host-123", files: false, enforced: true };
  c.socket.receive({ ...policy, transmission_id: "host-999" });
  c.socket.receive({ ...policy, files: "no" });
  assert.equal(c.window.VirtualoffSessionNotice, null);
  c.socket.receive(policy);
  assert.equal(c.window.VirtualoffSessionNotice.files, false);
  assert.equal(c.window.VirtualoffSessionNotice.enforced, true);
  c.window.disconnect();
  c.window.connect();
  assert.equal(c.window.VirtualoffSessionNotice, null);
});

test("interruption by the PC user closes the session with an explanation and no rejoin", () => {
  const c = createClient();
  const joins = () => c.messages.filter(({ type }) => type === "join_transmission").length;
  c.socket.receive({ type: "session_interrupted", transmission_id: "host-999" });
  assert.equal(c.elements.media.style.display, "flex");
  c.socket.receive({ type: "session_interrupted", transmission_id: "host-123" });
  assert.equal(c.elements.media.style.display, "none");
  assert.equal(c.elements["connection-feedback"].textContent, "Клиент прервал подключение");
  assert.equal(c.window.VirtualoffSessionNotice.interrupted, true);
  c.advance(60000);
  assert.equal(joins(), 1);
});
