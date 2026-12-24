import type { INestApplication } from "@nestjs/common";
import { eq, isNull } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { accessRules, devices, engineers, organizations } from "../src/db/schema";
import { DEFAULT_RULES } from "../src/rules/rules";
import type { TestDb } from "./db";
import { deskClient, enableDirectly, type Harness, startApp } from "./desk-harness";
import { addDeskOrganization, addDevice, addOrganization } from "./fixtures";

const PASSWORD = "пароль-для-тестов-1";
const ADMIN_ONLY = /администратор/;

let h: Harness;
let t: TestDb;
let app: INestApplication;
const cookies = new Map<string, string>();
let nextId = 810000000;

const as = (login: string) => {
  const call = (method: "get" | "post" | "patch" | "delete", url: string) =>
    request(app.getHttpServer())[method](url).set("Cookie", cookies.get(login) ?? "");
  return {
    get: (url: string) => call("get", url),
    post: (url: string, body: object) => call("post", url).send(body),
    patch: (url: string, body: object) => call("patch", url).send(body),
    delete: (url: string) => call("delete", url),
  };
};
const worker = as("worker");
const admin = as("boss");
const rowOf = async (id: string) => (await t.db.select().from(devices).where(eq(devices.id, id)))[0];

const newPc = (org: string | null, kind: "workstation" | "server" = "workstation") => addDevice(t.db, String(nextId++), "ПК", org, kind);

async function forbidden(call: request.Test): Promise<void> {
  const res = await call.expect(403);
  expect(res.body.error).toMatch(ADMIN_ONLY);
}

beforeAll(async () => {
  h = await startApp();
  ({ t, app } = h);
  const passwordHash = await hashPassword(PASSWORD);
  await t.db.insert(engineers).values([
    { login: "worker", name: "Инженер", passwordHash },
    { login: "senior", name: "Старший", role: "senior", passwordHash },
    { login: "boss", name: "Админ", role: "admin", passwordHash },
  ]);
  for (const login of ["worker", "senior", "boss"]) {
    const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login, password: PASSWORD }).expect(200);
    cookies.set(login, String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0]);
  }
});
afterAll(() => h.close());

describe("тип ПК", () => {
  test("рабочая станция → сервер можно всем, обратно — только администратору, где бы ПК ни лежал", async () => {
    const org = await addOrganization(t.db, "Типы");
    for (const place of [org, null]) {
      const id = await newPc(place);
      await worker.patch(`/api/devices/${id}`, { kind: "server" }).expect(200);
      await forbidden(worker.patch(`/api/devices/${id}`, { kind: "workstation" }));
      await forbidden(as("senior").patch(`/api/devices/${id}`, { kind: "workstation" }));
      // Прочая правка сервера инженеру доступна, даже если тип прислан прежний.
      await worker.patch(`/api/devices/${id}`, { name: "Новое имя", kind: "server" }).expect(200);
      await admin.patch(`/api/devices/${id}`, { kind: "workstation" }).expect(200);
      expect((await rowOf(id)).kind).toBe("workstation");
    }
  });
});

