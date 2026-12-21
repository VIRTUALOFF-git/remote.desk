import { and, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { cmdbItems, engineers, journal } from "../src/db/schema";
import { enableDirectly, type Harness, NOW, startApp } from "./desk-harness";
import { addDeskOrganization, addDevice, addOrganization } from "./fixtures";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const OTHER = "22222222-2222-4333-8444-555555555555";
const CARD = "00000000-0000-4000-8000-000000000512";
const CARD_2 = "00000000-0000-4000-8000-000000000513";
const CARD_OTHER = "00000000-0000-4000-8000-000000000777";

let h: Harness;
let cookie: string;
let deskOrg: string;
let ownOrg: string;
let pcA: string;
let pcB: string;
let ownPc: string;

const server = () => h.app.getHttpServer();
const put = (deviceId: string, body: object) => request(server()).put(`/api/devices/${deviceId}/cmdb`).set("Cookie", cookie).send(body);
const get = (url: string) => request(server()).get(url).set("Cookie", cookie);

beforeAll(async () => {
  h = await startApp();
  await enableDirectly(h.t.db);
  await h.t.db.insert(engineers).values({ login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") });
  const res = await request(server()).post("/api/auth/login").send({ login: "worker", password: "пароль-рабочий" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  deskOrg = await addDeskOrganization(h.t.db, "Клиент", COMPANY);
  ownOrg = await addOrganization(h.t.db, "Своя");
  pcA = await addDevice(h.t.db, "100000001", "БУХ-ПК-1", deskOrg);
  pcB = await addDevice(h.t.db, "100000002", "БУХ-ПК-2", deskOrg);
  ownPc = await addDevice(h.t.db, "100000003", "Свой ПК", ownOrg);
  await h.t.db.insert(cmdbItems).values([
    { id: CARD, companyId: COMPANY, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: "ThinkCentre", typeName: "Рабочая станция", contactName: "Анна К.", syncedAt: NOW },
    { id: CARD_2, companyId: COMPANY, name: "БУХ-04", cardNo: null, syncedAt: NOW },
    { id: CARD_OTHER, companyId: OTHER, name: "Чужой", cardNo: 7, syncedAt: NOW },
  ]);
});
afterAll(async () => {
  await h.close();
});

test("без входа — 401", async () => {
  await request(server()).put(`/api/devices/${pcA}/cmdb`).send({ cmdbItemId: CARD }).expect(401);
});

test("привязка: карточка в ответе, в списке ПК и в журнале", async () => {
  const res = await put(pcA, { cmdbItemId: CARD }).expect(200);
  expect(res.body.data).toMatchObject({ id: pcA, cmdb: { id: CARD, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1" } });
  const list = await get("/api/devices").expect(200);
  expect(list.body.data.find((d: { id: string }) => d.id === pcA).cmdb).toEqual({ id: CARD, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1" });
  expect(list.body.data.find((d: { id: string }) => d.id === pcB).cmdb).toBeNull();
  const entries = await h.t.db.select().from(journal).where(and(eq(journal.action, "device.cmdb_linked"), eq(journal.targetId, pcA)));
  expect(entries).toHaveLength(1);
});

test("последнее побеждает: та же карточка у другого ПК снимается с первого", async () => {
  await put(pcB, { cmdbItemId: CARD }).expect(200);
  expect((await get(`/api/devices/${pcA}`).expect(200)).body.data.cmdb).toBeNull();
  expect((await get(`/api/devices/${pcB}`).expect(200)).body.data.cmdb).toMatchObject({ id: CARD });
});

test("отказы: карточки нет — 404, чужой клиент и своя организация — 409, неверное тело — 400", async () => {
  const missing = await put(pcA, { cmdbItemId: "00000000-0000-4000-8000-000000000999" }).expect(404);
  expect(missing.body.error).toBe("Карточка оборудования не найдена");
  await put(pcA, { cmdbItemId: CARD_OTHER }).expect(409);
  const own = await put(ownPc, { cmdbItemId: CARD_2 }).expect(409);
  expect(own.body.error).toBe("Сначала отнесите ПК к клиенту из Service Desk");
  await put(pcA, { cmdbItemId: "не-uuid" }).expect(400);
  await put(pcA, {}).expect(400);
  await request(server()).put("/api/devices/не-uuid/cmdb").set("Cookie", cookie).send({ cmdbItemId: null }).expect(400);
});

test("отвязка — cmdb: null", async () => {
  const res = await put(pcB, { cmdbItemId: null }).expect(200);
  expect(res.body.data.cmdb).toBeNull();
});

test("карточки клиента — с отметкой, к какому ПК привязана; своя организация — пусто; нет клиента — 404", async () => {
  await put(pcA, { cmdbItemId: CARD }).expect(200);
  const res = await get(`/api/organizations/${deskOrg}/cmdb-items`).expect(200);
  expect(res.body.data).toEqual([
    { id: CARD, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: "ThinkCentre", typeName: "Рабочая станция", contactName: "Анна К.", linkedDevice: { id: pcA, name: "БУХ-ПК-1" } },
    { id: CARD_2, name: "БУХ-04", cardNo: null, serialNumber: null, model: null, typeName: null, contactName: null, linkedDevice: null },
  ]);
  expect((await get(`/api/organizations/${ownOrg}/cmdb-items`).expect(200)).body.data).toEqual([]);
  await get("/api/organizations/00000000-0000-4000-8000-0000000000ff/cmdb-items").expect(404);
});
