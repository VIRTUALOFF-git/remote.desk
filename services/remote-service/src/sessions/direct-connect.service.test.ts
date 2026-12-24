import { ConflictException, ForbiddenException, HttpException, Logger, NotFoundException } from "@nestjs/common";
import { desc, eq, isNull } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { LoginLimiter } from "../auth/login-limiter";
import { accessRules, deskOutbox, devices, directPasses, journal, organizations, remoteSessions } from "../db/schema";
import {
  type EnginePass,
  type EnginePassFailure,
  EnginePassError,
  type EnginePassIssuer,
  type IssuePassOptions,
} from "../devices/engine-sync/engine-pass-client";
import {
  DIRECT_PAIR_LIMIT,
  DIRECT_PAIR_WINDOW_MS,
  DIRECT_PASS_LIMIT,
  DIRECT_PASS_WINDOW_MS,
  DirectConnectService,
  type DirectPassLimiters,
} from "./direct-connect.service";
import { DEFAULT_RULES } from "../rules/rules";
import { SessionsService } from "./sessions.service";

const NOW = new Date("2026-12-15T10:00:00Z");
const clock = testClock(NOW);
const CODE = "Xy7Kp2Qz";

/** Подделка сервера соединения: выдаёт пропуск или падает с заданной причиной. */
class FakeIssuer implements EnginePassIssuer {
  calls: string[] = [];
  options: Array<IssuePassOptions | undefined> = [];
  failure: EnginePassFailure | null = null;
  /** Старый сервер соединения: о согласии не знает и consent_required не присылает. */
  ignoresConsent = false;

  async issuePass(engineId: string, options?: IssuePassOptions): Promise<EnginePass> {
    this.calls.push(engineId);
    this.options.push(options);
    if (this.failure !== null) throw new EnginePassError(this.failure, `сбой ${this.failure}`);
    return {
      code: CODE,
      expiresAt: new Date(NOW.getTime() + 120_000),
      passId: `pass-${this.calls.length}`,
      consentRequired: !this.ignoresConsent && options?.askConsent === true,
    };
  }
}

let t: TestDb;
let issuer: FakeIssuer;
let sessions: SessionsService;
let worker: CurrentEngineer;
let senior: CurrentEngineer;
let pc: string;
let server: string;
let serverStrict: string;
let unassigned: string;
let manual: string;
let offline: string;
let archivedPc: string;

function limiters(pairLimit = DIRECT_PAIR_LIMIT): DirectPassLimiters {
  const now = () => clock.now().getTime();
  return {
    perEngineer: new LoginLimiter(now, DIRECT_PASS_LIMIT, DIRECT_PASS_WINDOW_MS),
    perDevice: new LoginLimiter(now, pairLimit, DIRECT_PAIR_WINDOW_MS),
  };
}

/** Лимит на пару «инженер + устройство» без влияния — для проверок лимита на инженера. */
const NO_PAIR_LIMIT = 1000;

function service(withIssuer: EnginePassIssuer | null = issuer, withLimiters = limiters()) {
  return new DirectConnectService(t.db, clock, sessions, withIssuer, withLimiters);
}

async function seen(deviceId: string, at: Date | null = NOW): Promise<void> {
  await t.db.update(devices).set({ lastSeenAt: at }).where(eq(devices.id, deviceId));
}

async function lastJournal() {
  const [row] = await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1);
  return row;
}

async function sessionCount(): Promise<number> {
  return (await t.db.select().from(remoteSessions)).length;
}

async function rejected(promise: Promise<unknown>): Promise<HttpException> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(HttpException);
  return error as HttpException;
}