describe("вывести ПК из клиента", () => {
  const leave = (id: string, target: string): readonly (readonly [string, () => request.Test])[] => [
    ["к другому клиенту", () => worker.patch(`/api/devices/${id}`, { organizationId: target })],
    ["к другому клиенту вместе со сменой типа", () => worker.patch(`/api/devices/${id}`, { organizationId: target, kind: "workstation" })],
    ["в «Неразобранные» — первый шаг обхода", () => worker.patch(`/api/devices/${id}`, { organizationId: null })],
    ["удалить", () => worker.delete(`/api/devices/${id}`)],
  ];

  test("сервер — 403 на каждом пути, ПК остаётся на месте; администратору можно", async () => {
    const org = await addOrganization(t.db, "Серверная");
    const other = await addOrganization(t.db, "Другой");
    const id = await newPc(org, "server");
    for (const [, step] of leave(id, other)) await forbidden(step());
    expect(await rowOf(id)).toMatchObject({ organizationId: org, kind: "server", deletedAt: null });
    await admin.patch(`/api/devices/${id}`, { organizationId: other }).expect(200);
    await admin.delete(`/api/devices/${id}`).expect(200);
  });

  test("запрос согласия: свои правила клиента, общие правила или карточка ПК", async () => {
    const other = await addOrganization(t.db, "Куда угодно");
    const asking = await addOrganization(t.db, "Спрашивающий", { askConsent: true });
    const plain = await addOrganization(t.db, "Обычный");
    const byRules = await newPc(asking);
    const byCard = await newPc(plain);
    await t.db.update(devices).set({ consentOverride: "ask" }).where(eq(devices.id, byCard));
    for (const id of [byRules, byCard]) for (const [, step] of leave(id, other)) await forbidden(step());

    // «Не спрашивать» в карточке сильнее правил — такой ПК не защищён.
    const skipped = await newPc(asking);
    await t.db.update(devices).set({ consentOverride: "skip" }).where(eq(devices.id, skipped));
    await worker.patch(`/api/devices/${skipped}`, { organizationId: other }).expect(200);

    const shared = await newPc(plain);
    const [row] = await t.db.select().from(accessRules).where(isNull(accessRules.organizationId));
    await t.db.update(accessRules).set({ askConsent: true }).where(eq(accessRules.id, row.id));
    try {
      await forbidden(worker.delete(`/api/devices/${shared}`));
    } finally {
      await t.db.update(accessRules).set({ askConsent: false }).where(eq(accessRules.id, row.id));
    }
    // Правило сняли — обычный ПК снова двигают все.
    await worker.patch(`/api/devices/${shared}`, { organizationId: null }).expect(200);
    await worker.delete(`/api/devices/${shared}`).expect(200);
  });

  test("правка без смены клиента и раскладка «Неразобранных» — как раньше", async () => {
    const org = await addOrganization(t.db, "Раскладка", { askConsent: true });
    const id = await newPc(null, "server");
    await worker.patch(`/api/devices/${id}`, { organizationId: org }).expect(200);
    await worker.patch(`/api/devices/${id}`, { organizationId: org, name: "Тот же клиент" }).expect(200);
    const loose = await newPc(null, "server");
    await worker.delete(`/api/devices/${loose}`).expect(200);
  });

  test("в ответе ПК виден признак protected — для подсказок консоли", async () => {
    const org = await addOrganization(t.db, "Признак");
    const flag = async (id: string) => (await worker.get(`/api/devices/${id}`).expect(200)).body.data.protected;
    expect(await flag(await newPc(org, "server"))).toBe(true);
    expect(await flag(await newPc(org))).toBe(false);
    // В «Неразобранных» выводить неоткуда.
    expect(await flag(await newPc(null, "server"))).toBe(false);
  });
});

describe("возврат удалённого ПК", () => {
  const back = (engineId: string, organizationId: string, kind = "workstation") => ({ engineId, name: "Вернулся", organizationId, kind });

  test("сервер и согласие в карточке сохраняются", async () => {
    const org = await addOrganization(t.db, "Возврат");
    const id = await newPc(org, "server");
    await t.db.update(devices).set({ consentOverride: "ask" }).where(eq(devices.id, id));
    await admin.delete(`/api/devices/${id}`).expect(200);
    const { engineId } = await rowOf(id);
    const res = await worker.post("/api/devices", back(engineId, org)).expect(201);
    expect(res.body.data).toMatchObject({ id, kind: "server", consentOverride: "ask", organizationId: org });
  });

  test("защищённый — к другому клиенту только администратором", async () => {
    const org = await addOrganization(t.db, "Прежний", { askConsent: true });
    const other = await addOrganization(t.db, "Чужой");
    for (const kind of ["server", "workstation"] as const) {
      const id = await newPc(org, kind);
      await admin.delete(`/api/devices/${id}`).expect(200);
      const { engineId } = await rowOf(id);
      await forbidden(worker.post("/api/devices", back(engineId, other)));
      expect((await rowOf(id)).deletedAt).not.toBeNull();
      await admin.post("/api/devices", back(engineId, other)).expect(201);
      expect(await rowOf(id)).toMatchObject({ kind, organizationId: other });
    }
  });

  test("обычный ПК — как раньше: к любому клиенту, тип из запроса", async () => {
    const org = await addOrganization(t.db, "Простой");
    const other = await addOrganization(t.db, "Простой-2");
    const id = await newPc(org);
    await worker.delete(`/api/devices/${id}`).expect(200);
    const { engineId } = await rowOf(id);
    const res = await worker.post("/api/devices", back(engineId, other, "server")).expect(201);
    expect(res.body.data).toMatchObject({ id, kind: "server", organizationId: other });
  });
});

