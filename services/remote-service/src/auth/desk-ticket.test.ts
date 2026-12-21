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
      claims: { jti: claims.jti, sub: "desk-user-1", email: "Ivanov@Example.test", name: "Иванов Иван", role: "admin", next: null },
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

describe("поле next (куда перейти после входа)", () => {
  const COMPANY = "11111111-2222-4333-8444-555555555555";
  const GOOD = `/from-ticket?ticket=1024&company=${COMPANY}`;
  const nextOf = (next: unknown) => {
    const result = check(claimsAt(NOW_MS, { next }));
    if (!result.ok) throw new Error(`пропуск отклонён: ${result.cause}`);
    return result.claims.next;
  };

  test("без next — null", () => {
    expect(nextOf(undefined)).toBeNull();
  });

  test("страница заявки с номером и uuid клиента — переносится как есть", () => {
    expect(nextOf(GOOD)).toBe(GOOD);
    expect(nextOf(`/from-ticket?ticket=1024&company=${COMPANY.toUpperCase()}`)).not.toBeNull();
  });

  test("заявка без клиента — только номер, тоже допустимо", () => {
    expect(nextOf("/from-ticket?ticket=1024")).toBe("/from-ticket?ticket=1024");
  });

  test.each([
    ["другая страница", "/devices"],
    ["чужой сайт", `https://evil.example.test/from-ticket?ticket=1024&company=${COMPANY}`],
    ["двойная косая", `//evil.example.test/from-ticket?ticket=1024&company=${COMPANY}`],
    ["лишний параметр", `${GOOD}&x=1`],
    ["номер с нуля", `/from-ticket?ticket=0&company=${COMPANY}`],
    ["номер не число", `/from-ticket?ticket=abc&company=${COMPANY}`],
    ["номер длиннее 9 цифр", `/from-ticket?ticket=1234567890&company=${COMPANY}`],
    ["клиент не uuid", "/from-ticket?ticket=1024&company=не-uuid"],
    ["пустой клиент", "/from-ticket?ticket=1024&company="],
    ["параметры в другом порядке", `/from-ticket?company=${COMPANY}&ticket=1024`],
    ["число вместо строки", 42],
    ["объект", { path: GOOD }],
  ])("неверный next (%s) игнорируется, вход разрешён", (_title, next) => {
    expect(nextOf(next)).toBeNull();
  });

  test("next входит в подписанную часть: подмена при старой подписи — отказ", () => {
    const [, signature] = signTicket(claimsAt(NOW_MS)).split(".");
    const forged = Buffer.from(JSON.stringify(claimsAt(NOW_MS, { next: GOOD }))).toString("base64url");
    expect(verifyDeskTicket(`${forged}.${signature}`, PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "signature" });
  });
});

describe("поле next: подключение к ПК из деска", () => {
  const DEVICE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const nextOf = (next: unknown) => {
    const result = check(claimsAt(NOW_MS, { next }));
    if (!result.ok) throw new Error(`пропуск отклонён: ${result.cause}`);
    return result.claims.next;
  };

  test("окно сеанса ПК по uuid — переносится как есть", () => {
    expect(nextOf(`/connect/${DEVICE}`)).toBe(`/connect/${DEVICE}`);
    expect(nextOf(`/connect/${DEVICE.toUpperCase()}`)).not.toBeNull();
  });

  test("с номером заявки — тоже", () => {
    expect(nextOf(`/connect/${DEVICE}?ticket=1024`)).toBe(`/connect/${DEVICE}?ticket=1024`);
  });

  test.each([
    ["не uuid", "/connect/184220517"],
    ["косая в конце", `/connect/${DEVICE}/`],
    ["номер с нуля", `/connect/${DEVICE}?ticket=0`],
    ["номер не число", `/connect/${DEVICE}?ticket=abc`],
    ["лишний параметр", `/connect/${DEVICE}?ticket=1024&x=1`],
    ["другой параметр", `/connect/${DEVICE}?company=${DEVICE}`],
    ["чужой сайт", `https://evil.example.test/connect/${DEVICE}`],
    ["двойная косая", `//evil.example.test/connect/${DEVICE}`],
  ])("неверный next (%s) игнорируется", (_title, next) => {
    expect(nextOf(next)).toBeNull();
  });

  test("страница заявки по-прежнему допустима", () => {
    expect(nextOf("/from-ticket?ticket=1024")).toBe("/from-ticket?ticket=1024");
  });
});
