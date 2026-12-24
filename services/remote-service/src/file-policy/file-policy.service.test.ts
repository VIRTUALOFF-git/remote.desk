import { Logger } from "@nestjs/common";
import { eq, isNull } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import { accessRules, devices, quickCodes, remoteSessions } from "../db/schema";
import { EnginePassError, type EngineFilePolicy } from "../devices/engine-sync/engine-pass-client";
import { FilePolicyService } from "./file-policy.service";

/** Подделка сервера соединения: помнит списки, может отвечать не сразу или сбоем. */
class FakeEngine implements EngineFilePolicy {
  lists: string[][] = [];
  programs: Record<string, boolean> = {};
  failure: Error | null = null;
  gate: Promise<void> = Promise.resolve();

  async setFilesDenied(ids: readonly string[]) {
    this.lists.push([...ids]);
    await this.gate;
    if (this.failure !== null) throw this.failure;
    return new Map(ids.map((id) => [id, this.programs[id] ?? false]));
  }
}

const NOW = new Date("2026-12-24T10:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3600_000);

let t: TestDb;
let engine: FakeEngine;
let service: FilePolicyService;

beforeEach(async () => {
  t = await createTestDb();
  engine = new FakeEngine();
  service = new FilePolicyService(t.db, testClock(NOW), engine);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await t.close();
});

const denyByDefault = () => t.db.update(accessRules).set({ filesAllowed: false }).where(isNull(accessRules.organizationId));
const supportOf = async (engineId: string) =>
  (await t.db.select().from(devices).where(eq(devices.engineId, engineId)))[0].fileBanSupported;

async function oneTimeSession(engineId: string, usedAt: Date, endedAt: Date | null) {
  const engineer = await addEngineer(t.db, `e${engineId}`, "Инженер");
  const [code] = await t.db
    .insert(quickCodes)
    .values({ codeHash: engineId, engineerId: engineer.id, expiresAt: usedAt, usedAt, engineId })
    .returning();
  await t.db.insert(remoteSessions).values({ engineerId: engineer.id, kind: "one-time", quickCodeId: code.id, endedAt });
}

test("запрещаем только ПК клиентов с запретом; программы, которые не умеют, помечаются", async () => {
  const strict = await addOrganization(t.db, "Строгие", { filesAllowed: false });
  await addDevice(t.db, "100", "ПК", strict);
  await addDevice(t.db, "200", "ПК", strict);
  await addDevice(t.db, "300", "ПК", await addOrganization(t.db, "Обычные"));
  engine.programs = { "100": true };

  expect(await service.sync()).toBe(true);
  expect(engine.lists).toEqual([["100", "200"]]);
  expect([await supportOf("100"), await supportOf("200"), await supportOf("300")]).toEqual([true, false, null]);
});

test("удалённый ПК остаётся под запретом клиента: по ID и паролю к нему ещё можно войти", async () => {
  const id = await addDevice(t.db, "100", "ПК", await addOrganization(t.db, "Строгие", { filesAllowed: false }));
  await t.db.update(devices).set({ deletedAt: new Date() }).where(eq(devices.id, id));
  await service.sync();
  expect(engine.lists).toEqual([["100"]]);
});

test("общий запрет: свои правила клиента сильнее; «Неразобранные» и ПК по коду — под запретом", async () => {
  await denyByDefault();
  await addDevice(t.db, "100", "ПК", null);
  await addDevice(t.db, "200", "ПК", await addOrganization(t.db, "Можно", { filesAllowed: true }));
  await oneTimeSession("900", hoursAgo(30), null);
  // «Завершить» не снимает запрет: соединение могло остаться.
  await oneTimeSession("901", hoursAgo(2), hoursAgo(1));
  await oneTimeSession("902", hoursAgo(30), hoursAgo(29));
  // Известный ПК, где запустили разовую программу с тем же ID, живёт по правилам своего клиента.
  await oneTimeSession("200", hoursAgo(1), null);
  await service.sync();
  expect(engine.lists).toEqual([["100", "900", "901"]]);
});

test("вызовы во время прохода получают один общий следующий — он видит свежие правила", async () => {
  await addDevice(t.db, "100", "ПК", null);
  let open = () => {};
  engine.gate = new Promise((resolve) => (open = resolve));
  const first = service.sync();
  await vi.waitFor(() => expect(engine.lists).toHaveLength(1));
  await denyByDefault();
  const later = [service.sync(), service.sync()];
  open();
  expect(await Promise.all([first, ...later])).toEqual([true, true, true]);
  expect(engine.lists).toEqual([[], ["100"]]);
});

test("сбой: предупреждение один раз на череду, следующий проход работает", async () => {
  const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  engine.failure = new EnginePassError("unavailable", "нет связи");
  expect([await service.sync(), await service.sync()]).toEqual([false, false]);
  expect(warn).toHaveBeenCalledTimes(1);
  engine.failure = null;
  expect(await service.sync()).toBe(true);
});

test("сервер соединения не настроен — ничего не делаем", async () => {
  expect(await new FilePolicyService(t.db, testClock(NOW), null).sync()).toBe(false);
});

test("ID, который сервер соединения не примет, не срывает список; снятый запрет забывает прежний ответ", async () => {
  const strict = await addOrganization(t.db, "Строгие", { filesAllowed: false });
  await addDevice(t.db, "100", "ПК", strict);
  await addDevice(t.db, "кривой id", "ПК", strict);
  await service.sync();
  expect(engine.lists).toEqual([["100"]]);
  expect(await supportOf("100")).toBe(false);
  await t.db.update(accessRules).set({ filesAllowed: true }).where(eq(accessRules.organizationId, strict));
  await service.sync();
  expect(await supportOf("100")).toBeNull();
});
