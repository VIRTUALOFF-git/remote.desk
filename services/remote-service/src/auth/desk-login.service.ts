import { Inject, Injectable } from "@nestjs/common";
import type { KeyObject } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { APP_CONFIG, type AppConfig, deskLoginKey } from "../config";
import { deskTicketsUsed, integrationState } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";
import { type CurrentEngineer, openSession, toCurrent } from "./auth.service";
import { BY_DESK, upsertDeskAccount } from "./desk-account";
import { type DeskTicketCause, type DeskTicketClaims, verifyDeskTicket } from "./desk-ticket";
import { LoginLimiter } from "./login-limiter";

/** Использованные пропуска храним сутки: пропуск живёт минуту, дальше запись не нужна. */
export const USED_TICKET_TTL_MS = 24 * 60 * 60 * 1000;

/** Причина отказа для журнала (наружу — один общий текст). */
export type DeskLoginCause = DeskTicketCause | "replay" | "disabled";

export type DeskLoginResult =
  | { readonly ok: true; readonly token: string; readonly engineer: CurrentEngineer; readonly next: string | null }
  | { readonly ok: false; readonly reason: "unavailable" | "blocked" | "invalid" };

type Opened = { readonly ok: true; readonly token: string; readonly engineer: CurrentEngineer; readonly next: string | null };
type Refused = { readonly ok: false; readonly cause: DeskLoginCause };

/** Вход по пропуску из Service Desk. Деск подписывает пропуск, Remote в деск не ходит. */
@Injectable()
export class DeskLoginService {
  private readonly key: KeyObject | null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(LoginLimiter) private readonly limiter: LoginLimiter,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.key = deskLoginKey(config);
  }

  get configured(): boolean {
    return this.key !== null;
  }

  async login(ticket: string, ip: string | null): Promise<DeskLoginResult> {
    if (this.key === null) return { ok: false, reason: "unavailable" };
    // Тот же ограничитель, что у входа по паролю, — по адресу. Попытка занимается до первого await.
    const keys = [`ip:${ip ?? "unknown"}`];
    const attempt = this.limiter.attempt(keys);
    if (attempt === null) return { ok: false, reason: "blocked" };

    const now = this.clock.now();
    const checked = verifyDeskTicket(ticket, this.key, now.getTime());
    const result = checked.ok ? await this.open(checked.claims, now, ip) : ({ ok: false, cause: checked.cause } as const);
    if (!result.ok) {
      await this.recordFailure(result.cause, ip);
      return { ok: false, reason: "invalid" };
    }
    this.limiter.forgive(keys, attempt);
    return result;
  }

  /**
   * Одна транзакция: связка включена → пропуск ещё не использован → учётка → сессия → журнал.
   * Отказ внутри не бросает исключение, а возвращается: отметка о пропуске сохраняется.
   */
  private open(claims: DeskTicketClaims, now: Date, ip: string | null): Promise<Opened | Refused> {
    return this.db.transaction(async (tx): Promise<Opened | Refused> => {
      // Блокировка строки связки: входы и список сотрудников из деска идут по очереди.
      const [state] = await tx.select().from(integrationState).where(eq(integrationState.id, 1)).for("update");
      if (state === undefined || !state.enabled) return { ok: false, cause: "disabled" };
      if (!(await this.markUsed(tx, claims.jti, now))) return { ok: false, cause: "replay" };

      const row = await upsertDeskAccount(tx, claims);
      const token = await openSession(tx, row.id, now);
      await appendJournal(tx, { engineerId: row.id, action: "auth.login", details: { via: BY_DESK }, ip });
      return { ok: true, token, engineer: toCurrent(row), next: claims.next };
    });
  }

  /** Отмечает пропуск использованным; false — его уже предъявляли. Заодно чистит старые отметки. */
  private async markUsed(tx: DbOrTx, jti: string, now: Date): Promise<boolean> {
    await tx.delete(deskTicketsUsed).where(lt(deskTicketsUsed.usedAt, new Date(now.getTime() - USED_TICKET_TTL_MS)));
    const inserted = await tx
      .insert(deskTicketsUsed)
      .values({ jti, usedAt: now })
      .onConflictDoNothing({ target: deskTicketsUsed.jti })
      .returning({ jti: deskTicketsUsed.jti });
    return inserted.length === 1;
  }

  private recordFailure(cause: DeskLoginCause, ip: string | null): Promise<void> {
    return appendJournal(this.db, {
      engineerId: null,
      action: "auth.login_failed",
      targetType: "engineer",
      details: { reason: "desk_ticket", cause },
      ip,
    });
  }
}
