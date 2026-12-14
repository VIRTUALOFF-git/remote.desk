import { clearedSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from "./cookies";

test("находит нужную cookie среди прочих", () => {
  expect(readCookie(`a=1; ${SESSION_COOKIE}=abc; b=2`, SESSION_COOKIE)).toBe("abc");
});

test("нет заголовка или нет cookie — null", () => {
  expect(readCookie(undefined, SESSION_COOKIE)).toBeNull();
  expect(readCookie("a=1; broken", SESSION_COOKIE)).toBeNull();
});

test("cookie входа — HttpOnly, SameSite=Strict, только /api, Secure по настройке", () => {
  expect(sessionCookie("abc", true)).toBe(`${SESSION_COOKIE}=abc; Path=/api; HttpOnly; SameSite=Strict; Secure`);
  expect(sessionCookie("abc", false)).not.toContain("Secure");
});

test("стирающая cookie обнуляет значение", () => {
  expect(clearedSessionCookie(true)).toContain("Max-Age=0");
});
