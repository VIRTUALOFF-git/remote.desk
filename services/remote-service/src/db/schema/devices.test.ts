import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../../test/db";
import { deviceGroups, devices, organizations } from "./index";

let t: TestDb;
let orgA: string;
let orgB: string;
let groupA: string;

beforeAll(async () => {
  t = await createTestDb();
  const [a, b] = await t.db
    .insert(organizations)
    .values([{ name: "Ромашка" }, { name: "Василёк" }])
    .returning();
  orgA = a.id;
  orgB = b.id;
  const [g] = await t.db.insert(deviceGroups).values({ organizationId: orgA, name: "Бухгалтерия" }).returning();
  groupA = g.id;
});
afterAll(() => t.close());

test("организация по умолчанию: своя, согласие всегда, не в архиве", async () => {
  const [row] = await t.db.select().from(organizations).where(eq(organizations.id, orgA));
  expect(row).toMatchObject({ source: "own", consentMode: "always", archived: false, externalId: null });
  expect(row.createdAt).toBeInstanceOf(Date);
});

test("имя группы уникально внутри организации", async () => {
  await expect(t.db.insert(deviceGroups).values({ organizationId: orgA, name: "Бухгалтерия" })).rejects.toThrow();
});

test("одинаковое имя группы в разных организациях — можно", async () => {
  await t.db.insert(deviceGroups).values({ organizationId: orgB, name: "Бухгалтерия" });
});

test("устройство без организации — «Неразобранные», по умолчанию рабочая станция от агента", async () => {
  const [row] = await t.db.insert(devices).values({ engineId: "100200300", name: "100200300" }).returning();
  expect(row).toMatchObject({ organizationId: null, groupId: null, kind: "workstation", source: "agent", lastSeenAt: null });
});

test("ID компьютера уникален", async () => {
  await t.db.insert(devices).values({ engineId: "111", name: "Первый" });
  await expect(t.db.insert(devices).values({ engineId: "111", name: "Второй" })).rejects.toThrow();
});

test("группа должна принадлежать той же организации", async () => {
  await t.db.insert(devices).values({ engineId: "222", name: "Свой", organizationId: orgA, groupId: groupA });
  await expect(
    t.db.insert(devices).values({ engineId: "223", name: "Чужой", organizationId: orgB, groupId: groupA }),
  ).rejects.toThrow();
});

test("группа без организации — нельзя", async () => {
  await expect(t.db.insert(devices).values({ engineId: "224", name: "Без", groupId: groupA })).rejects.toThrow();
});

test("согласие по умолчанию: у организации не спрашивать, у устройства — как у клиента", async () => {
  const [org] = await t.db.select().from(organizations).where(eq(organizations.id, orgA));
  expect(org.askConsent).toBe(false);
  const [row] = await t.db.insert(devices).values({ engineId: "555000111", name: "ПК" }).returning();
  expect(row.consentOverride).toBe("inherit");
});

test("у устройства согласие только ask/skip/inherit", async () => {
  await expect(
    t.db.insert(devices).values({ engineId: "555000222", name: "ПК", consentOverride: "never" as never }),
  ).rejects.toThrow();
});
