import { createTestDb, type TestDb } from "../../test/db";
import { journal } from "../db/schema";
import { appendJournal } from "./journal";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

test("пишет запись со всеми полями", async () => {
  await appendJournal(t.db, {
    engineerId: null,
    action: "auth.login_failed",
    targetType: "engineer",
    targetId: "ivanov",
    details: { reason: "invalid" },
    ip: "192.0.2.1",
  });
  const [row] = await t.db.select().from(journal);
  expect(row).toMatchObject({
    engineerId: null,
    action: "auth.login_failed",
    targetType: "engineer",
    targetId: "ivanov",
    details: { reason: "invalid" },
    ip: "192.0.2.1",
  });
  expect(row.at).toBeInstanceOf(Date);
});

test("необязательные поля можно не указывать", async () => {
  await appendJournal(t.db, { engineerId: null, action: "auth.logout" });
  const rows = await t.db.select().from(journal);
  expect(rows.at(-1)).toMatchObject({ targetType: null, targetId: null, details: {}, ip: null });
});
