import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { engineers, journal } from "../db/schema";
import { AuthService, SESSION_IDLE_MS } from "./auth.service";
import { LoginLimiter } from "./login-limiter";
import { hashPassword } from "./password";

let t: TestDb;
let clock: { current: Date; now(): Date };
let service: AuthService;

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values([
    { login: "ivanov", name: "Иван Иванов", role: "senior", passwordHash: await hashPassword("пароль-ивана-1") },
    { login: "off", name: "Выключенный", active: false, passwordHash: await hashPassword("пароль-выкл-1") },
  ]);
});
afterAll(() => t.close());

beforeEach(() => {
  clock = {
    current: new Date("2026-12-14T10:00:00Z"),
    now() {
      return this.current;
    },
  };
  service = new AuthService(t.db, clock, new LoginLimiter(() => clock.now().getTime()));
});

const actions = async () => (await t.db.select({ action: journal.action }).from(journal)).map((r) => r.action);

async function loginOk() {
  const result = await service.login("ivanov", "пароль-ивана-1", null);
  if (!result.ok) throw new Error("вход не удался");
  return result;
}

test("верный логин и пароль — вход, токен, запись в журнал", async () => {
  const result = await service.login("  IVANOV ", "пароль-ивана-1", "192.0.2.1");
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.engineer).toMatchObject({ login: "ivanov", name: "Иван Иванов", role: "senior" });
  expect(await service.authenticate(result.token)).toMatchObject({ login: "ivanov" });
  expect(await actions()).toContain("auth.login");
});

test("неверный пароль — отказ и запись о неудаче", async () => {
  expect(await service.login("ivanov", "не-тот", "192.0.2.2")).toEqual({ ok: false, reason: "invalid" });
  expect(await actions()).toContain("auth.login_failed");
});

test("неизвестный логин — такой же отказ", async () => {
  expect(await service.login("nobody", "что-то", "192.0.2.3")).toEqual({ ok: false, reason: "invalid" });
});

test("выключенный инженер войти не может", async () => {
  expect(await service.login("off", "пароль-выкл-1", "192.0.2.4")).toEqual({ ok: false, reason: "invalid" });
});

test("после 5 неудач — блок даже с верным паролем", async () => {
  for (let i = 0; i < 5; i += 1) await service.login("ivanov", "не-тот", "192.0.2.5");
  expect(await service.login("ivanov", "пароль-ивана-1", "192.0.2.5")).toEqual({ ok: false, reason: "blocked" });
});

test("вход продлевается при активности и истекает через 12 часов тишины", async () => {
  const { token } = await loginOk();
  clock.current = new Date(clock.current.getTime() + SESSION_IDLE_MS - 1000);
  expect(await service.authenticate(token)).not.toBeNull();
  clock.current = new Date(clock.current.getTime() + SESSION_IDLE_MS - 1000);
  expect(await service.authenticate(token)).not.toBeNull();
  clock.current = new Date(clock.current.getTime() + SESSION_IDLE_MS + 1000);
  expect(await service.authenticate(token)).toBeNull();
});

test("неизвестный токен — нет входа", async () => {
  expect(await service.authenticate("неизвестный")).toBeNull();
});

test("выключение инженера обрывает его вход", async () => {
  const { token } = await loginOk();
  await t.db.update(engineers).set({ active: false }).where(eq(engineers.login, "ivanov"));
  expect(await service.authenticate(token)).toBeNull();
  await t.db.update(engineers).set({ active: true }).where(eq(engineers.login, "ivanov"));
});

test("выход удаляет вход и пишется в журнал", async () => {
  const { token, engineer } = await loginOk();
  await service.logout(token, engineer.id, null);
  expect(await service.authenticate(token)).toBeNull();
  expect(await actions()).toContain("auth.logout");
});
