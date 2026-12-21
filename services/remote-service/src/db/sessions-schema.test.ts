import { createTestDb, type TestDb } from "../../test/db";
import { devices, directPasses, engineers, quickCodes, remoteSessions } from "./schema";

let t: TestDb;
let engineerId: string;
let deviceId: string;

beforeAll(async () => {
  t = await createTestDb();
  [{ id: engineerId }] = await t.db
    .insert(engineers)
    .values({ login: "ivanov", name: "Иванов", passwordHash: "x" })
    .returning({ id: engineers.id });
  [{ id: deviceId }] = await t.db
    .insert(devices)
    .values({ engineId: "100200300", name: "БУХ-01" })
    .returning({ id: devices.id });
});
afterAll(() => t.close());

const inFuture = () => new Date(Date.now() + 60_000);

test("ID компьютера уникален", async () => {
  await expect(t.db.insert(devices).values({ engineId: "100200300", name: "Дубль" })).rejects.toThrow();
});

test("сеанс по умолчанию — через агента, без конца и без итога для деска", async () => {
  const [row] = await t.db.insert(remoteSessions).values({ deviceId, engineerId }).returning();
  expect(row).toMatchObject({ kind: "agent", endedAt: null, billMinutes: null, quickCodeId: null, deskState: "none", deskError: null, billCapped: false, deskAttemptId: null });
});

test("состояние итога — только из списка", async () => {
  await expect(t.db.insert(remoteSessions).values({ deviceId, engineerId, deskState: "lost" as never })).rejects.toThrow();
});

test("минуты не меньше 0", async () => {
  await expect(t.db.insert(remoteSessions).values({ deviceId, engineerId, billMinutes: -1 })).rejects.toThrow();
});

test("двух живых кодов с одинаковым хешем быть не может", async () => {
  await t.db.insert(quickCodes).values({ codeHash: "h1", engineerId, expiresAt: inFuture() });
  await expect(t.db.insert(quickCodes).values({ codeHash: "h1", engineerId, expiresAt: inFuture() })).rejects.toThrow();
});

test("использованный код не мешает новому с тем же хешем", async () => {
  await t.db.insert(quickCodes).values({ codeHash: "h2", engineerId, expiresAt: inFuture(), usedAt: new Date() });
  await expect(
    t.db.insert(quickCodes).values({ codeHash: "h2", engineerId, expiresAt: inFuture() }),
  ).resolves.toBeDefined();
});

test("пропуск прямого подключения: по умолчанию без согласия и без итога; итог — только из списка", async () => {
  const [session] = await t.db.insert(remoteSessions).values({ deviceId, engineerId }).returning();
  const [row] = await t.db
    .insert(directPasses)
    .values({ passId: "p-1", sessionId: session.id, deviceId, engineerId })
    .returning();
  expect(row).toMatchObject({ consentRequired: false, consentResult: null, decidedAt: null });
  expect(row.issuedAt).toBeInstanceOf(Date);
  await expect(
    t.db.insert(directPasses).values({ passId: "p-2", sessionId: session.id, deviceId, engineerId, consentResult: "expired" as never }),
  ).rejects.toThrow();
});

test("по одному коду — не больше одного сеанса", async () => {
  const [code] = await t.db
    .insert(quickCodes)
    .values({ codeHash: "h3", engineerId, expiresAt: inFuture(), usedAt: new Date() })
    .returning();
  await t.db.insert(remoteSessions).values({ engineerId, kind: "one-time", quickCodeId: code.id });
  await expect(
    t.db.insert(remoteSessions).values({ engineerId, kind: "one-time", quickCodeId: code.id }),
  ).rejects.toThrow();
});

test("причина отказа деска — не длиннее 300 знаков", async () => {
  await expect(
    t.db.insert(remoteSessions).values({ deviceId, engineerId, deskState: "failed", deskError: "я".repeat(301) }),
  ).rejects.toThrow();
  await t.db.insert(remoteSessions).values({ deviceId, engineerId, deskState: "failed", deskError: "я".repeat(300) });
});

test("сеанс в очереди для деска — только с текущей попыткой", async () => {
  await expect(t.db.insert(remoteSessions).values({ deviceId, engineerId, deskState: "queued" })).rejects.toThrow();
  await t.db
    .insert(remoteSessions)
    .values({ deviceId, engineerId, deskState: "queued", deskAttemptId: "00000000-0000-4000-8000-0000000000a1" });
});
