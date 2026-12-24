import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { desc, eq } from "drizzle-orm";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { hashPassword } from "../src/auth/password";
import { directPasses, engineers, journal, quickCodes } from "../src/db/schema";
import { ENGINE_PASS_ISSUER, type EnginePassIssuer, type IssuePassOptions } from "../src/devices/engine-sync/engine-pass-client";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";
import { addDevice, addOrganization } from "./fixtures";

// Разовая программа: клиент вводит код со своим ID → инженер видит ПК → «Открыть сеанс» (всегда с согласием).
const PASSWORD = "пароль-для-тестов-1";
const PASS = "Qw3Er5Ty";

let t: TestDb;
let app: INestApplication;
let cookie: string;
let otherCookie: string;
let engineSupportsConsent = true;
const issued: { engineId: string; options?: IssuePassOptions }[] = [];

const fakeIssuer: EnginePassIssuer = {
  issuePass: async (engineId, options) => {
    issued.push({ engineId, options });
    return {
      code: PASS,
      expiresAt: new Date(Date.now() + 120_000),
      passId: `pass-${issued.length}`,
      consentRequired: engineSupportsConsent && options?.askConsent === true,
    };
  },
};

const server = () => app.getHttpServer();

async function loginAs(login: string): Promise<string> {
  const res = await request(server()).post("/api/auth/login").send({ login, password: PASSWORD }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

async function issueCode(ticket?: string): Promise<{ id: string; code: string }> {
  const res = await request(server()).post("/api/quick-codes").set("Cookie", cookie).send(ticket ? { ticket } : {}).expect(201);
  return res.body.data;
}

const status = (id: string, as = cookie) => request(server()).get(`/api/quick-codes/${id}`).set("Cookie", as);
const connect = (id: string, as = cookie) => request(server()).post(`/api/quick-codes/${id}/connect`).set("Cookie", as).send({});
const redeem = (body: object) => request(server()).post("/api/quick-codes/redeem").send(body);

beforeAll(async () => {
  t = await createTestDb();
  const hash = await hashPassword(PASSWORD);
  await t.db.insert(engineers).values([
    { login: "worker", name: "Иван Петров", passwordHash: hash },
    { login: "other", name: "Пётр", passwordHash: hash },
  ]);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(t.db, testConfig())] })
    .overrideProvider(ENGINE_PASS_ISSUER)
    .useValue(fakeIssuer)
    .compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.init();
  cookie = await loginAs("worker");
  otherCookie = await loginAs("other");
});
afterAll(async () => {
  await app.close();
  await t.close();
});
beforeEach(() => {
  engineSupportsConsent = true;
});

describe("состояние кода для инженера", () => {
  test("без входа — 401, кривой id — 400, чужой или неизвестный — 404", async () => {
    const { id } = await issueCode();
    await request(server()).get(`/api/quick-codes/${id}`).expect(401);
    await status("не-uuid").expect(400);
    await status("00000000-0000-4000-8000-000000000000").expect(404);
    await status(id, otherCookie).expect(404);
  });

  test("ждёт клиента → клиент ввёл код с ID и именем ПК", async () => {
    const { id, code } = await issueCode("SD-7");
    const waiting = await status(id).expect(200);
    expect(waiting.body.data).toEqual({
      id,
      ticket: "SD-7",
      expiresAt: expect.any(String),
      state: "waiting",
      engineId: null,
      hostname: null,
      sessionId: null,
      registeredAs: null,
    });

    const redeemed = await redeem({ code, engineId: "123456789", hostname: "BUH-01" }).expect(200);
    expect(redeemed.body.data).toEqual({ sessionId: expect.any(String), engineerName: "Иван Петров" });

    const after = await status(id).expect(200);
    expect(after.body.data).toMatchObject({
      state: "redeemed",
      engineId: "123456789",
      hostname: "BUH-01",
      sessionId: redeemed.body.data.sessionId,
    });
  });

  test("истёкший невведённый код — expired", async () => {
    const { id } = await issueCode();
    await t.db.update(quickCodes).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(quickCodes.id, id));
    expect((await status(id).expect(200)).body.data.state).toBe("expired");
  });

  test("сеанс по коду закрыт — closed, подключиться нельзя", async () => {
    const { id, code } = await issueCode();
    const { sessionId } = (await redeem({ code, engineId: "555" }).expect(200)).body.data;
    await request(server()).post(`/api/sessions/${sessionId}/end`).set("Cookie", cookie).send({}).expect(200);
    expect((await status(id).expect(200)).body.data.state).toBe("closed");
    await connect(id).expect(409);
  });
});

