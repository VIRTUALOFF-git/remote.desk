import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { engineers, journal } from "./schema";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

test("логин инженера уникален", async () => {
  await t.db.insert(engineers).values({ login: "ivanov", name: "Иванов", passwordHash: "x" });
  await expect(t.db.insert(engineers).values({ login: "ivanov", name: "Другой", passwordHash: "y" })).rejects.toThrow();
});

test("журнал можно дописывать", async () => {
  await t.db.insert(journal).values({ action: "test.added" });
  const rows = await t.db.select().from(journal).where(eq(journal.action, "test.added"));
  expect(rows).toHaveLength(1);
  expect(rows[0].details).toEqual({});
});

test("журнал нельзя править", async () => {
  await expect(t.db.update(journal).set({ action: "подмена" })).rejects.toThrow(/только дополнять/);
});

test("из журнала нельзя удалять", async () => {
  await expect(t.db.delete(journal)).rejects.toThrow(/только дополнять/);
});

test("журнал нельзя очистить целиком", async () => {
  await expect(t.db.execute(sql`TRUNCATE journal`)).rejects.toThrow(/только дополнять/);
});
