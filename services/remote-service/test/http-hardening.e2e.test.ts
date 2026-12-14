import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";

// Запросы с телом — только JSON: форма с чужого (или соседнего) сайта не дойдёт до сервиса,
// а запрос fetch с JSON из чужого источника браузер без разрешения CORS не отправит.
let t: TestDb;
let app: INestApplication;

beforeAll(async () => {
  t = await createTestDb();
  await t.db
    .insert(engineers)
    .values({ login: "boss", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-босса-1") });
  app = await createApp(t.db, testConfig({ COOKIE_SECURE: false }), { logger: false });
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("вход формой (urlencoded) — 415 в формате API", async () => {
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .type("form")
    .send("login=boss&password=пароль-босса-1")
    .expect(415);
  expect(res.body).toEqual({ success: false, data: null, error: expect.stringContaining("JSON") });
});

test("изменение с телом text/plain — 415", async () => {
  await request(app.getHttpServer())
    .post("/api/auth/login")
    .set("Content-Type", "text/plain")
    .send(JSON.stringify({ login: "boss", password: "пароль-босса-1" }))
    .expect(415);
});

test("POST без тела (выход) проходит без Content-Type", async () => {
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ login: "boss", password: "пароль-босса-1" })
    .expect(200);
  const cookie = String(login.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  await request(app.getHttpServer()).post("/api/auth/logout").set("Cookie", cookie).expect(200);
});

test("битый JSON — 400 в формате API, без подробностей", async () => {
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .set("Content-Type", "application/json")
    .send('{"login": "boss",')
    .expect(400);
  expect(res.body).toEqual({ success: false, data: null, error: "Неверный JSON в запросе" });
});

test("слишком большое тело — 413 в формате API", async () => {
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .set("Content-Type", "application/json")
    .send(JSON.stringify({ login: "boss", password: "x".repeat(200 * 1024) }))
    .expect(413);
  expect(res.body).toEqual({ success: false, data: null, error: expect.any(String) });
});

test("нет заголовка X-Powered-By", async () => {
  const res = await request(app.getHttpServer()).get("/api/health").expect(200);
  expect(res.headers["x-powered-by"]).toBeUndefined();
});
