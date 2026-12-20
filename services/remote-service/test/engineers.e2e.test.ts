import { testConfig } from "./config";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;
let adminCookie: string;
let engineerCookie: string;

async function loginAs(login: string, password: string): Promise<string> {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login, password }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values([
    { login: "boss", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-босса-1") },
    { login: "worker", name: "Инженер", role: "engineer", passwordHash: await hashPassword("пароль-рабочий") },
  ]);
  app = await createApp(t.db, testConfig({ COOKIE_SECURE: false }), { logger: false });
  adminCookie = await loginAs("boss", "пароль-босса-1");
  engineerCookie = await loginAs("worker", "пароль-рабочий");
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("без входа — 401, инженер — 403", async () => {
  await request(app.getHttpServer()).get("/api/engineers").expect(401);
  const res = await request(app.getHttpServer()).get("/api/engineers").set("Cookie", engineerCookie).expect(403);
  expect(res.body.error).toBe("Недостаточно прав");
  await request(app.getHttpServer())
    .post("/api/engineers")
    .set("Cookie", engineerCookie)
    .send({ login: "hacker", name: "X", role: "admin", password: "пароль-хакера-1" })
    .expect(403);
});

test("список в форме договора: EngineerView без хеша пароля", async () => {
  const res = await request(app.getHttpServer()).get("/api/engineers").set("Cookie", adminCookie).expect(200);
  expect(res.body.success).toBe(true);
  const boss = res.body.data.find((e: { login: string }) => e.login === "boss");
  expect(Object.keys(boss).sort()).toEqual(["active", "createdAt", "id", "login", "name", "role", "source"]);
  expect(boss).toMatchObject({ name: "Админ", role: "admin", active: true });
});

test("админ создаёт, меняет и сбрасывает пароль", async () => {
  const server = app.getHttpServer();
  const created = await request(server)
    .post("/api/engineers")
    .set("Cookie", adminCookie)
    .send({ login: "novikov", name: "Новиков", role: "senior", password: "пароль-новикова" })
    .expect(201);
  expect(created.body.data).toMatchObject({ login: "novikov", role: "senior", active: true });
  const id = created.body.data.id as string;

  const updated = await request(server).patch(`/api/engineers/${id}`).set("Cookie", adminCookie).send({ role: "engineer" }).expect(200);
  expect(updated.body.data.role).toBe("engineer");

  const reset = await request(server)
    .post(`/api/engineers/${id}/password`)
    .set("Cookie", adminCookie)
    .send({ password: "другой-пароль-1" })
    .expect(200);
  expect(reset.body).toEqual({ success: true, data: null, error: null });
  await loginAs("novikov", "другой-пароль-1");

  const list = await request(server).get("/api/engineers").set("Cookie", adminCookie).expect(200);
  expect(list.body.data.map((e: { login: string }) => e.login)).toContain("novikov");
});

test("занятый логин — 409", async () => {
  const res = await request(app.getHttpServer())
    .post("/api/engineers")
    .set("Cookie", adminCookie)
    .send({ login: "worker", name: "Двойник", role: "engineer", password: "пароль-двойника" })
    .expect(409);
  expect(res.body.error).toContain("уже занят");
});

test("неверный id, пустое изменение, короткий пароль — 400", async () => {
  const server = app.getHttpServer();
  await request(server).patch("/api/engineers/not-a-uuid").set("Cookie", adminCookie).send({ name: "X" }).expect(400);
  await request(server).post("/api/engineers/not-a-uuid/password").set("Cookie", adminCookie).send({ password: "пароль-новый-1" }).expect(400);
  const list = await request(server).get("/api/engineers").set("Cookie", adminCookie);
  const worker = list.body.data.find((e: { login: string }) => e.login === "worker");
  await request(server).patch(`/api/engineers/${worker.id}`).set("Cookie", adminCookie).send({}).expect(400);
  await request(server).post(`/api/engineers/${worker.id}/password`).set("Cookie", adminCookie).send({ password: "short" }).expect(400);
});

test("неизвестный инженер — 404", async () => {
  await request(app.getHttpServer())
    .patch("/api/engineers/00000000-0000-4000-8000-000000000000")
    .set("Cookie", adminCookie)
    .send({ name: "X" })
    .expect(404);
});

test("админ не может выключить себя — 400; выключенный инженер теряет вход", async () => {
  const server = app.getHttpServer();
  const me = await request(server).get("/api/auth/me").set("Cookie", adminCookie);
  await request(server).patch(`/api/engineers/${me.body.data.id}`).set("Cookie", adminCookie).send({ active: false }).expect(400);

  const list = await request(server).get("/api/engineers").set("Cookie", adminCookie);
  const worker = list.body.data.find((e: { login: string }) => e.login === "worker");
  await request(server).patch(`/api/engineers/${worker.id}`).set("Cookie", adminCookie).send({ active: false }).expect(200);
  await request(server).get("/api/auth/me").set("Cookie", engineerCookie).expect(401);
});
