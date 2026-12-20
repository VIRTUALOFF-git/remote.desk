import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { integrationState, organizations } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, liveDeskCount, NOW, startApp } from "./desk-harness";

// Предохранитель сверки: пустой или подозрительно короткий список из деска не удаляет клиентов.
const SNAPSHOT = "/api/integration/desk/companies/snapshot";
const TOTAL = 1000;
const all = Array.from({ length: TOTAL }, (_, i) => ({ id: randomUUID(), name: `Клиент ${String(i).padStart(4, "0")}` }));

let h: Harness;
const desk = deskClient(() => h.app);

beforeAll(async () => {
  h = await startApp();
  await enableDirectly(h.t.db);
});
afterAll(async () => {
  await h.close();
});

test("при малом числе клиентов сверка удаляет 4 из 5", async () => {
  const five = all.slice(0, 5).map((c) => ({ ...c, active: true }));
  await desk.put("/api/integration/desk/companies", { companies: five }).expect(200);
  const res = await desk.post(SNAPSHOT, { companies: [all[0]] }).expect(200);
  expect(res.body.data).toEqual({ created: 0, updated: 0, removed: 4 });
  expect(await liveDeskCount(h.t.db)).toBe(1);
});

test("полный список возвращает удалённых и добавляет новых", async () => {
  const res = await desk.post(SNAPSHOT, { companies: all }).expect(200);
  expect(res.body.data).toEqual({ created: TOTAL - 5, updated: 4, removed: 0 });
  expect(await liveDeskCount(h.t.db)).toBe(TOTAL);
});

test("пустой список при живых клиентах — 409, ничего не удалено, отметка связи есть", async () => {
  await h.t.db.update(integrationState).set({ lastExchangeAt: null }).where(eq(integrationState.id, 1));
  const res = await desk.post(SNAPSHOT, { companies: [] }).expect(409);
  expect(res.body.error).toBe("Пустой список клиентов из Service Desk — сверка отменена");
  expect(await liveDeskCount(h.t.db)).toBe(TOTAL);
  const [state] = await h.t.db.select().from(integrationState).where(eq(integrationState.id, 1));
  expect(state.lastExchangeAt).toEqual(NOW);
});

test("сверка, удаляющая больше 20%, — 409, вся сверка откатывается", async () => {
  const kept = all.slice(0, 799).map((c, i) => (i === 0 ? { ...c, name: "Переименован" } : c));
  const res = await desk.post(SNAPSHOT, { companies: kept }).expect(409);
  expect(res.body.error).toBe("Сверка удалила бы 201 клиентов из 1000 — отменено, проверьте Service Desk");
  expect(await liveDeskCount(h.t.db)).toBe(TOTAL);
  const [first] = await h.t.db.select().from(organizations).where(eq(organizations.externalId, all[0].id));
  expect(first.name).toBe(all[0].name);
});

test("сверка, удаляющая ровно 20%, проходит", async () => {
  const res = await desk.post(SNAPSHOT, { companies: all.slice(0, 800) }).expect(200);
  expect(res.body.data).toEqual({ created: 0, updated: 0, removed: 200 });
});
