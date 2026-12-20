import { claimsAt, PUBLIC_KEY, signRaw, signTicket } from "../../test/desk-ticket-helper";
import { verifyDeskTicket } from "./desk-ticket";

const NOW_MS = Date.parse("2026-12-21T10:00:00Z");
const NOW_S = NOW_MS / 1000;

const check = (claims: object, nowMs = NOW_MS) => verifyDeskTicket(signTicket(claims), PUBLIC_KEY, nowMs);

describe("verifyDeskTicket", () => {
  test("верный пропуск — содержимое", () => {
    const claims = claimsAt(NOW_MS, { role: "admin" });
    const result = verifyDeskTicket(signTicket(claims), PUBLIC_KEY, NOW_MS);
    expect(result).toEqual({
      ok: true,
      claims: { jti: claims.jti, sub: "desk-user-1", email: "Ivanov@Example.test", name: "Иванов Иван", role: "admin" },
    });
  });

  test("принимает все три роли", () => {
    for (const role of ["engineer", "senior", "admin"]) expect(check(claimsAt(NOW_MS, { role })).ok).toBe(true);
  });

  test("чужая подпись — отказ", () => {
    expect(verifyDeskTicket(signTicket(claimsAt(NOW_MS), true), PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "signature" });
  });

  test("подпись не той длины — отказ, без исключения", () => {
    const [body] = signTicket(claimsAt(NOW_MS)).split(".");
    expect(verifyDeskTicket(`${body}.AAAA`, PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "signature" });
  });

  test("подменённое содержимое при старой подписи — отказ", () => {
    const [, signature] = signTicket(claimsAt(NOW_MS)).split(".");
    const forged = Buffer.from(JSON.stringify(claimsAt(NOW_MS, { role: "admin" }))).toString("base64url");
    expect(verifyDeskTicket(`${forged}.${signature}`, PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "signature" });
  });

  test.each([
    ["пусто", ""],
    ["без точки", "abc"],
    ["три части", "a.b.c"],
    ["не base64url", "a+b.c/d"],
    ["слишком длинный", `${"a".repeat(5000)}.b`],
  ])("неверный вид (%s) — отказ", (_title, ticket) => {
    expect(verifyDeskTicket(ticket, PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "format" });
  });

  test("подписанный не-JSON — отказ", () => {
    expect(verifyDeskTicket(signRaw("не json"), PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "claims" });
  });

  test.each([
    ["другой aud", { aud: "someone-else" }],
    ["другая версия", { v: 2 }],
    ["неизвестная роль", { role: "root" }],
    ["пустой sub", { sub: "" }],
    ["пустая почта", { email: "  " }],
    ["пустой jti", { jti: "" }],
    ["iat не число", { iat: "1" as unknown as number }],
  ])("неверное содержимое (%s) — отказ", (_title, overrides) => {
    expect(check(claimsAt(NOW_MS, overrides))).toEqual({ ok: false, cause: "claims" });
  });

  test("истёк (с учётом запаса 30 с) — отказ", () => {
    const claims = claimsAt(NOW_MS - 120_000);
    expect(check(claims)).toEqual({ ok: false, cause: "time" });
  });

  test("в пределах запаса после exp — принимается, ровно на границе — нет", () => {
    const claims = claimsAt(NOW_MS - 89_000);
    expect(check(claims).ok).toBe(true);
    expect(check(claims, (claims.exp + 30) * 1000)).toEqual({ ok: false, cause: "time" });
  });

  test("из будущего больше чем на 30 с — отказ, на 30 с — принимается", () => {
    expect(check(claimsAt(NOW_MS + 31_000))).toEqual({ ok: false, cause: "time" });
    expect(check(claimsAt(NOW_MS + 30_000)).ok).toBe(true);
  });

  test("срок больше 60 с или не положительный — отказ", () => {
    expect(check(claimsAt(NOW_MS, { iat: NOW_S, exp: NOW_S + 61 }))).toEqual({ ok: false, cause: "time" });
    expect(check(claimsAt(NOW_MS, { iat: NOW_S, exp: NOW_S }))).toEqual({ ok: false, cause: "time" });
  });

  test("пустое имя заменяется почтой, длинное — обрезается", () => {
    const empty = check(claimsAt(NOW_MS, { name: "  " }));
    expect(empty.ok && empty.claims.name).toBe("Ivanov@Example.test");
    const long = check(claimsAt(NOW_MS, { name: "Я".repeat(300) }));
    expect(long.ok && long.claims.name.length).toBe(120);
  });
});
