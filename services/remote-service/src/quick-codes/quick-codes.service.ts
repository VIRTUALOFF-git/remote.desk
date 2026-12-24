import { HttpException, NotFoundException } from "@nestjs/common";
import { and, desc, eq, gt, inArray, isNull, lte } from "drizzle-orm";
import type { CurrentEngineer } from "../auth/auth.service";
import type { LoginLimiter } from "../auth/login-limiter";
import { devices, engineers, organizations, quickCodes, remoteSessions } from "../db/schema";
import type { Clock, Db, DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";
import { isOutsideHours } from "../rules/rules";
import { effectiveRules } from "../rules/rules.store";
import { generateCode, hashCode, isUniqueViolation } from "./quick-code";

export const QUICK_CODE_TTL_MS = 15 * 60 * 1000;
export const REDEEM_MAX_ATTEMPTS = 10;
export const REDEEM_WINDOW_MS = 15 * 60 * 1000;
/**
 * Общий потолок попыток ввода на весь сервис за то же окно: перебор с множества адресов
 * упирается в него (300 попыток при миллионе вариантов — шанс угадать один живой код 0,03%).
 */
export const REDEEM_GLOBAL_MAX_ATTEMPTS = 300;
/** Сколько раз пробовать новый код, если выпал совпадающий с живым. */
const ISSUE_ATTEMPTS = 5;

export interface IssuedCode {
  readonly id: string;
  /** Показывается один раз — в базе только HMAC. */
  readonly code: string;
  readonly ticket: string | null;
  readonly expiresAt: string;
}

export interface ActiveCode {
  readonly id: string;
  readonly ticket: string | null;
  readonly expiresAt: string;
}

/** Ограничители ввода кода: с одного адреса и на весь сервис. */
export interface RedeemLimits {
  readonly perIp: LoginLimiter;
  readonly global: LoginLimiter;
}

/** Что прислала разовая программа вместе с кодом. Страница «только показ» не шлёт ничего. */
export interface RedeemClient {
  readonly engineId: string | null;
  readonly hostname: string | null;
}

const NO_CLIENT: RedeemClient = { engineId: null, hostname: null };

/** waiting — ждёт клиента; redeemed — клиент ввёл код; expired — истёк, не введён; closed — сеанс по коду закрыт. */
export type QuickCodeState = "waiting" | "redeemed" | "expired" | "closed";

export interface QuickCodeStatus {
  readonly id: string;
  readonly ticket: string | null;
  readonly expiresAt: string;
  readonly state: QuickCodeState;
  readonly engineId: string | null;
  readonly hostname: string | null;
  readonly sessionId: string | null;
  /** ID уже есть в системе — как этот ПК записан у нас (имени от программы клиента верить нельзя). */
  readonly registeredAs: { readonly name: string; readonly organizationName: string | null } | null;
}

export interface Redeemed {
  readonly sessionId: string;
  readonly engineerName: string;
}

/**
 * Коды быстрого подключения. Собирается в SessionsModule фабрикой: секрет — из настроек,
 * ограничители попыток — свои экземпляры (10 попыток за 15 минут с адреса, 300 — на всех).
 */
export class QuickCodesService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly secret: string,
    private readonly limits: RedeemLimits,
    private readonly generate: () => string = generateCode,
  ) {}

  async issue(engineer: CurrentEngineer, ticket: string | null, ip: string | null): Promise<IssuedCode> {
    for (let attempt = 0; attempt < ISSUE_ATTEMPTS; attempt += 1) {
      try {
        return await this.tryIssue(engineer, this.generate(), ticket, ip);
      } catch (error) {
        // Совпал с живым кодом — уникальный индекс не дал вставить; берём другой.
        if (!isUniqueViolation(error)) throw error;
      }
    }
    throw new Error("Не удалось выдать уникальный код быстрого подключения");
  }

  async active(engineer: CurrentEngineer): Promise<ActiveCode[]> {
    const rows = await this.db
      .select({ id: quickCodes.id, ticket: quickCodes.ticket, expiresAt: quickCodes.expiresAt })
      .from(quickCodes)
      .where(
        and(
          eq(quickCodes.engineerId, engineer.id),
          isNull(quickCodes.usedAt),
          gt(quickCodes.expiresAt, this.clock.now()),
        ),
      )
      .orderBy(desc(quickCodes.createdAt));
    return rows.map((row) => ({ ...row, expiresAt: row.expiresAt.toISOString() }));
  }

  /** Состояние своего кода для страницы «Быстрое подключение». Чужой или неизвестный — 404. */
  async status(engineer: CurrentEngineer, id: string): Promise<QuickCodeStatus> {
    const [row] = await this.db
      .select({
        id: quickCodes.id,
        ticket: quickCodes.ticket,
        expiresAt: quickCodes.expiresAt,
        usedAt: quickCodes.usedAt,
        engineId: quickCodes.engineId,
        hostname: quickCodes.hostname,
        sessionId: remoteSessions.id,
        endedAt: remoteSessions.endedAt,
      })
      .from(quickCodes)
      .leftJoin(remoteSessions, eq(remoteSessions.quickCodeId, quickCodes.id))
      .where(and(eq(quickCodes.id, id), eq(quickCodes.engineerId, engineer.id)))
      .limit(1);
    if (row === undefined) throw new NotFoundException("Код не найден");
    return {
      registeredAs: row.engineId === null ? null : await this.registeredAs(row.engineId),
      id: row.id,
      ticket: row.ticket,
      expiresAt: row.expiresAt.toISOString(),
      state: stateOf(row, this.clock.now()),
      engineId: row.engineId,
      hostname: row.hostname,
      sessionId: row.sessionId,
    };
  }

  private async registeredAs(engineId: string): Promise<QuickCodeStatus["registeredAs"]> {
    const [device] = await this.db
      .select({ name: devices.name, organizationName: organizations.name })
      .from(devices)
      .leftJoin(organizations, and(eq(organizations.id, devices.organizationId), isNull(organizations.deletedAt)))
      .where(and(eq(devices.engineId, engineId), isNull(devices.deletedAt)))
      .limit(1);
    return device ?? null;
  }

  /** Открытый путь: клиент вводит код. Каждая попытка считается — и удачная, и нет. */
  async redeem(code: string, ip: string | null, client: RedeemClient = NO_CLIENT): Promise<Redeemed> {
    const ipKeys = [`ip:${ip ?? "unknown"}`];
    if (this.limits.perIp.isBlocked(ipKeys) || this.limits.global.isBlocked(["all"])) {
      throw new HttpException("Слишком много попыток. Подождите 15 минут", 429);
    }
    this.limits.perIp.recordFailure(ipKeys);
    this.limits.global.recordFailure(["all"]);

    const result = await this.db.transaction((tx) => this.consume(tx, hashCode(this.secret, code), ip, client));
    if (result !== null) return result;
    await appendJournal(this.db, { engineerId: null, action: "quick_code.redeem_failed", ip });
    throw new NotFoundException("Код неверный, истёк или уже использован");
  }

  private tryIssue(engineer: CurrentEngineer, code: string, ticket: string | null, ip: string | null) {
    const now = this.clock.now();
    const codeHash = hashCode(this.secret, code);
    return this.db.transaction(async (tx) => {
      // Истёкший неиспользованный код с тем же значением уже мёртв — убираем, чтобы не мешал индексу.
      await tx
        .delete(quickCodes)
        .where(and(eq(quickCodes.codeHash, codeHash), isNull(quickCodes.usedAt), lte(quickCodes.expiresAt, now)));
      const [row] = await tx
        .insert(quickCodes)
        .values({
          codeHash,
          engineerId: engineer.id,
          ticket,
          createdAt: now,
          expiresAt: new Date(now.getTime() + QUICK_CODE_TTL_MS),
        })
        .returning({ id: quickCodes.id, expiresAt: quickCodes.expiresAt });
      await appendJournal(tx, {
        engineerId: engineer.id,
        action: "quick_code.issued",
        targetType: "quick_code",
        targetId: row.id,
        details: { ticket },
        ip,
      });
      return { id: row.id, code, ticket, expiresAt: row.expiresAt.toISOString() };
    });
  }

  /**
   * Гасит код условным UPDATE … WHERE used_at IS NULL: из двух одновременных вводов
   * строку получит только один, второй увидит 0 строк. Код выключенного инженера не подходит.
   */
  private async consume(tx: DbOrTx, codeHash: string, ip: string | null, client: RedeemClient): Promise<Redeemed | null> {
    const now = this.clock.now();
    const activeEngineers = tx.select({ id: engineers.id }).from(engineers).where(eq(engineers.active, true));
    const [used] = await tx
      .update(quickCodes)
      .set({ usedAt: now, engineId: client.engineId, hostname: client.hostname })
      .where(
        and(
          eq(quickCodes.codeHash, codeHash),
          isNull(quickCodes.usedAt),
          gt(quickCodes.expiresAt, now),
          inArray(quickCodes.engineerId, activeEngineers),
        ),
      )
      .returning();
    if (used === undefined) return null;

    // Разовый ПК ни к какому клиенту не относится — рабочие часы общие.
    const { workHours } = await effectiveRules(tx, null);
    const [session] = await tx
      .insert(remoteSessions)
      .values({
        engineerId: used.engineerId,
        kind: "one-time",
        quickCodeId: used.id,
        ticket: used.ticket,
        startedAt: now,
        outsideHours: isOutsideHours(workHours, now),
      })
      .returning({ id: remoteSessions.id });
    await appendJournal(tx, {
      engineerId: used.engineerId,
      action: "quick_code.redeemed",
      targetType: "quick_code",
      targetId: used.id,
      details: { sessionId: session.id, engineId: client.engineId, hostname: client.hostname },
      ip,
    });
    await appendJournal(tx, {
      engineerId: used.engineerId,
      action: "session.started",
      targetType: "session",
      targetId: session.id,
      details: { quickCodeId: used.id, oneTime: true },
      ip,
    });
    const [owner] = await tx.select({ name: engineers.name }).from(engineers).where(eq(engineers.id, used.engineerId));
    return { sessionId: session.id, engineerName: owner.name };
  }
}

function stateOf(
  row: { usedAt: Date | null; expiresAt: Date; sessionId: string | null; endedAt: Date | null },
  now: Date,
): QuickCodeState {
  if (row.usedAt === null) return row.expiresAt > now ? "waiting" : "expired";
  return row.sessionId !== null && row.endedAt === null ? "redeemed" : "closed";
}
