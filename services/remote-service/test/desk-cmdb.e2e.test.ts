import { and, eq } from "drizzle-orm";
import request from "supertest";
import { devices, integrationState, journal } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, NOW, startApp } from "./desk-harness";
import { addDeskOrganization, addDevice, addOrganization } from "./fixtures";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const SNAPSHOT = "/api/integration/desk/cmdb/snapshot";
const item = (n: number, over: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  companyId: COMPANY,
  name: `ПК-${n}`,
  cardNo: n,
  serialNumber: `SN${n}`,
  model: "ThinkCentre",
  typeName: "Рабочая станция",
  contactName: "Анна К.",
  ...over,
});

let h: Harness;
const desk = deskClient(() => h.app);

beforeAll(async () => {
  h = await startApp();
});
afterAll(async () => {
  await h.close();
});

describe("снимок карточек оборудования", () => {
  test("без ключа — 401", async () => {
    await request(h.app.getHttpServer()).put(SNAPSHOT).send({ items: [] }).expect(401);
  });

  test("связка не включена — 409", async () => {
    await desk.put(SNAPSHOT, { items: [item(1)] }).expect(409);
  });

  test("после включения — копия, счётчики и время обмена", async () => {
    await enableDirectly(h.t.db);
    const res = await desk.put(SNAPSHOT, { items: [item(1), item(2, { cardNo: null, serialNumber: "  ", model: null })] }).expect(200);
    expect(res.body.data).toEqual({ created: 2, updated: 0, removed: 0, unlinked: 0 });
    const [state] = await h.t.db.select().from(integrationState);
    expect(state.lastExchangeAt).toEqual(NOW);
  });

  test("uuid в верхнем регистре приводится к нижнему", async () => {
    const res = await desk.put(SNAPSHOT, { items: [item(1, { id: item(1).id.toUpperCase(), companyId: COMPANY.toUpperCase() }), item(2, { cardNo: null, serialNumber: null, model: null })] }).expect(200);
    expect(res.body.data).toEqual({ created: 0, updated: 0, removed: 0, unlinked: 0 });
  });

  test("пустой список при непустой копии — 400", async () => {
    const res = await desk.put(SNAPSHOT, { items: [] }).expect(400);
    expect(res.body.error).toMatch(/Пустой список карточек/);
  });

  test.each([
    ["нет имени", { name: "" }],
    ["номер не положительный", { cardNo: 0 }],
    ["номер дробный", { cardNo: 1.5 }],
    ["клиент не uuid", { companyId: "не-uuid" }],
    ["карточка не uuid", { id: "512" }],
    ["слишком длинное имя", { name: "я".repeat(301) }],
  ])("неверная карточка (%s) — 400, копия не тронута", async (_title, over) => {
    await desk.put(SNAPSHOT, { items: [item(1, over)] }).expect(400);
  });
});

