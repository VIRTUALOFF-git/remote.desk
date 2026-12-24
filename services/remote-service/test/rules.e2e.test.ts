import type { INestApplication } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { accessRules, engineers, journal, organizations } from "../src/db/schema";
import { DEFAULT_RULES, type Rules } from "../src/rules/rules";
import type { TestDb } from "./db";
import { type Harness, startApp } from "./desk-harness";
import { addDevice, addOrganization } from "./fixtures";

const PASSWORD = "пароль-для-тестов-1";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const STRICT: Rules = { askConsent: true, serversUnattended: true, serverTicketRequired: true, filesAllowed: false, workHours: null };

let h: Harness;
let t: TestDb;
let app: INestApplication;
let boss: string;
const cookies = new Map<string, string>();

const as = (login: string) => {
  const send = (method: "get" | "put" | "delete" | "patch", url: string, body?: object) => {
    const call = request(app.getHttpServer())[method](url).set("Cookie", cookies.get(login) ?? "");
    return body === undefined ? call : call.send(body);
  };
  return {
    get: (url: string) => send("get", url),
    put: (url: string, body: object) => send("put", url, body),
    patch: (url: string, body: object) => send("patch", url, body),
    delete: (url: string) => send("delete", url),
  };
};
const admin = as("boss");
const journalOf = (action: string) => t.db.select().from(journal).where(eq(journal.action, action)).orderBy(asc(journal.id));

interface OrgRules {
  readonly id: string;
  readonly name: string;
  readonly own: boolean;
  readonly version: string | null;
  readonly rules: Rules;
}
const rulesOf = async (id: string): Promise<OrgRules | undefined> =>
  ((await admin.get("/api/rules").expect(200)).body.data.organizations as OrgRules[]).find((o) => o.id === id);

/** Сохранить поверх того, что сейчас в базе, — как консоль сразу после чтения. */
const saveDefaults = async (rules: Rules) => {
  const { defaultsVersion } = (await admin.get("/api/rules").expect(200)).body.data;
  return admin.put("/api/rules/default", { rules, version: defaultsVersion }).expect(200);
};
const saveOwn = async (id: string, rules: Rules) => {
  const { defaultsVersion } = (await admin.get("/api/rules").expect(200)).body.data;
  return admin.put(`/api/rules/organizations/${id}`, { rules, version: (await rulesOf(id))?.version ?? null, defaultsVersion }).expect(200);
};
const resetOwn = async (id: string) => {
  const version = (await rulesOf(id))?.version;
  return admin.delete(`/api/rules/organizations/${id}${version ? `?version=${version}` : ""}`).expect(200);
};
const NO_VERSION = { rules: STRICT, version: null, defaultsVersion: UNKNOWN };

beforeAll(async () => {
  h = await startApp({});
  ({ t, app } = h);
  const passwordHash = await hashPassword(PASSWORD);
  const rows = await t.db
    .insert(engineers)
    .values([
      { login: "worker", name: "Инженер", passwordHash },
      { login: "senior", name: "Старший", role: "senior", passwordHash },
      { login: "boss", name: "Админ", role: "admin", passwordHash },
    ])
    .returning();
  boss = rows[2].id;
  for (const login of ["worker", "senior", "boss"]) {
    const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login, password: PASSWORD }).expect(200);
    cookies.set(login, String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0]);
  }
});
afterAll(() => h.close());
beforeEach(async () => {
  await t.db.delete(accessRules);
  await t.db.insert(accessRules).values(DEFAULT_RULES);
});

describe("права", () => {
  test("без входа — 401; видят все", async () => {
    await request(app.getHttpServer()).get("/api/rules").expect(401);
    await as("worker").get("/api/rules").expect(200);
    await as("worker").get("/api/rules/permissions").expect(200);
    await as("worker").get("/api/servers/status").expect(200);
  });

  test.each(["worker", "senior"])("%s не меняет правила прямым запросом — 403", async (login) => {
    const org = await addOrganization(t.db, "Закрытый");
    await as(login).put("/api/rules/default", { rules: STRICT, version: UNKNOWN }).expect(403);
    await as(login).put(`/api/rules/organizations/${org}`, NO_VERSION).expect(403);
    await as(login).delete(`/api/rules/organizations/${org}`).expect(403);
    expect(await rulesOf(org)).toMatchObject({ own: false, rules: DEFAULT_RULES });
  });
});

