import { DEFAULT_RULES, isOutsideHours, rulesSchema, sameRules } from "./rules";

const at = (iso: string) => new Date(iso);
const WEEK = DEFAULT_RULES.workHours;

describe("рабочие часы — по Москве", () => {
  test.each([
    ["понедельник 08:00 — начало включается", "2026-12-21T08:00:00+03:00", false],
    ["понедельник 07:59", "2026-12-21T07:59:59+03:00", true],
    ["пятница 19:59", "2026-12-25T19:59:59+03:00", false],
    ["пятница 20:00 — конец не включается", "2026-12-25T20:00:00+03:00", true],
    ["суббота днём", "2026-12-26T12:00:00+03:00", true],
    ["воскресенье днём", "2026-12-27T12:00:00+03:00", true],
    ["в UTC ещё воскресенье, в Москве уже понедельник", "2026-12-20T21:30:00Z", true],
  ])("%s", (_name, iso, outside) => {
    expect(isOutsideHours(WEEK, at(iso))).toBe(outside);
  });

  test("не помечать (null) — всегда false", () => {
    expect(isOutsideHours(null, at("2026-12-26T03:00:00+03:00"))).toBe(false);
  });

  test("до 24:00 — весь вечер рабочий, полночь следующего дня — уже другой день", () => {
    const late = { days: [1], from: "00:00", to: "24:00" };
    expect(isOutsideHours(late, at("2026-12-21T00:00:00+03:00"))).toBe(false);
    expect(isOutsideHours(late, at("2026-12-21T23:59:59+03:00"))).toBe(false);
    expect(isOutsideHours(late, at("2026-12-22T00:00:00+03:00"))).toBe(true);
  });
});

describe("проверка правил", () => {
  const hours = (workHours: unknown) => rulesSchema.safeParse({ ...DEFAULT_RULES, workHours }).success;

  test("значения по умолчанию — из спецификации", () => {
    expect(DEFAULT_RULES).toEqual({
      askConsent: false,
      serversUnattended: false,
      serverTicketRequired: false,
      filesAllowed: true,
      workHours: { days: [1, 2, 3, 4, 5], from: "08:00", to: "20:00" },
    });
    expect(rulesSchema.parse(DEFAULT_RULES)).toEqual(DEFAULT_RULES);
  });

  test("правила — только целиком и без лишних полей", () => {
    const { askConsent: _omitted, ...partial } = DEFAULT_RULES;
    expect(rulesSchema.safeParse(partial).success).toBe(false);
    expect(rulesSchema.safeParse({ ...DEFAULT_RULES, files: false }).success).toBe(false);
  });

  test("рабочие часы: null можно; дни — 1…7, не пусто, без повторов; начало раньше конца", () => {
    expect(hours(null)).toBe(true);
    expect(hours({ days: [7], from: "00:00", to: "24:00" })).toBe(true);
    expect(hours({ days: [], from: "08:00", to: "20:00" })).toBe(false);
    expect(hours({ days: [0], from: "08:00", to: "20:00" })).toBe(false);
    expect(hours({ days: [8], from: "08:00", to: "20:00" })).toBe(false);
    expect(hours({ days: [1.5], from: "08:00", to: "20:00" })).toBe(false);
    expect(hours({ days: [1, 1], from: "08:00", to: "20:00" })).toBe(false);
    expect(hours({ days: [1], from: "20:00", to: "08:00" })).toBe(false);
    expect(hours({ days: [1], from: "08:00", to: "08:00" })).toBe(false);
    expect(hours({ days: [1], from: "24:00", to: "24:00" })).toBe(false);
    expect(hours({ days: [1], from: "8:00", to: "20:00" })).toBe(false);
    expect(hours({ days: [1], from: "08:60", to: "20:00" })).toBe(false);
    expect(hours({ days: [1], from: "08:00", to: "24:30" })).toBe(false);
  });

  test("порядок дней не важен: хранятся по возрастанию", () => {
    const parsed = rulesSchema.parse({ ...DEFAULT_RULES, workHours: { days: [5, 1, 3, 2, 4], from: "08:00", to: "20:00" } });
    expect(parsed.workHours?.days).toEqual([1, 2, 3, 4, 5]);
    expect(sameRules(parsed, DEFAULT_RULES)).toBe(true);
  });
});

test("sameRules видит разницу в каждом поле", () => {
  const base = DEFAULT_RULES;
  expect(sameRules(base, { ...base, askConsent: true })).toBe(false);
  expect(sameRules(base, { ...base, serversUnattended: true })).toBe(false);
  expect(sameRules(base, { ...base, serverTicketRequired: true })).toBe(false);
  expect(sameRules(base, { ...base, filesAllowed: false })).toBe(false);
  expect(sameRules(base, { ...base, workHours: null })).toBe(false);
  expect(sameRules({ ...base, workHours: null }, { ...base, workHours: null })).toBe(true);
  expect(sameRules(base, { ...base, workHours: { days: [1, 2, 3, 4], from: "08:00", to: "20:00" } })).toBe(false);
  expect(sameRules(base, { ...base, workHours: { days: [1, 2, 3, 4, 5], from: "09:00", to: "20:00" } })).toBe(false);
  expect(sameRules(base, { ...base, workHours: { days: [1, 2, 3, 4, 5], from: "08:00", to: "24:00" } })).toBe(false);
});
