import { BadRequestException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice } from "../../test/fixtures";
import { cmdbItems, devices, journal } from "../db/schema";
import { applyCmdbSnapshot, type CmdbCard, EMPTY_CMDB_SNAPSHOT } from "./cmdb-snapshot";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const OTHER = "22222222-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");
const LATER = new Date("2026-12-21T10:01:00Z");
const cardId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const card = (n: number, over: Partial<CmdbCard> = {}): CmdbCard => ({
  id: cardId(n),
  companyId: COMPANY,
  name: `ПК-${n}`,
  cardNo: n,
  serialNumber: `SN${n}`,
  model: null,
  typeName: "Рабочая станция",
  contactName: null,
  ...over,
});

let t: TestDb;
let device: string;
const apply = (cards: readonly CmdbCard[], now = NOW) => t.db.transaction((tx) => applyCmdbSnapshot(tx, cards, now));
const copy = () => t.db.select().from(cmdbItems).orderBy(cmdbItems.cardNo);
const link = (id: string | null) => t.db.update(devices).set({ cmdbItemId: id }).where(eq(devices.id, device));
const cardOfDevice = async () => (await t.db.select({ c: devices.cmdbItemId }).from(devices).where(eq(devices.id, device)))[0].c;

beforeAll(async () => {
  t = await createTestDb();
  device = await addDevice(t.db, "400000001", "БУХ-03", await addDeskOrganization(t.db, "Клиент", COMPANY));
});
beforeEach(async () => {
  await link(null);
  await t.db.delete(cmdbItems);
});
afterAll(() => t.close());

test("первая копия: все карточки новые, время — время обмена", async () => {
  await expect(apply([card(1), card(2)])).resolves.toEqual({ created: 2, updated: 0, removed: 0, unlinked: 0 });
  expect(await copy()).toEqual([
    { ...card(1), syncedAt: NOW },
    { ...card(2), syncedAt: NOW },
  ]);
});

test("тот же список ещё раз — ничего не меняется, время прежнее", async () => {
  await apply([card(1)]);
  await expect(apply([card(1)], LATER)).resolves.toEqual({ created: 0, updated: 0, removed: 0, unlinked: 0 });
  expect((await copy())[0].syncedAt).toEqual(NOW);
});

test("изменённая карточка обновляется вместе со временем", async () => {
  await apply([card(1)]);
  await expect(apply([card(1, { name: "БУХ-03", contactName: "Анна К." })], LATER)).resolves.toMatchObject({ updated: 1 });
  expect((await copy())[0]).toMatchObject({ name: "БУХ-03", contactName: "Анна К.", syncedAt: LATER });
});

test("карточки, которой нет в списке, больше нет; привязка ПК к ней снята и записана в журнал", async () => {
  await apply([card(1), card(2)]);
  await link(cardId(1));
  await expect(apply([card(2)])).resolves.toEqual({ created: 0, updated: 0, removed: 1, unlinked: 1 });
  expect((await copy()).map((c) => c.id)).toEqual([cardId(2)]);
  expect(await cardOfDevice()).toBeNull();
  const [entry] = await t.db
    .select()
    .from(journal)
    .where(and(eq(journal.action, "device.cmdb_unlinked"), eq(journal.targetId, device)))
    .orderBy(desc(journal.id));
  expect(entry).toMatchObject({ engineerId: null, details: { cmdbItemId: cardId(1), reason: "card_removed", by: "service-desk" } });
});

test("карточка перешла к другому клиенту — привязка снята", async () => {
  await apply([card(1)]);
  await link(cardId(1));
  await expect(apply([card(1, { companyId: OTHER })])).resolves.toMatchObject({ updated: 1, unlinked: 1 });
  expect(await cardOfDevice()).toBeNull();
});

test("пустой список при непустой копии — 400, копия цела", async () => {
  await apply([card(1)]);
  await expect(apply([])).rejects.toThrow(new BadRequestException(EMPTY_CMDB_SNAPSHOT));
  expect(await copy()).toHaveLength(1);
});

test("пустой список при пустой копии — ничего не делает", async () => {
  await expect(apply([])).resolves.toEqual({ created: 0, updated: 0, removed: 0, unlinked: 0 });
});

test("одна карточка дважды в списке — берётся последняя", async () => {
  await expect(apply([card(1, { name: "Старое" }), card(1, { name: "Новое" })])).resolves.toMatchObject({ created: 1 });
  expect((await copy())[0].name).toBe("Новое");
});

test("больше одной пачки (1200 карточек) — добавляются и удаляются целиком", async () => {
  const many = Array.from({ length: 1200 }, (_, i) => card(i + 1));
  await expect(apply(many)).resolves.toMatchObject({ created: 1200 });
  await expect(apply([card(1)])).resolves.toMatchObject({ removed: 1199 });
  expect(await copy()).toHaveLength(1);
}, 30_000);
