import { and, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { authSessions, engineers, integrationState, journal } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, HASH, NOW, startApp } from "./desk-harness";
import { claimsAt, PUBLIC_KEY_B64, signTicket, type TicketClaims } from "./desk-ticket-helper";

const ROSTER = "/api/integration/desk/engineers/snapshot";
const DESK_MANAGED = "Изменяется в Service Desk";

let h: Harness;
let adminCookie: string;
let ipCounter = 0;
const server = () => h.app.getHttpServer();
const desk = deskClient(() => h.app);

/** Вход через деск: возвращает cookie и id учётки. */
async function deskLogin(overrides: Partial<TicketClaims>): Promise<{ cookie: string; id: string }> {
  const res = await request(server())
    .post("/api/auth/desk")
    .set("X-Forwarded-For", `203.0.113.${(ipCounter += 1)}`)
    .send({ ticket: signTicket(claimsAt(NOW.getTime(), overrides)) })
    .expect(200);
  return { cookie: String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0], id: res.body.data.id };
}
const account = async (id: string) => (await h.t.db.select().from(engineers).where(eq(engineers.id, id)))[0];
const sessionsOf = async (id: string) => h.t.db.select().from(authSessions).where(eq(authSessions.engineerId, id));
const updatesOf = (id: string) =>
  h.t.db
    .select()
    .from(journal)
    .where(and(eq(journal.action, "engineer.updated"), eq(journal.targetId, id)));

