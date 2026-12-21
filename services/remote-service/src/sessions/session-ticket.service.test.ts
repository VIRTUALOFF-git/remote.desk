import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { asc, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDeskOrganization, addDevice, addEngineer, testClock } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { deskOutbox, type DeskState, journal, remoteSessions } from "../db/schema";
import { SessionTicketService } from "./session-ticket.service";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const STARTED = new Date("2026-12-21T09:00:00Z");
const ENDED = new Date("2026-12-21T09:20:00Z");

let t: TestDb;
let service: SessionTicketService;
let emp: CurrentEngineer;
let colleague: CurrentEngineer;
let admin: CurrentEngineer;
let own: CurrentEngineer;
let device: string;

beforeAll(async () => {
  t = await createTestDb();
  service = new SessionTicketService(t.db, testClock(new Date("2026-12-21T10:00:00Z")));
  emp = await addDeskEngineer(t.db, "emp@example.test", "Сотрудник", "desk-emp-1");
  colleague = await addDeskEngineer(t.db, "col@example.test", "Коллега", "desk-emp-2");
  admin = await addDeskEngineer(t.db, "adm@example.test", "Админ", "desk-adm", "admin");
  own = await addEngineer(t.db, "own", "Своя учётка");
  device = await addDevice(t.db, "100200300", "БУХ-03", await addDeskOrganization(t.db, "Клиент", COMPANY));
});
afterAll(() => t.close());

async function session(
  values: { engineerId?: string; deskState?: DeskState; endedAt?: Date | null; deskError?: string; billMinutes?: number } = {},
): Promise<string> {
  const [row] = await t.db
    .insert(remoteSessions)
    .values({
      engineerId: emp.id,
      deviceId: device,
      startedAt: STARTED,
      endedAt: ENDED,
      billMinutes: 20,
      // Сеанс в очереди всегда с текущей попыткой (ограничение базы).
      ...(values.deskState === "queued" ? { deskAttemptId: "00000000-0000-4000-8000-0000000000ff" } : {}),
      ...values,
    })
    .returning({ id: remoteSessions.id });
  return row.id;
}
const outboxFor = async (id: string) =>
  (await t.db.select().from(deskOutbox).orderBy(asc(deskOutbox.id))).filter((r) => r.payload.sessionId === id).map((r) => ({ kind: r.kind, payload: r.payload }));
const lastJournal = async () => (await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1))[0];

describe("привязка к существующей заявке", () => {
  test("номер — в сеанс и в очередь session.finished, состояние queued, запись в журнале", async () => {
    const id = await session();
    const view = await service.bind(emp, id, { ticket: 1024 }, "192.0.2.5");
    expect(view).toMatchObject({ id, ticket: "1024", deskState: "queued", deskError: null });
    expect(await outboxFor(id)).toEqual([
      {
        kind: "session.finished",
        payload: expect.objectContaining({ sessionId: id, ticketNumber: 1024, deskEngineerId: "desk-emp-1", minutes: 20, device: "БУХ-03" }),
      },
    ]);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskAttemptId).toBe((await outboxFor(id))[0].payload.attemptId);
    expect(await lastJournal()).toMatchObject({
      action: "session.ticket_bound",
      engineerId: emp.id,
      targetType: "session",
      targetId: id,
      details: { ticket: 1024 },
      ip: "192.0.2.5",
    });
  });

  test("после отказа деска (failed) можно привязать заново — причина стирается, попытка новая", async () => {
    const id = await session({ deskState: "failed", deskError: "Заявка не найдена" });
    await t.db.update(remoteSessions).set({ deskAttemptId: "00000000-0000-4000-8000-0000000000aa" }).where(eq(remoteSessions.id, id));
    expect(await service.bind(emp, id, { ticket: 77 }, null)).toMatchObject({ deskState: "queued", deskError: null, ticket: "77" });
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskAttemptId).not.toBe("00000000-0000-4000-8000-0000000000aa");
  });

  test("автозакрытый сеанс (failed «проверьте время») привязывается вручную", async () => {
    const id = await session({ deskState: "failed", deskError: "Сеанс закрыт автоматически — проверьте время", billMinutes: 240 });
    expect(await service.bind(emp, id, { ticket: 9 }, null)).toMatchObject({ deskState: "queued", deskError: null });
  });

  test("администратор привязывает чужой сеанс — итог от имени того, кто вёл", async () => {
    const id = await session();
    await service.bind(admin, id, { ticket: 5 }, null);
    expect((await outboxFor(id))[0].payload).toMatchObject({ deskEngineerId: "desk-emp-1" });
  });
});

