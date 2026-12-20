import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { deskOutbox, devices, engineers, journal, organizations } from "../src/db/schema";
import { deskClient, type Harness, KEY, NOW, startApp } from "./desk-harness";
import { addDevice, addOrganization } from "./fixtures";

const C0 = "00000000-0000-4000-8000-000000000000";
const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";
const SNAPSHOT = "/api/integration/desk/companies/snapshot";

let h: Harness;
let adminCookie: string;
let engineerCookie: string;

const server = () => h.app.getHttpServer();
const desk = deskClient(() => h.app);

async function login(name: string, role: "engineer" | "admin"): Promise<string> {
  await h.t.db.insert(engineers).values({ login: name, name, role, passwordHash: await hashPassword(`пароль-${name}`) });
  const res = await request(server()).post("/api/auth/login").send({ login: name, password: `пароль-${name}` }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}
const deskOrg = async (externalId: string) =>
  (await h.t.db.select().from(organizations).where(eq(organizations.externalId, externalId)))[0];
const journalFor = (orgId: string, action: string) =>
  h.t.db
    .select()
    .from(journal)
    .where(and(eq(journal.targetId, orgId), eq(journal.action, action)));

beforeAll(async () => {
  h = await startApp();
  adminCookie = await login("admin1", "admin");
  engineerCookie = await login("eng1", "engineer");
});
afterAll(async () => {
  await h.close();
});

describe("ключ интеграции", () => {
  test("без ключа и с чужим — 401; ключ не открывает консоль", async () => {
    await request(server()).post("/api/integration/desk/heartbeat").send({ lastError: null }).expect(401);
    await request(server())
      .post("/api/integration/desk/heartbeat")
      .set("Authorization", "Bearer wrong-key")
      .send({ lastError: null })
      .expect(401);
    await request(server()).get("/api/organizations").set("Authorization", `Bearer ${KEY}`).expect(401);
  });
});

describe("до включения", () => {
  test("отметка работает и видна в консоли; клиенты и сверка не принимаются", async () => {
    const hb = await desk.post("/api/integration/desk/heartbeat", { lastError: null }).expect(200);
    expect(hb.body.data).toEqual({ enabled: false });
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C1, name: "Альфа", active: true }] }).expect(409);
    await desk.post(SNAPSHOT, { companies: [{ id: C1, name: "Альфа" }] }).expect(409);
    expect(await deskOrg(C1)).toBeUndefined();
    const st = await request(server()).get("/api/integration").set("Cookie", engineerCookie).expect(200);
    expect(st.body.data).toMatchObject({ enabled: false, lastExchangeAt: NOW.toISOString(), pendingOutbox: 0 });
  });
});

describe("включение", () => {
  test("инженер не может, администратор может; ручные клиенты удаляются, ПК — в «Неразобранные»", async () => {
    const own = await addOrganization(h.t.db, "Ручная");
    const pc = await addDevice(h.t.db, "900000001", "ПК ручной", own);
    await request(server()).post("/api/integration/enable").set("Cookie", engineerCookie).send({}).expect(403);
    const res = await request(server()).post("/api/integration/enable").set("Cookie", adminCookie).send({}).expect(201);
    expect(res.body.data).toEqual({ removedOrganizations: 1, movedDevices: 1 });
    const [device] = await h.t.db.select().from(devices).where(eq(devices.id, pc));
    expect(device.organizationId).toBeNull();
    expect(await h.t.db.select().from(journal).where(eq(journal.action, "integration.enabled"))).toHaveLength(1);
    await request(server()).post("/api/integration/enable").set("Cookie", adminCookie).send({}).expect(409);
  });
});