describe("удаление клиента", () => {
  const listed = async (id: string) =>
    ((await worker.get("/api/organizations").expect(200)).body.data as { id: string; protected: boolean }[]).find((o) => o.id === id);

  test("со своими правилами или защищёнными ПК — только администратором", async () => {
    const own = await addOrganization(t.db, "Со своими", {});
    const withServer = await addOrganization(t.db, "С сервером");
    await newPc(withServer, "server");
    const withAsk = await addOrganization(t.db, "С согласием в карточке");
    const card = await newPc(withAsk);
    await t.db.update(devices).set({ consentOverride: "ask" }).where(eq(devices.id, card));
    for (const id of [own, withServer, withAsk]) {
      expect(await listed(id)).toMatchObject({ protected: true });
      await forbidden(worker.delete(`/api/organizations/${id}`));
      expect(await listed(id)).toBeDefined();
      await admin.delete(`/api/organizations/${id}`).expect(200);
    }
  });

  test("обычного клиента удаляет любой; удалённый раньше сервер не мешает", async () => {
    const org = await addOrganization(t.db, "Обычный клиент");
    await newPc(org);
    const gone = await newPc(org, "server");
    await admin.delete(`/api/devices/${gone}`).expect(200);
    expect(await listed(org)).toMatchObject({ protected: false });
    await worker.delete(`/api/organizations/${org}`).expect(200);
  });

  test("общие правила спрашивают согласие — клиент с обычными ПК тоже защищён, пустой — нет", async () => {
    const org = await addOrganization(t.db, "С ПК");
    await newPc(org);
    const empty = await addOrganization(t.db, "Пустой");
    const [row] = await t.db.select().from(accessRules).where(isNull(accessRules.organizationId));
    await t.db.update(accessRules).set({ askConsent: true }).where(eq(accessRules.id, row.id));
    try {
      expect(await listed(org)).toMatchObject({ protected: true });
      expect(await listed(empty)).toMatchObject({ protected: false });
      await forbidden(worker.delete(`/api/organizations/${org}`));
      await worker.delete(`/api/organizations/${empty}`).expect(200);
    } finally {
      await t.db.update(accessRules).set({ askConsent: false }).where(eq(accessRules.id, row.id));
    }
  });
});

test("сверка с деском защитой не затронута: клиент с сервером и правилами удаляется", async () => {
  await enableDirectly(t.db);
  const KEEP = "44444444-4444-4444-8444-444444444444";
  const GONE = "55555555-5555-4555-8555-555555555555";
  await addDeskOrganization(t.db, "Остаётся", KEEP);
  const org = await addDeskOrganization(t.db, "Уходит", GONE);
  await t.db.insert(accessRules).values({ ...DEFAULT_RULES, organizationId: org, askConsent: true });
  const id = await newPc(org, "server");
  await deskClient(() => app)
    .post("/api/integration/desk/companies/snapshot", { companies: [{ id: KEEP, name: "Остаётся" }] })
    .expect(200);
  expect(await rowOf(id)).toMatchObject({ organizationId: null, kind: "server" });
  const [row] = await t.db.select().from(organizations).where(eq(organizations.id, org));
  expect(row.deletedAt).not.toBeNull();
});

describe("запрет файлов", () => {
  test("ПК клиента с запретом инженер не выведет и не удалит; в карточке видно, действует ли запрет", async () => {
    const strict = await addOrganization(t.db, "Без файлов", { filesAllowed: false });
    const free = await addOrganization(t.db, "С файлами");
    const id = await newPc(strict);
    await forbidden(worker.patch(`/api/devices/${id}`, { organizationId: free }));
    await forbidden(worker.delete(`/api/devices/${id}`));
    const filesOf = async (device: string) => (await worker.get(`/api/devices/${device}`).expect(200)).body.data.files;
    expect(await filesOf(id)).toBe("unconfirmed");
    await t.db.update(devices).set({ fileBanSupported: true }).where(eq(devices.id, id));
    expect(await filesOf(id)).toBe("denied");
    await t.db.update(devices).set({ fileBanSupported: false }).where(eq(devices.id, id));
    expect(await filesOf(id)).toBe("update-program");
    expect(await filesOf(await newPc(free))).toBe("allowed");
    await admin.patch(`/api/devices/${id}`, { organizationId: free }).expect(200);
  });

  test("общий запрет: к клиенту с разрешёнными файлами ПК переносит, добавляет и возвращает только администратор", async () => {
    const free = await addOrganization(t.db, "Файлы можно", { filesAllowed: true });
    const common = await addOrganization(t.db, "По общим");
    const shared = isNull(accessRules.organizationId);
    await t.db.update(accessRules).set({ filesAllowed: false }).where(shared);
    try {
      const loose = await newPc(null);
      await forbidden(worker.patch(`/api/devices/${loose}`, { organizationId: free }));
      await worker.patch(`/api/devices/${loose}`, { organizationId: common }).expect(200);
      const body = { engineId: String(nextId++), name: "Новый", organizationId: free };
      await forbidden(worker.post("/api/devices", body));
      const removed = await newPc(null);
      await worker.delete(`/api/devices/${removed}`).expect(200);
      const again = { engineId: (await rowOf(removed)).engineId, name: "Снова", organizationId: free };
      await forbidden(worker.post("/api/devices", again));
      await admin.post("/api/devices", again).expect(201);
      await admin.post("/api/devices", body).expect(201);
    } finally {
      await t.db.update(accessRules).set({ filesAllowed: true }).where(shared);
    }
  });

  test("ID с чужими знаками не принимается", async () => {
    const org = await addOrganization(t.db, "Кривые ID");
    for (const engineId of ["1 2", "сто", "1/2"]) await worker.post("/api/devices", { engineId, name: "ПК", organizationId: org }).expect(400);
  });
});
