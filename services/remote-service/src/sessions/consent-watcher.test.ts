import { Logger } from "@nestjs/common";
import { desc, eq, isNull } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { directPasses, journal, remoteSessions } from "../db/schema";
import {
  type EnginePassState,
  EnginePassError,
  type EnginePassStateReader,
} from "../devices/engine-sync/engine-pass-client";
import {
  CONSENT_CANCELLED_NOTE,
  CONSENT_DENIED_NOTE,
  CONSENT_POLL_INTERVAL_MS,
  CONSENT_TIMEOUT_NOTE,
  CONSENT_UNSUPPORTED_NOTE,
  CONSENT_WATCH_WINDOW_MS,
  ConsentWatcher,
} from "./consent-watcher";

const NOW = new Date("2026-12-16T10:00:00Z");
const DECIDED = new Date("2026-12-16T09:59:50Z");
const clock = testClock(NOW);

/** Подделка сервера соединения: состояние по номеру пропуска или сбой. */
class FakeReader implements EnginePassStateReader {
  states = new Map<string, EnginePassState | null | Error>();
  asked: string[] = [];

  async passState(passId: string): Promise<EnginePassState | null> {
    this.asked.push(passId);
    const state = this.states.get(passId);
    if (state instanceof Error) throw state;
    return state ?? null;
  }
}

let t: TestDb;
let reader: FakeReader;
let engineer: CurrentEngineer;
let device: string;
let passNo = 0;

async function issued(options: { consentRequired?: boolean; ago?: number; endedAt?: Date; sessionId?: string } = {}) {
  passNo += 1;
  const passId = `pass-${passNo}`;
  const sessionId =
    options.sessionId ??
    (
      await t.db
        .insert(remoteSessions)
        .values({ deviceId: device, engineerId: engineer.id, startedAt: NOW, endedAt: options.endedAt ?? null })
        .returning()
    )[0].id;
  await t.db.insert(directPasses).values({
    passId,
    sessionId,
    deviceId: device,
    engineerId: engineer.id,
    consentRequired: options.consentRequired ?? true,
    issuedAt: new Date(NOW.getTime() - (options.ago ?? 5_000)),
  });
  return { passId, sessionId };
}

async function passRow(passId: string) {
  const [row] = await t.db.select().from(directPasses).where(eq(directPasses.passId, passId));
  return row;
}

async function sessionRow(id: string) {
  const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
  return row;
}

async function journalFor(sessionId: string) {
  return t.db.select().from(journal).where(eq(journal.targetId, sessionId)).orderBy(desc(journal.id));
}

beforeAll(async () => {
  t = await createTestDb();
  engineer = await addEngineer(t.db, "worker", "Иван");
  const org = await addOrganization(t.db, "Ромашка");
  device = await addDevice(t.db, "100100100", "БУХ-01", org);
});
afterAll(() => t.close());

beforeEach(async () => {
  // Хвосты прошлых тестов больше не ждут итога — каждый тест видит только свои пропуска.
  await t.db.update(directPasses).set({ consentResult: "unknown" }).where(isNull(directPasses.consentResult));
  reader = new FakeReader();
  clock.set(NOW);
  vi.restoreAllMocks();
});

const watcher = (withReader: EnginePassStateReader | null = reader) => new ConsentWatcher(t.db, clock, withReader);

test("раз в 15 секунд, окно — 10 минут", () => {
  expect(CONSENT_POLL_INTERVAL_MS).toBe(15_000);
  expect(CONSENT_WATCH_WINDOW_MS).toBe(10 * 60_000);
});

test("без сервера соединения проверка выключена", async () => {
  await expect(watcher(null).runOnce()).resolves.toBeNull();
});

test("разрешил — запись session.consent_allowed, сеанс не трогаем, второй раз не спрашиваем", async () => {
  const { passId, sessionId } = await issued();
  reader.states.set(passId, { state: "consent_allowed", decidedAt: DECIDED });
  await expect(watcher().runOnce()).resolves.toMatchObject({ decided: 1 });

  expect(await passRow(passId)).toMatchObject({ consentResult: "allowed", decidedAt: DECIDED });
  const [entry] = await journalFor(sessionId);
  expect(entry).toMatchObject({
    action: "session.consent_allowed",
    engineerId: null,
    targetType: "session",
    details: { passId, deviceId: device, engineerId: engineer.id, sessionClosed: false },
  });
  expect((await sessionRow(sessionId)).endedAt).toBeNull();

  reader.asked = [];
  await watcher().runOnce();
  expect(reader.asked).not.toContain(passId);
});

