import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { asc, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { accessRules, deskOutbox, journal, remoteSessions } from "../db/schema";
import { DEFAULT_RULES } from "../rules/rules";
import { SESSION_AUTO_CLOSE_MS, SessionsService } from "./sessions.service";

const START = new Date("2026-12-14T09:00:00Z");
const HOUR = 60 * 60 * 1000;
const clock = testClock(START);

let t: TestDb;
let service: SessionsService;
let worker: CurrentEngineer;
let colleague: CurrentEngineer;
let senior: CurrentEngineer;
let admin: CurrentEngineer;
let deskWorker: CurrentEngineer;
let workstation: string;
let server: string;
let serverStrict: string;
let unassigned: string;

beforeAll(async () => {
  t = await createTestDb();
  service = new SessionsService(t.db, clock);
  worker = await addEngineer(t.db, "worker", "Иван Рабочий");
  colleague = await addEngineer(t.db, "colleague", "Коллега");
  senior = await addEngineer(t.db, "senior", "Старший", "senior");
  admin = await addEngineer(t.db, "admin", "Админ", "admin");
  deskWorker = await addDeskEngineer(t.db, "emp@example.test", "Сотрудник деска", "desk-emp-1");
  const open = await addOrganization(t.db, "ООО Ромашка", { serversUnattended: true });
  const strict = await addOrganization(t.db, "ООО Строгая");
  workstation = await addDevice(t.db, "111", "БУХ-01", open);
  server = await addDevice(t.db, "222", "SRV-01", open, "server");
  serverStrict = await addDevice(t.db, "333", "SRV-02", strict, "server");
  unassigned = await addDevice(t.db, "444", "Новый ПК", null);
});
afterAll(() => t.close());

async function lastJournal() {
  const [row] = await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1);
  return row;
}

/** Элементы очереди для деска по сеансу. */
async function outboxFor(sessionId: string) {
  const rows = await t.db.select().from(deskOutbox).orderBy(asc(deskOutbox.id));
  return rows.filter((row) => row.payload.sessionId === sessionId).map(({ kind, payload }) => ({ kind, payload }));
}

