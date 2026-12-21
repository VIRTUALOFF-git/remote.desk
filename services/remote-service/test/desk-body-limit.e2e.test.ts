import { randomUUID } from "node:crypto";
import request from "supertest";
import { enableDirectly, type Harness, KEY, startApp } from "./desk-harness";

// Полная сверка клиентов из деска приходит одним запросом: только ей — 1 МБ,
// остальным маршрутам (и остальному разделу деска) — 64 КБ, как прежде.
const TOO_LARGE = { success: false, data: null, error: "Запрос слишком большой" };

let h: Harness;
const post = (url: string) => request(h.app.getHttpServer()).post(url).set("Authorization", `Bearer ${KEY}`);

beforeAll(async () => {
  h = await startApp();
  await enableDirectly(h.t.db);
});
afterAll(async () => {
  await h.close();
});

test("сверка на 1000 клиентов (больше 64 КБ) проходит", async () => {
  const companies = Array.from({ length: 1000 }, (_, i) => ({ id: randomUUID(), name: `Клиент ${String(i).padStart(4, "0")}` }));
  expect(Buffer.byteLength(JSON.stringify({ companies }))).toBeGreaterThan(64 * 1024);
  const res = await post("/api/integration/desk/companies/snapshot").send({ companies }).expect(200);
  expect(res.body.data).toEqual({ created: 1000, updated: 0, removed: 0 });
});

test("сверка на ~500 КБ доходит до проверки ключа (без ключа — 401, не 413)", async () => {
  const companies = Array.from({ length: 5000 }, (_, i) => ({ id: randomUUID(), name: `Клиент номер ${i}, полное имя` }));
  const size = Buffer.byteLength(JSON.stringify({ companies }));
  expect(size).toBeGreaterThan(400 * 1024);
  expect(size).toBeLessThan(1024 * 1024);
  await request(h.app.getHttpServer()).post("/api/integration/desk/companies/snapshot").send({ companies }).expect(401);
});

test("сверка больше 1 МБ — 413 в формате API", async () => {
  const res = await post("/api/integration/desk/companies/snapshot")
    .send({ companies: [{ id: randomUUID(), name: "x".repeat(1024 * 1024 + 1) }] })
    .expect(413);
  expect(res.body).toEqual(TOO_LARGE);
});

test("PUT companies с телом больше 64 КБ — 413", async () => {
  const companies = Array.from({ length: 1000 }, (_, i) => ({ id: randomUUID(), name: `Клиент ${i}`, active: true }));
  expect(Buffer.byteLength(JSON.stringify({ companies }))).toBeGreaterThan(64 * 1024);
  const res = await request(h.app.getHttpServer())
    .put("/api/integration/desk/companies")
    .set("Authorization", `Bearer ${KEY}`)
    .send({ companies })
    .expect(413);
  expect(res.body).toEqual(TOO_LARGE);
});

test("остальной раздел деска — тоже 64 КБ", async () => {
  const res = await post("/api/integration/desk/heartbeat")
    .send({ lastError: "x".repeat(100 * 1024) })
    .expect(413);
  expect(res.body).toEqual(TOO_LARGE);
});

test("раздел деска тоже принимает только JSON", async () => {
  await post("/api/integration/desk/heartbeat").type("form").send("lastError=x").expect(415);
});

test("обычный маршрут с телом больше 64 КБ — по-прежнему 413", async () => {
  const res = await request(h.app.getHttpServer())
    .post("/api/auth/login")
    .send({ login: "boss", password: "x".repeat(100 * 1024) })
    .expect(413);
  expect(res.body).toEqual(TOO_LARGE);
});

describe("список сотрудников из деска — тоже до 1 МБ", () => {
  const ROSTER = "/api/integration/desk/engineers/snapshot";
  const put = () => request(h.app.getHttpServer()).put(ROSTER).set("Authorization", `Bearer ${KEY}`);

  test("1000 сотрудников (больше 64 КБ) проходят", async () => {
    const engineers = Array.from({ length: 1000 }, (_, i) => ({
      id: randomUUID(),
      email: `employee-${i}@example.test`,
      name: `Сотрудник номер ${i}`,
      role: "engineer",
    }));
    expect(Buffer.byteLength(JSON.stringify({ engineers }))).toBeGreaterThan(64 * 1024);
    const res = await put().send({ engineers }).expect(200);
    expect(res.body.data).toEqual({ updated: 0, deactivated: 0 });
  });

  test("1000 сотрудников с полями предельной длины укладываются в 1 МБ (без ключа — 401, не 413)", async () => {
    const engineers = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i).padStart(200, "0"),
      email: `${"e".repeat(240)}@example.test`.slice(0, 254),
      name: "Я".repeat(200),
      role: "engineer",
    }));
    expect(Buffer.byteLength(JSON.stringify({ engineers }))).toBeLessThan(1024 * 1024);
    await request(h.app.getHttpServer()).put(ROSTER).send({ engineers }).expect(401);
  });

  test("больше 1 МБ — 413 в формате API", async () => {
    const res = await put()
      .send({ engineers: [{ id: "1", email: "a@example.test", name: "x".repeat(1024 * 1024 + 1), role: "engineer" }] })
      .expect(413);
    expect(res.body).toEqual(TOO_LARGE);
  });
});

describe("снимок карточек оборудования — до 8 МБ", () => {
  const CMDB = "/api/integration/desk/cmdb/snapshot";
  const COMPANY = "11111111-2222-4333-8444-555555555555";
  const typical = (i: number) => ({
    id: randomUUID(),
    companyId: COMPANY,
    name: `Рабочее место бухгалтерии ${i}`,
    cardNo: i + 1,
    serialNumber: `PF${String(i).padStart(8, "0")}`,
    model: "ThinkCentre M70q Gen 3",
    typeName: "Рабочая станция",
    contactName: "Иванова Анна Сергеевна",
  });

  test("2000 карточек (больше 64 КБ) проходят", async () => {
    const items = Array.from({ length: 2000 }, (_, i) => typical(i));
    expect(Buffer.byteLength(JSON.stringify({ items }))).toBeGreaterThan(64 * 1024);
    const res = await request(h.app.getHttpServer()).put(CMDB).set("Authorization", `Bearer ${KEY}`).send({ items }).expect(200);
    expect(res.body.data).toMatchObject({ created: 2000 });
  }, 30_000);

  test("20 000 карточек обычной длины укладываются в 8 МБ (без ключа — 401, не 413)", async () => {
    const items = Array.from({ length: 20_000 }, (_, i) => typical(i));
    const size = Buffer.byteLength(JSON.stringify({ items }));
    expect(size).toBeGreaterThan(1024 * 1024);
    expect(size).toBeLessThan(8 * 1024 * 1024);
    await request(h.app.getHttpServer()).put(CMDB).send({ items }).expect(401);
  }, 30_000);

  test("больше 8 МБ — 413 в формате API", async () => {
    const res = await request(h.app.getHttpServer())
      .put(CMDB)
      .set("Authorization", `Bearer ${KEY}`)
      .send({ items: [{ ...typical(0), name: "x".repeat(8 * 1024 * 1024 + 1) }] })
      .expect(413);
    expect(res.body).toEqual(TOO_LARGE);
  });
});