test("пропуск уже погашен (used) — тоже «разрешил»", async () => {
  const { passId } = await issued();
  reader.states.set(passId, { state: "used", decidedAt: null });
  await watcher().runOnce();
  expect(await passRow(passId)).toMatchObject({ consentResult: "allowed", decidedAt: NOW });
});

test("заметки по видам отказа — понятным языком", () => {
  expect(CONSENT_DENIED_NOTE).toBe("Пользователь ПК отклонил подключение");
  expect(CONSENT_TIMEOUT_NOTE).toBe("Пользователь ПК не ответил");
  expect(CONSENT_UNSUPPORTED_NOTE).toBe("Программа на ПК не умеет спрашивать разрешение");
  expect(CONSENT_CANCELLED_NOTE).toBe("Подключение отменено до ответа пользователя ПК");
});

test.each([
  ["consent_denied", "denied", "session.consent_denied", CONSENT_DENIED_NOTE],
  ["consent_timeout", "timeout", "session.consent_timeout", CONSENT_TIMEOUT_NOTE],
  ["consent_unsupported", "unsupported", "session.consent_unsupported", CONSENT_UNSUPPORTED_NOTE],
  ["consent_cancelled", "cancelled", "session.consent_cancelled", CONSENT_CANCELLED_NOTE],
] as const)("%s — журнал и сеанс закрыт с 0 минут и заметкой", async (state, result, action, note) => {
  const { passId, sessionId } = await issued();
  reader.states.set(passId, { state, decidedAt: DECIDED });
  await watcher().runOnce();

  expect(await passRow(passId)).toMatchObject({ consentResult: result });
  expect(await sessionRow(sessionId)).toMatchObject({ endedAt: NOW, billMinutes: 0, note });
  const [entry] = await journalFor(sessionId);
  expect(entry).toMatchObject({ action, details: { passId, sessionClosed: true, decidedAt: DECIDED.toISOString() } });
});

test("отказ, а сеанс уже закрыт инженером — итог в журнале, сеанс не переписываем", async () => {
  const endedAt = new Date(NOW.getTime() - 1000);
  const { passId, sessionId } = await issued({ endedAt });
  reader.states.set(passId, { state: "consent_denied", decidedAt: null });
  await watcher().runOnce();
  expect(await sessionRow(sessionId)).toMatchObject({ endedAt, billMinutes: null, note: null });
  expect((await journalFor(sessionId))[0]).toMatchObject({ action: "session.consent_denied", details: { sessionClosed: false } });
});

test("consent_pending и issued — ждём дальше, без итога и без записи", async () => {
  const pending = await issued();
  const notUsed = await issued();
  reader.states.set(pending.passId, { state: "consent_pending", decidedAt: null });
  reader.states.set(notUsed.passId, { state: "issued", decidedAt: null });
  await watcher().runOnce();
  for (const pass of [pending, notUsed]) {
    expect((await passRow(pass.passId)).consentResult).toBeNull();
    expect(await journalFor(pass.sessionId)).toEqual([]);
    expect((await sessionRow(pass.sessionId)).endedAt).toBeNull();
  }
});

test("неиспользованный пропуск (expired) — итог unused, без записи в журнал, сеанс открыт", async () => {
  const { passId, sessionId } = await issued();
  reader.states.set(passId, { state: "expired", decidedAt: null });
  await expect(watcher().runOnce()).resolves.toMatchObject({ decided: 1 });
  expect(await passRow(passId)).toMatchObject({ consentResult: "unused", decidedAt: NOW });
  expect(await journalFor(sessionId)).toEqual([]);
  expect((await sessionRow(sessionId)).endedAt).toBeNull();
});

test("отказ по пропуску 1, разрешение по пропуску 2 в том же сеансе — сеанс открыт", async () => {
  const first = await issued({ ago: 60_000 });
  const second = await issued({ ago: 5_000, sessionId: first.sessionId });
  reader.states.set(first.passId, { state: "consent_denied", decidedAt: DECIDED });
  reader.states.set(second.passId, { state: "consent_allowed", decidedAt: DECIDED });
  await watcher().runOnce();

  expect((await sessionRow(first.sessionId)).endedAt).toBeNull();
  const entries = await journalFor(first.sessionId);
  expect(entries.map((e) => e.action).sort()).toEqual(["session.consent_allowed", "session.consent_denied"]);
  expect(entries.find((e) => e.action === "session.consent_denied")).toMatchObject({
    details: { passId: first.passId, sessionClosed: false },
  });
});

