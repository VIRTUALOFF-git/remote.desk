import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;

beforeAll(async () => {
  t = await createTestDb();
  await t.db
    .insert(engineers)
    .values({ login: "petrov", name: "Пётр Петров", passwordHash: await hashPassword("пароль-петра-1") });
  app = await createApp(t.db, { DATABASE_URL: "postgres://u:u@localhost:5432/u", PORT: 1, COOKIE_SECURE: true }, { logger: false });
});
afterAll(async () => {
  await app.close();
  await t.close();
});

const cookieOf = (res: request.Response): string => String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];

test("здоровье без входа", async () => {
  const res = await request(app.getHttpServer()).get("/api/health").expect(200);
  expect(res.body).toEqual({ success: true, data: { status: "ok" }, error: null });
});

test("без входа — 401 по-русски", async () => {
  const res = await request(app.getHttpServer()).get("/api/auth/me").expect(401);
  expect(res.body).toEqual({ success: false, data: null, error: "Войдите в систему" });
});

test("неизвестный токен — 401", async () => {
  await request(app.getHttpServer()).get("/api/auth/me").set("Cookie", "vo_session=unknown-token").expect(401);
});

test("неверный пароль — 401", async () => {
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ login: "petrov", password: "не-тот" })
    .expect(401);
  expect(res.body.error).toBe("Неверный логин или пароль");
});

test("пустое тело — 400 с полями", async () => {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({}).expect(400);
  expect(res.body.error).toContain("login");
});

test("неизвестный путь — 404 в едином виде", async () => {
  const res = await request(app.getHttpServer()).get("/api/nothing-here").set("Cookie", "vo_session=x").expect(404);
  expect(res.body).toMatchObject({ success: false, data: null });
});

test("вход → кто я → выход", async () => {
  const server = app.getHttpServer();
  const login = await request(server)
    .post("/api/auth/login")
    .send({ login: "petrov", password: "пароль-петра-1" })
    .expect(200);
  expect(login.body.data).toMatchObject({ login: "petrov", role: "engineer" });
  expect(String(login.headers["set-cookie"]?.[0])).toContain("HttpOnly");
  const cookie = cookieOf(login);

  const me = await request(server).get("/api/auth/me").set("Cookie", cookie).expect(200);
  expect(me.body.data).toMatchObject({ login: "petrov", name: "Пётр Петров" });

  const out = await request(server).post("/api/auth/logout").set("Cookie", cookie).expect(200);
  expect(String(out.headers["set-cookie"]?.[0])).toContain("Max-Age=0");
  await request(server).get("/api/auth/me").set("Cookie", cookie).expect(401);
});

test("после 5 неудач с адреса — 429", async () => {
  const server = app.getHttpServer();
  // Счётчик адреса общий для всего файла: часть неудач уже набрана выше.
  for (let i = 0; i < 5; i += 1) {
    await request(server).post("/api/auth/login").send({ login: "kto-to", password: "не-тот" });
  }
  const res = await request(server)
    .post("/api/auth/login")
    .send({ login: "petrov", password: "пароль-петра-1" })
    .expect(429);
  expect(res.body.error).toContain("15 минут");
});
