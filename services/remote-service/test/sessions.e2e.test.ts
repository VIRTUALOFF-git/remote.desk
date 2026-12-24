import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";
import { addDevice, addOrganization } from "./fixtures";

let t: TestDb;
let app: INestApplication;
let workerCookie: string;
let seniorCookie: string;
let workstation: string;
let server: string;

const PASSWORD = "пароль-для-тестов-1";

async function loginAs(login: string): Promise<string> {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login, password: PASSWORD }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  t = await createTestDb();
  const passwordHash = await hashPassword(PASSWORD);
  await t.db.insert(engineers).values([
    { login: "worker", name: "Иван", passwordHash },
    { login: "senior", name: "Старший", role: "senior", passwordHash },
  ]);
  const org = await addOrganization(t.db, "Ромашка", { serversUnattended: true });
  workstation = await addDevice(t.db, "111", "БУХ-01", org);
  server = await addDevice(t.db, "222", "SRV-01", org, "server");
  app = await createApp(t.db, testConfig(), { logger: false });
  workerCookie = await loginAs("worker");
  seniorCookie = await loginAs("senior");
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("без входа — 401", async () => {
  await request(app.getHttpServer()).get("/api/sessions").expect(401);
});

test("начало → список → конец → повторный конец 409", async () => {
  const server_ = app.getHttpServer();
  const started = await request(server_)
    .post("/api/sessions")
    .set("Cookie", workerCookie)
    .send({ deviceId: workstation, ticket: "SD-7" })
    .expect(201);
  expect(started.body).toMatchObject({
    success: true,
    data: { deviceName: "БУХ-01", organizationName: "Ромашка", engineerName: "Иван", kind: "agent", ticket: "SD-7" },
  });
  const id = started.body.data.id as string;

  const list = await request(server_).get(`/api/sessions?deviceId=${workstation}&limit=5`).set("Cookie", workerCookie).expect(200);
  expect(list.body.data.map((s: { id: string }) => s.id)).toContain(id);

  const ended = await request(server_)
    .post(`/api/sessions/${id}/end`)
    .set("Cookie", workerCookie)
    .send({ billMinutes: 15, note: "Готово" })
    .expect(200);
  // billMinutes от консоли больше не принимается: минуты считает сервер (сеанс короче 5 минут — 5).
  expect(ended.body.data).toMatchObject({ billMinutes: 5, billCapped: false, note: "Готово", deskState: "own_account" });
  expect(ended.body.data.endedAt).toEqual(expect.any(String));

  const again = await request(server_).post(`/api/sessions/${id}/end`).set("Cookie", workerCookie).expect(409);
  expect(again.body).toEqual({ success: false, data: null, error: "Сеанс уже закончен" });
});

test("без присмотра: инженер — 403, старший — 201", async () => {
  const res = await request(app.getHttpServer())
    .post("/api/sessions")
    .set("Cookie", workerCookie)
    .send({ deviceId: server, unattended: true })
    .expect(403);
  expect(res.body.error).toContain("старшему");
  await request(app.getHttpServer())
    .post("/api/sessions")
    .set("Cookie", seniorCookie)
    .send({ deviceId: server, unattended: true })
    .expect(201);
});

test("неверные данные — 400", async () => {
  const server_ = app.getHttpServer();
  await request(server_).post("/api/sessions").set("Cookie", workerCookie).send({ deviceId: "не-uuid" }).expect(400);
  await request(server_).post("/api/sessions/не-uuid/end").set("Cookie", workerCookie).send({}).expect(400);
  await request(server_).get("/api/sessions?limit=201").set("Cookie", workerCookie).expect(400);
  await request(server_).get("/api/sessions?from=вчера").set("Cookie", workerCookie).expect(400);
  await request(server_)
    .post(`/api/sessions/${workstation}/end`)
    .set("Cookie", workerCookie)
    .send({ note: "я".repeat(2001) })
    .expect(400);
});

test("список по времени и без тела у конца", async () => {
  const server_ = app.getHttpServer();
  const started = await request(server_).post("/api/sessions").set("Cookie", workerCookie).send({ deviceId: workstation }).expect(201);
  await request(server_).post(`/api/sessions/${started.body.data.id}/end`).set("Cookie", workerCookie).expect(200);
  const future = await request(server_)
    .get("/api/sessions?from=2999-01-01T00:00:00Z")
    .set("Cookie", workerCookie)
    .expect(200);
  expect(future.body.data).toEqual([]);
  const past = await request(server_)
    .get("/api/sessions?to=2000-01-01T00:00:00.000Z")
    .set("Cookie", workerCookie)
    .expect(200);
  expect(past.body.data).toEqual([]);
});

test("старая вкладка консоли шлёт billMinutes — поле молча отбрасывается, сеанс заканчивается", async () => {
  const server_ = app.getHttpServer();
  const started = await request(server_).post("/api/sessions").set("Cookie", workerCookie).send({ deviceId: workstation }).expect(201);
  const ended = await request(server_)
    .post(`/api/sessions/${started.body.data.id}/end`)
    .set("Cookie", workerCookie)
    .send({ billMinutes: -5 })
    .expect(200);
  expect(ended.body.data.billMinutes).toBe(5);
});
