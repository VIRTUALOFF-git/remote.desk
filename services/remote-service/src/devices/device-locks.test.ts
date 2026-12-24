import { ConflictException } from "@nestjs/common";
import { createTestDb, type TestDb } from "../../test/db";
import { addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import { deviceGroups } from "../db/schema";
import type { Db } from "../db/types";
import { DevicesService } from "./devices.service";
import { type Actor, OrganizationsService } from "./organizations.service";

const clock = testClock(new Date("2026-12-24T10:00:00Z"));
const ID = "00000000-0000-4000-8000-000000000001";
const failingDb = (error: unknown) => ({ transaction: () => Promise.reject(error) }) as unknown as Db;
const DEADLOCK = Object.assign(new Error("deadlock detected"), { code: "40P01" });
const somebody: Actor = { engineerId: ID, role: "admin", ip: null };

describe("взаимная блокировка 40P01 — 409 «повторите», а не 500", () => {
  const calls = (db: Db): readonly (readonly [string, () => Promise<unknown>])[] => {
    const devices = new DevicesService(db, clock);
    const organizations = new OrganizationsService(db, clock);
    return [
      ["правка ПК", () => devices.update(ID, { name: "x" }, somebody)],
      ["удаление ПК", () => devices.remove(ID, somebody)],
      ["правка клиента", () => organizations.update(ID, { name: "x" }, somebody)],
      ["удаление клиента", () => organizations.remove(ID, somebody)],
    ];
  };

  test.each(calls(failingDb(DEADLOCK)))("%s", async (_name, run) => {
    const failure = await run().catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ConflictException);
    expect((failure as Error).message).toMatch(/повторите/);
  });

  test.each(calls(failingDb(new Error("сбой"))))("%s: прочие ошибки — как есть", async (_name, run) => {
    await expect(run()).rejects.toThrow("сбой");
  });
});

describe("клиент блокируется, только когда ПК меняет место", () => {
  let t: TestDb;
  let service: DevicesService;
  let actor: Actor;
  let org: string;
  let groupId: string;
  let id: string;

  beforeAll(async () => {
    t = await createTestDb();
    service = new DevicesService(t.db, clock);
    actor = { engineerId: (await addEngineer(t.db, "worker", "Инженер")).id, role: "engineer", ip: null };
    org = await addOrganization(t.db, "Клиент");
    [{ id: groupId }] = await t.db.insert(deviceGroups).values({ organizationId: org, name: "Офис" }).returning();
    id = await addDevice(t.db, "100200300", "ПК", org);
  });
  afterAll(() => t.close());

  test("клиент и группа прежние — без проверки места и блокировки; изменились — с ней", async () => {
    const check = vi.spyOn(service as unknown as { checkPlacement: () => Promise<void> }, "checkPlacement");
    await service.update(id, { name: "Новое имя" }, actor);
    await service.update(id, { name: "Ещё имя", organizationId: org, groupId: null }, actor);
    expect(check).not.toHaveBeenCalled();
    await service.update(id, { groupId }, actor);
    expect(check).toHaveBeenCalledTimes(1);
    await expect(service.update(id, { organizationId: org, groupId }, actor)).resolves.toMatchObject({ groupId });
    expect(check).toHaveBeenCalledTimes(1);
    await service.update(id, { organizationId: null }, actor);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
