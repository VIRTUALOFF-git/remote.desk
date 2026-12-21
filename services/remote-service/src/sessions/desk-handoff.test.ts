import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDeskOrganization, addDevice, addEngineer, addOrganization } from "../../test/fixtures";
import { deskOutbox, quickCodes, remoteSessions } from "../db/schema";
import { eq } from "drizzle-orm";
import {
  createTicketPayload,
  finishedPayload,
  loadSessionFacts,
  ONE_TIME_DEVICE,
  queueForDesk,
  SESSION_CREATE_TICKET,
  SESSION_FINISHED,
} from "./desk-handoff";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const STARTED = new Date("2026-12-21T09:00:00Z");
const ENDED = new Date("2026-12-21T09:30:00Z");

let t: TestDb;
let deskEngineerId: string;
let ownEngineerId: string;
let deskDevice: string;
let ownDevice: string;

beforeAll(async () => {
  t = await createTestDb();
  deskEngineerId = (await addDeskEngineer(t.db, "emp@example.test", "Сотрудник", "desk-emp-1")).id;
  ownEngineerId = (await addEngineer(t.db, "own", "Свой")).id;
  deskDevice = await addDevice(t.db, "100200300", "БУХ-03", await addDeskOrganization(t.db, "Клиент из деска", COMPANY));
  ownDevice = await addDevice(t.db, "100200301", "ПК-СВОЙ", await addOrganization(t.db, "Свой клиент"));
});
afterAll(() => t.close());

async function endedSession(values: Partial<typeof remoteSessions.$inferInsert>): Promise<string> {
  const [row] = await t.db
    .insert(remoteSessions)
    .values({ engineerId: deskEngineerId, startedAt: STARTED, endedAt: ENDED, billMinutes: 30, ...values })
    .returning({ id: remoteSessions.id });
  return row.id;
}

describe("loadSessionFacts", () => {
  test("сеанс к ПК клиента из деска: сотрудник, ПК, uuid клиента", async () => {
    const id = await endedSession({ deviceId: deskDevice, ticket: "1024", note: "Готово" });
    expect(await loadSessionFacts(t.db, id)).toMatchObject({
      sessionId: id,
      engineerId: deskEngineerId,
      engineerSource: "service-desk",
      deskEngineerId: "desk-emp-1",
      ticket: "1024",
      billMinutes: 30,
      note: "Готово",
      deskState: "none",
      device: "БУХ-03",
      companyId: COMPANY,
    });
  });

  test("ПК своего клиента — companyId null; своя учётка — без id сотрудника деска", async () => {
    const id = await endedSession({ deviceId: ownDevice, engineerId: ownEngineerId });
    expect(await loadSessionFacts(t.db, id)).toMatchObject({ engineerSource: "own", deskEngineerId: null, companyId: null, device: "ПК-СВОЙ" });
  });

  test("разовый ПК — имя из программы клиента (обрезано), без имени — «разовый ПК»", async () => {
    const [code] = await t.db
      .insert(quickCodes)
      .values({ codeHash: "h-1", engineerId: deskEngineerId, expiresAt: ENDED, hostname: `  ${"Ж".repeat(150)}  ` })
      .returning();
    const named = await endedSession({ kind: "one-time", quickCodeId: code.id });
    expect((await loadSessionFacts(t.db, named))?.device).toBe("Ж".repeat(100));
    const anonymous = await endedSession({ kind: "one-time" });
    expect((await loadSessionFacts(t.db, anonymous))?.device).toBe(ONE_TIME_DEVICE);
  });

  test("неизвестный сеанс — undefined", async () => {
    expect(await loadSessionFacts(t.db, "00000000-0000-4000-8000-000000000000")).toBeUndefined();
  });
});

describe("элементы очереди", () => {
  test("session.finished — как в спецификации", async () => {
    const id = await endedSession({ deviceId: deskDevice, ticket: "1024", note: "Готово" });
    const facts = await loadSessionFacts(t.db, id);
    if (facts === undefined) throw new Error("нет сеанса");
    expect(finishedPayload(facts, 1024)).toEqual({
      sessionId: id,
      ticketNumber: 1024,
      deskEngineerId: "desk-emp-1",
      minutes: 30,
      startedAt: STARTED.toISOString(),
      endedAt: ENDED.toISOString(),
      device: "БУХ-03",
      note: "Готово",
    });
  });

  test("session.create_ticket — те же поля без номера, плюс companyId", async () => {
    const id = await endedSession({ deviceId: deskDevice });
    const facts = await loadSessionFacts(t.db, id);
    if (facts === undefined) throw new Error("нет сеанса");
    const payload = createTicketPayload(facts);
    expect(payload).toMatchObject({ sessionId: id, deskEngineerId: "desk-emp-1", minutes: 30, device: "БУХ-03", note: null, companyId: COMPANY });
    expect(payload).not.toHaveProperty("ticketNumber");
  });

  test("незавершённый сеанс или учётка не из деска — ошибка, а не кривой элемент", async () => {
    const open = await endedSession({ endedAt: null, billMinutes: null });
    const own = await endedSession({ engineerId: ownEngineerId });
    for (const id of [open, own]) {
      const facts = await loadSessionFacts(t.db, id);
      if (facts === undefined) throw new Error("нет сеанса");
      expect(() => finishedPayload(facts, 1)).toThrow(/не готов/);
    }
  });

  test("queueForDesk: элемент в desk_outbox с новым attemptId, попытка запомнена в сеансе", async () => {
    const id = await endedSession({ deviceId: deskDevice, ticket: "1024" });
    const facts = await loadSessionFacts(t.db, id);
    if (facts === undefined) throw new Error("нет сеанса");
    const first = await queueForDesk(t.db, id, SESSION_FINISHED, finishedPayload(facts, 1024), ENDED);
    const second = await queueForDesk(t.db, id, SESSION_CREATE_TICKET, createTicketPayload(facts), ENDED);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    const rows = (await t.db.select().from(deskOutbox)).filter((r) => r.payload.sessionId === id);
    // Новая постановка подтверждает прежние неотправленные элементы сеанса: старая попытка не уйдёт в деск.
    expect(rows.map((r) => [r.kind, r.payload.attemptId, r.ackedAt])).toEqual([
      ["session.finished", first, ENDED],
      ["session.create_ticket", second, null],
    ]);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row).toMatchObject({ deskAttemptId: second, deskAttemptKind: "session.create_ticket" });
  });
});