beforeAll(async () => {
  t = await createTestDb();
  sessions = new SessionsService(t.db, clock);
  worker = await addEngineer(t.db, "worker", "Иван Рабочий");
  senior = await addEngineer(t.db, "senior", "Старший", "senior");
  const open = await addOrganization(t.db, "ООО Ромашка", { serversUnattended: true });
  const strict = await addOrganization(t.db, "ООО Строгая");
  const archived = await addOrganization(t.db, "ООО Закрытая");
  await t.db.update(organizations).set({ archived: true }).where(eq(organizations.id, archived));

  pc = await addDevice(t.db, "100100100", "БУХ-01", open);
  server = await addDevice(t.db, "200200200", "SRV-01", open, "server");
  serverStrict = await addDevice(t.db, "300300300", "SRV-02", strict, "server");
  unassigned = await addDevice(t.db, "400400400", "Новый ПК", null);
  manual = await addDevice(t.db, "500500500", "Ручной", open);
  await t.db.update(devices).set({ source: "manual" }).where(eq(devices.id, manual));
  offline = await addDevice(t.db, "600600600", "Спящий", open);
  archivedPc = await addDevice(t.db, "700700700", "Старый", archived);
  for (const id of [pc, server, serverStrict, unassigned, manual, archivedPc]) await seen(id);
  await seen(offline, new Date(NOW.getTime() - 2 * 60_000 - 1));
});
afterAll(() => t.close());

beforeEach(() => {
  issuer = new FakeIssuer();
  clock.set(NOW);
});

describe("согласие пользователя ПК", () => {
  async function consentPc(engineId: string, orgAsk: boolean, override: "inherit" | "ask" | "skip") {
    const org = await addOrganization(t.db, `ООО Согласие ${engineId}`, { askConsent: orgAsk });
    const device = await addDevice(t.db, engineId, `ПК-${engineId}`, org);
    await t.db.update(devices).set({ consentOverride: override }).where(eq(devices.id, device));
    await seen(device);
    return device;
  }

  test.each([
    [false, "inherit", false],
    [true, "inherit", true],
    [false, "ask", true],
    [true, "skip", false],
  ] as const)("клиент спрашивает=%s, у ПК %s → спрашивать=%s", async (orgAsk, override, expected) => {
    const device = await consentPc(`91${Number(orgAsk)}${override}`, orgAsk, override);
    const result = await service().connect(worker, device, {}, null);
    expect(result.consentRequired).toBe(expected);
    expect(issuer.options.at(-1)).toEqual(expected ? { engineer: "Иван Рабочий", askConsent: true } : { engineer: "Иван Рабочий", askConsent: false });
    expect((await lastJournal()).details).toMatchObject({ consentRequired: expected });
    const [row] = await t.db.select().from(directPasses).where(eq(directPasses.sessionId, result.session.id));
    expect(row).toMatchObject({
      passId: "pass-1",
      deviceId: device,
      engineerId: worker.id,
      consentRequired: expected,
      consentResult: null,
      issuedAt: NOW,
    });
  });

  test("сервер соединения не умеет спрашивать — отказ 409, сеанса нет, причина в журнале", async () => {
    const device = await consentPc("920920920", true, "inherit");
    issuer.ignoresConsent = true;
    const before = await sessionCount();
    const error = await rejected(service().connect(worker, device, {}, null));
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: "engine-consent-unsupported" });
    expect(String((error.getResponse() as { message: string }).message)).toContain("ID и паролю");
    expect(await sessionCount()).toBe(before);
    expect(await lastJournal()).toMatchObject({ action: "device.direct_pass_denied", details: { reason: "engine-consent-unsupported" } });
  });
});

