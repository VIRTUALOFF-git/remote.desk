import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers, integrationState, organizations } from "../src/db/schema";
import { DEFAULT_RULES } from "../src/rules/rules";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;
let cookie: string;
let deskOrgId: string;

const api = {
  post: (url: string, body: object) => request(app.getHttpServer()).post(url).set("Cookie", cookie).send(body),
  patch: (url: string, body: object) => request(app.getHttpServer()).patch(url).set("Cookie", cookie).send(body),
  put: (url: string, body: object) => request(app.getHttpServer()).put(url).set("Cookie", cookie).send(body),
  delete: (url: string) => request(app.getHttpServer()).delete(url).set("Cookie", cookie),
};

beforeAll(async () => {
  t = await createTestDb();
  app = await createApp(t.db, testConfig({ COOKIE_SECURE: false }), { logger: false });
  await t.db.insert(engineers).values({ login: "adm", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-админа") });
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login: "adm", password: "пароль-админа" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  const [org] = await t.db
    .insert(organizations)
    .values({ name: "Из деска", source: "service-desk", externalId: "33333333-3333-4333-8333-333333333333" })
    .returning();
  deskOrgId = org.id;
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("клиента деска нельзя переименовать, архивировать и удалить — 409", async () => {
  const rename = await api.patch(`/api/organizations/${deskOrgId}`, { name: "Другое" }).expect(409);
  expect(rename.body.error).toMatch(/Service Desk/);
  await api.patch(`/api/organizations/${deskOrgId}`, { archived: true }).expect(409);
  await api.delete(`/api/organizations/${deskOrgId}`).expect(409);
});

test("правила и группы клиента деска правятся в Remote", async () => {
  const read = await request(app.getHttpServer()).get("/api/rules").set("Cookie", cookie).expect(200);
  const { defaultsVersion } = read.body.data;
  await api.put(`/api/rules/organizations/${deskOrgId}`, { rules: { ...DEFAULT_RULES, askConsent: true }, version: null, defaultsVersion }).expect(200);
  await api.post(`/api/organizations/${deskOrgId}/groups`, { name: "Бухгалтерия" }).expect(201);
});

test("пока связка выключена, свои организации создаются; после включения — нет", async () => {
  await api.post("/api/organizations", { name: "Своя" }).expect(201);
  await t.db.update(integrationState).set({ enabled: true }).where(eq(integrationState.id, 1));
  const res = await api.post("/api/organizations", { name: "Ещё одна" }).expect(409);
  expect(res.body.error).toMatch(/Service Desk/);
});

test("список организаций отдаёт uuid клиента в деске (для страницы «Подключение по заявке»)", async () => {
  const res = await request(app.getHttpServer()).get("/api/organizations").set("Cookie", cookie).expect(200);
  const desk = res.body.data.find((o: { id: string }) => o.id === deskOrgId);
  expect(desk).toMatchObject({ source: "service-desk", externalId: "33333333-3333-4333-8333-333333333333" });
});
