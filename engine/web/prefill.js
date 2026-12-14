"use strict";

// Консоль инженера открывает просмотрщик как /control?id=123456789.
// Подставляем ID в форму и ставим курсор в поле пароля.
// Пароль из адреса не берём никогда: адреса остаются в истории и журналах.
(function (root) {
  const ID_PATTERN = /^\d{6,12}$/;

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

  function applyPrefill(search, idInput, pwdInput, makeEvent) {
    const id = readPrefillId(search);
    if (!id || !idInput) return false;
    idInput.value = id;
    // Форма пересчитывает доступность кнопки «Подключиться» по событию input.
    idInput.dispatchEvent(makeEvent("input"));
    pwdInput?.focus();
    return true;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { readPrefillId, applyPrefill };
    return;
  }

  applyPrefill(
    root.location.search,
    root.document.getElementById("transmission-id"),
    root.document.getElementById("transmission-pwd"),
    (type) => new Event(type, { bubbles: true }),
  );
})(typeof window !== "undefined" ? window : globalThis);
