import { generateCode, hashCode, isUniqueViolation } from "./quick-code";

const SECRET = "секрет-для-теста-0123456789abcdefgh";

test("код — ровно 6 цифр, с ведущими нулями", () => {
  for (let i = 0; i < 500; i += 1) expect(generateCode()).toMatch(/^\d{6}$/);
});

test("коды разные", () => {
  const codes = new Set(Array.from({ length: 200 }, generateCode));
  expect(codes.size).toBeGreaterThan(190);
});

test("хеш зависит от кода и от секрета, сам код в нём не виден", () => {
  const hash = hashCode(SECRET, "123456");
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(hash).toBe(hashCode(SECRET, "123456"));
  expect(hash).not.toBe(hashCode(SECRET, "123457"));
  expect(hash).not.toBe(hashCode(`${SECRET}x`, "123456"));
  expect(hash).not.toContain("123456");
});

test("узнаёт нарушение уникальности — и прямо, и внутри cause", () => {
  expect(isUniqueViolation({ code: "23505" })).toBe(true);
  expect(isUniqueViolation({ cause: { code: "23505" } })).toBe(true);
  expect(isUniqueViolation({ code: "23503" })).toBe(false);
  expect(isUniqueViolation(new Error("другое"))).toBe(false);
  expect(isUniqueViolation(null)).toBe(false);
});
