import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import type { CurrentEngineer } from "../auth/auth.service";
import { verifyPassword } from "../auth/password";
import { authSessions, engineers, journal } from "../db/schema";
import { createEngineerSchema, EngineersService, updateEngineerSchema } from "./engineers.service";

const MISSING = "00000000-0000-0000-0000-000000000000";
let t: TestDb;
let service: EngineersService;
let admin: CurrentEngineer;

beforeAll(async () => {
  t = await createTestDb();
  service = new EngineersService(t.db);
  const created = await service.create(
    createEngineerSchema.parse({ login: "Admin", name: "Главный", role: "admin", password: "пароль-админа-1" }),
    null,
    null,
  );
  admin = { id: created.id, login: created.login, name: created.name, role: "admin", source: "own" };
});
afterAll(() => t.close());

const idOf = async (login: string) => (await t.db.select().from(engineers).where(eq(engineers.login, login)))[0].id;

test("создание: логин в нижнем регистре, пароль только хешем, запись в журнал", async () => {
  const created = await service.create(
    createEngineerSchema.parse({ login: "Sidorov", name: "Сидоров", role: "engineer", password: "пароль-сидорова" }),
    admin,
    "192.0.2.1",
  );
  expect(created).toMatchObject({ login: "sidorov", role: "engineer", active: true });
  expect(created).not.toHaveProperty("passwordHash");
  expect(typeof created.createdAt).toBe("string");
  const [row] = await t.db.select().from(engineers).where(eq(engineers.id, created.id));
  expect(await verifyPassword(row.passwordHash ?? "", "пароль-сидорова")).toBe(true);
  const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, created.id));
  expect(entry).toMatchObject({ action: "engineer.created", engineerId: admin.id, ip: "192.0.2.1" });
  expect(entry.details).toMatchObject({ login: "sidorov", by: "console" });
});

test("создание из командной строки помечается в журнале", async () => {
  const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, admin.id));
  expect(entry).toMatchObject({ action: "engineer.created", engineerId: null });
  expect(entry.details).toMatchObject({ by: "cli", role: "admin" });
});

test("занятый логин — 409", async () => {
  const input = createEngineerSchema.parse({ login: "SIDOROV", name: "Ещё", role: "engineer", password: "пароль-другой-1" });
  await expect(service.create(input, admin, null)).rejects.toMatchObject({ status: 409 });
});

test("короткий пароль, плохой логин и пустое изменение не проходят схему", () => {
  expect(createEngineerSchema.safeParse({ login: "ab", name: "X", role: "engineer", password: "пароль-норм-1" }).success).toBe(false);
  expect(createEngineerSchema.safeParse({ login: "good", name: "X", role: "engineer", password: "short" }).success).toBe(false);
  expect(createEngineerSchema.safeParse({ login: "good", name: "X", role: "boss", password: "пароль-норм-1" }).success).toBe(false);
  expect(updateEngineerSchema.safeParse({}).success).toBe(false);
  expect(updateEngineerSchema.safeParse({ active: true }).success).toBe(true);
});

test("список по имени", async () => {
  expect((await service.list()).map((e) => e.login)).toEqual(["admin", "sidorov"]);
});

test("смена имени и роли пишется в журнал", async () => {
  const id = await idOf("sidorov");
  const updated = await service.update(id, { name: "Сидоров С.", role: "senior" }, admin, null);
  expect(updated).toMatchObject({ name: "Сидоров С.", role: "senior", active: true });
  const entries = await t.db.select().from(journal).where(eq(journal.action, "engineer.updated"));
  expect(entries.at(-1)).toMatchObject({ engineerId: admin.id, targetId: id });
  expect(entries.at(-1)?.details).toEqual({ changes: { name: "Сидоров С.", role: "senior" } });
});

