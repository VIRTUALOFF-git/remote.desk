import { HttpException, NotFoundException } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addEngineer, testClock } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { LoginLimiter } from "../auth/login-limiter";
import { engineers, journal, quickCodes, remoteSessions } from "../db/schema";
import { hashCode } from "./quick-code";
import {
  QUICK_CODE_TTL_MS,
  QuickCodesService,
  REDEEM_GLOBAL_MAX_ATTEMPTS,
  REDEEM_MAX_ATTEMPTS,
  REDEEM_WINDOW_MS,
} from "./quick-codes.service";

const SECRET = "секрет-для-теста-0123456789abcdefgh";
const START = new Date("2026-12-14T09:00:00Z");
const MINUTE = 60 * 1000;
const clock = testClock(START);

let t: TestDb;
let engineer: CurrentEngineer;
let other: CurrentEngineer;

/** Генератор, который выдаёт коды по списку (последний — повторяется). */
function scripted(...codes: string[]): () => string {
  let i = 0;
  return () => codes[Math.min(i++, codes.length - 1)];
}

function newService(
  generate: () => string,
  perIp = new LoginLimiter(() => clock.now().getTime(), 1000),
  global = new LoginLimiter(() => clock.now().getTime(), 100000),
) {
  return new QuickCodesService(t.db, clock, SECRET, { perIp, global }, generate);
}

beforeAll(async () => {
  t = await createTestDb();
  engineer = await addEngineer(t.db, "ivanov", "Иван Иванов");
  other = await addEngineer(t.db, "petrov", "Пётр Петров");
});
afterAll(() => t.close());
beforeEach(() => clock.set(START));

test("выдаёт код на 15 минут, в базе только HMAC, событие в журнале", async () => {
  const issued = await newService(scripted("012345")).issue(engineer, "SD-5", "192.0.2.1");
  expect(issued).toEqual({
    id: expect.any(String),
    code: "012345",
    ticket: "SD-5",
    expiresAt: new Date(START.getTime() + QUICK_CODE_TTL_MS).toISOString(),
  });
  expect(QUICK_CODE_TTL_MS).toBe(15 * MINUTE);
  const [row] = await t.db.select().from(quickCodes).where(eq(quickCodes.id, issued.id));
  expect(row.codeHash).toBe(hashCode(SECRET, "012345"));
  expect(JSON.stringify(row)).not.toContain("012345");
  const [entry] = await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1);
  expect(entry).toMatchObject({ action: "quick_code.issued", engineerId: engineer.id, targetId: issued.id });
  expect(JSON.stringify(entry)).not.toContain("012345");
});

test("сеанс по коду помечается по общим рабочим часам", async () => {
  const redeemAt = async (code: string, iso: string) => {
    clock.set(new Date(iso));
    await newService(scripted(code)).issue(engineer, null, null);
    const { sessionId } = await newService(scripted(code)).redeem(code, "192.0.2.1");
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, sessionId));
    return row.outsideHours;
  };
  await expect(redeemAt("700001", "2026-12-21T19:59:00+03:00")).resolves.toBe(false);
  await expect(redeemAt("700002", "2026-12-26T12:00:00+03:00")).resolves.toBe(true);
});

test("совпал с живым кодом — выдаётся другой", async () => {
  const first = await newService(scripted("111111")).issue(engineer, null, null);
  const second = await newService(scripted("111111", "111111", "222222")).issue(other, null, null);
  expect(first.code).toBe("111111");
  expect(second.code).toBe("222222");
});

test("если уникальный код не находится — ошибка, а не дубль", async () => {
  await newService(scripted("333333")).issue(engineer, null, null);
  await expect(newService(scripted("333333")).issue(engineer, null, null)).rejects.toThrow(/уникальный код/);
});

test("истёкший неиспользованный код с тем же значением не мешает новому", async () => {
  await newService(scripted("444444")).issue(engineer, null, null);
  clock.advance(QUICK_CODE_TTL_MS + MINUTE);
  const again = await newService(scripted("444444")).issue(engineer, null, null);
  expect(again.code).toBe("444444");
});

test("свои живые коды — без самих кодов, без чужих, истёкших и использованных", async () => {
  const fresh = await createTestDb();
  try {
    const a = await addEngineer(fresh.db, "a", "А");
    const b = await addEngineer(fresh.db, "b", "Б");
    const service = new QuickCodesService(fresh.db, clock, SECRET, { perIp: new LoginLimiter(), global: new LoginLimiter() }, scripted("1"));
    const make = (who: CurrentEngineer, code: string, ticket: string | null) =>
      new QuickCodesService(fresh.db, clock, SECRET, { perIp: new LoginLimiter(), global: new LoginLimiter() }, scripted(code)).issue(who, ticket, null);
    await make(a, "500000", "старый");
    clock.advance(10 * MINUTE);
    const live = await make(a, "500001", "SD-1");
    const used = await make(a, "500002", null);
    await make(b, "500003", null);
    await service.redeem("500002", "198.51.100.1");
    clock.advance(6 * MINUTE);

    const active = await service.active(a);
    expect(active).toEqual([{ id: live.id, ticket: "SD-1", expiresAt: live.expiresAt }]);
    expect(active.map((c) => c.id)).not.toContain(used.id);
  } finally {
    await fresh.close();
  }
});