describe("создание заявки", () => {
  test("в очередь session.create_ticket с клиентом; номер не меняется до ответа деска", async () => {
    const id = await session();
    const view = await service.bind(emp, id, { create: true }, null);
    expect(view).toMatchObject({ ticket: null, deskState: "queued" });
    const [item] = await outboxFor(id);
    expect(item.kind).toBe("session.create_ticket");
    expect(item.payload).toMatchObject({ sessionId: id, companyId: COMPANY, deskEngineerId: "desk-emp-1" });
    expect(item.payload).not.toHaveProperty("ticketNumber");
    expect((await lastJournal()).details).toEqual({ create: true });
  });
});

describe("отказы", () => {
  test("неизвестный сеанс — 404", async () => {
    await expect(service.bind(emp, "00000000-0000-4000-8000-000000000000", { ticket: 1 }, null)).rejects.toBeInstanceOf(NotFoundException);
  });

  test("чужой сеанс инженер не привязывает — 403", async () => {
    await expect(service.bind(colleague, await session(), { ticket: 1 }, null)).rejects.toBeInstanceOf(ForbiddenException);
  });

  test("сеанс не начался (отказ клиента, 0 минут) — 409, очередь не трогается", async () => {
    const id = await session({ billMinutes: 0 });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toThrow(/не начался/);
    expect(await outboxFor(id)).toEqual([]);
  });

  test("сеанс ещё идёт — 409", async () => {
    const id = await session({ endedAt: null });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toThrow(/ещё идёт/);
  });

  test.each<DeskState>(["queued", "sent", "own_account"])("состояние %s — 409, очередь не трогается", async (deskState) => {
    const id = await session({ deskState });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toBeInstanceOf(ConflictException);
    expect(await outboxFor(id)).toEqual([]);
  });

  test("сеанс до связки с деском (legacy) — 409, время списывать вручную", async () => {
    const id = await session({ deskState: "legacy" });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toThrow("Сеанс до связки с Service Desk — время списывайте в деске вручную");
    expect(await outboxFor(id)).toEqual([]);
  });

  test("закрытый сеанс без минут (billMinutes null) — тот же 409, а не сбой", async () => {
    const [row] = await t.db
      .insert(remoteSessions)
      .values({ engineerId: emp.id, deviceId: device, startedAt: STARTED, endedAt: ENDED })
      .returning({ id: remoteSessions.id });
    await expect(service.bind(emp, row.id, { create: true }, null)).rejects.toThrow("Сеанс до связки с Service Desk — время списывайте в деске вручную");
  });

  test("своя учётка Remote с итогом own_account — тот же понятный текст «не из Service Desk»", async () => {
    const id = await session({ engineerId: own.id, deskState: "own_account" });
    await expect(service.bind(own, id, { ticket: 1 }, null)).rejects.toThrow(/Учётка инженера не из Service Desk/);
  });

  test("учётка инженера сеанса не из деска — 409 с понятным текстом", async () => {
    const id = await session({ engineerId: own.id });
    await expect(service.bind(own, id, { ticket: 1 }, null)).rejects.toThrow(/не из Service Desk/);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskState).toBe("none");
  });
});
