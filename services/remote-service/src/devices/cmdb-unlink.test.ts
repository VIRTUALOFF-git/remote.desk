import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice, addEngineer, testClock } from "../../test/fixtures";
import { cmdbItems, devices, journal, organizations } from "../db/schema";
import { DevicesService } from "./devices.service";
import { removeOrganization } from "./organization-removal";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");

let t: TestDb;
let service: DevicesService;
let actor: { engineerId: string; ip: string | null };
let deskOrg: string;
let otherOrg: string;
let seq = 0;

/** ПК клиента из деска, сразу с карточкой. */
async function linkedPc(organizationId = deskOrg): Promise<string> {
  seq += 1;
  const id = await addDevice(t.db, String(300000000 + seq), `ПК-${seq}`, organizationId);
  const [card] = await t.db.insert(cmdbItems).values({ id: randomUUID(), companyId: COMPANY, name: `К-${seq}`, syncedAt: NOW }).returning();
  await t.db.update(devices).set({ cmdbItemId: card.id }).where(eq(devices.id, id));
  return id;
}
const cardOf = async (id: string) => (await t.db.select({ c: devices.cmdbItemId }).from(devices).where(eq(devices.id, id)))[0].c;
const lastUnlink = async (id: string) =>
  (await t.db.select().from(journal).where(and(eq(journal.action, "device.cmdb_unlinked"), eq(journal.targetId, id))).orderBy(desc(journal.id)))[0];

beforeAll(async () => {
  t = await createTestDb();
  service = new DevicesService(t.db, testClock(NOW));
  actor = { engineerId: (await addEngineer(t.db, "worker", "Инженер")).id, ip: "192.0.2.5" };
  deskOrg = await addDeskOrganization(t.db, "Клиент", COMPANY);
  otherOrg = await addDeskOrganization(t.db, "Другой", "22222222-2222-4333-8444-555555555555");
});
afterAll(() => t.close());

test("перенос ПК к другому клиенту снимает привязку", async () => {
  const id = await linkedPc();
  await service.update(id, { organizationId: otherOrg }, actor);
  expect(await cardOf(id)).toBeNull();
  expect(await lastUnlink(id)).toMatchObject({ engineerId: actor.engineerId, details: { reason: "device_moved" } });
});

test("перенос в «Неразобранные» тоже снимает", async () => {
  const id = await linkedPc();
  await service.update(id, { organizationId: null }, actor);
  expect(await cardOf(id)).toBeNull();
});

test("правка имени без переноса привязку не трогает", async () => {
  const id = await linkedPc();
  await service.update(id, { name: "Новое имя" }, actor);
  expect(await cardOf(id)).not.toBeNull();
  expect(await lastUnlink(id)).toBeUndefined();
});

test("удаление ПК снимает привязку", async () => {
  const id = await linkedPc();
  await service.remove(id, actor);
  expect(await cardOf(id)).toBeNull();
  expect(await lastUnlink(id)).toMatchObject({ details: { reason: "device_deleted" } });
});

test("удаление клиента из деска снимает привязки его ПК (by: service-desk)", async () => {
  const org = await addDeskOrganization(t.db, "Уходящий", "33333333-2222-4333-8444-555555555555");
  const id = await linkedPc(org);
  const [row] = await t.db.select().from(organizations).where(eq(organizations.id, org));
  await t.db.transaction((tx) => removeOrganization(tx, row, NOW, { engineerId: null, ip: null }));
  expect(await cardOf(id)).toBeNull();
  expect(await lastUnlink(id)).toMatchObject({ engineerId: null, details: { reason: "device_moved", by: "service-desk" } });
});
