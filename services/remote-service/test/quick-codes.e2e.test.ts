import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;
let cookie: string;
const PASSWORD = "пароль-для-тестов-1";

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values({ login: "ivanov", name: "Иван Иванов", passwordHash: await hashPassword(PASSWORD) });
  app = await createApp(t.db, testConfig(), { logger: false });
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login: "ivanov", password: PASSWORD }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("выдать код может только вошедший", async () => {
  await request(app.getHttpServer()).post("/api/quick-codes").send({}).expect(401);
  await request(app.getHttpServer()).get("/api/quick-codes/active").expect(401);
});

test("выдача → живые коды → ввод без входа → код погашен", async () => {
  const server = app.getHttpServer();
  const issued = await request(server).post("/api/quick-codes").set("Cookie", cookie).send({ ticket: "SD-3" }).expect(201);
  expect(issued.body.data).toEqual({
    id: expect.any(String),
    code: expect.stringMatching(/^\d{6}$/),
    ticket: "SD-3",
    expiresAt: expect.any(String),
  });

  const active = await request(server).get("/api/quick-codes/active").set("Cookie", cookie).expect(200);
  expect(active.body.data).toEqual([{ id: issued.body.data.id, ticket: "SD-3", expiresAt: issued.body.data.expiresAt }]);

  const redeemed = await request(server).post("/api/quick-codes/redeem").send({ code: issued.body.data.code }).expect(200);
  expect(redeemed.body).toEqual({
    success: true,
    data: { sessionId: expect.any(String), engineerName: "Иван Иванов" },
    error: null,
  });

  const sessions = await request(server).get("/api/sessions").set("Cookie", cookie).expect(200);
  expect(sessions.body.data[0]).toMatchObject({
    id: redeemed.body.data.sessionId,
    kind: "one-time",
    deviceId: null,
    deviceName: null,
    ticket: "SD-3",
  });

  const after = await request(server).get("/api/quick-codes/active").set("Cookie", cookie).expect(200);
  expect(after.body.data).toEqual([]);
  await request(server).post("/api/quick-codes/redeem").send({ code: issued.body.data.code }).expect(404);
});

test("выдача без тела — код без заявки", async () => {
  const res = await request(app.getHttpServer()).post("/api/quick-codes").set("Cookie", cookie).expect(201);
  expect(res.body.data.ticket).toBeNull();
});

test("неверный вид кода — 400", async () => {
  await request(app.getHttpServer()).post("/api/quick-codes/redeem").send({ code: "12ab56" }).expect(400);
  await request(app.getHttpServer()).post("/api/quick-codes/redeem").send({}).expect(400);
});

test("больше 10 попыток с адреса — 429", async () => {
  const server = app.getHttpServer();
  // Счётчик адреса общий для файла: часть попыток уже набрана выше.
  let last = 0;
  for (let i = 0; i < 11; i += 1) {
    last = (await request(server).post("/api/quick-codes/redeem").send({ code: "000000" })).status;
  }
  expect(last).toBe(429);
  const res = await request(server).post("/api/quick-codes/redeem").send({ code: "000000" }).expect(429);
  expect(res.body.error).toContain("15 минут");
});