beforeAll(async () => {
  h = await startApp({ DESK_INTEGRATION_KEY_HASH: HASH, DESK_LOGIN_PUBLIC_KEY: PUBLIC_KEY_B64 });
  await h.t.db.insert(engineers).values({ login: "boss", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-босса-1") });
  const res = await request(server()).post("/api/auth/login").send({ login: "boss", password: "пароль-босса-1" }).expect(200);
  adminCookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
});
afterAll(async () => {
  await h.close();
});

describe("список сотрудников из деска до включения связки", () => {
  test("без ключа — 401, связка выключена — 409", async () => {
    await request(server()).put(ROSTER).send({ engineers: [] }).expect(401);
    await desk.put(ROSTER, { engineers: [] }).expect(409);
  });

  test("обращение со списком отмечает время последнего обмена, даже при отказе", async () => {
    await h.t.db.update(integrationState).set({ lastExchangeAt: null }).where(eq(integrationState.id, 1));
    await desk.put(ROSTER, { engineers: [] }).expect(409);
    const [state] = await h.t.db.select().from(integrationState);
    expect(state.lastExchangeAt?.toISOString()).toBe(NOW.toISOString());
  });
});

describe("учётки из деска в консоли", () => {
  let deskId: string;

  beforeAll(async () => {
    await enableDirectly(h.t.db);
    deskId = (await deskLogin({ sub: "c-1", email: "c1@example.test", name: "Сидоров" })).id;
  });

  test("в списке есть source", async () => {
    const res = await request(server()).get("/api/engineers").set("Cookie", adminCookie).expect(200);
    const rows = res.body.data as { id: string; login: string; source: string }[];
    expect(rows.find((r) => r.login === "boss")?.source).toBe("own");
    expect(rows.find((r) => r.id === deskId)?.source).toBe("service-desk");
  });

  test.each([
    ["имя", { name: "Другое" }],
    ["роль", { role: "admin" }],
    ["активность", { active: false }],
  ])("%s менять нельзя — 409", async (_title, body) => {
    const res = await request(server()).patch(`/api/engineers/${deskId}`).set("Cookie", adminCookie).send(body).expect(409);
    expect(res.body.error).toBe(DESK_MANAGED);
    expect(await account(deskId)).toMatchObject({ name: "Сидоров", role: "engineer", active: true });
  });

  test("пароль задать нельзя — 409, сессии не трогаются", async () => {
    const res = await request(server())
      .post(`/api/engineers/${deskId}/password`)
      .set("Cookie", adminCookie)
      .send({ password: "новый-пароль-1" })
      .expect(409);
    expect(res.body.error).toBe(DESK_MANAGED);
    expect((await account(deskId)).passwordHash).toBeNull();
    expect(await sessionsOf(deskId)).toHaveLength(1);
  });

  test("несуществующий — по-прежнему 404", async () => {
    await request(server())
      .patch("/api/engineers/00000000-0000-4000-8000-000000000000")
      .set("Cookie", adminCookie)
      .send({ name: "X" })
      .expect(404);
  });

  test("последнего своего админа нельзя выключить или понизить, даже если есть админ из деска", async () => {
    const deskAdmin = await deskLogin({ sub: "c-admin", email: "adm@example.test", role: "admin" });
    const [boss] = await h.t.db.select().from(engineers).where(eq(engineers.login, "boss"));
    for (const body of [{ active: false }, { role: "senior" }]) {
      const res = await request(server()).patch(`/api/engineers/${boss.id}`).set("Cookie", deskAdmin.cookie).send(body).expect(409);
      expect(res.body.error).toContain("последнего активного администратора");
    }
    expect(await account(boss.id)).toMatchObject({ role: "admin", active: true });
    // Второй свой админ — и первого уже можно понизить.
    await h.t.db.insert(engineers).values({ login: "boss2", name: "Второй", role: "admin", passwordHash: "x" });
    await request(server()).patch(`/api/engineers/${boss.id}`).set("Cookie", deskAdmin.cookie).send({ role: "senior" }).expect(200);
    await request(server()).patch(`/api/engineers/${boss.id}`).set("Cookie", deskAdmin.cookie).send({ role: "admin" }).expect(200);
  });
});

describe("полный список сотрудников из деска", () => {
  test("обновляет имя и почту без сброса сессий; смена роли сбрасывает сессии", async () => {
    const a = await deskLogin({ sub: "r-1", email: "r1@example.test", name: "Первый" });
    const b = await deskLogin({ sub: "r-2", email: "r2@example.test", name: "Второй", role: "senior" });
    const keep = [
      { id: "c-1", email: "c1@example.test", name: "Сидоров", role: "engineer" },
      { id: "c-admin", email: "adm@example.test", name: "Иванов Иван", role: "admin" },
    ];
    const res = await desk
      .put(ROSTER, {
        engineers: [
          ...keep,
          { id: "r-1", email: "r1-new@example.test", name: "Первый Новый", role: "engineer" },
          { id: "r-2", email: "r2@example.test", name: "Второй", role: "engineer" },
          { id: "never-logged-in", email: "n@example.test", name: "Новый", role: "admin" },
        ],
      })
      .expect(200);
    expect(res.body.data).toEqual({ updated: 2, deactivated: 0 });

    expect(await account(a.id)).toMatchObject({ name: "Первый Новый", email: "r1-new@example.test", role: "engineer", active: true });
    expect(await sessionsOf(a.id)).toHaveLength(1);
    expect(await account(b.id)).toMatchObject({ role: "engineer", active: true });
    expect(await sessionsOf(b.id)).toHaveLength(0);
    // Новых учёток список не заводит.
    expect(await h.t.db.select().from(engineers).where(eq(engineers.externalId, "never-logged-in"))).toEqual([]);

    const [journalA] = await updatesOf(a.id);
    expect(journalA).toMatchObject({
      engineerId: null,
      details: { by: "service-desk", changes: { name: "Первый Новый", email: "r1-new@example.test" } },
    });
    // Повтор того же списка ничего не меняет и в журнал не пишет.
    const again = await desk.put(ROSTER, { engineers: [...keep, { id: "r-1", email: "r1-new@example.test", name: "Первый Новый", role: "engineer" }, { id: "r-2", email: "r2@example.test", name: "Второй", role: "engineer" }] }).expect(200);
    expect(again.body.data).toEqual({ updated: 0, deactivated: 0 });
    expect(await updatesOf(a.id)).toHaveLength(1);
  });

  test("кого нет в списке — выключается, сессии сбрасываются; свои учётки не трогаются", async () => {
    const gone = await deskLogin({ sub: "r-3", email: "r3@example.test" });
    const res = await desk
      .put(ROSTER, { engineers: [{ id: "c-admin", email: "adm@example.test", name: "Иванов Иван", role: "admin" }] })
      .expect(200);
    expect(res.body.data.deactivated).toBe(4);
    expect(await account(gone.id)).toMatchObject({ active: false });
    expect(await sessionsOf(gone.id)).toHaveLength(0);
    await request(server()).get("/api/auth/me").set("Cookie", gone.cookie).expect(401);
    const [deactivated] = await updatesOf(gone.id);
    expect(deactivated.details).toEqual({ by: "service-desk", changes: { active: false } });
    const own = await h.t.db.select().from(engineers).where(eq(engineers.source, "own"));
    expect(own.every((row) => row.login !== "boss" || row.active)).toBe(true);
  });

  test("пустой список при активных учётках из деска — 400, ничего не меняется", async () => {
    const res = await desk.put(ROSTER, { engineers: [] }).expect(400);
    expect(res.body.error).toContain("Пустой список");
    const [deskAdmin] = await h.t.db.select().from(engineers).where(eq(engineers.externalId, "c-admin"));
    expect(deskAdmin.active).toBe(true);
  });

  test("пустой список, когда активных учёток из деска нет, — принимается", async () => {
    await desk.put(ROSTER, { engineers: [{ id: "nobody", email: "x@example.test", name: "X", role: "engineer" }] }).expect(200);
    const res = await desk.put(ROSTER, { engineers: [] }).expect(200);
    expect(res.body.data).toEqual({ updated: 0, deactivated: 0 });
  });

  test("пустое имя заменяется почтой, длинное обрезается", async () => {
    const one = await deskLogin({ sub: "n-1", email: "n1@example.test", name: "Имя" });
    const two = await deskLogin({ sub: "n-2", email: "n2@example.test", name: "Имя" });
    await desk
      .put(ROSTER, {
        engineers: [
          { id: "n-1", email: "n1@example.test", name: "  ", role: "engineer" },
          { id: "n-2", email: "n2@example.test", name: "Я".repeat(200), role: "engineer" },
        ],
      })
      .expect(200);
    expect((await account(one.id)).name).toBe("n1@example.test");
    expect((await account(two.id)).name).toBe("Я".repeat(120));
  });

  test("неверная роль или пустая почта — 400", async () => {
    await desk.put(ROSTER, { engineers: [{ id: "a", email: "a@example.test", name: "A", role: "root" }] }).expect(400);
    await desk.put(ROSTER, { engineers: [{ id: "a", email: "", name: "A", role: "engineer" }] }).expect(400);
  });
});
