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

test("без входа — 401", async () => {
  await request(app.getHttpServer()).get("/api/journal").expect(401);
});

test("вход виден в журнале с именем инженера", async () => {
  const res = await request(app.getHttpServer()).get("/api/journal?action=auth.login").set("Cookie", cookie).expect(200);
  expect(res.body.success).toBe(true);
  expect(res.body.data[0]).toMatchObject({ action: "auth.login", engineerName: "Иван Иванов", at: expect.any(String) });
});

test("листание и фильтры через параметры", async () => {
  const server = app.getHttpServer();
  await request(server).post("/api/quick-codes").set("Cookie", cookie).send({}).expect(201);
  const first = await request(server).get("/api/journal?limit=1").set("Cookie", cookie).expect(200);
  expect(first.body.data).toHaveLength(1);
  expect(first.body.data[0].action).toBe("quick_code.issued");
  const next = await request(server).get(`/api/journal?limit=1&before=${first.body.data[0].id}`).set("Cookie", cookie).expect(200);
  expect(next.body.data[0].action).toBe("auth.login");
  const filtered = await request(server)
    .get(`/api/journal?from=2000-01-01T00:00:00Z&to=2999-01-01T00:00:00Z&engineerId=${first.body.data[0].engineerId}`)
    .set("Cookie", cookie)
    .expect(200);
  expect(filtered.body.data.length).toBeGreaterThanOrEqual(2);
});

test("неверные параметры — 400", async () => {
  const server = app.getHttpServer();
  await request(server).get("/api/journal?limit=500").set("Cookie", cookie).expect(400);
  await request(server).get("/api/journal?before=abc").set("Cookie", cookie).expect(400);
  await request(server).get("/api/journal?engineerId=1").set("Cookie", cookie).expect(400);
});
