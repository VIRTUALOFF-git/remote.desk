import { and, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { deskTicketsUsed, engineers, integrationState, journal } from "../src/db/schema";
import { enableDirectly, type Harness, HASH, NOW, startApp } from "./desk-harness";
import { claimsAt, PUBLIC_KEY_B64, signTicket, type TicketClaims } from "./desk-ticket-helper";

const DESK_URL = "https://desk.example.test";
const BAD_TICKET = "Пропуск недействителен, войдите заново из Service Desk";

let h: Harness;
let ipCounter = 0;
const server = () => h.app.getHttpServer();
/** Каждой проверке — свой адрес: неудачи не копятся против общего ограничителя попыток. */
const nextIp = () => `198.51.100.${(ipCounter += 1)}`;

const ticket = (overrides: Partial<TicketClaims> = {}) => signTicket(claimsAt(NOW.getTime(), overrides));
const deskLogin = (value: string, ip = nextIp()) =>
  request(server()).post("/api/auth/desk").set("X-Forwarded-For", ip).send({ ticket: value });
const cookieOf = (res: request.Response): string => String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
const deskAccount = async (sub: string) =>
  (await h.t.db.select().from(engineers).where(and(eq(engineers.source, "service-desk"), eq(engineers.externalId, sub))))[0];
const journalOf = (action: string) => h.t.db.select().from(journal).where(eq(journal.action, action));

beforeAll(async () => {
  h = await startApp({ DESK_INTEGRATION_KEY_HASH: HASH, DESK_LOGIN_PUBLIC_KEY: PUBLIC_KEY_B64, DESK_URL });
});
afterAll(async () => {
  await h.close();
});

describe("настройки входа", () => {
  test("options без входа отдаёт адрес кнопки", async () => {
    const res = await request(server()).get("/api/auth/options").expect(200);
    expect(res.body).toEqual({ success: true, data: { deskLoginUrl: `${DESK_URL}/remote-login` }, error: null });
  });

  test("без DESK_URL кнопки нет, без ключа вход через деск — 503", async () => {
    const bare = await startApp({});
    try {
      const options = await request(bare.app.getHttpServer()).get("/api/auth/options").expect(200);
      expect(options.body.data).toEqual({ deskLoginUrl: null });
      await request(bare.app.getHttpServer()).post("/api/auth/desk").send({ ticket: ticket() }).expect(503);
    } finally {
      await bare.close();
    }
  });

  test("пустое тело — 400", async () => {
    await request(server()).post("/api/auth/desk").send({}).expect(400);
  });
});

describe("связка выключена", () => {
  test("верный пропуск — 401 и запись в журнал", async () => {
    const res = await deskLogin(ticket({ sub: "off-1" })).expect(401);
    expect(res.body.error).toBe(BAD_TICKET);
    expect(await deskAccount("off-1")).toBeUndefined();
    const failed = await journalOf("auth.login_failed");
    expect(failed.at(-1)?.details).toMatchObject({ reason: "desk_ticket", cause: "disabled" });
  });
});

describe("вход через деск", () => {
  beforeAll(async () => {
    await enableDirectly(h.t.db);
  });

  test("пропуск с next — адрес приходит вместе с учёткой", async () => {
    const next = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
    const res = await deskLogin(ticket({ sub: "sd-next-1", email: "next-1@example.test", next })).expect(200);
    expect(res.body.data).toMatchObject({ login: "next-1@example.test", next });
  });

  test("пропуск с next на окно сеанса ПК — адрес приходит вместе с учёткой", async () => {
    const next = "/connect/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee?ticket=1024";
    const res = await deskLogin(ticket({ sub: "sd-next-c", email: "next-c@example.test", next })).expect(200);
    expect(res.body.data).toMatchObject({ login: "next-c@example.test", next });
  });

  test("чужой адрес в next игнорируется — вход на главную", async () => {
    const res = await deskLogin(ticket({ sub: "sd-next-2", email: "next-2@example.test", next: "https://evil.example.test/" })).expect(200);
    expect(res.body.data.next).toBeNull();
  });

  test("пропуск без next — next: null", async () => {
    const res = await deskLogin(ticket({ sub: "sd-next-3", email: "next-3@example.test" })).expect(200);
    expect(res.body.data.next).toBeNull();
  });

  test("заявка без клиента — next только с номером", async () => {
    const res = await deskLogin(ticket({ sub: "sd-next-4", email: "next-4@example.test", next: "/from-ticket?ticket=77" })).expect(200);
    expect(res.body.data.next).toBe("/from-ticket?ticket=77");
  });

  test("профиль учётки из деска — source: service-desk (консоль по нему решает, писать ли «спишем в заявку»)", async () => {
    const res = await deskLogin(ticket({ sub: "sd-src-1", email: "src-1@example.test" })).expect(200);
    const me = await request(server()).get("/api/auth/me").set("Cookie", cookieOf(res)).expect(200);
    expect(me.body.data).toMatchObject({ login: "src-1@example.test", source: "service-desk" });
  });

  test("первый вход заводит учётку и открывает сессию", async () => {
    const res = await deskLogin(ticket({ sub: "sd-1", role: "senior" })).expect(200);
    expect(res.body.data).toMatchObject({ login: "ivanov@example.test", name: "Иванов Иван", role: "senior" });
    expect(String(res.headers["set-cookie"]?.[0])).toContain("HttpOnly");

    const row = await deskAccount("sd-1");
    expect(row).toMatchObject({ login: "ivanov@example.test", email: "Ivanov@Example.test", passwordHash: null, active: true });
    const me = await request(server()).get("/api/auth/me").set("Cookie", cookieOf(res)).expect(200);
    expect(me.body.data).toMatchObject({ id: row.id, role: "senior" });

    const [created] = (await journalOf("engineer.created")).filter((r) => r.targetId === row.id);
    expect(created).toMatchObject({ engineerId: null, details: { login: "ivanov@example.test", role: "senior", by: "service-desk" } });
    const logins = (await journalOf("auth.login")).filter((r) => r.engineerId === row.id);
    expect(logins.at(-1)?.details).toEqual({ via: "service-desk" });
  });

  test("повторный вход обновляет имя, почту, роль и включает учётку", async () => {
    const before = await deskAccount("sd-1");
    await h.t.db.update(engineers).set({ active: false }).where(eq(engineers.id, before.id));
    const res = await deskLogin(ticket({ sub: "sd-1", role: "admin", name: "Иванов И.", email: "ivan@example.test" })).expect(200);
    expect(res.body.data).toMatchObject({ id: before.id, role: "admin", name: "Иванов И." });
    const after = await deskAccount("sd-1");
    expect(after).toMatchObject({ login: before.login, email: "ivan@example.test", role: "admin", active: true });
    const [updated] = (await journalOf("engineer.updated")).filter((r) => r.targetId === before.id);
    expect(updated.details).toMatchObject({ by: "service-desk", changes: { name: "Иванов И.", role: "admin", active: true } });
  });

  test("тот же пропуск второй раз не принимается", async () => {
    const once = ticket({ sub: "sd-1" });
    await deskLogin(once).expect(200);
    const res = await deskLogin(once).expect(401);
    expect(res.body.error).toBe(BAD_TICKET);
    const failed = await journalOf("auth.login_failed");
    expect(failed.at(-1)?.details).toMatchObject({ reason: "desk_ticket", cause: "replay" });
  });

  test.each([
    ["просроченный", () => signTicket(claimsAt(NOW.getTime() - 5 * 60_000))],
    ["из будущего", () => signTicket(claimsAt(NOW.getTime() + 5 * 60_000))],
    ["живёт дольше минуты", () => ticket({ exp: Math.floor(NOW.getTime() / 1000) + 120 })],
    ["чужая подпись", () => signTicket(claimsAt(NOW.getTime()), true)],
    ["чужой aud", () => ticket({ aud: "other" })],
    ["неизвестная роль", () => ticket({ role: "root" })],
    ["мусор", () => "not-a-ticket"],
  ])("%s — 401 с общим текстом", async (_title, make) => {
    const res = await deskLogin(make()).expect(401);
    expect(res.body.error).toBe(BAD_TICKET);
    expect((await journalOf("auth.login_failed")).at(-1)?.details).toMatchObject({ reason: "desk_ticket" });
  });

  test("логин занят своей учёткой — у учётки из деска «почта#sd»", async () => {
    await h.t.db.insert(engineers).values({ login: "petrov@example.test", name: "Свой Петров", passwordHash: await hashPassword("пароль-петрова") });
    await deskLogin(ticket({ sub: "sd-2", email: "Petrov@example.test" })).expect(200);
    expect((await deskAccount("sd-2")).login).toBe("petrov@example.test#sd");
    // Своя учётка по-прежнему входит паролем.
    await request(server())
      .post("/api/auth/login")
      .set("X-Forwarded-For", nextIp())
      .send({ login: "petrov@example.test", password: "пароль-петрова" })
      .expect(200);
  });

  test("учётка из деска не входит по паролю — ответ как при неверном пароле", async () => {
    const res = await request(server())
      .post("/api/auth/login")
      .set("X-Forwarded-For", nextIp())
      .send({ login: "ivanov@example.test", password: "любой-пароль" })
      .expect(401);
    expect(res.body.error).toBe("Неверный логин или пароль");
  });

  test("смена роли при входе обрывает прежние сессии учётки, без смены — нет", async () => {
    const first = cookieOf(await deskLogin(ticket({ sub: "sd-role", email: "role@example.test" })).expect(200));
    const same = cookieOf(await deskLogin(ticket({ sub: "sd-role", email: "role@example.test" })).expect(200));
    await request(server()).get("/api/auth/me").set("Cookie", first).expect(200);
    const promoted = cookieOf(await deskLogin(ticket({ sub: "sd-role", email: "role@example.test", role: "senior" })).expect(200));
    await request(server()).get("/api/auth/me").set("Cookie", first).expect(401);
    await request(server()).get("/api/auth/me").set("Cookie", same).expect(401);
    const me = await request(server()).get("/api/auth/me").set("Cookie", promoted).expect(200);
    expect(me.body.data.role).toBe("senior");
  });

  test("связка выключена — входы учёток из деска недействительны, свои работают", async () => {
    const deskCookie = cookieOf(await deskLogin(ticket({ sub: "sd-off", email: "off@example.test" })).expect(200));
    await h.t.db.insert(engineers).values({ login: "own-off", name: "Свой", passwordHash: await hashPassword("пароль-своего-1") });
    const own = await request(server())
      .post("/api/auth/login")
      .set("X-Forwarded-For", nextIp())
      .send({ login: "own-off", password: "пароль-своего-1" })
      .expect(200);
    await h.t.db.update(integrationState).set({ enabled: false }).where(eq(integrationState.id, 1));
    try {
      await request(server()).get("/api/auth/me").set("Cookie", deskCookie).expect(401);
      await request(server()).get("/api/auth/me").set("Cookie", cookieOf(own)).expect(200);
    } finally {
      await h.t.db.update(integrationState).set({ enabled: true }).where(eq(integrationState.id, 1));
    }
  });

  test("использованные пропуска старше суток вычищаются", async () => {
    await h.t.db.insert(deskTicketsUsed).values({ jti: "old-jti", usedAt: new Date(NOW.getTime() - 25 * 60 * 60 * 1000) });
    await deskLogin(ticket({ sub: "sd-1" })).expect(200);
    expect(await h.t.db.select().from(deskTicketsUsed).where(eq(deskTicketsUsed.jti, "old-jti"))).toEqual([]);
  });

  test("после 5 неудач с адреса — 429 даже с верным пропуском", async () => {
    const ip = nextIp();
    for (let i = 0; i < 5; i += 1) await deskLogin("bad", ip).expect(401);
    await deskLogin(ticket({ sub: "sd-1" }), ip).expect(429);
  });
});