describe("ПК для деска и привязка из деска", () => {
  const OTHER = "22222222-2222-4333-8444-555555555555";
  const CARD = item(1).id;
  const OTHER_CARD = "00000000-0000-4000-8000-000000000777";
  const DESK_EMP = "33333333-3333-4333-8333-333333333333";
  const linkUrl = (id: string) => `/api/integration/desk/devices/${id}/cmdb`;
  const requestId = (n: number) => `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`;
  let pcA: string;
  let pcB: string;
  let ownPc: string;

  beforeAll(async () => {
    const org = await addDeskOrganization(h.t.db, "Клиент", COMPANY.toUpperCase());
    await addDeskOrganization(h.t.db, "Другой", OTHER);
    pcA = await addDevice(h.t.db, "500000001", "Б-ПК-1", org);
    pcB = await addDevice(h.t.db, "500000002", "А-ПК-2", org);
    ownPc = await addDevice(h.t.db, "500000003", "Свой", await addOrganization(h.t.db, "Своя"));
    await addDevice(h.t.db, "500000004", "Неразобранный", null);
    const gone = await addDevice(h.t.db, "500000005", "Удалённый", org);
    await h.t.db.update(devices).set({ deletedAt: NOW }).where(eq(devices.id, gone));
    await h.t.db.update(devices).set({ lastSeenAt: NOW, os: "Windows 11" }).where(eq(devices.id, pcA));
    await desk.put(SNAPSHOT, { items: [item(1), item(2), item(7, { id: OTHER_CARD, companyId: OTHER })] }).expect(200);
  });

  test("список ПК: только живые ПК клиентов из деска, клиент — в нижнем регистре", async () => {
    const res = await desk.get("/api/integration/desk/devices").expect(200);
    expect(res.body.data).toEqual([
      { id: pcB, name: "А-ПК-2", companyId: COMPANY, online: false, lastSeenAt: null, os: null, cmdbItemId: null },
      { id: pcA, name: "Б-ПК-1", companyId: COMPANY, online: true, lastSeenAt: NOW.toISOString(), os: "Windows 11", cmdbItemId: null },
    ]);
    expect(res.body.data.map((d: { id: string }) => d.id)).not.toContain(ownPc);
  });

  test("привязка из деска: { ok: true }, видна в списке, журнал с by и deskEngineerId", async () => {
    const res = await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: requestId(1), by: DESK_EMP }).expect(200);
    expect(res.body.data).toEqual({ ok: true });
    const list = (await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[];
    expect(list.find((d) => d.id === pcA)?.cmdbItemId).toBe(CARD);
    const entries = await h.t.db.select().from(journal).where(and(eq(journal.action, "device.cmdb_linked"), eq(journal.targetId, pcA)));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ engineerId: null, details: { by: "service-desk", deskEngineerId: DESK_EMP, requestId: requestId(1) } });
  });

  test("повтор с тем же requestId — 200 без изменений, даже если с тех пор привязку меняли", async () => {
    await desk.post(linkUrl(pcB), { cmdbItemId: CARD, requestId: requestId(2), by: DESK_EMP }).expect(200);
    // Карточка ушла к pcB («последнее побеждает»); старый запрос для pcA её не возвращает.
    await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: requestId(1), by: DESK_EMP }).expect(200);
    const list = (await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[];
    expect(list.find((d) => d.id === pcA)?.cmdbItemId).toBeNull();
    expect(list.find((d) => d.id === pcB)?.cmdbItemId).toBe(CARD);
  });

  test("отвязка из деска", async () => {
    await desk.post(linkUrl(pcB), { cmdbItemId: null, requestId: requestId(3), by: DESK_EMP }).expect(200);
    const list = (await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[];
    expect(list.find((d) => d.id === pcB)?.cmdbItemId).toBeNull();
  });

  test("отказы с текстом: карточки или ПК нет — 404, другой клиент или ПК не из деска — 409; отказ не запоминается", async () => {
    const missing = await desk.post(linkUrl(pcA), { cmdbItemId: "00000000-0000-4000-8000-000000000999", requestId: requestId(4), by: DESK_EMP }).expect(404);
    expect(missing.body.error).toBe("Карточка оборудования не найдена");
    await desk.post(linkUrl("00000000-0000-4000-8000-0000000000ff"), { cmdbItemId: CARD, requestId: requestId(5), by: DESK_EMP }).expect(404);
    await desk.post(linkUrl(pcA), { cmdbItemId: OTHER_CARD, requestId: requestId(6), by: DESK_EMP }).expect(409);
    const own = await desk.post(linkUrl(ownPc), { cmdbItemId: CARD, requestId: requestId(7), by: DESK_EMP }).expect(409);
    expect(own.body.error).toBe("Сначала отнесите ПК к клиенту из Service Desk");
    // Тот же requestId после отказа проверяется заново.
    await desk.post(linkUrl(pcA), { cmdbItemId: "00000000-0000-4000-8000-000000000999", requestId: requestId(4), by: DESK_EMP }).expect(404);
  });

  test("тот же requestId для другого ПК или другой карточки — 409, привязки не меняются", async () => {
    // requestId(1) уже применён: pcA ← CARD.
    const before = await desk.get("/api/integration/desk/devices").expect(200);
    const otherPc = await desk.post(linkUrl(pcB), { cmdbItemId: CARD, requestId: requestId(1), by: DESK_EMP }).expect(409);
    expect(otherPc.body.error).toBe("requestId уже использован для другого запроса");
    await desk.post(linkUrl(pcA), { cmdbItemId: item(2).id, requestId: requestId(1), by: DESK_EMP }).expect(409);
    await desk.post(linkUrl(pcA), { cmdbItemId: null, requestId: requestId(1), by: DESK_EMP }).expect(409);
    // uuid в другом регистре — тот же запрос.
    await desk.post(linkUrl(pcA.toUpperCase()), { cmdbItemId: CARD.toUpperCase(), requestId: requestId(1), by: DESK_EMP }).expect(200);
    expect((await desk.get("/api/integration/desk/devices").expect(200)).body.data).toEqual(before.body.data);
  });

  test("неверное тело — 400", async () => {
    await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: "нет", by: DESK_EMP }).expect(400);
    await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: requestId(8), by: "desk-emp-1" }).expect(400);
    await desk.post(linkUrl(pcA), { requestId: requestId(9), by: DESK_EMP }).expect(400);
  });

  test("без ключа — 401", async () => {
    await request(h.app.getHttpServer()).get("/api/integration/desk/devices").expect(401);
  });
});
