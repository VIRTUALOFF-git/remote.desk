import { ConflictException, NotFoundException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice, addEngineer, addOrganization } from "../../test/fixtures";
import { cmdbItems, devices, journal } from "../db/schema";
import { CMDB_NOT_FOUND, type CmdbActor, NOT_DESK_DEVICE, OTHER_CLIENT_CARD, setDeviceCmdb, unlinkDevices } from "./cmdb-links";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const OTHER_COMPANY = "22222222-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");
const DESK_EMP = "33333333-3333-4333-8333-333333333333";
const REQUEST = "44444444-4444-4444-8444-444444444444";
const card = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let t: TestDb;
let deskOrg: string;
let engineer: CmdbActor;
const desk: CmdbActor = { kind: "desk", deskEngineerId: DESK_EMP, requestId: REQUEST };
let seq = 0;

async function pc(organizationId: string | null = deskOrg): Promise<string> {
  seq += 1;
  return addDevice(t.db, String(200000000 + seq), `ПК-${seq}`, organizationId);
}
const set = (deviceId: string, cmdbItemId: string | null, actor: CmdbActor = engineer) =>
  t.db.transaction((tx) => setDeviceCmdb(tx, deviceId, cmdbItemId, actor));
const cardOf = async (deviceId: string) => (await t.db.select({ id: devices.cmdbItemId }).from(devices).where(eq(devices.id, deviceId)))[0].id;
const journalFor = (deviceId: string) =>
  t.db.select().from(journal).where(and(eq(journal.targetType, "device"), eq(journal.targetId, deviceId))).orderBy(desc(journal.id));

beforeAll(async () => {
  t = await createTestDb();
  // В деске id клиента может прийти в любом регистре — сравнение без учёта регистра.
  deskOrg = await addDeskOrganization(t.db, "Клиент", COMPANY.toUpperCase());
  await addDeskOrganization(t.db, "Другой клиент", OTHER_COMPANY);
  // В журнале у инженера — настоящий id учётки (внешний ключ).
  const worker = await addEngineer(t.db, "worker", "Инженер");
  engineer = { kind: "engineer", engineerId: worker.id, ip: "192.0.2.5" };
  await t.db.insert(cmdbItems).values([
    { id: card(1), companyId: COMPANY, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", syncedAt: NOW },
    { id: card(2), companyId: COMPANY, name: "БУХ-04", cardNo: 513, syncedAt: NOW },
    { id: card(3), companyId: OTHER_COMPANY, name: "Чужой", cardNo: 7, syncedAt: NOW },
  ]);
});
afterAll(() => t.close());

describe("привязка инженером", () => {
  test("ПК получает карточку, в журнале device.cmdb_linked", async () => {
    const id = await pc();
    await expect(set(id, card(1))).resolves.toEqual({ changed: true, cmdbItemId: card(1) });
    expect(await cardOf(id)).toBe(card(1));
    const [entry] = await journalFor(id);
    expect(entry).toMatchObject({ action: "device.cmdb_linked", ip: "192.0.2.5", details: { cmdbItemId: card(1), name: "БУХ-03", cardNo: 512, previous: null } });
    await set(id, null);
  });

  test("та же карточка повторно — без изменений и без записи в журнале", async () => {
    const id = await pc();
    await set(id, card(1));
    const before = (await journalFor(id)).length;
    await expect(set(id, card(1))).resolves.toEqual({ changed: false, cmdbItemId: card(1) });
    expect(await journalFor(id)).toHaveLength(before);
    await set(id, null);
  });

  test("последнее побеждает: карточку другого ПК снимают с него", async () => {
    const first = await pc();
    const second = await pc();
    await set(first, card(1));
    await set(second, card(1));
    expect(await cardOf(first)).toBeNull();
    expect(await cardOf(second)).toBe(card(1));
    const [entry] = await journalFor(first);
    expect(entry).toMatchObject({ action: "device.cmdb_unlinked", details: { cmdbItemId: card(1), reason: "moved_to_other_device", toDeviceId: second } });
    await set(second, null);
  });

  test("смена карточки у ПК: прежняя — в журнале", async () => {
    const id = await pc();
    await set(id, card(1));
    await set(id, card(2));
    expect((await journalFor(id))[0].details).toMatchObject({ cmdbItemId: card(2), previous: card(1) });
    await set(id, null);
  });

  test("отвязка — карточки нет, журнал device.cmdb_unlinked; повторная отвязка ничего не пишет", async () => {
    const id = await pc();
    await set(id, card(1));
    await expect(set(id, null)).resolves.toEqual({ changed: true, cmdbItemId: null });
    expect((await journalFor(id))[0]).toMatchObject({ action: "device.cmdb_unlinked", details: { cmdbItemId: card(1) } });
    const before = (await journalFor(id)).length;
    await expect(set(id, null)).resolves.toEqual({ changed: false, cmdbItemId: null });
    expect(await journalFor(id)).toHaveLength(before);
  });
});

describe("отказы", () => {
  test("карточки нет — 404", async () => {
    const id = await pc();
    await expect(set(id, card(99))).rejects.toThrow(new NotFoundException(CMDB_NOT_FOUND));
  });

  test("ПК нет или удалён — 404", async () => {
    await expect(set("00000000-0000-4000-8000-0000000000ff", card(1))).rejects.toThrow(NotFoundException);
    const id = await pc();
    await t.db.update(devices).set({ deletedAt: NOW }).where(eq(devices.id, id));
    await expect(set(id, card(1))).rejects.toThrow(NotFoundException);
  });

  test("ПК в «Неразобранных» или в своей организации — 409 «Сначала отнесите ПК к клиенту из Service Desk»", async () => {
    await expect(set(await pc(null), card(1))).rejects.toThrow(new ConflictException(NOT_DESK_DEVICE));
    await expect(set(await pc(await addOrganization(t.db, "Своя")), card(1))).rejects.toThrow(new ConflictException(NOT_DESK_DEVICE));
  });

  test("карточка другого клиента — 409", async () => {
    await expect(set(await pc(), card(3))).rejects.toThrow(new ConflictException(OTHER_CLIENT_CARD));
  });
});

test("из деска: в журнале нет инженера, есть by, deskEngineerId и requestId", async () => {
  const id = await pc();
  await set(id, card(2), desk);
  expect((await journalFor(id))[0]).toMatchObject({
    engineerId: null,
    action: "device.cmdb_linked",
    details: { cmdbItemId: card(2), by: "service-desk", deskEngineerId: DESK_EMP, requestId: REQUEST },
  });
  await set(id, null);
});

test("снятие системой: все привязки по условию, причина в журнале, by service-desk без инженера", async () => {
  const a = await pc();
  const b = await pc();
  await set(a, card(1));
  await set(b, card(2));
  const removed = await t.db.transaction((tx) => unlinkDevices(tx, eq(devices.organizationId, deskOrg), "card_removed", { engineerId: null, ip: null }));
  expect(removed).toBe(2);
  expect(await cardOf(a)).toBeNull();
  expect((await journalFor(b))[0]).toMatchObject({ engineerId: null, action: "device.cmdb_unlinked", details: { cmdbItemId: card(2), reason: "card_removed", by: "service-desk" } });
  await expect(t.db.transaction((tx) => unlinkDevices(tx, eq(devices.organizationId, deskOrg), "card_removed", { engineerId: null, ip: null }))).resolves.toBe(0);
});
