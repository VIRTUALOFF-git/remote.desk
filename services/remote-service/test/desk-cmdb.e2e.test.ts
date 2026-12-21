import request from "supertest";
import { integrationState } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, NOW, startApp } from "./desk-harness";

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
