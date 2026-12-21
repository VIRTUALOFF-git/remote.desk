import { createTestDb, type TestDb } from "../../../test/db";
import { cmdbItems, deskCmdbRequests, devices } from "./index";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const CARD = "00000000-0000-4000-8000-000000000512";
const NOW = new Date("2026-12-21T10:00:00Z");

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(cmdbItems).values({ id: CARD, companyId: COMPANY, name: "БУХ-03", cardNo: 512, syncedAt: NOW });
});
afterAll(async () => t.close());

test("карточка: необязательные поля пустые", async () => {
  const [row] = await t.db.select().from(cmdbItems);
  expect(row).toMatchObject({ id: CARD, companyId: COMPANY, name: "БУХ-03", cardNo: 512, serialNumber: null, model: null, typeName: null, contactName: null });
});

test("одна карточка — только у одного ПК", async () => {
  await t.db.insert(devices).values({ engineId: "100000001", name: "А", cmdbItemId: CARD });
  await expect(t.db.insert(devices).values({ engineId: "100000002", name: "Б", cmdbItemId: CARD })).rejects.toThrow();
  // Непривязанных ПК — сколько угодно.
  await t.db.insert(devices).values([{ engineId: "100000003", name: "В" }, { engineId: "100000004", name: "Г" }]);
});

test("ПК нельзя привязать к несуществующей карточке", async () => {
  await expect(
    t.db.insert(devices).values({ engineId: "100000005", name: "Д", cmdbItemId: "00000000-0000-4000-8000-000000000999" }),
  ).rejects.toThrow();
});

test("номер карточки — только положительный", async () => {
  await expect(
    t.db.insert(cmdbItems).values({ id: "00000000-0000-4000-8000-000000000001", companyId: COMPANY, name: "Х", cardNo: 0, syncedAt: NOW }),
  ).rejects.toThrow();
});

test("запрос привязки из деска — один на requestId", async () => {
  const requestId = "00000000-0000-4000-8000-0000000000aa";
  await t.db.insert(deskCmdbRequests).values({ requestId, deviceId: "00000000-0000-4000-8000-0000000000bb", cmdbItemId: null });
  await expect(t.db.insert(deskCmdbRequests).values({ requestId, deviceId: "00000000-0000-4000-8000-0000000000bb" })).rejects.toThrow();
});