describe("список", () => {
  test("общие и действующие правила; удалённых и архивных клиентов нет", async () => {
    const live = await addOrganization(t.db, "Живой");
    const archived = await addOrganization(t.db, "Архивный");
    const deleted = await addOrganization(t.db, "Удалённый");
    await t.db.update(organizations).set({ archived: true }).where(eq(organizations.id, archived));
    await t.db.update(organizations).set({ deletedAt: new Date() }).where(eq(organizations.id, deleted));
    const { data } = (await admin.get("/api/rules").expect(200)).body;
    expect(data.defaults).toEqual(DEFAULT_RULES);
    expect(data.organizations).toContainEqual({ id: live, name: "Живой", own: false, version: null, rules: DEFAULT_RULES });
    const ids = data.organizations.map((o: OrgRules) => o.id);
    expect(ids).not.toContain(archived);
    expect(ids).not.toContain(deleted);
  });
});

describe("изменение", () => {
  test("общее правило действует на клиентов без своих и не действует на клиентов со своими", async () => {
    const plain = await addOrganization(t.db, "Без своих");
    const special = await addOrganization(t.db, "Со своими");
    const own: Rules = { ...DEFAULT_RULES, serversUnattended: true };
    const saved = await saveOwn(special, own);
    expect(saved.body.data).toEqual({ id: special, name: "Со своими", own: true, version: expect.any(String), rules: own });

    const defaults = await saveDefaults(STRICT);
    expect(defaults.body.data).toEqual({ rules: STRICT, version: expect.any(String) });
    expect(await rulesOf(plain)).toMatchObject({ own: false, rules: STRICT });
    expect(await rulesOf(special)).toMatchObject({ own: true, rules: own });

    // Список клиентов и карточка ПК берут действующие правила.
    const orgs = (await admin.get("/api/organizations").expect(200)).body.data as { id: string }[];
    expect(orgs.find((o) => o.id === plain)).toMatchObject({ askConsent: true, consentMode: "unattended-servers" });
    expect(orgs.find((o) => o.id === special)).toMatchObject({ askConsent: false, consentMode: "unattended-servers" });
    const pc = await addDevice(t.db, "300000001", "ПК", plain);
    const otherPc = await addDevice(t.db, "300000002", "ПК", special);
    expect((await admin.get(`/api/devices/${pc}`).expect(200)).body.data.askConsent).toBe(true);
    expect((await admin.get(`/api/devices/${otherPc}`).expect(200)).body.data.askConsent).toBe(false);
  });

  test("журнал: было → стало, кто и чьи; сохранение без изменений не пишется", async () => {
    const org = await addOrganization(t.db, "Журнальный");
    const before = (await journalOf("rules.updated")).length;
    await saveDefaults({ ...DEFAULT_RULES, askConsent: true });
    await saveDefaults({ ...DEFAULT_RULES, askConsent: true });
    await saveOwn(org, STRICT);
    await saveOwn(org, STRICT);
    const entries = (await journalOf("rules.updated")).slice(before);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      engineerId: boss,
      targetType: "rules",
      targetId: "default",
      details: { from: DEFAULT_RULES, to: { ...DEFAULT_RULES, askConsent: true } },
    });
    expect(entries[1]).toMatchObject({
      engineerId: boss,
      targetType: "organization",
      targetId: org,
      details: { name: "Журнальный", fromOwn: false, from: { ...DEFAULT_RULES, askConsent: true }, to: STRICT },
    });
    const [row] = await t.db.select().from(accessRules).where(eq(accessRules.organizationId, org));
    expect(row.updatedBy).toBe(boss);

    await saveOwn(org, DEFAULT_RULES);
    expect((await journalOf("rules.updated")).at(-1)?.details).toMatchObject({ fromOwn: true, from: STRICT, to: DEFAULT_RULES });
  });

  test("свои правила, равные общим, — всё равно свои: общие потом меняются отдельно", async () => {
    const org = await addOrganization(t.db, "Как у всех");
    await saveOwn(org, DEFAULT_RULES);
    await saveDefaults(STRICT);
    expect(await rulesOf(org)).toMatchObject({ own: true, rules: DEFAULT_RULES });
  });

  test("вернуть общие: 200, журнал; своих не было — 200 без записи", async () => {
    const org = await addOrganization(t.db, "Возврат");
    await saveOwn(org, STRICT);
    const before = (await journalOf("rules.reset")).length;
    const res = await resetOwn(org);
    expect(res.body.data).toEqual({ id: org, name: "Возврат", own: false, version: null, rules: DEFAULT_RULES });
    await resetOwn(org);
    const entries = (await journalOf("rules.reset")).slice(before);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ engineerId: boss, targetId: org, details: { name: "Возврат", from: STRICT, to: DEFAULT_RULES } });
  });

  test("клиента нет или удалён — 404; неверные правила и id — 400", async () => {
    const gone = await addOrganization(t.db, "Ушедший");
    await t.db.update(organizations).set({ deletedAt: new Date() }).where(eq(organizations.id, gone));
    for (const id of [UNKNOWN, gone]) {
      await admin.put(`/api/rules/organizations/${id}`, NO_VERSION).expect(404);
      await admin.delete(`/api/rules/organizations/${id}`).expect(404);
    }
    await admin.put("/api/rules/organizations/не-id", NO_VERSION).expect(400);
    await admin.put("/api/rules/default", { rules: { askConsent: true }, version: UNKNOWN }).expect(400);
    await admin.put("/api/rules/default", { rules: { ...STRICT, workHours: { days: [], from: "08:00", to: "20:00" } }, version: UNKNOWN }).expect(400);
    // Без версии — нельзя: иначе правка затрёт чужую молча.
    await admin.put("/api/rules/default", { rules: STRICT }).expect(400);
    await admin.put("/api/rules/default", NO_VERSION).expect(400);
  });

  test("удаление клиента убирает его правила и пишет их в журнал", async () => {
    const org = await addOrganization(t.db, "Удаляемый");
    await saveOwn(org, STRICT);
    await admin.delete(`/api/organizations/${org}`).expect(200);
    expect(await t.db.select().from(accessRules).where(eq(accessRules.organizationId, org))).toEqual([]);
    expect((await journalOf("organization.deleted")).at(-1)?.details).toMatchObject({ name: "Удаляемый", rules: STRICT });

    const plain = await addOrganization(t.db, "Без своих правил");
    await admin.delete(`/api/organizations/${plain}`).expect(200);
    expect((await journalOf("organization.deleted")).at(-1)?.details).not.toHaveProperty("rules");
  });
});

