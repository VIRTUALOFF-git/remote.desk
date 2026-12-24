import { Logger } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { deskOutbox, directPasses, journal, quickCodes, remoteSessions, sessionInterrupts } from "../db/schema";
import { EnginePassError, type EngineInterrupt } from "../devices/engine-sync/engine-pass-client";
import { InterruptWatcher } from "./interrupt-watcher";
import { INTERRUPTED_NOTE, SessionsService } from "./sessions.service";

const NOW = new Date("2026-12-24T10:00:00Z");
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000);

let t: TestDb;
let engineer: CurrentEngineer;
let device: string;
let events: EngineInterrupt[] | Error;
let watcher: InterruptWatcher;

beforeEach(async () => {
  t = await createTestDb();
  const clock = testClock(NOW);
  engineer = await addEngineer(t.db, "ivan", "Иван");
  device = await addDevice(t.db, "100", "ПК", await addOrganization(t.db, "Клиент"));
  events = [];
  watcher = new InterruptWatcher(t.db, clock, new SessionsService(t.db, clock), {
    interrupts: async () => {
      if (events instanceof Error) throw events;
      return events;
    },
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await t.close();
});

async function open(startedAt: Date, values: Partial<typeof remoteSessions.$inferInsert> = {}): Promise<string> {
  const [row] = await t.db.insert(remoteSessions).values({ deviceId: device, engineerId: engineer.id, startedAt, ...values }).returning();
  return row.id;
}
const session = async (id: string) => (await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id)))[0];
const interrupted = () => t.db.select().from(journal).where(eq(journal.action, "session.interrupted"));

test("открытые сеансы этого ПК закрываются моментом прерывания; чужие, поздние и законченные — нет", async () => {
  const mine = await open(at(12 * 60));
  const second = await open(at(60), { engineerId: (await addEngineer(t.db, "anna", "Анна")).id });
  const later = await open(at(1));
  const ended = await open(at(600), { endedAt: at(300), note: "готово" });
  const other = await open(at(600), { deviceId: await addDevice(t.db, "200", "Другой", null) });
  events = [{ id: "i1", engineId: "100", at: at(4) }];

  expect(await watcher.runOnce()).toBe(2);
  expect(await session(mine)).toMatchObject({ endedAt: at(4), note: INTERRUPTED_NOTE, billMinutes: 15 });
  expect(await session(second)).toMatchObject({ endedAt: at(4), note: INTERRUPTED_NOTE });
  expect((await session(later)).endedAt).toBeNull();
  expect((await session(other)).endedAt).toBeNull();
  expect(await session(ended)).toMatchObject({ endedAt: at(300), note: "готово" });
  const rows = await interrupted();
  expect(rows).toHaveLength(2);
  expect(rows.find((row) => row.targetId === mine)).toMatchObject({
    engineerId: null,
    targetType: "session",
    details: { engineerId: engineer.id, engineId: "100", at: at(4).toISOString(), billMinutes: 15 },
  });
});

test("событие разбирается один раз: сеанс, начатый позже, повтор не закроет", async () => {
  events = [{ id: "i1", engineId: "100", at: at(10) }];
  expect(await watcher.runOnce()).toBe(0);
  const id = await open(at(20));
  expect(await watcher.runOnce()).toBe(0);
  expect((await session(id)).endedAt).toBeNull();
  expect(await t.db.select().from(sessionInterrupts)).toHaveLength(1);
});

test("инженер уже подключился снова в тот же сеанс — не закрываем", async () => {
  const id = await open(at(600));
  await t.db.insert(directPasses).values({ passId: "p", sessionId: id, deviceId: device, engineerId: engineer.id, issuedAt: at(2) });
  events = [{ id: "i1", engineId: "100", at: at(5) }];
  expect(await watcher.runOnce()).toBe(0);
  expect((await session(id)).endedAt).toBeNull();
});

test("сеанс по коду находится по ID разовой программы", async () => {
  const [code] = await t.db
    .insert(quickCodes)
    .values({ codeHash: "h", engineerId: engineer.id, expiresAt: NOW, usedAt: at(600), engineId: "900" })
    .returning();
  const id = await open(at(600), { deviceId: null, kind: "one-time", quickCodeId: code.id });
  events = [{ id: "i1", engineId: "900", at: at(5) }];
  expect(await watcher.runOnce()).toBe(1);
  expect((await session(id)).note).toBe(INTERRUPTED_NOTE);
});

test("сеанс с заявкой уходит в деск с той же заметкой", async () => {
  const desk = await addDeskEngineer(t.db, "desk", "Из деска", "00000000-0000-4000-8000-0000000000aa");
  const id = await open(at(600), { engineerId: desk.id, ticket: "1234" });
  events = [{ id: "i1", engineId: "100", at: at(5) }];
  await watcher.runOnce();
  expect((await session(id)).deskState).toBe("queued");
  const [item] = await t.db.select().from(deskOutbox);
  expect(item.payload).toMatchObject({ sessionId: id, ticketNumber: 1234, note: INTERRUPTED_NOTE });
});

test("старые отметки убираются, сбой не роняет проверку", async () => {
  await t.db.insert(sessionInterrupts).values({ id: "old", engineId: "1", at: at(4 * 24 * 3600) });
  events = [{ id: "i1", engineId: "100", at: at(5) }];
  await watcher.runOnce();
  expect((await t.db.select().from(sessionInterrupts)).map((row) => row.id)).toEqual(["i1"]);

  const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
  events = new EnginePassError("unavailable", "нет связи");
  expect([await watcher.runOnce(), await watcher.runOnce()]).toEqual([null, null]);
  expect(warn).toHaveBeenCalledTimes(1);
});

test("забытый на полдня сеанс с заявкой в деск сам не уходит — «проверьте время»", async () => {
  const desk = await addDeskEngineer(t.db, "desk", "Из деска", "00000000-0000-4000-8000-0000000000aa");
  const id = await open(at(8 * 3600), { engineerId: desk.id, ticket: "1234" });
  events = [{ id: "i1", engineId: "100", at: at(5) }];
  await watcher.runOnce();
  expect(await session(id)).toMatchObject({ deskState: "failed", billCapped: true, note: INTERRUPTED_NOTE });
  expect(await t.db.select().from(deskOutbox)).toHaveLength(0);
});

test("закрывать нечего — прерывание всё равно в журнале", async () => {
  events = [{ id: "i1", engineId: "100", at: at(5) }];
  await watcher.runOnce();
  expect(await interrupted()).toMatchObject([{ targetType: "device", targetId: "100", details: { sessionsClosed: 0 } }]);
});