test("выключение обрывает входы, включение возвращает", async () => {
  const id = await idOf("sidorov");
  await t.db.insert(authSessions).values({ tokenHash: "h1", engineerId: id, expiresAt: new Date(Date.now() + 60_000) });
  expect((await service.update(id, { active: false }, admin, null)).active).toBe(false);
  expect(await t.db.select().from(authSessions).where(eq(authSessions.engineerId, id))).toHaveLength(0);
  expect((await service.update(id, { active: true }, admin, null)).active).toBe(true);
});

test("нельзя выключить себя или снять с себя админа", async () => {
  await expect(service.update(admin.id, { active: false }, admin, null)).rejects.toMatchObject({ status: 400 });
  await expect(service.update(admin.id, { role: "senior" }, admin, null)).rejects.toMatchObject({ status: 400 });
});

test("неизвестный инженер — 404", async () => {
  await expect(service.update(MISSING, { name: "X" }, admin, null)).rejects.toMatchObject({ status: 404 });
  await expect(service.resetPassword(MISSING, "пароль-новый-1", admin, null)).rejects.toMatchObject({ status: 404 });
});

test("смена пароля: новый подходит, входы оборваны, запись в журнал", async () => {
  const id = await idOf("sidorov");
  await t.db.insert(authSessions).values({ tokenHash: "h2", engineerId: id, expiresAt: new Date(Date.now() + 60_000) });
  await service.resetPassword(id, "совсем-новый-пароль", admin, "192.0.2.2");
  const [row] = await t.db.select().from(engineers).where(eq(engineers.id, id));
  expect(await verifyPassword(row.passwordHash ?? "", "совсем-новый-пароль")).toBe(true);
  expect(await t.db.select().from(authSessions).where(eq(authSessions.engineerId, id))).toHaveLength(0);
  const [entry] = await t.db.select().from(journal).where(eq(journal.action, "engineer.password_reset"));
  expect(entry).toMatchObject({ engineerId: admin.id, targetId: id, ip: "192.0.2.2" });
});

describe("последний активный администратор", () => {
  let second: CurrentEngineer;

  beforeAll(async () => {
    const created = await service.create(
      createEngineerSchema.parse({ login: "second", name: "Второй админ", role: "admin", password: "пароль-второго-1" }),
      admin,
      null,
    );
    second = { id: created.id, login: created.login, name: created.name, role: "admin", source: "own" };
  });

  test("пока админов двое, одного можно понизить", async () => {
    expect((await service.update(second.id, { role: "senior" }, admin, null)).role).toBe("senior");
  });

  test("единственного админа нельзя выключить или понизить даже чужими руками — 409", async () => {
    // Запрос «второго», пока он ещё считался админом (гонка двух вкладок).
    await expect(service.update(admin.id, { active: false }, second, null)).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining("последнего"),
    });
    await expect(service.update(admin.id, { role: "engineer" }, second, null)).rejects.toMatchObject({ status: 409 });
    const [row] = await t.db.select().from(engineers).where(eq(engineers.id, admin.id));
    expect(row).toMatchObject({ role: "admin", active: true });
  });

  test("выключенный админ не считается: его можно понизить, а последнего активного — нет", async () => {
    await service.update(second.id, { role: "admin" }, admin, null);
    await service.update(second.id, { active: false }, admin, null);
    // Понижение выключенного админа доступ не отнимает.
    expect((await service.update(second.id, { role: "senior" }, admin, null)).role).toBe("senior");
    await expect(service.update(admin.id, { role: "senior" }, second, null)).rejects.toMatchObject({ status: 409 });
  });

  test("смена имени единственному админу не мешает", async () => {
    expect((await service.update(admin.id, { name: "Главный админ" }, second, null)).name).toBe("Главный админ");
  });

  test("два админа одновременно понижают друг друга — остаётся хотя бы один", async () => {
    await service.update(second.id, { role: "admin", active: true }, admin, null);
    const results = await Promise.allSettled([
      service.update(second.id, { role: "engineer" }, admin, null),
      service.update(admin.id, { role: "engineer" }, second, null),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const admins = await t.db.select().from(engineers).where(eq(engineers.role, "admin"));
    expect(admins.filter((row) => row.active)).toHaveLength(1);
  });
});
