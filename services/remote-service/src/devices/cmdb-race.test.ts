import { ConflictException, ServiceUnavailableException } from "@nestjs/common";
import type { Db } from "../db/types";
import { DeskCmdbService } from "../desk-integration/desk-cmdb.service";
import { CmdbService } from "./cmdb.service";
import { isDeadlock } from "./db-errors";
import type { DevicesService } from "./devices.service";

const DEADLOCK = Object.assign(new Error("deadlock detected"), { code: "40P01" });
const failingDb = (error: unknown) => ({ transaction: () => Promise.reject(error) }) as unknown as Db;
const actor = { engineerId: "00000000-0000-4000-8000-000000000001", role: "engineer", ip: null } as const;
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

describe("привязка из деска: гонка — 503 «повторите», чтобы переходник повторил запрос", () => {
  const UNIQUE = Object.assign(new Error("duplicate key"), { code: "23505" });
  const deskService = (error: unknown) => {
    // Отметка обмена до транзакции проходит, транзакция падает.
    const chain = { set: () => chain, where: async () => undefined };
    const db = { update: () => chain, transaction: () => Promise.reject(error) } as unknown as Db;
    return new DeskCmdbService(db, { now: () => new Date("2026-12-21T10:00:00Z") });
  };
  const link = (service: DeskCmdbService) =>
    service.link("00000000-0000-4000-8000-000000000002", {
      cmdbItemId: null,
      requestId: "00000000-0000-4000-8000-000000000003",
      by: "00000000-0000-4000-8000-000000000004",
    });

  test.each([
    ["взаимная блокировка 40P01", DEADLOCK],
    ["нарушение уникальности 23505", UNIQUE],
  ])("%s — 503 с текстом «повторите»", async (_title, error) => {
    const failure = await link(deskService(error)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect((failure as Error).message).toMatch(/повторите/);
  });

  test("прочие ошибки — как есть", async () => {
    await expect(link(deskService(new Error("сбой")))).rejects.toThrow("сбой");
  });
});
