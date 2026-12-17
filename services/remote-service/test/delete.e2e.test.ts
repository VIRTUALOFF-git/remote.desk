import { testConfig } from "./config";
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { devices, engineers, journal, remoteSessions } from "../src/db/schema";
import { syncDevices } from "../src/devices/engine-sync/engine-sync";
import { createTestDb, type TestDb } from "./db";

const NOW = new Date("2026-12-17T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

let t: TestDb;
let app: INestApplication;
let cookie: string;
let engineerId: string;

const server = () => app.getHttpServer();
const api = {
  get: (url: string) => request(server()).get(url).set("Cookie", cookie),
  post: (url: string, body: object) => request(server()).post(url).set("Cookie", cookie).send(body),
  patch: (url: string, body: object) => request(server()).patch(url).set("Cookie", cookie).send(body),
  delete: (url: string) => request(server()).delete(url).set("Cookie", cookie),
};

const journalOf = (action: string) => t.db.select().from(journal).where(eq(journal.action, action));
const rowOf = async (id: string) => (await t.db.select().from(devices).where(eq(devices.id, id)))[0];

async function newOrg(name: string): Promise<string> {
  return (await api.post("/api/organizations", { name }).expect(201)).body.data.id;
}

async function newDevice(engineId: string, organizationId: string, extra: object = {}): Promise<string> {
  return (await api.post("/api/devices", { engineId, name: `ПК ${engineId}`, organizationId, ...extra }).expect(201)).body.data.id;
}

beforeAll(async () => {
  t = await createTestDb();
  const [worker] = await t.db
    .insert(engineers)
    .values({ login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") })
    .returning();
  engineerId = worker.id;
  app = await createApp(t.db, testConfig({ COOKIE_SECURE: false }), { logger: false, clock: { now: () => NOW } });
  const res = await request(server()).post("/api/auth/login").send({ login: "worker", password: "пароль-рабочий" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
});
afterAll(async () => {
  await app.close();
  await t.close();
});

describe("удаление устройства", () => {
  test("без входа — 401, кривой id — 400, неизвестное — 404", async () => {
    await request(server()).delete("/api/devices/00000000-0000-4000-8000-000000000000").expect(401);
    await api.delete("/api/devices/не-id").expect(400);
    await api.delete("/api/devices/00000000-0000-4000-8000-000000000000").expect(404);
  });

  test("пропадает из списков и карточки, в журнал; история сеансов остаётся", async () => {
    const orgId = await newOrg("Удаляем ПК");
    const id = await newDevice("700000001", orgId);
    await t.db.insert(remoteSessions).values({ deviceId: id, engineerId, endedAt: NOW });

    const res = await api.delete(`/api/devices/${id}`).expect(200);
    expect(res.body.data).toEqual({ id });

    const list = await api.get("/api/devices").expect(200);
    expect(list.body.data.map((d: { id: string }) => d.id)).not.toContain(id);
    await api.get(`/api/devices/${id}`).expect(404);
    await api.patch(`/api/devices/${id}`, { name: "x" }).expect(404);
    await api.delete(`/api/devices/${id}`).expect(404);
    await api.post("/api/sessions", { deviceId: id }).expect(404);

    const orgs = await api.get("/api/organizations").expect(200);
    expect(orgs.body.data.find((o: { id: string }) => o.id === orgId)).toMatchObject({ devices: 0 });

    const sessions = await api.get(`/api/sessions?deviceId=${id}`).expect(200);
    expect(sessions.body.data[0]).toMatchObject({ deviceName: "ПК 700000001", organizationName: "Удаляем ПК" });

    const [entry] = await journalOf("device.deleted");
    expect(entry).toMatchObject({ engineerId, targetType: "device", targetId: id });
    expect(entry.details).toMatchObject({ engineId: "700000001", name: "ПК 700000001", organizationId: orgId });
  });

  test("синхронизация не возвращает удалённый ПК, а ручное добавление того же ID — возвращает", async () => {
    const orgId = await newOrg("Возврат");
    const id = await newDevice("700000002", orgId);
    await api.delete(`/api/devices/${id}`).expect(200);

    await syncDevices(t.db, [{ engineId: "700000002", online: true, version: "1.0", platform: "windows", updatedAt: null }], NOW);
    expect((await rowOf(id)).deletedAt).not.toBeNull();
    expect((await rowOf(id)).lastSeenAt).toEqual(NOW);
    const unassigned = await api.get("/api/devices?unassigned=true").expect(200);
    expect(unassigned.body.data.map((d: { engineId: string }) => d.engineId)).not.toContain("700000002");

    const back = await api.post("/api/devices", { engineId: "700000002", name: "Снова здесь", organizationId: orgId, kind: "server" }).expect(201);
    expect(back.body.data).toMatchObject({ id, name: "Снова здесь", organizationId: orgId, kind: "server", groupId: null });
    expect((await rowOf(id)).deletedAt).toBeNull();
    expect(await journalOf("device.restored")).toHaveLength(1);
  });

  test("неразобранный ПК тоже можно удалить", async () => {
    const [row] = await t.db.insert(devices).values({ engineId: "700000003", name: "700000003", lastSeenAt: ago(1000) }).returning();
    await api.delete(`/api/devices/${row.id}`).expect(200);
    const unassigned = await api.get("/api/devices?unassigned=true").expect(200);
    expect(unassigned.body.data.map((d: { id: string }) => d.id)).not.toContain(row.id);
  });
});

describe("удаление организации", () => {
  test("без входа — 401, неизвестная — 404", async () => {
    await request(server()).delete("/api/organizations/00000000-0000-4000-8000-000000000000").expect(401);
    await api.delete("/api/organizations/00000000-0000-4000-8000-000000000000").expect(404);
  });

  test("компьютеры уходят в «Неразобранные», клиент пропадает, в журнал", async () => {
    const orgId = await newOrg("Уходящий клиент");
    const groupId = (await api.post(`/api/organizations/${orgId}/groups`, { name: "Бухгалтерия" }).expect(201)).body.data.id;
    const first = await newDevice("710000001", orgId, { groupId });
    const second = await newDevice("710000002", orgId);
    const removed = await newDevice("710000003", orgId);
    await api.delete(`/api/devices/${removed}`).expect(200);

    const res = await api.delete(`/api/organizations/${orgId}`).expect(200);
    expect(res.body.data).toEqual({ id: orgId, devices: 2 });

    const orgs = await api.get("/api/organizations").expect(200);
    expect(orgs.body.data.map((o: { id: string }) => o.id)).not.toContain(orgId);
    const unassigned = await api.get("/api/devices?unassigned=true").expect(200);
    const moved = unassigned.body.data.filter((d: { id: string }) => d.id === first || d.id === second);
    expect(moved).toHaveLength(2);
    expect(moved.every((d: { groupId: string | null }) => d.groupId === null)).toBe(true);

    await api.patch(`/api/organizations/${orgId}`, { name: "x" }).expect(404);
    await api.get(`/api/organizations/${orgId}/groups`).expect(404);
    await api.post(`/api/organizations/${orgId}/groups`, { name: "x" }).expect(404);
    await api.patch(`/api/groups/${groupId}`, { name: "x" }).expect(404);
    await api.post("/api/devices", { engineId: "710000009", name: "x", organizationId: orgId }).expect(404);
    await api.patch(`/api/devices/${first}`, { organizationId: orgId }).expect(404);
    await api.delete(`/api/organizations/${orgId}`).expect(404);

    const [entry] = await journalOf("organization.deleted");
    expect(entry).toMatchObject({ engineerId, targetType: "organization", targetId: orgId });
    expect(entry.details).toMatchObject({ name: "Уходящий клиент", devices: 2 });
  });
});
