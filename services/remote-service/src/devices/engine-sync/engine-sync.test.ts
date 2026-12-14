import { Logger } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { devices, journal, organizations } from "../../db/schema";
import type { EngineDevice } from "./engine-client";
import { EngineSyncService, SYNC_INTERVAL_MS, syncDevices } from "./engine-sync";

const NOW = new Date("2026-12-14T10:00:00Z");
const EARLIER = new Date("2026-12-13T08:00:00Z");

const pc = (engineId: string, extra: Partial<EngineDevice> = {}): EngineDevice => ({
  engineId,
  online: false,
  version: "1.4.0",
  platform: "windows",
  updatedAt: EARLIER,
  ...extra,
});

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

const byEngine = async (engineId: string) => (await t.db.select().from(devices).where(eq(devices.engineId, engineId)))[0];

describe("syncDevices", () => {
  test("новые ID ложатся в «Неразобранные» от агента, в журнал — device.imported", async () => {
    const result = await syncDevices(t.db, [pc("500001"), pc("500002", { online: true })], NOW);
    expect(result).toEqual({ imported: 2, updated: 0 });

    const offline = await byEngine("500001");
    expect(offline).toMatchObject({
      name: "500001",
      organizationId: null,
      source: "agent",
      os: "windows",
      agentVersion: "1.4.0",
      lastSeenAt: EARLIER,
    });
    expect((await byEngine("500002")).lastSeenAt).toEqual(NOW);

    const entries = await t.db.select().from(journal).where(eq(journal.action, "device.imported"));
    expect(entries.map((e) => e.targetId).sort()).toEqual([offline.id, (await byEngine("500002")).id].sort());
    expect(entries[0]).toMatchObject({ engineerId: null, targetType: "device" });
  });

  test("у известных обновляет «был в сети», версию и систему, остальное не трогает", async () => {
    const [org] = await t.db.insert(organizations).values({ name: "Клиент" }).returning();
    await t.db
      .insert(devices)
      .values({ engineId: "600001", name: "Бухгалтер", organizationId: org.id, source: "manual", os: "старая", lastSeenAt: EARLIER });

    const result = await syncDevices(t.db, [pc("600001", { online: true, version: "2.0.0", platform: "macos" })], NOW);
    expect(result).toEqual({ imported: 0, updated: 1 });
    expect(await byEngine("600001")).toMatchObject({
      name: "Бухгалтер",
      organizationId: org.id,
      source: "manual",
      os: "macos",
      agentVersion: "2.0.0",
      lastSeenAt: NOW,
    });
  });

  test("не в сети: время не откатывается назад, пустые версия и система не затирают известные", async () => {
    await t.db.insert(devices).values({ engineId: "700001", name: "x", os: "windows", agentVersion: "1.0", lastSeenAt: NOW });
    const result = await syncDevices(t.db, [pc("700001", { version: null, platform: null, updatedAt: EARLIER })], NOW);
    expect(result).toEqual({ imported: 0, updated: 0 });
    expect(await byEngine("700001")).toMatchObject({ os: "windows", agentVersion: "1.0", lastSeenAt: NOW });
  });

  test("новый без времени — «был в сети» пусто", async () => {
    await syncDevices(t.db, [pc("800001", { updatedAt: null })], NOW);
    expect((await byEngine("800001")).lastSeenAt).toBeNull();
  });

  test("повтор того же списка ничего не меняет", async () => {
    const list = [pc("900001")];
    await syncDevices(t.db, list, NOW);
    expect(await syncDevices(t.db, list, NOW)).toEqual({ imported: 0, updated: 0 });
  });

  test("пустой список — ничего не делает", async () => {
    expect(await syncDevices(t.db, [], NOW)).toEqual({ imported: 0, updated: 0 });
  });
});

describe("EngineSyncService", () => {
  const clock = { now: () => NOW };
  let log: ReturnType<typeof vi.spyOn>;
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  test("без настроек — выключена, одно сообщение в лог, таймера нет", () => {
    vi.useFakeTimers();
    const service = new EngineSyncService(t.db, clock, null);
    service.onApplicationBootstrap();
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("выключена");
    expect(vi.getTimerCount()).toBe(0);
    service.onModuleDestroy();
  });

  test("сбой чтения — запись в лог, без падения", async () => {
    const source = { listDevices: vi.fn().mockRejectedValue(new Error("сеть недоступна")) };
    const service = new EngineSyncService(t.db, clock, source);
    await expect(service.runOnce()).resolves.toBeNull();
    expect(String(warn.mock.calls[0][0])).toContain("сеть недоступна");
  });

  test("удачный проход — записывает и сообщает только о новых", async () => {
    const source = { listDevices: vi.fn().mockResolvedValue([pc("990001")]) };
    const service = new EngineSyncService(t.db, clock, source);
    expect(await service.runOnce()).toEqual({ imported: 1, updated: 0 });
    expect(String(log.mock.calls.at(-1)?.[0])).toContain("1");
    log.mockClear();
    await service.runOnce();
    expect(log).not.toHaveBeenCalled();
  });

  test("запускается сразу и раз в минуту, останавливается при закрытии", async () => {
    vi.useFakeTimers();
    const source = { listDevices: vi.fn().mockResolvedValue([]) };
    const service = new EngineSyncService(t.db, clock, source);
    service.onApplicationBootstrap();
    expect(source.listDevices).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS);
    expect(source.listDevices).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(SYNC_INTERVAL_MS * 3);
    expect(source.listDevices).toHaveBeenCalledTimes(2);
  });

  test("пока идёт проход, второй не начинается", async () => {
    let release: (value: EngineDevice[]) => void = () => undefined;
    const source = {
      listDevices: vi.fn().mockImplementation(() => new Promise<EngineDevice[]>((resolve) => (release = resolve))),
    };
    const service = new EngineSyncService(t.db, clock, source);
    const first = service.runOnce();
    expect(await service.runOnce()).toBeNull();
    release([]);
    expect(await first).toEqual({ imported: 0, updated: 0 });
    expect(source.listDevices).toHaveBeenCalledTimes(1);
  });
});
