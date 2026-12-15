"use strict";

// Консоль инженера открывает просмотрщик как /control?id=123456789.
// ID берём из адреса. Пароль из адреса не берём никогда (адреса остаются
// в истории и журналах): консоль кладёт его в sessionStorage вкладки,
// мы читаем его один раз, сразу стираем и сами нажимаем «Подключиться».
(function (root) {
  const ID_PATTERN = /^\d{6,12}$/;
  const PWD_PATTERN = /^\S{6}$/;
  // Служебный пропуск для прямого подключения к привязанному ПК (выдаёт сервис).
  const PASS_PATTERN = /^invite:[2-9A-HJ-NP-Z]{8}$/;
  const HANDOFF_KEY = "vo.connect.handoff";
  const HANDOFF_TTL_MS = 60_000;
  const CONNECT_WAIT_MS = 20_000;

  function readPrefillId(search) {
    let raw;
    try {
      raw = new URLSearchParams(search || "").get("id");
    } catch (_) {
      return "";
    }
    const id = String(raw || "").replace(/[\s-]+/g, "");
    return ID_PATTERN.test(id) ? id : "";
  }

  /** Пароль, переданный консолью для этого ID. Запись стирается в любом случае. */
  function readHandoff(storage, id, now) {
    if (!storage) return "";
    let raw = null;
    try {
      raw = storage.getItem(HANDOFF_KEY);
      storage.removeItem(HANDOFF_KEY);
    } catch (_) {
      return "";
    }
    if (!raw) return "";
    let data;
    try {
      data = JSON.parse(raw);
    } catch (_) {
      return "";
    }
    const fresh = typeof data?.at === "number" && now - data.at >= 0 && now - data.at <= HANDOFF_TTL_MS;
    const pwd = String(data?.pwd || "");
    if (!fresh || data.id !== id || !(PWD_PATTERN.test(pwd) || PASS_PATTERN.test(pwd))) return "";
    return data.pwd;
  }

  /** Вызывает action один раз, когда кнопка станет доступной; через timeoutMs сдаётся. */
  function whenEnabled(button, action, { Observer, setTimer, clearTimer, timeoutMs = CONNECT_WAIT_MS }) {
    if (!button) return;
    if (!button.disabled) {
      action();
      return;
    }
    let done = false;
    const observer = new Observer(() => {
      if (done || button.disabled) return;
      finish();
      action();
    });
    const timer = setTimer(() => finish(), timeoutMs);
    function finish() {
      done = true;
      observer.disconnect();
      clearTimer(timer);
    }
    observer.observe(button, { attributes: true, attributeFilter: ["disabled"] });
  }

  /** Пропуск инженеру не показываем и браузеру не даём его запомнить. */
  function hidePassField(pwdInput) {
    pwdInput.setAttribute?.("autocomplete", "off");
    const row = pwdInput.closest?.(".option");
    if (row) row.hidden = true;
  }

  /**
   * Пропуск одноразовый: если вход по нему не удался (форма показала ошибку),
   * возвращаем обычное пустое поле пароля. Следим только до первой ошибки.
   */
  function restoreOnFailure(feedback, pwdInput, Observer) {
    if (!feedback || !pwdInput || !Observer) return;
    const observer = new Observer(() => {
      if (feedback.dataset?.tone !== "error") return;
      observer.disconnect();
      pwdInput.value = "";
      pwdInput.setAttribute?.("autocomplete", "current-password");
      const row = pwdInput.closest?.(".option");
      if (row) row.hidden = false;
    });
    observer.observe(feedback, { attributes: true, attributeFilter: ["data-tone"] });
  }

  /**
   * Нажимает «Подключиться». По пропуску: старую ошибку формы сбрасываем до нажатия,
   * чтобы restoreOnFailure заметил новую; следить начинаем тоже до нажатия (ошибка может
   * появиться сразу). Форма читает пропуск при нажатии, после — в поле его не держим.
   */
  function pressConnect(button, { isPass, feedback, pwdInput, Observer }) {
    if (isPass) {
      if (feedback?.dataset) delete feedback.dataset.tone;
      restoreOnFailure(feedback, pwdInput, Observer);
    }
    button.click();
    if (isPass && pwdInput) pwdInput.value = "";
  }

  function applyPrefill(search, idInput, pwdInput, makeEvent, { storage = null, now = 0, connect = null } = {}) {
    const id = readPrefillId(search);
    if (!id || !idInput) return false;
    idInput.value = id;
    // Форма пересчитывает доступность кнопки «Подключиться» по событию input.
    idInput.dispatchEvent(makeEvent("input"));
    const pwd = readHandoff(storage, id, now);
    if (pwd && pwdInput) {
      const isPass = PASS_PATTERN.test(pwd);
      if (isPass) hidePassField(pwdInput);
      pwdInput.value = pwd;
      pwdInput.dispatchEvent?.(makeEvent("input"));
      connect?.(isPass);
      return true;
    }
    pwdInput?.focus();
    return true;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      readPrefillId,
      readHandoff,
      whenEnabled,
      applyPrefill,
      restoreOnFailure,
      pressConnect,
      HANDOFF_KEY,
      HANDOFF_TTL_MS,
    };
    return;
  }

  let storage = null;
  try {
    storage = root.sessionStorage;
  } catch (_) {
    storage = null;
  }
  const connectBtn = root.document.getElementById("connect");
  const pwdInput = root.document.getElementById("transmission-pwd");
  applyPrefill(
    root.location.search,
    root.document.getElementById("transmission-id"),
    pwdInput,
    (type) => new Event(type, { bubbles: true }),
    {
      storage,
      now: Date.now(),
      connect: (isPass) => whenEnabled(connectBtn, () => pressConnect(connectBtn, {
        isPass,
        feedback: root.document.getElementById("connection-feedback"),
        pwdInput,
        Observer: root.MutationObserver,
      }), {
        Observer: root.MutationObserver,
        setTimer: root.setTimeout.bind(root),
        clearTimer: root.clearTimeout.bind(root),
      }),
    },
  );
})(typeof window !== "undefined" ? window : globalThis);