describe("ввод кода в разовой программе", () => {
  test("ID — только цифры, не длиннее 64", async () => {
    const { code } = await issueCode();
    await redeem({ code, engineId: "12a4" }).expect(400);
    await redeem({ code, engineId: "1".repeat(65) }).expect(400);
    await redeem({ code, engineId: "" }).expect(400);
  });

  test("имя ПК: управляющие символы вырезаются, длина ограничена", async () => {
    const { id, code } = await issueCode();
    await redeem({ code, engineId: "42", hostname: "BUH\u0000-\u001b[31m02\n" }).expect(200);
    expect((await status(id)).body.data.hostname).toBe("BUH-[31m02");
    const long = await issueCode();
    await redeem({ code: long.code, engineId: "43", hostname: "x".repeat(65) }).expect(400);
  });

  test("невидимые и переворачивающие текст символы тоже вырезаются; пустое после чистки имя — нет имени", async () => {
    const { id, code } = await issueCode();
    await redeem({ code, engineId: "44", hostname: "‮BUH​-03﻿" }).expect(200);
    expect((await status(id)).body.data.hostname).toBe("BUH-03");
    const blank = await issueCode();
    await redeem({ code: blank.code, engineId: "45", hostname: "​⁦" }).expect(200);
    expect((await status(blank.id)).body.data.hostname).toBeNull();
  });

  test("ID уже есть в системе — инженер видит, как ПК записан у нас", async () => {
    const org = await addOrganization(t.db, "Ромашка");
    await addDevice(t.db, "100200300", "Касса-1", org);
    const { id, code } = await issueCode();
    await redeem({ code, engineId: "100200300", hostname: "BUH-01" }).expect(200);
    expect((await status(id)).body.data.registeredAs).toEqual({ name: "Касса-1", organizationName: "Ромашка" });
    const fresh = await issueCode();
    expect((await status(fresh.id)).body.data.registeredAs).toBeNull();
  });

  test("старое тело без ID работает (страница «только показ»), но подключиться нельзя", async () => {
    const { id, code } = await issueCode();
    await redeem({ code }).expect(200);
    expect((await status(id)).body.data).toMatchObject({ state: "redeemed", engineId: null });
    const res = await connect(id).expect(409);
    expect(JSON.stringify(res.body)).toMatch(/программ/i);
  });
});

describe("«Открыть сеанс» по введённому коду", () => {
  test("до ввода кода — 409, чужой код — 404, без входа — 401", async () => {
    const { id } = await issueCode();
    await request(server()).post(`/api/quick-codes/${id}/connect`).send({}).expect(401);
    await connect(id).expect(409);
    await connect(id, otherCookie).expect(404);
  });

  test("пропуск всегда с согласием; в базе — строка для проверки согласия, в журнале нет пропуска", async () => {
    const { id, code } = await issueCode("SD-9");
    const { sessionId } = (await redeem({ code, engineId: "987654321", hostname: "PC" }).expect(200)).body.data;
    issued.length = 0;

    const res = await connect(id).expect(201);
    expect(res.body.data).toEqual({
      engineId: "987654321",
      pass: `invite:${PASS}`,
      expiresAt: expect.any(String),
      sessionId,
      consentRequired: true,
    });
    expect(issued).toEqual([{ engineId: "987654321", options: { engineer: "Иван Петров", askConsent: true } }]);

    const [row] = await t.db.select().from(directPasses).where(eq(directPasses.sessionId, sessionId));
    expect(row).toMatchObject({ deviceId: null, engineId: "987654321", consentRequired: true, consentResult: null });

    const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, id)).orderBy(desc(journal.id)).limit(1);
    expect(entry).toMatchObject({ action: "quick_code.connect_pass_issued", details: expect.objectContaining({ sessionId }) });
    expect(JSON.stringify(entry)).not.toContain(PASS);

    // Пока клиент не ответил на первый пропуск — второй не выдаём (два окна «Разрешить» не нужны).
    const twice = await connect(id).expect(409);
    expect(JSON.stringify(twice.body)).toMatch(/ответа клиента/);

    // Клиент разрешил, потом связь оборвалась — та же кнопка, тот же сеанс, новый пропуск.
    await t.db.update(directPasses).set({ consentResult: "allowed" }).where(eq(directPasses.sessionId, sessionId));
    const again = await connect(id).expect(201);
    expect(again.body.data.sessionId).toBe(sessionId);
  });

  test("сервер соединения не умеет спрашивать согласие — отказ и запись в журнал", async () => {
    const { id, code } = await issueCode();
    await redeem({ code, engineId: "111" }).expect(200);
    engineSupportsConsent = false;
    await connect(id).expect(409);
    const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, id)).orderBy(desc(journal.id)).limit(1);
    expect(entry).toMatchObject({
      action: "quick_code.connect_pass_denied",
      details: expect.objectContaining({ reason: "engine-consent-unsupported" }),
    });
  });
});
