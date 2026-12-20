import { createHash } from "node:crypto";
import { bearerKey, keyMatches } from "./desk-key";

const KEY = "k".repeat(48);
const HASH = createHash("sha256").update(KEY).digest("hex");

describe("ключ интеграции", () => {
  test("достаётся из Authorization: Bearer", () => {
    expect(bearerKey(`Bearer ${KEY}`)).toBe(KEY);
    expect(bearerKey(`bearer ${KEY}`)).toBe(KEY);
  });
  test("нет заголовка, другая схема или пусто — ключа нет", () => {
    expect(bearerKey(undefined)).toBeNull();
    expect(bearerKey(`Basic ${KEY}`)).toBeNull();
    expect(bearerKey("Bearer ")).toBeNull();
  });
  test("слишком длинный — ключа нет (мусор не хешируем)", () => {
    expect(bearerKey(`Bearer ${"x".repeat(300)}`)).toBeNull();
  });
  test("сверяется по хешу", () => {
    expect(keyMatches(KEY, HASH)).toBe(true);
    expect(keyMatches(`${KEY}x`, HASH)).toBe(false);
  });
});
