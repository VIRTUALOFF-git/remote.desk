import { Logger } from "@nestjs/common";
import { createTestDb, type TestDb } from "../../test/db";
import { testClock } from "../../test/fixtures";
import { devices } from "../db/schema";
import { SERVER_STATUS_CACHE_MS, ServerStatusService } from "./server-status.service";

const NOW = new Date("2026-12-24T10:00:00Z");
const URL = "https://engine.example.test:9100";
const clock = testClock(NOW);
const answer = (status: number) => vi.fn(async () => new Response("{}", { status }));

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(devices).values([
    { engineId: "1", name: "В сети", lastSeenAt: NOW },
    { engineId: "2", name: "Не в сети", lastSeenAt: new Date(NOW.getTime() - 3 * 60_000) },
    { engineId: "3", name: "Ни разу" },
    { engineId: "4", name: "Удалён", lastSeenAt: NOW, deletedAt: NOW },
  ]);
});
afterAll(() => t.close());
beforeEach(() => {
  clock.set(NOW);
  vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

test("сервер ответил — работает; ПК в сети и всего, без удалённых", async () => {
  const status = await new ServerStatusService(t.db, clock, URL, answer(404)).status();
  expect(status).toEqual({ engine: "ok", devicesOnline: 1, devicesTotal: 3, checkedAt: NOW.toISOString() });
});

test.each([
  ["ответ 500", answer(500)],
  ["сбой сети", vi.fn(async () => Promise.reject(new Error(`connect ECONNREFUSED ${URL}`)))],
])("%s — не работает, адрес и ошибка наружу не уходят", async (_name, fetchFn) => {
  const status = await new ServerStatusService(t.db, clock, URL, fetchFn).status();
  expect(status.engine).toBe("down");
  expect(JSON.stringify(status)).not.toMatch(/engine\.example|ECONNREFUSED/);
});

test("не настроен — запрос не уходит", async () => {
  const fetchFn = answer(200);
  const status = await new ServerStatusService(t.db, clock, null, fetchFn).status();
  expect(status.engine).toBe("not-configured");
  expect(fetchFn).not.toHaveBeenCalled();
});

test("ответ живёт 15 секунд; одновременные запросы — одна проверка", async () => {
  const fetchFn = answer(200);
  const service = new ServerStatusService(t.db, clock, URL, fetchFn);
  await Promise.all([service.status(), service.status()]);
  clock.advance(SERVER_STATUS_CACHE_MS - 1);
  await service.status();
  expect(fetchFn).toHaveBeenCalledTimes(1);
  clock.advance(1);
  expect((await service.status()).checkedAt).toBe(clock.now().toISOString());
  expect(fetchFn).toHaveBeenCalledTimes(2);
});

test("сбой базы не запоминается", async () => {
  let broken = true;
  const db = new Proxy(t.db, {
    get(target, key, receiver) {
      if (key === "select" && broken) throw new Error("база недоступна");
      return Reflect.get(target, key, receiver);
    },
  });
  const service = new ServerStatusService(db, clock, URL, answer(200));
  await expect(service.status()).rejects.toThrow("база недоступна");
  broken = false;
  await expect(service.status()).resolves.toMatchObject({ engine: "ok" });
});

test("у проверки короткий таймаут, перенаправлениям не следует", async () => {
  const fetchFn = answer(200);
  await new ServerStatusService(t.db, clock, URL, fetchFn).status();
  expect(fetchFn).toHaveBeenCalledWith(`${URL}/`, expect.objectContaining({ method: "GET", redirect: "manual", signal: expect.any(AbortSignal) }));
});