describe("ввод кода", () => {
  test("гасит код и создаёт разовый сеанс на инженера кода", async () => {
    const issued = await newService(scripted("555555")).issue(engineer, "SD-9", null);
    clock.advance(MINUTE);
    const result = await newService(scripted("0")).redeem("555555", "198.51.100.2");
    expect(result).toEqual({ sessionId: expect.any(String), engineerName: "Иван Иванов" });

    const [session] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, result.sessionId));
    expect(session).toMatchObject({
      kind: "one-time",
      engineerId: engineer.id,
      deviceId: null,
      quickCodeId: issued.id,
      ticket: "SD-9",
      startedAt: clock.now(),
    });
    const [code] = await t.db.select().from(quickCodes).where(eq(quickCodes.id, issued.id));
    expect(code.usedAt).toEqual(clock.now());

    const entries = await t.db.select().from(journal).where(eq(journal.ip, "198.51.100.2"));
    expect(entries.map((e) => e.action).sort()).toEqual(["quick_code.redeemed", "session.started"]);
  });

  test("второй ввод того же кода — 404", async () => {
    await newService(scripted("666666")).issue(engineer, null, null);
    const service = newService(scripted("0"));
    await service.redeem("666666", null);
    await expect(service.redeem("666666", null)).rejects.toBeInstanceOf(NotFoundException);
  });

  test("истёкший код — 404, неверный — 404 с записью в журнал", async () => {
    await newService(scripted("777777")).issue(engineer, null, null);
    clock.advance(QUICK_CODE_TTL_MS);
    await expect(newService(scripted("0")).redeem("777777", null)).rejects.toBeInstanceOf(NotFoundException);
    await expect(newService(scripted("0")).redeem("000001", "203.0.113.9")).rejects.toThrow(/неверный/);
    const [entry] = await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1);
    expect(entry).toMatchObject({ action: "quick_code.redeem_failed", engineerId: null, ip: "203.0.113.9" });
  });

  test("код выключенного инженера не подходит", async () => {
    const gone = await addEngineer(t.db, "gone", "Уволенный");
    await newService(scripted("888888")).issue(gone, null, null);
    await t.db.update(engineers).set({ active: false }).where(eq(engineers.id, gone.id));
    await expect(newService(scripted("0")).redeem("888888", null)).rejects.toBeInstanceOf(NotFoundException);
  });

  test("гонка: два одновременных ввода одного кода — успех ровно один", async () => {
    await newService(scripted("999999")).issue(engineer, null, null);
    const service = newService(scripted("0"));
    const results = await Promise.allSettled([service.redeem("999999", null), service.redeem("999999", null)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(NotFoundException);
    const [code] = await t.db.select().from(quickCodes).where(eq(quickCodes.codeHash, hashCode(SECRET, "999999")));
    const sessions = await t.db.select().from(remoteSessions).where(eq(remoteSessions.quickCodeId, code.id));
    expect(sessions).toHaveLength(1);
  });

  test("не больше 10 попыток за 15 минут с адреса — дальше 429, потом снова можно", async () => {
    const limiter = new LoginLimiter(() => clock.now().getTime(), REDEEM_MAX_ATTEMPTS, REDEEM_WINDOW_MS);
    const service = newService(scripted("0"), limiter);
    for (let i = 0; i < REDEEM_MAX_ATTEMPTS; i += 1) {
      await expect(service.redeem("000000", "203.0.113.50")).rejects.toBeInstanceOf(NotFoundException);
    }
    const blocked = await service.redeem("000000", "203.0.113.50").catch((e: unknown) => e);
    expect(blocked).toBeInstanceOf(HttpException);
    expect((blocked as HttpException).getStatus()).toBe(429);
    // Другой адрес не задет.
    await expect(service.redeem("000000", "203.0.113.51")).rejects.toBeInstanceOf(NotFoundException);
    clock.advance(REDEEM_WINDOW_MS + 1);
    await expect(service.redeem("000000", "203.0.113.50")).rejects.toBeInstanceOf(NotFoundException);
    expect(REDEEM_MAX_ATTEMPTS).toBe(10);
    expect(REDEEM_WINDOW_MS).toBe(15 * MINUTE);
  });

  test("общий потолок попыток на весь сервис: смена адреса не помогает перебору", async () => {
    const global = new LoginLimiter(() => clock.now().getTime(), 3, REDEEM_WINDOW_MS);
    const service = newService(scripted("0"), undefined, global);
    for (let i = 0; i < 3; i += 1) {
      await expect(service.redeem("000000", `203.0.113.${60 + i}`)).rejects.toBeInstanceOf(NotFoundException);
    }
    const blocked = await service.redeem("000000", "203.0.113.70").catch((e: unknown) => e);
    expect((blocked as HttpException).getStatus()).toBe(429);
    expect(REDEEM_GLOBAL_MAX_ATTEMPTS).toBeGreaterThanOrEqual(100);
  });
});