describe("два администратора: чужая правка не затирается молча", () => {
  const conflict = async (call: request.Test) => {
    const res = await call.expect(409);
    expect(res.body).toMatchObject({ code: "rules-changed", error: "Правила уже изменил другой администратор" });
  };
  /** Версия общих правил, на которых построена форма клиента без своих. */
  let defaultsVersion: string;
  beforeEach(async () => {
    defaultsVersion = (await admin.get("/api/rules").expect(200)).body.data.defaultsVersion;
  });
  const putOwn = (id: string, version: string | null, rules: Rules = STRICT) =>
    admin.put(`/api/rules/organizations/${id}`, version === null ? { rules, version, defaultsVersion } : { rules, version });

  test("своих нет, а общие тем временем ужесточили — 409, старая форма ужесточение не теряет", async () => {
    const org = await addOrganization(t.db, "По общим");
    const stricter: Rules = { ...DEFAULT_RULES, askConsent: true };
    await saveDefaults(stricter);
    const before = (await journalOf("rules.updated")).length;
    await conflict(putOwn(org, null, { ...DEFAULT_RULES, workHours: null }));
    expect(await rulesOf(org)).toMatchObject({ own: false, rules: stricter });
    expect(await journalOf("rules.updated")).toHaveLength(before);
    // После перечитывания — можно.
    await saveOwn(org, { ...stricter, workHours: null });
  });

  test("без своих правил версия общих обязательна; у своих правил общие не сверяются", async () => {
    const org = await addOrganization(t.db, "Обязательная версия");
    await admin.put(`/api/rules/organizations/${org}`, { rules: STRICT, version: null }).expect(400);
    const own = (await putOwn(org, null).expect(200)).body.data.version as string;
    await saveDefaults({ ...DEFAULT_RULES, askConsent: true });
    await putOwn(org, own, DEFAULT_RULES).expect(200);
  });

  test("общие: устаревшая версия — 409, правила и журнал не тронуты; свежая — проходит", async () => {
    const seen = (await admin.get("/api/rules").expect(200)).body.data.defaultsVersion as string;
    const saved = await admin.put("/api/rules/default", { rules: STRICT, version: seen }).expect(200);
    expect(saved.body.data.version).not.toBe(seen);
    const before = (await journalOf("rules.updated")).length;
    await conflict(admin.put("/api/rules/default", { rules: DEFAULT_RULES, version: seen }));
    expect((await admin.get("/api/rules").expect(200)).body.data).toMatchObject({ defaults: STRICT, defaultsVersion: saved.body.data.version });
    expect(await journalOf("rules.updated")).toHaveLength(before);
    await admin.put("/api/rules/default", { rules: DEFAULT_RULES, version: saved.body.data.version }).expect(200);
  });

  test("свои: изменены, созданы или убраны другим — 409", async () => {
    const org = await addOrganization(t.db, "Вдвоём");
    const first = (await putOwn(org, null).expect(200)).body.data.version as string;
    // Своих ещё не было, а другой их уже создал.
    await conflict(putOwn(org, null, DEFAULT_RULES));
    const second = (await putOwn(org, first, { ...STRICT, askConsent: false }).expect(200)).body.data.version as string;
    await conflict(putOwn(org, first));
    await conflict(admin.delete(`/api/rules/organizations/${org}?version=${first}`));
    await conflict(admin.delete(`/api/rules/organizations/${org}`));
    expect(await rulesOf(org)).toMatchObject({ version: second, rules: { askConsent: false } });
    await admin.delete(`/api/rules/organizations/${org}?version=${second}`).expect(200);
    // Другой уже вернул общие: сохранить поверх нельзя, вернуть ещё раз — без изменений.
    await conflict(putOwn(org, second));
    await admin.delete(`/api/rules/organizations/${org}?version=${second}`).expect(200);
    await admin.delete(`/api/rules/organizations/${org}?version=мусор`).expect(400);
  });

  test("пересозданные правила — другая версия", async () => {
    const org = await addOrganization(t.db, "Пересозданный");
    const first = (await putOwn(org, null).expect(200)).body.data.version as string;
    await admin.delete(`/api/rules/organizations/${org}?version=${first}`).expect(200);
    await putOwn(org, null).expect(200);
    await conflict(putOwn(org, first));
  });

  test("одновременно: проходит одно сохранение, второе — 409", async () => {
    const org = await addOrganization(t.db, "Одновременно");
    const results = await Promise.all([putOwn(org, null), putOwn(org, null, DEFAULT_RULES)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await t.db.select().from(accessRules).where(eq(accessRules.organizationId, org))).toHaveLength(1);
  });

  test("сохранение без изменений версию не меняет", async () => {
    const org = await addOrganization(t.db, "Без изменений");
    const first = (await putOwn(org, null).expect(200)).body.data.version as string;
    expect((await putOwn(org, first).expect(200)).body.data.version).toBe(first);
  });
});


test("PATCH организации согласие и серверы больше не меняет", async () => {
  const org = await addOrganization(t.db, "Старая вкладка");
  await admin.patch(`/api/organizations/${org}`, { askConsent: true }).expect(400);
  await admin.patch(`/api/organizations/${org}`, { name: "Новое имя", consentMode: "unattended-servers", askConsent: true }).expect(200);
  expect(await rulesOf(org)).toMatchObject({ name: "Новое имя", own: false, rules: DEFAULT_RULES });
});

test("нет общей строки (сломанная база) — 500, а не молчаливые правила", async () => {
  await t.db.delete(accessRules);
  await admin.get("/api/rules").expect(500);
});

test("таблица прав — из кода сервиса", async () => {
  const { data } = (await as("worker").get("/api/rules/permissions").expect(200)).body;
  expect(data.roles.map((r: { id: string }) => r.id)).toEqual(["admin", "senior", "engineer"]);
  expect(data.permissions).toContainEqual({ id: "connect-unattended", label: expect.any(String), roles: ["admin", "senior"] });
  expect(data.permissions).toContainEqual({ id: "manage-policies", label: expect.any(String), roles: ["admin"] });
  expect(data.permissions).toHaveLength(6);
});

test("состояние серверов: сервер соединения не настроен, ПК посчитаны", async () => {
  const { data } = (await as("worker").get("/api/servers/status").expect(200)).body;
  expect(data).toEqual({ engine: "not-configured", devicesOnline: 0, devicesTotal: expect.any(Number), checkedAt: expect.any(String) });
});