describe("выдача пропуска", () => {
  test("пропуск, сеанс и запись в журнал — без кода", async () => {
    const before = await sessionCount();
    const result = await service().connect(worker, pc, { ticket: "SD-9" }, "192.0.2.1");

    expect(issuer.calls).toEqual(["100100100"]);
    expect(result).toMatchObject({
      engineId: "100100100",
      pass: `invite:${CODE}`,
      expiresAt: new Date(NOW.getTime() + 120_000).toISOString(),
      session: { deviceId: pc, engineerId: worker.id, ticket: "SD-9", kind: "agent", startedAt: NOW.toISOString() },
    });
    expect(await sessionCount()).toBe(before + 1);

    const entry = await lastJournal();
    expect(entry).toMatchObject({
      action: "device.direct_pass_issued",
      engineerId: worker.id,
      targetType: "device",
      targetId: pc,
      ip: "192.0.2.1",
      details: { sessionId: result.session.id, passId: "pass-1", unattended: false, reused: false },
    });
    expect(JSON.stringify(entry)).not.toContain(CODE);
    const [started] = await t.db.select().from(journal).where(eq(journal.targetId, result.session.id));
    expect(started.action).toBe("session.started");
  });

  test("сервер: старший при правиле организации — можно, сеанс без присмотра", async () => {
    const result = await service().connect(senior, server, {}, null);
    expect(result.engineId).toBe("200200200");
    expect((await lastJournal()).details).toMatchObject({ unattended: true });
  });

  test("свой незакрытый сеанс с этим ПК — новый пропуск в него, второго сеанса нет", async () => {
    const org = await addOrganization(t.db, "ООО Повтор");
    const device = await addDevice(t.db, "800800800", "ПОВТОР-01", org);
    await seen(device);
    const first = await service().connect(worker, device, { ticket: "SD-1" }, null);
    const before = await sessionCount();

    const second = await service().connect(worker, device, { ticket: "SD-2" }, null);
    expect(await sessionCount()).toBe(before);
    expect(second.session).toEqual(first.session);
    expect(second.pass).toBe(`invite:${CODE}`);
    expect(issuer.calls).toHaveLength(2);
    expect((await lastJournal()).details).toMatchObject({ sessionId: first.session.id, passId: "pass-2", reused: true });

    // Чужой незакрытый сеанс не подхватывается.
    const other = await service().connect(senior, device, {}, null);
    expect(other.session.id).not.toBe(first.session.id);
    expect((await lastJournal()).details).toMatchObject({ reused: false });

    // Закрытый сеанс — снова новый.
    await sessions.end(worker, first.session.id, {}, null);
    const fresh = await service().connect(worker, device, {}, null);
    expect(fresh.session.id).not.toBe(first.session.id);
    expect((await lastJournal()).details).toMatchObject({ sessionId: fresh.session.id, reused: false });
  });

  test("повтор тоже под проверками: ПК ушёл из сети — 409, пропуск не просится", async () => {
    const org = await addOrganization(t.db, "ООО Повтор-2");
    const device = await addDevice(t.db, "800800801", "ПОВТОР-02", org);
    await seen(device);
    await service().connect(worker, device, {}, null);
    await seen(device, null);
    const error = await rejected(service().connect(worker, device, {}, null));
    expect(error.getStatus()).toBe(409);
    expect(issuer.calls).toHaveLength(1);
  });

  test("повтор считается в лимите 10 в минуту", async () => {
    const org = await addOrganization(t.db, "ООО Повтор-3");
    const device = await addDevice(t.db, "800800802", "ПОВТОР-03", org);
    await seen(device);
    const limited = service(issuer, limiters(NO_PAIR_LIMIT));
    for (let i = 0; i < DIRECT_PASS_LIMIT; i += 1) await limited.connect(worker, device, {}, null);
    const error = await rejected(limited.connect(worker, device, {}, null));
    expect(error.getStatus()).toBe(429);
  });

  test("устройства нет — 404", async () => {
    const error = await rejected(service().connect(worker, "00000000-0000-4000-8000-000000000000", {}, null));
    expect(error).toBeInstanceOf(NotFoundException);
  });
});

