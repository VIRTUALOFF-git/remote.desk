import { ConflictException } from "@nestjs/common";
import type { Db } from "../db/types";
import { DeskCmdbService } from "../desk-integration/desk-cmdb.service";
import { CmdbService } from "./cmdb.service";
import { isDeadlock } from "./db-errors";
import type { DevicesService } from "./devices.service";

const DEADLOCK = Object.assign(new Error("deadlock detected"), { code: "40P01" });
const failingDb = (error: unknown) => ({ transaction: () => Promise.reject(error) }) as unknown as Db;
const actor = { engineerId: "00000000-0000-4000-8000-000000000001", ip: null };
const devicesStub = { get: async () => ({}) } as unknown as DevicesService;

describe("взаимная блокировка при встречной привязке", () => {
  test("isDeadlock узнаёт код 40P01, в том числе во вложенной причине", () => {
    expect(isDeadlock(DEADLOCK)).toBe(true);
    expect(isDeadlock(new Error("обёртка", { cause: DEADLOCK }))).toBe(true);
    expect(isDeadlock(Object.assign(new Error("другое"), { code: "23505" }))).toBe(false);
    expect(isDeadlock("40P01")).toBe(false);
  });

  test("привязка в консоли: 40P01 — 409 «повторите», а не 500", async () => {
    const service = new CmdbService(failingDb(DEADLOCK), devicesStub);
    await expect(service.setForDevice("d", "c", actor)).rejects.toThrow(ConflictException);
  });

  test("прочие ошибки базы не превращаются в 409", async () => {
    const service = new CmdbService(failingDb(new Error("сбой")), devicesStub);
    await expect(service.setForDevice("d", "c", actor)).rejects.toThrow("сбой");
  });
});

test("привязка из деска: 40P01 — 409 «повторите»", async () => {
  // Отметка обмена до транзакции проходит, транзакция падает взаимной блокировкой.
  const chain = { set: () => chain, where: async () => undefined };
  const db = { update: () => chain, transaction: () => Promise.reject(DEADLOCK) } as unknown as Db;
  const service = new DeskCmdbService(db, { now: () => new Date("2026-12-21T10:00:00Z") });
  await expect(
    service.link("00000000-0000-4000-8000-000000000002", {
      cmdbItemId: null,
      requestId: "00000000-0000-4000-8000-000000000003",
      by: "00000000-0000-4000-8000-000000000004",
    }),
  ).rejects.toThrow(ConflictException);
});
