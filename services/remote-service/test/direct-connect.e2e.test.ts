import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { desc, eq } from "drizzle-orm";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { devices, engineers, journal } from "../src/db/schema";
import { ENGINE_PASS_ISSUER, EnginePassClient, type EnginePassIssuer } from "../src/devices/engine-sync/engine-pass-client";
import { ConsentWatcher, ENGINE_PASS_STATE_READER } from "../src/sessions/consent-watcher";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";
import { addDevice, addOrganization } from "./fixtures";

const PASSWORD = "пароль-для-тестов-1";
const CODE = "Qw3Er5Ty";

let t: TestDb;
let app: INestApplication;
let cookie: string;
let bound: string;
let unassigned: string;
const issued: string[] = [];

const fakeIssuer: EnginePassIssuer = {
  issuePass: async (engineId, options) => {
    issued.push(engineId);
    return {
      code: CODE,
      expiresAt: new Date(Date.now() + 120_000),
      passId: "pass-e2e",
      consentRequired: options?.consentEngineer !== undefined,
    };
  },
};

async function loginAs(target: INestApplication, login: string): Promise<string> {
  const res = await request(target.getHttpServer()).post("/api/auth/login").send({ login, password: PASSWORD }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values({ login: "worker", name: "Иван", passwordHash: await hashPassword(PASSWORD) });
  const org = await addOrganization(t.db, "Ромашка");
  bound = await addDevice(t.db, "100200300", "БУХ-01", org);
  unassigned = await addDevice(t.db, "900800700", "Новый", null);
  await t.db.update(devices).set({ lastSeenAt: new Date() });

  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(t.db, testConfig())] })
    .overrideProvider(ENGINE_PASS_ISSUER)
    .useValue(fakeIssuer)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.init();
  cookie = await loginAs(app, "worker");
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("без входа — 401", async () => {
  await request(app.getHttpServer()).post(`/api/devices/${bound}/connect`).send({}).expect(401);
});

test("привязанный ПК: пропуск и сеанс, код только в ответе", async () => {
  const res = await request(app.getHttpServer())
    .post(`/api/devices/${bound}/connect`)
    .set("Cookie", cookie)
    .send({ ticket: "SD-42" })
    .expect(201);
  expect(res.body).toMatchObject({
    success: true,
    error: null,
    data: {
      engineId: "100200300",
      pass: `invite:${CODE}`,
      expiresAt: expect.any(String),
      session: { deviceId: bound, deviceName: "БУХ-01", organizationName: "Ромашка", engineerName: "Иван", ticket: "SD-42" },
      consentRequired: false,
    },
  });
  expect(issued).toEqual(["100200300"]);
  const entries = await t.db.select().from(journal).where(eq(journal.targetId, bound)).orderBy(desc(journal.id));
  expect(entries[0].action).toBe("device.direct_pass_issued");
  expect(JSON.stringify(entries)).not.toContain(CODE);
});

test("тело можно не присылать; повтор при незакрытом сеансе — тот же сеанс, reused в журнале", async () => {
  const server = app.getHttpServer();
  const first = await request(server).post(`/api/devices/${bound}/connect`).set("Cookie", cookie).expect(201);
  const again = await request(server).post(`/api/devices/${bound}/connect`).set("Cookie", cookie).send({}).expect(201);
  expect(again.body.data.session.id).toBe(first.body.data.session.id);
  expect(again.body.data.pass).toBe(`invite:${CODE}`);
  const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, bound)).orderBy(desc(journal.id)).limit(1);
  expect(entry).toMatchObject({ action: "device.direct_pass_issued", details: { sessionId: first.body.data.session.id, reused: true } });

  // Четвёртый пропуск к тому же ПК за 2 минуты (с учётом теста выше) — лимит пары «инженер + устройство».
  await request(server).post(`/api/sessions/${first.body.data.session.id}/end`).set("Cookie", cookie).expect(200);
  const limited = await request(server).post(`/api/devices/${bound}/connect`).set("Cookie", cookie).expect(429);
  expect(limited.body).toEqual({
    success: false,
    data: null,
    error: "Слишком часто — подождите минуту или введите пароль",
    code: "rate-limited-device",
  });
});

test("у ПК «всегда спрашивать» — в ответе consentRequired: true", async () => {
  const org = await addOrganization(t.db, "Строгий клиент");
  const strict = await addDevice(t.db, "100200301", "КАССА-01", org);
  await t.db.update(devices).set({ lastSeenAt: new Date(), consentOverride: "ask" }).where(eq(devices.id, strict));
  const res = await request(app.getHttpServer()).post(`/api/devices/${strict}/connect`).set("Cookie", cookie).expect(201);
  expect(res.body.data.consentRequired).toBe(true);
});

test("не привязан — 403 с понятным текстом", async () => {
  const res = await request(app.getHttpServer()).post(`/api/devices/${unassigned}/connect`).set("Cookie", cookie).send({}).expect(403);
  expect(res.body).toEqual({
    success: false,
    data: null,
    error: "ПК не привязан к клиенту — подключайтесь по ID и паролю",
    code: "not-assigned",
  });
});

test("неверные данные — 400, нет устройства — 404", async () => {
  const server = app.getHttpServer();
  await request(server).post("/api/devices/не-uuid/connect").set("Cookie", cookie).send({}).expect(400);
  await request(server).post(`/api/devices/${bound}/connect`).set("Cookie", cookie).send({ unattended: "да" }).expect(400);
  await request(server)
    .post("/api/devices/00000000-0000-4000-8000-000000000000/connect")
    .set("Cookie", cookie)
    .send({})
    .expect(404);
});

test("без служебного ключа в настройках — 503", async () => {
  const plain = await createApp(t.db, testConfig({ ENGINE_ADMIN_URL: "https://engine.example.test:9100" }), { logger: false });
  try {
    const res = await request(plain.getHttpServer())
      .post(`/api/devices/${bound}/connect`)
      .set("Cookie", await loginAs(plain, "worker"))
      .send({})
      .expect(503);
    expect(res.body.error).toContain("выключено на сервере");
    // Без ключа и проверка согласия выключена.
    await expect(plain.get(ConsentWatcher).runOnce()).resolves.toBeNull();
  } finally {
    await plain.close();
  }
});

test("с ключом в настройках поднимается настоящий клиент сервера соединения", async () => {
  const configured = await createApp(
    t.db,
    testConfig({ ENGINE_ADMIN_URL: "https://engine.invalid:9100", ENGINE_SERVICE_TOKEN: "k".repeat(32) }),
    { logger: false },
  );
  try {
    expect(configured.get(ENGINE_PASS_ISSUER)).toBeInstanceOf(EnginePassClient);
    expect(configured.get(ENGINE_PASS_STATE_READER)).toBeInstanceOf(EnginePassClient);
  } finally {
    await configured.close();
  }
});
