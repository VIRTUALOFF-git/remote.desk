import { asc, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { engineers, journal } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, startApp } from "./desk-harness";
import { addDeskOrganization, addDevice } from "./fixtures";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const CARD = "00000000-0000-4000-8000-000000000512";
const CARD_2 = "00000000-0000-4000-8000-000000000513";
const DESK_EMP = "33333333-3333-4333-8333-333333333333";
const cards = (...ids: string[]) => ({
  items: ids.map((id, i) => ({ id, companyId: COMPANY, name: `БУХ-0${i + 3}`, cardNo: 512 + i, serialNumber: `PF2XK9L${i + 1}` })),
});

let h: Harness;
let cookie: string;
let pcA: string;
let pcB: string;
const desk = deskClient(() => h.app);
const asEngineer = (url: string, body: object) => request(h.app.getHttpServer()).put(url).set("Cookie", cookie).send(body);
const deskView = async () =>
  Object.fromEntries(((await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[]).map((d) => [d.id, d.cmdbItemId]));

beforeAll(async () => {
  h = await startApp();
  await enableDirectly(h.t.db);
  await h.t.db.insert(engineers).values({ login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") });
  const res = await request(h.app.getHttpServer()).post("/api/auth/login").send({ login: "worker", password: "пароль-рабочий" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  const org = await addDeskOrganization(h.t.db, "Клиент", COMPANY);
  pcA = await addDevice(h.t.db, "600000001", "ПК-1", org);
  pcB = await addDevice(h.t.db, "600000002", "ПК-2", org);
});
afterAll(async () => {
  await h.close();
});

test("карточки из деска → привязка в Remote → деск видит → привязка в деске перебивает → карточка исчезла", async () => {
  await desk.put("/api/integration/desk/cmdb/snapshot", cards(CARD, CARD_2)).expect(200);

  // Инженер Remote привязывает ПК-1 к №512 — деск видит это в следующем обмене.
  await asEngineer(`/api/devices/${pcA}/cmdb`, { cmdbItemId: CARD }).expect(200);
  expect(await deskView()).toEqual({ [pcA]: CARD, [pcB]: null });

  // В деске ту же карточку привязали к ПК-2 — последнее побеждает, у ПК-1 снято.
  await desk.post(`/api/integration/desk/devices/${pcB}/cmdb`, { cmdbItemId: CARD, requestId: "44444444-4444-4444-8444-000000000001", by: DESK_EMP }).expect(200);
  expect(await deskView()).toEqual({ [pcA]: null, [pcB]: CARD });

  // Карточку списали в деске — привязка снята, у ПК в Remote карточки нет.
  const res = await desk.put("/api/integration/desk/cmdb/snapshot", cards(CARD_2)).expect(200);
  expect(res.body.data).toMatchObject({ removed: 1, unlinked: 1 });
  expect(await deskView()).toEqual({ [pcA]: null, [pcB]: null });

  const history = await h.t.db
    .select({ action: journal.action, targetId: journal.targetId, details: journal.details })
    .from(journal)
    .where(eq(journal.targetType, "device"))
    .orderBy(asc(journal.id));
  expect(history.map((e) => [e.action, e.targetId, (e.details as { reason?: string }).reason ?? null])).toEqual([
    ["device.cmdb_linked", pcA, null],
    ["device.cmdb_unlinked", pcA, "moved_to_other_device"],
    ["device.cmdb_linked", pcB, null],
    ["device.cmdb_unlinked", pcB, "card_removed"],
  ]);
});