test("отказ по старому пропуску, новый ещё ждёт ответа — сеанс открыт", async () => {
  const first = await issued({ ago: 60_000 });
  const second = await issued({ ago: 5_000, sessionId: first.sessionId });
  reader.states.set(first.passId, { state: "consent_timeout", decidedAt: DECIDED });
  reader.states.set(second.passId, { state: "consent_pending", decidedAt: null });
  await watcher().runOnce();
  expect((await sessionRow(first.sessionId)).endedAt).toBeNull();
  expect((await journalFor(first.sessionId))[0]).toMatchObject({
    action: "session.consent_timeout",
    details: { sessionClosed: false },
  });
});

test("сеанс с allowed, потом отказ по новому пропуску — сеанс открыт", async () => {
  const first = await issued({ ago: 60_000 });
  reader.states.set(first.passId, { state: "consent_allowed", decidedAt: DECIDED });
  await watcher().runOnce();

  const second = await issued({ ago: 5_000, sessionId: first.sessionId });
  reader.states.set(second.passId, { state: "consent_denied", decidedAt: DECIDED });
  await watcher().runOnce();

  expect((await passRow(second.passId)).consentResult).toBe("denied");
  expect((await sessionRow(first.sessionId)).endedAt).toBeNull();
  expect((await journalFor(first.sessionId))[0]).toMatchObject({
    action: "session.consent_denied",
    details: { passId: second.passId, sessionClosed: false },
  });
});

test("404 — больше не спрашиваем, запись в лог; сеанс и журнал не трогаем", async () => {
  const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  const { passId, sessionId } = await issued();
  await watcher().runOnce();
  expect(await passRow(passId)).toMatchObject({ consentResult: "unknown" });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining(passId));
  expect(await journalFor(sessionId)).toEqual([]);
  expect((await sessionRow(sessionId)).endedAt).toBeNull();
  reader.asked = [];
  await watcher().runOnce();
  expect(reader.asked).not.toContain(passId);
});

test("не спрашиваем: пропуска без согласия и старше 10 минут", async () => {
  const plain = await issued({ consentRequired: false });
  const old = await issued({ ago: CONSENT_WATCH_WINDOW_MS + 1 });
  await watcher().runOnce();
  expect(reader.asked).not.toContain(plain.passId);
  expect(reader.asked).not.toContain(old.passId);
});

test("сбой по одному пропуску — в лог, остальные проверяются; сеть недоступна — проход прерывается", async () => {
  const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  const broken = await issued();
  const fine = await issued();
  reader.states.set(broken.passId, new EnginePassError("bad-response", "непонятный ответ"));
  reader.states.set(fine.passId, { state: "consent_allowed", decidedAt: null });
  await expect(watcher().runOnce()).resolves.toMatchObject({ decided: 1 });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining("непонятный ответ"));
  expect((await passRow(fine.passId)).consentResult).toBe("allowed");

  // Сервер соединения недоступен — дальше не стучимся, ждём следующего прохода.
  reader.states.set(broken.passId, new EnginePassError("unavailable", "недоступен"));
  // Выдан позже — в очереди после сломанного.
  const another = await issued({ ago: 1_000 });
  reader.asked = [];
  await expect(watcher().runOnce()).resolves.toMatchObject({ decided: 0 });
  expect(reader.asked).toHaveLength(1);
  expect((await passRow(another.passId)).consentResult).toBeNull();
});

test("непредвиденная ошибка — в лог, без падения", async () => {
  const error = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  const failing: EnginePassStateReader = { passState: () => Promise.reject(new Error("сломалось")) };
  await issued();
  await expect(watcher(failing).runOnce()).resolves.toBeNull();
  expect(error).toHaveBeenCalledWith(expect.stringContaining("сломалось"));
});

test("таймер: включается при старте, выключается при остановке; без сервера — не включается", () => {
  vi.useFakeTimers();
  try {
    const active = watcher();
    const run = vi.spyOn(active, "runOnce").mockResolvedValue(null);
    active.onApplicationBootstrap();
    vi.advanceTimersByTime(CONSENT_POLL_INTERVAL_MS * 2);
    expect(run).toHaveBeenCalledTimes(2);
    active.onModuleDestroy();
    vi.advanceTimersByTime(CONSENT_POLL_INTERVAL_MS * 2);
    expect(run).toHaveBeenCalledTimes(2);

    const log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
    const off = watcher(null);
    const offRun = vi.spyOn(off, "runOnce");
    off.onApplicationBootstrap();
    vi.advanceTimersByTime(CONSENT_POLL_INTERVAL_MS * 2);
    expect(offRun).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalled();
    off.onModuleDestroy();
  } finally {
    vi.useRealTimers();
  }
});