describe("клиенты из деска", () => {
  test("новый, переименованный, удалённый и вернувшийся", async () => {
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C1, name: "Альфа", active: true }] }).expect(200);
    const alpha = await deskOrg(C1);
    expect(alpha).toMatchObject({ name: "Альфа", source: "service-desk", deletedAt: null });
    const [created] = await journalFor(alpha.id, "organization.created");
    expect(created).toMatchObject({ engineerId: null, details: { name: "Альфа", by: "service-desk" } });

    await desk.put("/api/integration/desk/companies", { companies: [{ id: C1, name: "Альфа-2", active: true }] }).expect(200);
    expect((await deskOrg(C1)).name).toBe("Альфа-2");
    const [renamed] = await journalFor(alpha.id, "organization.updated");
    expect(renamed).toMatchObject({ engineerId: null, details: { name: "Альфа-2", by: "service-desk" } });
    expect(renamed.details).not.toHaveProperty("restored");

    const pc = await addDevice(h.t.db, "900000002", "ПК Альфы", alpha.id);
    // Удаление — только полной сверкой; временный клиент C0 остаётся в списке.
    await desk.post(SNAPSHOT, { companies: [{ id: C0, name: "Временный" }] }).expect(200);
    expect((await deskOrg(C1)).deletedAt).not.toBeNull();
    const [device] = await h.t.db.select().from(devices).where(eq(devices.id, pc));
    expect(device.organizationId).toBeNull();

    // Вернулся в деске: сверка восстанавливает C1 и убирает временного C0.
    await desk.post(SNAPSHOT, { companies: [{ id: C1, name: "Альфа-3" }] }).expect(200);
    expect(await deskOrg(C1)).toMatchObject({ name: "Альфа-3", deletedAt: null });
    expect((await deskOrg(C0)).deletedAt).not.toBeNull();
    const updates = await journalFor(alpha.id, "organization.updated");
    const restored = updates.find((row) => (row.details as { name?: string }).name === "Альфа-3");
    expect(restored).toMatchObject({ engineerId: null, details: { name: "Альфа-3", restored: true, by: "service-desk" } });
    // Бывшие ПК сами не возвращаются: их список — в журнале удаления.
    const [stillLoose] = await h.t.db.select().from(devices).where(eq(devices.id, pc));
    expect(stillLoose.organizationId).toBeNull();
  });

  test("один клиент дважды в пачке — без ошибок, итог по последнему", async () => {
    const res = await desk
      .put("/api/integration/desk/companies", {
        companies: [
          { id: C2, name: "Бета-0", active: true },
          { id: C2, name: "Бета", active: true },
        ],
      })
      .expect(200);
    expect(res.body.data).toEqual({ created: 1, updated: 1, removed: 0 });
    expect((await deskOrg(C2)).name).toBe("Бета");
  });

  test("сверка: кого нет в списке — удаляется; повтор ничего не меняет", async () => {
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C2, name: "Бета", active: true }] }).expect(200);
    const res = await desk.post(SNAPSHOT, { companies: [{ id: C2, name: "Бета" }] }).expect(200);
    expect(res.body.data.removed).toBe(1);
    expect((await deskOrg(C1)).deletedAt).not.toBeNull();
    const again = await desk.post(SNAPSHOT, { companies: [{ id: C2, name: "Бета" }] }).expect(200);
    expect(again.body.data).toEqual({ created: 0, updated: 0, removed: 0 });
  });

  test("удаление клиента деском пишется в журнал с пометкой «service-desk»", async () => {
    const rows = await h.t.db.select().from(journal).where(eq(journal.action, "organization.deleted"));
    const byDesk = rows.filter((row) => row.engineerId === null);
    expect(byDesk.length).toBeGreaterThanOrEqual(2);
    for (const row of byDesk) expect(row.details).toMatchObject({ by: "service-desk" });
    const alpha = byDesk.find((row) => (row.details as { name?: string }).name === "Альфа-2");
    expect(alpha?.details).toMatchObject({ name: "Альфа-2", devices: 1, by: "service-desk" });
  });

  test("параллельные пачка и сверка с одним новым клиентом — без 500", async () => {
    const id = randomUUID();
    const [put, snap] = await Promise.all([
      desk.put("/api/integration/desk/companies", { companies: [{ id, name: "Гамма", active: true }] }),
      desk.post(SNAPSHOT, { companies: [{ id: C2, name: "Бета" }, { id, name: "Гамма" }] }),
    ]);
    expect([put.status, snap.status]).toEqual([200, 200]);
    expect(await deskOrg(id)).toMatchObject({ name: "Гамма", deletedAt: null });
  });

  test("пачка не удаляет: active=false — 400, удаление только через полную сверку", async () => {
    const res = await desk
      .put("/api/integration/desk/companies", {
        companies: [
          { id: C1, name: "Альфа-4", active: true },
          { id: C2, name: "Бета", active: false },
        ],
      })
      .expect(400);
    expect(res.body.error).toContain("Удаление клиентов — только через полную сверку");
    // Пачка отклонена целиком: C2 жив, удалённый сверкой C1 не вернулся.
    expect(await deskOrg(C2)).toMatchObject({ name: "Бета", deletedAt: null });
    expect(await deskOrg(C1)).toMatchObject({ name: "Альфа-3" });
    expect((await deskOrg(C1)).deletedAt).not.toBeNull();
  });

  test("кривые данные — 400", async () => {
    await desk.put("/api/integration/desk/companies", { companies: [{ id: "не-uuid", name: "X", active: true }] }).expect(400);
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C2, name: "", active: true }] }).expect(400);
  });
});

describe("очередь итогов", () => {
  test("отдаёт неподтверждённые по порядку, подтверждает один раз", async () => {
    await h.t.db.insert(deskOutbox).values([
      { kind: "test", payload: { n: 1 } },
      { kind: "test", payload: { n: 2 } },
    ]);
    const list = await desk.get("/api/integration/desk/outbox?limit=10").expect(200);
    expect(list.body.data.map((i: { payload: { n: number } }) => i.payload.n)).toEqual([1, 2]);
    const ids = list.body.data.map((i: { id: string }) => i.id);
    expect((await desk.post("/api/integration/desk/outbox/ack", { ids }).expect(200)).body.data).toEqual({ acked: 2 });
    expect((await desk.post("/api/integration/desk/outbox/ack", { ids }).expect(200)).body.data).toEqual({ acked: 0 });
    expect((await desk.get("/api/integration/desk/outbox").expect(200)).body.data).toEqual([]);
  });
});

describe("подбор ключа", () => {
  let own: Harness;
  beforeAll(async () => {
    own = await startApp();
  });
  afterAll(async () => {
    await own.close();
  });

  test("после 5 неверных ключей с адреса — 429 даже с верным", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await request(own.app.getHttpServer())
        .post("/api/integration/desk/heartbeat")
        .set("Authorization", "Bearer bad-key")
        .send({ lastError: null });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
    await deskClient(() => own.app).post("/api/integration/desk/heartbeat", { lastError: null }).expect(429);
  });
});

describe("связка не настроена", () => {
  test("раздел интеграции отвечает 503", async () => {
    const off = await startApp({});
    await request(off.app.getHttpServer()).post("/api/integration/desk/heartbeat").send({ lastError: null }).expect(503);
    await off.close();
  });
});