describe("правила клиента", () => {
  async function guardedServer(engineId: string, serverTicketRequired = true) {
    const org = await addOrganization(t.db, `ООО Заявки ${engineId}`, { serversUnattended: true, serverTicketRequired });
    const device = await addDevice(t.db, engineId, `SRV-${engineId}`, org, "server");
    await seen(device);
    return device;
  }

  async function expectTicketRequired(device: string, ticket?: string | null) {
    const before = await sessionCount();
    const error = await rejected(service().connect(senior, device, { ticket }, null));
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({ code: "ticket-required" });
    expect(issuer.calls).toEqual([]);
    expect(await sessionCount()).toBe(before);
    expect(await lastJournal()).toMatchObject({ action: "device.direct_pass_denied", targetId: device, details: { reason: "ticket-required" } });
  }

  test("клиент без своих правил живёт по общим: сменили общие — сервер открылся", async () => {
    const shared = isNull(accessRules.organizationId);
    await expect(service().connect(senior, serverStrict, {}, null)).rejects.toBeInstanceOf(ForbiddenException);
    await t.db.update(accessRules).set({ serversUnattended: true, askConsent: true }).where(shared);
    try {
      const result = await service().connect(senior, serverStrict, {}, null);
      expect(result.consentRequired).toBe(true);
      // Свои правила общими не перекрываются.
      await expect(service().connect(senior, server, {}, null)).resolves.toMatchObject({ consentRequired: false });
    } finally {
      await t.db.update(accessRules).set(DEFAULT_RULES).where(shared);
    }
  });

  test("к серверу без номера заявки — отказ до выдачи пропуска, с номером — сеанс с заявкой", async () => {
    const device = await guardedServer("310000001");
    await expectTicketRequired(device);
    await expectTicketRequired(device, null);
    await expectTicketRequired(device, "SD-9");
    const result = await service().connect(senior, device, { ticket: "1024" }, null);
    expect(result.session).toMatchObject({ ticket: "1024" });
  });

  test("отказ без номера не занимает попытку в лимите", async () => {
    const device = await guardedServer("310000002");
    const limited = service();
    for (let i = 0; i < DIRECT_PAIR_LIMIT + 1; i += 1) await rejected(limited.connect(senior, device, {}, null));
    await expect(limited.connect(senior, device, { ticket: "7" }, null)).resolves.toMatchObject({ engineId: "310000002" });
  });

  test("инженеру без права — отказ по праву, номер не спрашиваем", async () => {
    const device = await guardedServer("310000003");
    const error = await rejected(service().connect(worker, device, {}, null));
    expect(error.getResponse()).toMatchObject({ code: "no-permission" });
  });

  test("к рабочей станции номер не нужен", async () => {
    const org = await addOrganization(t.db, "ООО Станции", { serverTicketRequired: true });
    const device = await addDevice(t.db, "310000004", "ПК", org);
    await seen(device);
    await expect(service().connect(worker, device, {}, null)).resolves.toMatchObject({ engineId: "310000004" });
  });

  test("свой открытый сеанс с заявкой — номер не нужен и не меняется", async () => {
    const device = await guardedServer("310000005");
    const first = await service().connect(senior, device, { ticket: "11" }, null);
    const again = await service().connect(senior, device, {}, null);
    expect(again.session).toEqual(first.session);
    const other = await service().connect(senior, device, { ticket: "12" }, null);
    expect(other.session).toMatchObject({ id: first.session.id, ticket: "11" });
  });

  test("свой открытый сеанс без заявки: без номера — отказ, присланный номер записывается", async () => {
    const device = await guardedServer("310000006");
    const plain = await sessions.start(senior, { deviceId: device }, null);
    await expectTicketRequired(device);
    const result = await service().connect(senior, device, { ticket: "№ 77" }, null);
    expect(result.session).toMatchObject({ id: plain.id, ticket: "77" });
    expect((await lastJournal()).details).toMatchObject({ reused: true, ticketRecorded: 77 });
  });

  test("дописанный номер доходит до деска: после завершения итог в очереди с ним", async () => {
    const deskSenior = await addDeskEngineer(t.db, "senior@example.test", "Старший из деска", "desk-emp-7", "senior");
    const device = await guardedServer("310000008");
    const plain = await sessions.start(deskSenior, { deviceId: device }, null);
    await service().connect(deskSenior, device, { ticket: "78" }, null);
    const ended = await sessions.end(deskSenior, plain.id, {}, null);
    expect(ended).toMatchObject({ ticket: "78", deskState: "queued" });
    const queued = (await t.db.select().from(deskOutbox)).filter((row) => row.payload.sessionId === plain.id);
    expect(queued).toEqual([expect.objectContaining({ kind: "session.finished", payload: expect.objectContaining({ ticketNumber: 78 }) })]);
  });

  test("сеанс с заявкой закрыли, пока выдавался пропуск, — без номера новый сеанс не открывается", async () => {
    const device = await guardedServer("310000007");
    const first = await service().connect(senior, device, { ticket: "11" }, null);
    const before = await sessionCount();
    const closing: EnginePassIssuer = {
      issuePass: async (engineId, options) => {
        await sessions.end(senior, first.session.id, {}, null);
        return issuer.issuePass(engineId, options);
      },
    };
    const error = await rejected(service(closing).connect(senior, device, {}, null));
    expect(error.getResponse()).toMatchObject({ code: "ticket-required" });
    expect(await sessionCount()).toBe(before);
  });
});