describe("начало сеанса", () => {
  test("с согласия клиента: сеанс с именами и запись в журнал", async () => {
    clock.set(START);
    const session = await service.start(worker, { deviceId: workstation, ticket: "SD-1" }, "192.0.2.1");
    expect(session).toMatchObject({
      deviceId: workstation,
      deviceName: "БУХ-01",
      organizationName: "ООО Ромашка",
      engineerId: worker.id,
      engineerName: "Иван Рабочий",
      kind: "agent",
      ticket: "SD-1",
      startedAt: START.toISOString(),
      endedAt: null,
      billMinutes: null,
      note: null,
      deskState: "none",
      deskError: null,
      billCapped: false,
    });
    expect(await lastJournal()).toMatchObject({
      action: "session.started",
      engineerId: worker.id,
      targetType: "session",
      targetId: session.id,
      ip: "192.0.2.1",
      details: { deviceId: workstation, unattended: false },
    });
  });

  test("к неразобранному устройству — без организации", async () => {
    const session = await service.start(worker, { deviceId: unassigned }, null);
    expect(session).toMatchObject({ organizationName: null, ticket: null });
  });

  test("неизвестное устройство — 404", async () => {
    await expect(
      service.start(worker, { deviceId: "00000000-0000-4000-8000-000000000000" }, null),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  test("без присмотра без права — 403 и отказ в журнале", async () => {
    await expect(service.start(worker, { deviceId: server, unattended: true }, "192.0.2.2")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(await lastJournal()).toMatchObject({
      action: "session.denied",
      engineerId: worker.id,
      targetType: "device",
      targetId: server,
      details: { reason: "no-permission" },
    });
  });

  test("без присмотра к рабочей станции — 403", async () => {
    await expect(service.start(senior, { deviceId: workstation, unattended: true }, null)).rejects.toThrow(
      /только к серверам/,
    );
    expect((await lastJournal()).details).toEqual({ reason: "not-server" });
  });

  test("без присмотра к серверу организации без такого правила — 403", async () => {
    await expect(service.start(senior, { deviceId: serverStrict, unattended: true }, null)).rejects.toThrow(
      /не разрешено/,
    );
    expect((await lastJournal()).details).toEqual({ reason: "organization-policy" });
  });

  test("без присмотра к неразобранному серверу — 403", async () => {
    const lonely = await addDevice(t.db, "555", "SRV-?", null, "server");
    await expect(service.start(admin, { deviceId: lonely, unattended: true }, null)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  test("старший без присмотра к серверу разрешённой организации — можно", async () => {
    const session = await service.start(senior, { deviceId: server, unattended: true }, null);
    expect(session.deviceName).toBe("SRV-01");
    expect((await lastJournal()).details).toEqual({ deviceId: server, unattended: true });
  });
});

describe("номер заявки для сервера", () => {
  test("правило включено: без присмотра без номера — 409 ticket-required и отказ в журнале, с номером — сеанс", async () => {
    const org = await addOrganization(t.db, "ООО По заявкам", { serversUnattended: true, serverTicketRequired: true });
    const guarded = await addDevice(t.db, "556", "SRV-T", org, "server");
    for (const ticket of [undefined, null, "SD-7", "0"]) {
      const error = await service.start(senior, { deviceId: guarded, unattended: true, ticket }, null).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({ code: "ticket-required" });
      expect(await lastJournal()).toMatchObject({ action: "session.denied", targetId: guarded, details: { reason: "ticket-required" } });
    }
    await expect(service.start(senior, { deviceId: guarded, unattended: true, ticket: "1024" }, null)).resolves.toMatchObject({ ticket: "1024" });
    // Обычный сеанс (вход по ID и паролю) правило не трогает.
    await expect(service.start(worker, { deviceId: guarded }, null)).resolves.toMatchObject({ ticket: null });
  });
});

describe("пометка «вне рабочих часов»", () => {
  afterEach(() => clock.set(START));

  test.each([
    ["понедельник 08:00", "2026-12-21T08:00:00+03:00", false],
    ["понедельник 20:00", "2026-12-21T20:00:00+03:00", true],
    ["суббота днём", "2026-12-26T12:00:00+03:00", true],
  ])("%s", async (_name, iso, outsideHours) => {
    clock.set(new Date(iso));
    await expect(service.start(worker, { deviceId: workstation }, null)).resolves.toMatchObject({ outsideHours });
  });

  test("считается по своим правилам клиента и при их смене у старых сеансов не меняется", async () => {
    clock.set(new Date("2026-12-26T12:00:00+03:00"));
    const org = await addOrganization(t.db, "ООО Круглосуточно", { workHours: null });
    const pc = await addDevice(t.db, "557", "ПК-24", org);
    const first = await service.start(worker, { deviceId: pc }, null);
    expect(first.outsideHours).toBe(false);
    await t.db.update(accessRules).set({ workHours: DEFAULT_RULES.workHours }).where(eq(accessRules.organizationId, org));
    const second = await service.start(worker, { deviceId: pc }, null);
    expect(second.outsideHours).toBe(true);
    const list = await service.list({ deviceId: pc, limit: 10 });
    expect(list.find((s) => s.id === first.id)?.outsideHours).toBe(false);
    expect((await service.end(worker, first.id, {}, null)).outsideHours).toBe(false);
  });
});

describe("конец сеанса", () => {
  test("минуты считает сервер; своя учётка — итог не отправляется; второй раз — 409", async () => {
    clock.set(START);
    const session = await service.start(worker, { deviceId: workstation, ticket: "1024" }, null);
    clock.advance(HOUR);
    const ended = await service.end(worker, session.id, { note: "Принтер" }, "192.0.2.3");
    expect(ended).toMatchObject({
      endedAt: new Date(START.getTime() + HOUR).toISOString(),
      billMinutes: 60,
      billCapped: false,
      note: "Принтер",
      deskState: "own_account",
    });
    expect(await lastJournal()).toMatchObject({
      action: "session.ended",
      engineerId: worker.id,
      targetId: session.id,
      details: { billMinutes: 60, billCapped: false, deskState: "own_account" },
    });
    expect(await outboxFor(session.id)).toEqual([]);
    await expect(service.end(worker, session.id, {}, null)).rejects.toBeInstanceOf(ConflictException);
  });

  test("чужой сеанс инженер не заканчивает — 403", async () => {
    const session = await service.start(worker, { deviceId: workstation }, null);
    await expect(service.end(colleague, session.id, {}, null)).rejects.toBeInstanceOf(ForbiddenException);
  });

  test("админ может закончить чужой сеанс", async () => {
    const session = await service.start(worker, { deviceId: workstation }, null);
    const ended = await service.end(admin, session.id, {}, null);
    expect(ended.endedAt).not.toBeNull();
    expect(ended.billMinutes).toBe(5);
  });

  test("неизвестный сеанс — 404", async () => {
    await expect(
      service.end(worker, "00000000-0000-4000-8000-000000000000", {}, null),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  test("учётка из деска и номер заявки — session.finished с attemptId в очереди, queued", async () => {
    clock.set(START);
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "№1024" }, null);
    clock.advance(31 * 60 * 1000);
    const ended = await service.end(deskWorker, session.id, { note: "Готово" }, null);
    expect(ended).toMatchObject({ billMinutes: 35, deskState: "queued", billCapped: false });
    expect(await outboxFor(session.id)).toEqual([
      {
        kind: "session.finished",
        payload: {
          sessionId: session.id,
          attemptId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          ticketNumber: 1024,
          deskEngineerId: "desk-emp-1",
          minutes: 35,
          startedAt: START.toISOString(),
          endedAt: new Date(START.getTime() + 31 * 60 * 1000).toISOString(),
          device: "БУХ-01",
          note: "Готово",
        },
      },
    ]);
  });

  test("учётка из деска без заявки или с «SD-7» — ждёт привязки, очереди нет", async () => {
    for (const ticket of [undefined, "SD-7"]) {
      const session = await service.start(deskWorker, { deviceId: workstation, ticket }, null);
      const ended = await service.end(deskWorker, session.id, {}, null);
      expect(ended.deskState).toBe("none");
      expect(await outboxFor(session.id)).toEqual([]);
    }
  });

  test("дольше 4 часов — 240 минут и «проверьте время»", async () => {
    clock.set(START);
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "77" }, null);
    clock.advance(5 * HOUR);
    const ended = await service.end(deskWorker, session.id, {}, null);
    expect(ended).toMatchObject({ billMinutes: 240, billCapped: true, deskState: "queued" });
    expect((await outboxFor(session.id))[0].payload).toMatchObject({ minutes: 240, ticketNumber: 77 });
  });

  test("админ заканчивает чужой сеанс — итог от имени того, кто вёл сеанс", async () => {
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "88" }, null);
    const ended = await service.end(admin, session.id, {}, null);
    expect(ended.deskState).toBe("queued");
    expect((await outboxFor(session.id))[0].payload).toMatchObject({ deskEngineerId: "desk-emp-1" });
  });
});

describe("список сеансов", () => {
  let fresh: TestDb;
  let list: SessionsService;
  let a: CurrentEngineer;
  let b: CurrentEngineer;
  let d1: string;
  let d2: string;

  beforeAll(async () => {
    fresh = await createTestDb();
    const c = testClock(START);
    list = new SessionsService(fresh.db, c);
    a = await addEngineer(fresh.db, "a", "Анна");
    b = await addEngineer(fresh.db, "b", "Борис");
    const org = await addOrganization(fresh.db, "Орг");
    d1 = await addDevice(fresh.db, "1", "ПК-1", org);
    d2 = await addDevice(fresh.db, "2", "ПК-2", org);
    for (const [who, device] of [
      [a, d1],
      [b, d1],
      [a, d2],
    ] as const) {
      await list.start(who, { deviceId: device }, null);
      c.advance(HOUR);
    }
  });
  afterAll(() => fresh.close());

  test("новые сверху", async () => {
    const rows = await list.list({ limit: 50 });
    expect(rows.map((r) => [r.engineerName, r.deviceName])).toEqual([
      ["Анна", "ПК-2"],
      ["Борис", "ПК-1"],
      ["Анна", "ПК-1"],
    ]);
  });

  test("фильтры по устройству, инженеру и времени, limit", async () => {
    expect(await list.list({ limit: 50, deviceId: d1 })).toHaveLength(2);
    expect(await list.list({ limit: 50, engineerId: b.id })).toHaveLength(1);
    expect(await list.list({ limit: 50, deviceId: d1, engineerId: a.id })).toHaveLength(1);
    const from = new Date(START.getTime() + HOUR);
    const to = new Date(START.getTime() + 2 * HOUR);
    expect((await list.list({ limit: 50, from, to })).map((r) => r.engineerName)).toEqual(["Анна", "Борис"]);
    expect(await list.list({ limit: 1 })).toHaveLength(1);
  });
});

describe("автозакрытие", () => {
  test("закрывает незакрытые старше 12 часов, остальные не трогает", async () => {
    clock.set(START);
    const old = await service.start(worker, { deviceId: workstation }, null);
    clock.advance(2 * HOUR);
    const young = await service.start(worker, { deviceId: workstation }, null);
    clock.set(new Date(START.getTime() + SESSION_AUTO_CLOSE_MS + HOUR));

    const closed = await service.autoCloseStale();
    expect(closed).toBeGreaterThanOrEqual(1);

    const [oldRow] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, old.id));
    const [youngRow] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, young.id));
    expect(oldRow.endedAt).toEqual(clock.now());
    expect(youngRow.endedAt).toBeNull();

    const entries = await t.db.select().from(journal).where(eq(journal.targetId, old.id));
    expect(entries.find((e) => e.action === "session.auto_closed")).toMatchObject({
      engineerId: null,
      targetType: "session",
      details: { engineerId: worker.id },
    });
    expect(await service.autoCloseStale()).toBe(0);
  });

  test("автозакрытие: 240 минут, «проверьте время», в деск само не уходит — failed с причиной", async () => {
    clock.set(START);
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "555" }, null);
    clock.advance(SESSION_AUTO_CLOSE_MS + HOUR);
    expect(await service.autoCloseStale()).toBeGreaterThanOrEqual(1);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, session.id));
    expect(row).toMatchObject({
      billMinutes: 240,
      billCapped: true,
      deskState: "failed",
      deskError: "Сеанс закрыт автоматически — проверьте время",
      deskAttemptId: null,
    });
    expect(await outboxFor(session.id)).toEqual([]);
  });
});
