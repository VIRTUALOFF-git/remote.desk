import { LoginLimiter } from "./login-limiter";

function makeLimiter() {
  const clock = { ms: 0 };
  return { limiter: new LoginLimiter(() => clock.ms), clock };
}

test("после 5 неудач — блок", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 4; i += 1) limiter.recordFailure(["login:a"]);
  expect(limiter.isBlocked(["login:a"])).toBe(false);
  limiter.recordFailure(["login:a"]);
  expect(limiter.isBlocked(["login:a"])).toBe(true);
});

test("блок по любому из ключей", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 5; i += 1) limiter.recordFailure(["ip:1"]);
  expect(limiter.isBlocked(["login:b", "ip:1"])).toBe(true);
});

test("через 15 минут старые неудачи забываются", () => {
  const { limiter, clock } = makeLimiter();
  for (let i = 0; i < 5; i += 1) limiter.recordFailure(["login:a"]);
  clock.ms = 15 * 60 * 1000 + 1;
  expect(limiter.isBlocked(["login:a"])).toBe(false);
});

test("сброс снимает блок", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 5; i += 1) limiter.recordFailure(["login:a"]);
  limiter.reset(["login:a"]);
  expect(limiter.isBlocked(["login:a"])).toBe(false);
});
