import { Controller, Get, Inject, type INestApplication, Injectable, Module } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { sql } from "drizzle-orm";
import request from "supertest";
import { AuthService, type CurrentEngineer as Engineer } from "../src/auth/auth.service";
import { CurrentEngineer, Requires } from "../src/auth/decorators";
import { hashPassword } from "../src/auth/password";
import { ok } from "../src/common/api";
import { APP_CONFIG, type AppConfig } from "../src/config";
import { CoreModule } from "../src/core.module";
import { engineers } from "../src/db/schema";
import { CLOCK, type Clock, DB, type Db } from "../src/db/types";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";

// Так подключаются модули областей (EngineersModule, DevicesModule, SessionsModule):
// без импорта CoreModule, но с доступом к DB, CLOCK, APP_CONFIG, AuthService и общему стражу.
@Injectable()
class ProbeService {
  constructor(
    @Inject(DB) readonly db: Db,
    @Inject(CLOCK) readonly clock: Clock,
    @Inject(APP_CONFIG) readonly config: AppConfig,
    @Inject(AuthService) readonly auth: AuthService,
  ) {}
}

@Controller("probe")
class ProbeController {
  constructor(@Inject(ProbeService) private readonly probe: ProbeService) {}

  @Get("admin-only")
  @Requires("manage-engineers")
  async adminOnly(@CurrentEngineer() engineer: Engineer) {
    await this.probe.db.execute(sql`select 1`);
    return ok({ login: engineer.login, port: this.probe.config.PORT });
  }
}

@Module({ controllers: [ProbeController], providers: [ProbeService] })
class ProbeModule {}

const FIXED = new Date("2026-12-14T10:00:00Z");
const config: AppConfig = testConfig({ PORT: 4321, COOKIE_SECURE: false });

let t: TestDb;
let app: INestApplication;

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values([
    { login: "boss", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-босса-1") },
    { login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") },
  ]);
  const moduleRef = await Test.createTestingModule({
    imports: [CoreModule.forRoot(t.db, config, { now: () => FIXED }), ProbeModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  await app.init();
});
afterAll(async () => {
  await app.close();
  await t.close();
});

async function loginAs(login: string, password: string): Promise<string> {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login, password }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

test("глобальные зависимости доступны модулю области", () => {
  const probe = app.get(ProbeService);
  expect(probe.db).toBe(t.db);
  expect(probe.clock.now()).toBe(FIXED);
  expect(probe.config).toBe(config);
  expect(probe.auth).toBeInstanceOf(AuthService);
});

test("страж действует и на маршруты модуля области: без входа — 401", async () => {
  await request(app.getHttpServer()).get("/api/probe/admin-only").expect(401);
});

test("без права — 403 в едином виде", async () => {
  const cookie = await loginAs("worker", "пароль-рабочий");
  const res = await request(app.getHttpServer()).get("/api/probe/admin-only").set("Cookie", cookie).expect(403);
  expect(res.body).toEqual({ success: false, data: null, error: "Недостаточно прав" });
});

test("с правом — ответ", async () => {
  const cookie = await loginAs("boss", "пароль-босса-1");
  const res = await request(app.getHttpServer()).get("/api/probe/admin-only").set("Cookie", cookie).expect(200);
  expect(res.body.data).toEqual({ login: "boss", port: 4321 });
});
