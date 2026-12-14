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

test("попытка учитывается сразу: шестая подряд без ожидания — отказ", () => {
  const { limiter } = makeLimiter();
  const tickets = Array.from({ length: 6 }, () => limiter.attempt(["login:a"]));
  expect(tickets.slice(0, 5).every((ticket) => ticket !== null)).toBe(true);
  expect(tickets[5]).toBeNull();
});

test("удачную попытку можно простить — она не копится против адреса", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 10; i += 1) {
    const ticket = limiter.attempt(["ip:1"]);
    expect(ticket).not.toBeNull();
    limiter.forgive(["ip:1"], ticket as number);
  }
  expect(limiter.isBlocked(["ip:1"])).toBe(false);
});

test("протухшие ключи удаляются из памяти", () => {
  const { limiter, clock } = makeLimiter();
  for (let i = 0; i < 100; i += 1) limiter.recordFailure([`login:random-${i}`]);
  expect(limiter.size).toBe(100);
  clock.ms = 15 * 60 * 1000 + 1;
  limiter.prune();
  expect(limiter.size).toBe(0);
});

test("ключи чистятся сами, когда их становится много", () => {
  const { limiter, clock } = makeLimiter();
  for (let i = 0; i < 1000; i += 1) limiter.recordFailure([`login:old-${i}`]);
  clock.ms = 15 * 60 * 1000 + 1;
  for (let i = 0; i < 1001; i += 1) limiter.recordFailure([`login:new-${i}`]);
  expect(limiter.size).toBeLessThanOrEqual(1001);
});

test("о блоке сообщается раз в окно на ключ", () => {
  const { limiter, clock } = makeLimiter();
  expect(limiter.firstBlockNotice("login:a")).toBe(true);
  expect(limiter.firstBlockNotice("login:a")).toBe(false);
  expect(limiter.firstBlockNotice("login:b")).toBe(true);
  clock.ms = 15 * 60 * 1000 + 1;
  expect(limiter.firstBlockNotice("login:a")).toBe(true);
});
