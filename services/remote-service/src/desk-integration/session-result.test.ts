import { ConflictException, NotFoundException } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, testClock } from "../../test/fixtures";
import { type DeskState, integrationState, journal, remoteSessions } from "../db/schema";
import { DeskSyncService } from "./desk-sync.service";

const NOW = new Date("2026-12-21T10:00:00Z");
let t: TestDb;
let sync: DeskSyncService;
let engineerId: string;

beforeAll(async () => {
  t = await createTestDb();
  sync = new DeskSyncService(t.db, testClock(NOW));
  engineerId = (await addDeskEngineer(t.db, "emp@example.test", "Сотрудник", "desk-emp-1")).id;
});
afterAll(() => t.close());

const ATTEMPT = "00000000-0000-4000-8000-0000000000a1";
const OLD_ATTEMPT = "00000000-0000-4000-8000-0000000000a0";

/** Сеанс с текущей попыткой ATTEMPT; вид попытки по умолчанию — по наличию номера заявки. */
async function session(
  deskState: DeskState,
  ticket: string | null = null,
  kind: "session.finished" | "session.create_ticket" = ticket === null ? "session.create_ticket" : "session.finished",
): Promise<string> {
  const [row] = await t.db
    .insert(remoteSessions)
    .values({ engineerId, startedAt: NOW, endedAt: NOW, billMinutes: 5, deskState, ticket, deskAttemptId: ATTEMPT, deskAttemptKind: kind })
    .returning({ id: remoteSessions.id });
  return row.id;
}
const row = async (id: string) => (await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id)))[0];
const lastJournal = async () => (await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1))[0];

test("успех: sent, номер заявки записан (в том числе новой), журнал, отметка связи", async () => {
  const id = await session("queued");
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 2048 })).toEqual({ deskState: "sent" });
  expect(await row(id)).toMatchObject({ deskState: "sent", ticket: "2048", deskError: null });
  expect(await lastJournal()).toMatchObject({
    action: "session.desk_result",
    engineerId: null,
    targetType: "session",
    targetId: id,
    details: { attemptId: ATTEMPT, ok: true, ticketNumber: 2048 },
  });
  const [state] = await t.db.select().from(integrationState);
  expect(state.lastExchangeAt).toEqual(NOW);
});

test("отказ: failed и причина", async () => {
  const id = await session("queued", "1024");
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: false, error: "Заявка №1024 закрыта" })).toEqual({ deskState: "failed" });
  expect(await row(id)).toMatchObject({ deskState: "failed", deskError: "Заявка №1024 закрыта", ticket: "1024" });
  expect((await lastJournal()).details).toEqual({ attemptId: ATTEMPT, ok: false, error: "Заявка №1024 закрыта" });
});

test("повтор того же итога той же попытки — 200 без изменений и без новой записи в журнале", async () => {
  const id = await session("queued");
  await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 });
  const before = (await lastJournal()).id;
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 })).toEqual({ deskState: "sent" });
  expect((await lastJournal()).id).toBe(before);
});

test("противоположный итог той же попытки — 409", async () => {
  const sent = await session("sent");
  await expect(sync.sessionResult(sent, { attemptId: ATTEMPT, ok: false, error: "x" })).rejects.toBeInstanceOf(ConflictException);
  const failed = await session("failed");
  await expect(sync.sessionResult(failed, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 })).rejects.toBeInstanceOf(ConflictException);
});

test("итог устаревшей попытки (сеанс уже перепривязан) — 200, состояние не меняется", async () => {
  const id = await session("queued");
  const before = (await lastJournal())?.id;
  expect(await sync.sessionResult(id, { attemptId: OLD_ATTEMPT, ok: false, error: "старый отказ" })).toEqual({ deskState: "queued" });
  expect(await row(id)).toMatchObject({ deskState: "queued", deskError: null });
  expect((await lastJournal())?.id).toBe(before);
});

test.each<DeskState>(["none", "own_account"])("сеанс в состоянии %s итога не ждёт — 409", async (deskState) => {
  const id = await session(deskState);
  await expect(sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 })).rejects.toBeInstanceOf(ConflictException);
});

test("неизвестный сеанс — 404", async () => {
  await expect(
    sync.sessionResult("00000000-0000-4000-8000-000000000000", { attemptId: ATTEMPT, ok: true, ticketNumber: 1 }),
  ).rejects.toBeInstanceOf(NotFoundException);
});

test("попытка с номером заявки: деск ответил другим номером — 409, сеанс в failed с причиной, запись в журнале", async () => {
  const id = await session("queued", "1024");
  await expect(sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 2048 })).rejects.toBeInstanceOf(ConflictException);
  expect(await row(id)).toMatchObject({
    deskState: "failed",
    ticket: "1024",
    deskError: "Service Desk ответил номером другой заявки — привяжите заново",
  });
  expect(await lastJournal()).toMatchObject({
    action: "session.desk_result",
    targetId: id,
    details: { attemptId: ATTEMPT, ok: true, ticketNumber: 2048, rejected: "ticket_mismatch", expectedTicket: 1024 },
  });
});

test("попытка с номером «№1024» — тот же номер в ответе принимается", async () => {
  const id = await session("queued", "№1024");
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1024 })).toEqual({ deskState: "sent" });
});

test("попытка «создать заявку» — номер новой заявки записывается", async () => {
  const id = await session("queued", null, "session.create_ticket");
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 4096 })).toEqual({ deskState: "sent" });
  expect(await row(id)).toMatchObject({ deskState: "sent", ticket: "4096" });
});
