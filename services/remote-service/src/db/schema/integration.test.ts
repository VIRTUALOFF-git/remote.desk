import { createTestDb, type TestDb } from "../../../test/db";
import { deskOutbox, integrationState, organizations } from "./index";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => t.close());

test("состояние связки — ровно одна строка, по умолчанию выключено", async () => {
  const rows = await t.db.select().from(integrationState);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: 1, enabled: false, lastExchangeAt: null });
  await expect(t.db.insert(integrationState).values({ id: 2 })).rejects.toThrow();
});

test("очередь итогов: номер растёт, подтверждения нет", async () => {
  const [a] = await t.db.insert(deskOutbox).values({ kind: "test", payload: { n: 1 } }).returning();
  const [b] = await t.db.insert(deskOutbox).values({ kind: "test", payload: { n: 2 } }).returning();
  expect(b.id).toBeGreaterThan(a.id);
  expect(a.ackedAt).toBeNull();
});

test("клиент деска с одним external_id — только один; свои организации не мешают", async () => {
  await t.db.insert(organizations).values({ name: "А", source: "service-desk", externalId: "c-1" });
  await expect(
    t.db.insert(organizations).values({ name: "Б", source: "service-desk", externalId: "c-1" }),
  ).rejects.toThrow();
  await t.db.insert(organizations).values({ name: "В", source: "own", externalId: "c-1" });
});
