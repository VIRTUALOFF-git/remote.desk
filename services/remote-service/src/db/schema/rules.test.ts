import { createTestDb, type TestDb } from "../../../test/db";
import { DEFAULT_RULES } from "../../rules/rules";
import { accessRules, organizations } from "./index";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => t.close());

test("общая строка — одна, у клиента — не больше одной", async () => {
  await expect(t.db.insert(accessRules).values(DEFAULT_RULES)).rejects.toThrow();
  const [a, b] = await t.db.insert(organizations).values([{ name: "А" }, { name: "Б" }]).returning();
  await t.db.insert(accessRules).values([
    { ...DEFAULT_RULES, organizationId: a.id },
    { ...DEFAULT_RULES, organizationId: b.id, workHours: null },
  ]);
  await expect(t.db.insert(accessRules).values({ ...DEFAULT_RULES, organizationId: a.id })).rejects.toThrow();
});
