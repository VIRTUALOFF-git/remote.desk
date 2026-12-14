import { createTestDb, type TestDb } from "../../test/db";
import { addEngineer } from "../../test/fixtures";
import { journal } from "../db/schema";
import { readJournal } from "./journal-reader";

const T0 = new Date("2026-12-14T09:00:00Z");
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

let t: TestDb;
let anna: string;
let boris: string;

beforeAll(async () => {
  t = await createTestDb();
  anna = (await addEngineer(t.db, "anna", "Анна")).id;
  boris = (await addEngineer(t.db, "boris", "Борис")).id;
  await t.db.insert(journal).values([
    { at: at(0), engineerId: anna, action: "auth.login", ip: "192.0.2.1" },
    { at: at(1), engineerId: boris, action: "auth.login" },
    { at: at(2), engineerId: anna, action: "session.started", targetType: "session", targetId: "s1", details: { a: 1 } },
    { at: at(3), engineerId: null, action: "quick_code.redeem_failed" },
    { at: at(4), engineerId: anna, action: "auth.logout" },
  ]);
});
afterAll(() => t.close());

test("новые сверху, с именем инженера и временем в ISO", async () => {
  const rows = await readJournal(t.db, { limit: 50 });
  expect(rows.map((r) => r.action)).toEqual([
    "auth.logout",
    "quick_code.redeem_failed",
    "session.started",
    "auth.login",
    "auth.login",
  ]);
  expect(rows[2]).toEqual({
    id: expect.any(Number),
    at: at(2).toISOString(),
    engineerId: anna,
    engineerName: "Анна",
    action: "session.started",
    targetType: "session",
    targetId: "s1",
    details: { a: 1 },
    ip: null,
  });
  expect(rows[1]).toMatchObject({ engineerId: null, engineerName: null });
});

test("фильтры: инженер, событие, время", async () => {
  expect(await readJournal(t.db, { limit: 50, engineerId: anna })).toHaveLength(3);
  expect(await readJournal(t.db, { limit: 50, action: "auth.login" })).toHaveLength(2);
  const window = await readJournal(t.db, { limit: 50, from: at(1), to: at(3) });
  expect(window.map((r) => r.action)).toEqual(["quick_code.redeem_failed", "session.started", "auth.login"]);
});

test("листание по before и limit", async () => {
  const first = await readJournal(t.db, { limit: 2 });
  expect(first).toHaveLength(2);
  const next = await readJournal(t.db, { limit: 2, before: first[1].id });
  expect(next.map((r) => r.action)).toEqual(["session.started", "auth.login"]);
  const last = await readJournal(t.db, { limit: 2, before: next[1].id });
  expect(last).toHaveLength(1);
  expect(await readJournal(t.db, { limit: 2, before: last[0].id })).toEqual([]);
});