describe("отказы: журнал с причиной, пропуск не просится, сеанс не открывается", () => {
  async function expectDenied(
    run: Promise<unknown>,
    status: number,
    reason: string,
    text: string | RegExp,
  ): Promise<void> {
    const before = await sessionCount();
    const error = await rejected(run);
    expect(error.getStatus()).toBe(status);
    expect(error.message).toMatch(text);
    expect(await sessionCount()).toBe(before);
    const entry = await lastJournal();
    expect(entry.action).toBe("device.direct_pass_denied");
    expect(entry.details).toMatchObject({ reason });
  }

  test("не привязан к клиенту — 403", async () => {
    await expectDenied(
      service().connect(worker, unassigned, {}, null),
      403,
      "not-assigned",
      "ПК не привязан к клиенту — подключайтесь по ID и паролю",
    );
    expect(issuer.calls).toEqual([]);
  });

  test("организация в архиве — 403", async () => {
    await expectDenied(service().connect(worker, archivedPc, {}, null), 403, "organization-archived", /архив/);
  });

  test("добавлен вручную — 409", async () => {
    await expectDenied(service().connect(worker, manual, {}, null), 409, "not-agent", /ID и паролю/);
  });

  test("не в сети (больше 2 минут) — 409", async () => {
    await expectDenied(service().connect(worker, offline, {}, null), 409, "offline", /не в сети/);
  });

  test("сервер: инженер без права — 403", async () => {
    await expectDenied(service().connect(worker, server, {}, null), 403, "no-permission", /старшему/);
  });

  test("сервер: организация не разрешает — 403", async () => {
    await expectDenied(service().connect(senior, serverStrict, {}, null), 403, "organization-policy", /не разрешено/);
  });

  test("без присмотра к рабочей станции — 403", async () => {
    await expectDenied(service().connect(senior, pc, { unattended: true }, null), 403, "not-server", /серверам/);
  });

  test("выключено на сервере — 503", async () => {
    await expectDenied(service(null).connect(worker, pc, {}, null), 503, "disabled", /выключено на сервере/);
  });

  test("больше 10 выдач в минуту на инженера — 429, через минуту снова можно", async () => {
    const limited = service(issuer, limiters(NO_PAIR_LIMIT));
    for (let i = 0; i < DIRECT_PASS_LIMIT; i += 1) await limited.connect(worker, pc, {}, null);
    await expectDenied(limited.connect(worker, pc, {}, null), 429, "rate-limited", /подождите/);
    expect(issuer.calls).toHaveLength(DIRECT_PASS_LIMIT);
    // Другого инженера лимит не касается.
    await limited.connect(senior, pc, {}, null);
    clock.advance(DIRECT_PASS_WINDOW_MS + 1);
    await seen(pc, clock.now());
    await limited.connect(worker, pc, {}, null);
    await seen(pc);
  });

  test("больше 3 выдач за 2 минуты на пару «инженер + устройство» — 429, другой ПК и другой инженер не страдают", async () => {
    const limited = service();
    for (let i = 0; i < DIRECT_PAIR_LIMIT; i += 1) await limited.connect(worker, pc, {}, null);
    await expectDenied(
      limited.connect(worker, pc, {}, null),
      429,
      "rate-limited-device",
      "Слишком часто — подождите минуту или введите пароль",
    );
    expect(issuer.calls).toHaveLength(DIRECT_PAIR_LIMIT);
    await limited.connect(senior, pc, {}, null);
    await limited.connect(senior, server, {}, null);
    // Через 2 минуты — снова можно.
    clock.advance(DIRECT_PAIR_WINDOW_MS + 1);
    await seen(pc, clock.now());
    await limited.connect(worker, pc, {}, null);
    await seen(pc);
  });

  test("отказ по лимиту пары не занимает попытку в лимите инженера", async () => {
    const shared = limiters();
    const limited = service(issuer, shared);
    for (let i = 0; i < DIRECT_PAIR_LIMIT + 5; i += 1) await limited.connect(worker, pc, {}, null).catch(() => undefined);
    // Занято только 3 из 10 попыток инженера.
    expect(shared.perEngineer.isBlocked([`engineer:${worker.id}`])).toBe(false);
    for (let i = 0; i < DIRECT_PASS_LIMIT - DIRECT_PAIR_LIMIT - 1; i += 1) shared.perEngineer.recordFailure([`engineer:${worker.id}`]);
    expect(shared.perEngineer.isBlocked([`engineer:${worker.id}`])).toBe(false);
  });

  test("причина отказа уходит в ответ полем code", async () => {
    const error = await rejected(service().connect(worker, offline, {}, null));
    expect(error.getResponse()).toMatchObject({ code: "offline" });
    issuer.failure = "not-found";
    vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const engine = await rejected(service().connect(worker, pc, {}, null));
    expect(engine.getResponse()).toMatchObject({ code: "engine-not-found" });
    vi.restoreAllMocks();
  });

  test("журнал отказа не записался — в лог, наружу исходный понятный ответ", async () => {
    const logged = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    const broken = new Proxy(t.db, {
      get(target, key, receiver) {
        if (key === "insert") return () => ({ values: () => Promise.reject(new Error("база недоступна")) });
        return Reflect.get(target, key, receiver);
      },
    });
    const svc = new DirectConnectService(broken, clock, sessions, issuer, limiters());
    const error = await rejected(svc.connect(worker, offline, {}, null));
    expect(error.getStatus()).toBe(409);
    expect(error.message).toMatch(/не в сети/);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0][0])).toMatch(/offline.*база недоступна/s);
    vi.restoreAllMocks();
  });

  describe("сервер соединения не выдал пропуск", () => {
    let warn: ReturnType<typeof vi.spyOn>;
    let error: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
      error = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    test.each([
      ["not-found", 409, /не знает этот ПК/],
      ["conflict", 409, /не может выдать пропуск/],
      ["rate-limited", 503, /через минуту/],
      ["unauthorized", 503, /не настроено/],
      ["unavailable", 503, /недоступен/],
      ["bad-response", 503, /недоступен/],
    ] as const)("%s — %i", async (failure, status, text) => {
      issuer.failure = failure;
      await expectDenied(service().connect(worker, pc, {}, null), status, `engine-${failure}`, text);
      expect(issuer.calls).toEqual(["100100100"]);
      expect(warn.mock.calls.length + error.mock.calls.length).toBe(1);
    });

    test("чужая ошибка подделки не глотается", async () => {
      const broken: EnginePassIssuer = { issuePass: () => Promise.reject(new Error("неожиданно")) };
      const before = await sessionCount();
      await expect(service(broken).connect(worker, pc, {}, null)).rejects.toThrow("неожиданно");
      expect(await sessionCount()).toBe(before);
    });
  });

  test("классы исключений — стандартные Nest", async () => {
    expect(await rejected(service().connect(worker, unassigned, {}, null))).toBeInstanceOf(ForbiddenException);
    expect(await rejected(service().connect(worker, offline, {}, null))).toBeInstanceOf(ConflictException);
  });
});
