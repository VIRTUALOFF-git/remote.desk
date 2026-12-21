import { testConfig } from "./config";
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { devices, engineers, journal } from "../src/db/schema";
import { EngineSyncService } from "../src/devices/engine-sync/engine-sync";
import { createTestDb, type TestDb } from "./db";

const NOW = new Date("2026-12-14T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

let t: TestDb;
let app: INestApplication;
let engineerCookie: string;
let adminCookie: string;

const server = () => app.getHttpServer();
const asEngineer = {
  get: (url: string) => request(server()).get(url).set("Cookie", engineerCookie),
  post: (url: string, body: object) => request(server()).post(url).set("Cookie", engineerCookie).send(body),
  patch: (url: string, body: object) => request(server()).patch(url).set("Cookie", engineerCookie).send(body),
};

async function loginAs(login: string, password: string): Promise<string> {
  const res = await request(server()).post("/api/auth/login").send({ login, password }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

async function journalOf(action: string) {
  return t.db.select().from(journal).where(eq(journal.action, action));
}

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values([
    { login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") },
    { login: "boss", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-босса-1") },
  ]);
  app = await createApp(
    t.db,
    testConfig({ COOKIE_SECURE: false }),
    { logger: false, clock: { now: () => NOW } },
  );
  engineerCookie = await loginAs("worker", "пароль-рабочий");
  adminCookie = await loginAs("boss", "пароль-босса-1");
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("без настроек служебного API синхронизация подключена, но выключена", async () => {
  await expect(app.get(EngineSyncService).runOnce()).resolves.toBeNull();
});

describe("организации", () => {
  test("без входа — 401", async () => {
    await request(server()).get("/api/organizations").expect(401);
  });

  test("создание → в списке со счётчиками, в журнале", async () => {
    const created = await asEngineer.post("/api/organizations", { name: "  ООО Ромашка " }).expect(201);
    expect(created.body.data).toEqual({
      id: expect.any(String),
      name: "ООО Ромашка",
      source: "own",
      consentMode: "always",
      askConsent: false,
      externalId: null,
      archived: false,
      devices: 0,
      online: 0,
    });
    const list = await asEngineer.get("/api/organizations").expect(200);
    expect(list.body.data).toContainEqual(created.body.data);
    const [entry] = await journalOf("organization.created");
    expect(entry).toMatchObject({ targetType: "organization", targetId: created.body.data.id });
    expect(entry.details).toMatchObject({ name: "ООО Ромашка" });
  });

  test("пустое имя — 400", async () => {
    await asEngineer.post("/api/organizations", { name: "  " }).expect(400);
  });

  test("переименование и архив — инженеру можно, в журнал", async () => {
    const { body } = await asEngineer.post("/api/organizations", { name: "Старое имя" }).expect(201);
    const res = await asEngineer.patch(`/api/organizations/${body.data.id}`, { name: "Новое имя", archived: true }).expect(200);
    expect(res.body.data).toMatchObject({ name: "Новое имя", archived: true });
    const entries = await journalOf("organization.updated");
    expect(entries.at(-1)?.details).toMatchObject({ name: "Новое имя", archived: true });
  });

  test("правило согласия — только с правом manage-policies", async () => {
    const { body } = await asEngineer.post("/api/organizations", { name: "Серверная" }).expect(201);
    const denied = await asEngineer.patch(`/api/organizations/${body.data.id}`, { consentMode: "unattended-servers" }).expect(403);
    expect(denied.body.error).toBe("Недостаточно прав");
    const res = await request(server())
      .patch(`/api/organizations/${body.data.id}`)
      .set("Cookie", adminCookie)
      .send({ consentMode: "unattended-servers" })
      .expect(200);
    expect(res.body.data.consentMode).toBe("unattended-servers");
  });

  test("«спрашивать разрешение» — только админу; в журнал было → стало, без лишней записи", async () => {
    const { body } = await asEngineer.post("/api/organizations", { name: "С согласием" }).expect(201);
    expect(body.data.askConsent).toBe(false);
    const denied = await asEngineer.patch(`/api/organizations/${body.data.id}`, { askConsent: true }).expect(403);
    expect(denied.body.error).toBe("Недостаточно прав");
    await asEngineer.patch(`/api/organizations/${body.data.id}`, { askConsent: "да" }).expect(400);

    const asAdmin = (payload: object) =>
      request(server()).patch(`/api/organizations/${body.data.id}`).set("Cookie", adminCookie).send(payload);
    const before = (await journalOf("organization.updated")).length;
    const res = await asAdmin({ askConsent: true }).expect(200);
    expect(res.body.data.askConsent).toBe(true);
    const entries = await journalOf("organization.consent_changed");
    expect(entries.at(-1)).toMatchObject({ targetType: "organization", targetId: body.data.id, details: { from: false, to: true } });
    // Только согласие — без записи «organization.updated».
    expect(await journalOf("organization.updated")).toHaveLength(before);

    // То же значение ещё раз — журнал не пухнет; вместе с именем — обе записи.
    await asAdmin({ askConsent: true }).expect(200);
    expect(await journalOf("organization.consent_changed")).toHaveLength(entries.length);
    await asAdmin({ askConsent: false, name: "С согласием-2" }).expect(200);
    expect((await journalOf("organization.consent_changed")).at(-1)?.details).toEqual({ from: true, to: false });
    expect((await journalOf("organization.updated")).at(-1)?.details).toEqual({ name: "С согласием-2" });
  });

  test("пустая правка — 400, неизвестная организация — 404, кривой id — 400", async () => {
    const { body } = await asEngineer.post("/api/organizations", { name: "Пустая правка" }).expect(201);
    await asEngineer.patch(`/api/organizations/${body.data.id}`, {}).expect(400);
    await asEngineer.patch("/api/organizations/00000000-0000-4000-8000-000000000000", { name: "x" }).expect(404);
    await asEngineer.patch("/api/organizations/не-id", { name: "x" }).expect(400);
  });
});

describe("группы", () => {
  let orgId: string;
  beforeAll(async () => {
    const { body } = await asEngineer.post("/api/organizations", { name: "С группами" }).expect(201);
    orgId = body.data.id;
  });

  test("создание, список, дубль имени — 409", async () => {
    const created = await asEngineer.post(`/api/organizations/${orgId}/groups`, { name: "Бухгалтерия" }).expect(201);
    expect(created.body.data).toEqual({ id: expect.any(String), organizationId: orgId, name: "Бухгалтерия", devices: 0 });
    await asEngineer.post(`/api/organizations/${orgId}/groups`, { name: "Бухгалтерия" }).expect(409);
    const list = await asEngineer.get(`/api/organizations/${orgId}/groups`).expect(200);
    expect(list.body.data).toEqual([created.body.data]);
    expect(await journalOf("group.created")).toHaveLength(1);
  });

  test("группы неизвестной организации — 404", async () => {
    await asEngineer.get("/api/organizations/00000000-0000-4000-8000-000000000000/groups").expect(404);
    await asEngineer.post("/api/organizations/00000000-0000-4000-8000-000000000000/groups", { name: "x" }).expect(404);
  });

  test("переименование, дубль — 409, неизвестная — 404", async () => {
    const a = await asEngineer.post(`/api/organizations/${orgId}/groups`, { name: "Склад" }).expect(201);
    await asEngineer.post(`/api/organizations/${orgId}/groups`, { name: "Офис" }).expect(201);
    const res = await asEngineer.patch(`/api/groups/${a.body.data.id}`, { name: "Склад-2" }).expect(200);
    expect(res.body.data.name).toBe("Склад-2");
    await asEngineer.patch(`/api/groups/${a.body.data.id}`, { name: "Офис" }).expect(409);
    await asEngineer.patch("/api/groups/00000000-0000-4000-8000-000000000000", { name: "x" }).expect(404);
    expect((await journalOf("group.updated")).at(-1)?.details).toMatchObject({ name: "Склад-2" });
  });
});

describe("устройства", () => {
  let orgId: string;
  let otherOrgId: string;
  let groupId: string;

  beforeAll(async () => {
    orgId = (await asEngineer.post("/api/organizations", { name: "Клиент" }).expect(201)).body.data.id;
    otherOrgId = (await asEngineer.post("/api/organizations", { name: "Другой клиент" }).expect(201)).body.data.id;
    groupId = (await asEngineer.post(`/api/organizations/${orgId}/groups`, { name: "Отдел" }).expect(201)).body.data.id;
    await t.db.insert(devices).values([
      { engineId: "900000001", name: "900000001", os: "windows", agentVersion: "1.2.3", lastSeenAt: ago(60_000) },
      { engineId: "900000002", name: "BUH-PC", userName: "Мария", lastSeenAt: ago(5 * 60_000) },
    ]);
  });

  test("ручное добавление → 201, в журнале; занятый ID — 409", async () => {
    const res = await asEngineer
      .post("/api/devices", { engineId: " 123456789 ", name: "Сервер 1С", organizationId: orgId, groupId, kind: "server" })
      .expect(201);
    expect(res.body.data).toEqual({
      id: expect.any(String),
      engineId: "123456789",
      name: "Сервер 1С",
      userName: null,
      os: null,
      agentVersion: null,
      kind: "server",
      organizationId: orgId,
      organizationName: "Клиент",
      groupId,
      groupName: "Отдел",
      source: "manual",
      online: false,
      lastSeenAt: null,
      consentOverride: "inherit",
      askConsent: false,
      cmdb: null,
    });
    const dup = await asEngineer.post("/api/devices", { engineId: "123456789", name: "Дубль", organizationId: orgId }).expect(409);
    expect(dup.body.error).toContain("123456789");
    expect(await journalOf("device.created")).toHaveLength(1);
  });

  test("ручное добавление: чужая группа — 400, неизвестная организация — 404", async () => {
    await asEngineer.post("/api/devices", { engineId: "555", name: "x", organizationId: otherOrgId, groupId }).expect(400);
    await asEngineer
      .post("/api/devices", { engineId: "556", name: "x", organizationId: "00000000-0000-4000-8000-000000000000" })
      .expect(404);
    await asEngineer.post("/api/devices", { engineId: "557", name: "x" }).expect(400);
  });

  test("«Неразобранные» и признак «в сети»", async () => {
    const res = await asEngineer.get("/api/devices?unassigned=true").expect(200);
    const byEngine = Object.fromEntries(res.body.data.map((d: { engineId: string }) => [d.engineId, d]));
    expect(Object.keys(byEngine).sort()).toEqual(["900000001", "900000002"]);
    expect(byEngine["900000001"]).toMatchObject({ online: true, organizationId: null, organizationName: null, os: "windows" });
    expect(byEngine["900000001"].lastSeenAt).toBe(ago(60_000).toISOString());
    expect(byEngine["900000002"].online).toBe(false);
  });

  test("поиск по имени, ID и пользователю", async () => {
    const byName = await asEngineer.get(`/api/devices?q=${encodeURIComponent("buh")}`).expect(200);
    expect(byName.body.data.map((d: { engineId: string }) => d.engineId)).toEqual(["900000002"]);
    const byUser = await asEngineer.get(`/api/devices?q=${encodeURIComponent("мари")}`).expect(200);
    expect(byUser.body.data).toHaveLength(1);
    const byId = await asEngineer.get("/api/devices?q=12345").expect(200);
    expect(byId.body.data.map((d: { name: string }) => d.name)).toEqual(["Сервер 1С"]);
    const special = await asEngineer.get(`/api/devices?q=${encodeURIComponent("%")}`).expect(200);
    expect(special.body.data).toEqual([]);
  });

  test("раскладка: в организацию → device.assigned, счётчики", async () => {
    const [row] = await t.db.select().from(devices).where(eq(devices.engineId, "900000001"));
    const res = await asEngineer.patch(`/api/devices/${row.id}`, { organizationId: orgId, groupId }).expect(200);
    expect(res.body.data).toMatchObject({ organizationId: orgId, organizationName: "Клиент", groupId, groupName: "Отдел" });
    const [entry] = await journalOf("device.assigned");
    expect(entry).toMatchObject({ targetType: "device", targetId: row.id });
    expect(entry.details).toMatchObject({ from: null, to: orgId });

    const orgs = await asEngineer.get("/api/organizations").expect(200);
    expect(orgs.body.data.find((o: { id: string }) => o.id === orgId)).toMatchObject({ devices: 2, online: 1 });
    const groups = await asEngineer.get(`/api/organizations/${orgId}/groups`).expect(200);
    expect(groups.body.data.find((g: { id: string }) => g.id === groupId)).toMatchObject({ devices: 2 });

    const filtered = await asEngineer.get(`/api/devices?organizationId=${orgId}`).expect(200);
    expect(filtered.body.data).toHaveLength(2);
  });

  test("смена организации сбрасывает группу", async () => {
    const [row] = await t.db.select().from(devices).where(eq(devices.engineId, "900000001"));
    const res = await asEngineer.patch(`/api/devices/${row.id}`, { organizationId: otherOrgId }).expect(200);
    expect(res.body.data).toMatchObject({ organizationId: otherOrgId, groupId: null, groupName: null });
  });

  test("возврат в «Неразобранные» и правка без смены организации", async () => {
    const [row] = await t.db.select().from(devices).where(eq(devices.engineId, "900000001"));
    await asEngineer.patch(`/api/devices/${row.id}`, { organizationId: null }).expect(200);
    const res = await asEngineer.patch(`/api/devices/${row.id}`, { name: "Ресепшн", kind: "server" }).expect(200);
    expect(res.body.data).toMatchObject({ name: "Ресепшн", kind: "server", organizationId: null });
    expect((await journalOf("device.updated")).at(-1)?.details).toMatchObject({ name: "Ресепшн", kind: "server" });
  });

  test("правка: группа без организации или из чужой — 400, неизвестное — 404, пустая — 400", async () => {
    const [row] = await t.db.select().from(devices).where(eq(devices.engineId, "900000002"));
    await asEngineer.patch(`/api/devices/${row.id}`, { groupId }).expect(400);
    await asEngineer.patch(`/api/devices/${row.id}`, { organizationId: otherOrgId, groupId }).expect(400);
    await asEngineer.patch(`/api/devices/${row.id}`, { organizationId: "00000000-0000-4000-8000-000000000000" }).expect(404);
    await asEngineer.patch(`/api/devices/${row.id}`, {}).expect(400);
    await asEngineer.patch("/api/devices/00000000-0000-4000-8000-000000000000", { name: "x" }).expect(404);
  });

  test("карточка устройства и 404", async () => {
    const [row] = await t.db.select().from(devices).where(eq(devices.engineId, "900000002"));
    const res = await asEngineer.get(`/api/devices/${row.id}`).expect(200);
    expect(res.body.data).toMatchObject({ engineId: "900000002", name: "BUH-PC", userName: "Мария", source: "agent" });
    await asEngineer.get("/api/devices/00000000-0000-4000-8000-000000000000").expect(404);
  });

  test("согласие у ПК: только админу, итог считается от клиента, журнал было → стало", async () => {
    const res = await asEngineer.post("/api/devices", { engineId: "777000777", name: "Касса", organizationId: orgId }).expect(201);
    const id = res.body.data.id as string;
    const denied = await asEngineer.patch(`/api/devices/${id}`, { consentOverride: "ask" }).expect(403);
    expect(denied.body.error).toBe("Недостаточно прав");
    const asAdmin = (url: string, payload: object) => request(server()).patch(url).set("Cookie", adminCookie).send(payload);
    await asAdmin(`/api/devices/${id}`, { consentOverride: "никогда" }).expect(400);

    const ask = await asAdmin(`/api/devices/${id}`, { consentOverride: "ask" }).expect(200);
    expect(ask.body.data).toMatchObject({ consentOverride: "ask", askConsent: true });
    expect((await journalOf("device.consent_changed")).at(-1)).toMatchObject({
      targetType: "device",
      targetId: id,
      details: { from: "inherit", to: "ask" },
    });

    // «Как у клиента» — итог берётся из организации.
    await asAdmin(`/api/organizations/${orgId}`, { askConsent: true }).expect(200);
    const inherit = await asAdmin(`/api/devices/${id}`, { consentOverride: "inherit" }).expect(200);
    expect(inherit.body.data).toMatchObject({ consentOverride: "inherit", askConsent: true });
    const skip = await asAdmin(`/api/devices/${id}`, { consentOverride: "skip" }).expect(200);
    expect(skip.body.data).toMatchObject({ consentOverride: "skip", askConsent: false });
    const list = await asEngineer.get(`/api/devices?organizationId=${orgId}`).expect(200);
    expect(list.body.data.find((d: { id: string }) => d.id === id)).toMatchObject({ askConsent: false });

    // Без изменения — без записи; device.updated от такой правки не появляется.
    const before = (await journalOf("device.consent_changed")).length;
    const updatedBefore = (await journalOf("device.updated")).length;
    await asAdmin(`/api/devices/${id}`, { consentOverride: "skip" }).expect(200);
    expect(await journalOf("device.consent_changed")).toHaveLength(before);
    expect(await journalOf("device.updated")).toHaveLength(updatedBefore);
    await asAdmin(`/api/organizations/${orgId}`, { askConsent: false }).expect(200);
  });

  test("неверные фильтры — 400", async () => {
    await asEngineer.get("/api/devices?organizationId=не-id").expect(400);
    await asEngineer.get("/api/devices?unassigned=может").expect(400);
  });
});
