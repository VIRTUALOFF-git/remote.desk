import { randomUUID } from "node:crypto";
import { ConflictException } from "@nestjs/common";
import { and, desc, eq, inArray } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice, addEngineer, testClock } from "../../test/fixtures";
import { cmdbItems, devices, journal, organizations } from "../db/schema";
import { NOT_DESK_DEVICE, setDeviceCmdb } from "./cmdb-links";
import { DevicesService } from "./devices.service";
import type { Actor } from "./organizations.service";
import { removeOrganization } from "./organization-removal";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");

let t: TestDb;
let service: DevicesService;
let actor: Actor;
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
  actor = { engineerId: (await addEngineer(t.db, "worker", "Инженер")).id, role: "engineer", ip: "192.0.2.5" };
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

describe("удаление клиента сверкой и привязка в консоли", () => {
  test("после удаления клиента ни у одного его бывшего ПК нет карточки, а привязать такой ПК нельзя (409)", async () => {
    const org = await addDeskOrganization(t.db, "Сверка", "44444444-2222-4333-8444-555555555555");
    const linked = await linkedPc(org);
    const free = await addDevice(t.db, "399999001", "Без карточки", org);
    const [card] = await t.db.insert(cmdbItems).values({ id: randomUUID(), companyId: "44444444-2222-4333-8444-555555555555", name: "К-сверка", syncedAt: NOW }).returning();
    const [row] = await t.db.select().from(organizations).where(eq(organizations.id, org));
    await t.db.transaction((tx) => removeOrganization(tx, row, NOW, { engineerId: null, ip: null }));
    const rows = await t.db.select({ id: devices.id, org: devices.organizationId, card: devices.cmdbItemId }).from(devices).where(inArray(devices.id, [linked, free]));
    expect(rows).toEqual(expect.arrayContaining([{ id: linked, org: null, card: null }, { id: free, org: null, card: null }]));
    await expect(
      t.db.transaction((tx) => setDeviceCmdb(tx, free, card.id, { kind: "engineer", engineerId: actor.engineerId, ip: null })),
    ).rejects.toThrow(new ConflictException(NOT_DESK_DEVICE));
  });

  test("удаление клиента сначала блокирует все его живые ПК, в том числе без карточки", async () => {
    const org = await addDeskOrganization(t.db, "Блокировка", "55555555-2222-4333-8444-555555555555");
    const free = await addDevice(t.db, "399999002", "Свободный", org);
    const [row] = await t.db.select().from(organizations).where(eq(organizations.id, org));
    const locked: string[][] = [];
    await t.db.transaction(async (tx) => {
      // Подсматриваем, какие ПК выбираются FOR UPDATE до переноса.
      const spy: typeof tx = new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop !== "select") return Reflect.get(target, prop, receiver);
          return (...args: Parameters<typeof tx.select>) => {
            const builder = target.select(...args);
            return new Proxy(builder, {
              get(b, p, r) {
                if (p !== "from") return Reflect.get(b, p, r);
                return (table: unknown) => {
                  const query = b.from(table as never);
                  if (table !== devices) return query;
                  return new Proxy(query, {
                    get(q, qp, qr) {
                      if (qp !== "where") return Reflect.get(q, qp, qr);
                      return (cond: never) => {
                        const filtered = q.where(cond);
                        return new Proxy(filtered, {
                          get(f, fp, fr) {
                            if (fp !== "for") return Reflect.get(f, fp, fr);
                            return (mode: never) =>
                              f.for(mode).then((list: { id: string }[]) => {
                                locked.push(list.map((d) => d.id));
                                return list;
                              });
                          },
                        });
                      };
                    },
                  });
                };
              },
            });
          };
        },
      });
      await removeOrganization(spy, row, NOW, { engineerId: null, ip: null });
    });
    expect(locked[0]).toEqual([free]);
  });
});
