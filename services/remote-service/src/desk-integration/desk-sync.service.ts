import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { type DeskState, deskOutbox, integrationState, organizations, remoteSessions } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { removeOrganization } from "../devices/organization-removal";
import { appendJournal } from "../journal/journal";
import { ticketNumberOf } from "../sessions/desk-billing";
import { applyRoster, type RosterEntry, type RosterResult } from "./engineer-roster";
import { readState } from "./integration.service";

/** Живой клиент деска. Удаление — только полной сверкой (см. applySnapshot). */
export interface CompanyChange {
  readonly id: string;
  readonly name: string;
}

export interface SyncResult {
  readonly created: number;
  readonly updated: number;
  readonly removed: number;
}

export interface OutboxItem {
  readonly id: string;
  readonly kind: string;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
}

/** Итог переходника по элементу очереди сеанса; attemptId — из элемента очереди. */
export type DeskResult = { readonly attemptId: string } & (
  | { readonly ok: true; readonly ticketNumber: number }
  | { readonly ok: false; readonly error: string }
);

type Organization = typeof organizations.$inferSelect;

const FROM_DESK = { engineerId: null, ip: null } as const;
const NOT_ENABLED = "Связка с Service Desk не включена в Remote";
/** Причина отказа, когда деск ответил номером другой заявки, чем привязан к сеансу. */
export const TICKET_MISMATCH_ERROR = "Service Desk ответил номером другой заявки — привяжите заново";

/** Сверка может удалить без вопросов не больше стольких клиентов деска… */
export const SNAPSHOT_MIN_REMOVALS = 5;
/** …или не больше этой доли живых клиентов деска, если она больше. */
export const SNAPSHOT_MAX_REMOVAL_SHARE = 0.2;

/** Предохранитель сверки: пустой список или удаление слишком многих — 409, сверка отменяется. */
export function assertSafeSnapshot(listed: number, removing: number, live: number): void {
  if (live === 0) return;
  if (listed === 0) throw new ConflictException("Пустой список клиентов из Service Desk — сверка отменена");
  const allowed = Math.max(SNAPSHOT_MIN_REMOVALS, Math.floor(live * SNAPSHOT_MAX_REMOVAL_SHARE));
  if (removing > allowed) {
    throw new ConflictException(`Сверка удалила бы ${removing} клиентов из ${live} — отменено, проверьте Service Desk`);
  }
}

/** Всё, что переходник деска делает в Remote. Каждый вызов — отметка «связь была». */
@Injectable()
export class DeskSyncService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Отметка переходника с его последней ошибкой (null — всё хорошо). Отвечает, включена ли связка. */
  async heartbeat(lastError: string | null): Promise<{ enabled: boolean }> {
    await this.db
      .update(integrationState)
      .set({ lastExchangeAt: this.clock.now(), lastError })
      .where(eq(integrationState.id, 1));
    return { enabled: (await readState(this.db)).enabled };
  }

  /** Пачка новых или изменённых клиентов (событие деска). Никого не удаляет. */
  async applyCompanies(changes: readonly CompanyChange[]): Promise<SyncResult> {
    await this.touch();
    return this.db.transaction(async (tx) => {
      await this.requireEnabled(tx);
      return { ...(await this.apply(tx, changes)), removed: 0 };
    });
  }

  /**
   * Полный список активных клиентов: всех клиентов деска, которых в нём нет, удаляем.
   * Предохранитель: пустой или подозрительно короткий список не применяется (409), чтобы сбой
   * на стороне деска не удалил клиентов разом. Отказ откатывает всю сверку.
   */
  async applySnapshot(active: readonly CompanyChange[]): Promise<SyncResult> {
    await this.touch();
    return this.db.transaction(async (tx) => {
      await this.requireEnabled(tx);
      const keep = new Set(active.map((c) => c.id));
      const live = await tx
        .select()
        .from(organizations)
        .where(and(eq(organizations.source, "service-desk"), isNull(organizations.deletedAt)))
        .for("update");
      const gone = live.filter((org) => org.externalId !== null && !keep.has(org.externalId));
      assertSafeSnapshot(keep.size, gone.length, live.length);
      const applied = await this.apply(tx, active);
      for (const org of gone) await removeOrganization(tx, org, this.clock.now(), FROM_DESK);
      return { ...applied, removed: gone.length };
    });
  }

  /** Полный список сотрудников деска с доступом к Remote (см. applyRoster). */
  async applyEngineers(roster: readonly RosterEntry[]): Promise<RosterResult> {
    await this.touch();
    return this.db.transaction(async (tx) => {
      await this.requireEnabled(tx);
      return applyRoster(tx, roster);
    });
  }

  async pendingOutbox(limit: number): Promise<OutboxItem[]> {
    await this.touch();
    const rows = await this.db
      .select()
      .from(deskOutbox)
      .where(isNull(deskOutbox.ackedAt))
      .orderBy(asc(deskOutbox.id))
      .limit(limit);
    return rows.map((r) => ({ id: String(r.id), kind: r.kind, payload: r.payload, createdAt: r.createdAt.toISOString() }));
  }

  /** Подтверждение доставки; повторное подтверждение ничего не меняет. */
  async ack(ids: readonly string[]): Promise<{ acked: number }> {
    await this.touch();
    if (ids.length === 0) return { acked: 0 };
    const rows = await this.db
      .update(deskOutbox)
      .set({ ackedAt: this.clock.now() })
      .where(and(inArray(deskOutbox.id, ids.map(Number)), isNull(deskOutbox.ackedAt)))
      .returning({ id: deskOutbox.id });
    return { acked: rows.length };
  }

  /**
   * Итог по сеансу от переходника: sent и номер заявки (в том числе новой) или failed с причиной.
   * Итог устаревшей попытки (сеанс уже перепривязан) — 200 без изменений. Для текущей попытки:
   * queued → итог; тот же итог повторно — без изменений; противоположный или сеанс не ждёт итога — 409.
   */
  async sessionResult(id: string, result: DeskResult): Promise<{ deskState: DeskState }> {
    await this.touch();
    const target = result.ok ? "sent" : "failed";
    const outcome = await this.db.transaction(async (tx): Promise<{ deskState: DeskState } | { mismatch: number }> => {
      const [row] = await tx
        .select({
          deskState: remoteSessions.deskState,
          attemptId: remoteSessions.deskAttemptId,
          attemptKind: remoteSessions.deskAttemptKind,
          ticket: remoteSessions.ticket,
        })
        .from(remoteSessions)
        .where(eq(remoteSessions.id, id))
        .for("update");
      if (row === undefined) throw new NotFoundException("Сеанс не найден");
      if (row.attemptId !== result.attemptId) return { deskState: row.deskState };
      // Попытка с номером заявки: деск обязан ответить тем же номером, иначе итог не принимаем.
      const expected = row.attemptKind === "session.finished" ? ticketNumberOf(row.ticket) : null;
      if (result.ok && expected !== null && expected !== result.ticketNumber) {
        await this.rejectMismatch(tx, id, row.deskState, result, expected);
        return { mismatch: expected };
      }
      if (row.deskState === target) return { deskState: target };
      if (row.deskState !== "queued") throw new ConflictException("Сеанс не ждёт такого итога из Service Desk");
      await tx
        .update(remoteSessions)
        .set(result.ok ? { deskState: "sent", ticket: String(result.ticketNumber), deskError: null } : { deskState: "failed", deskError: result.error })
        .where(eq(remoteSessions.id, id));
      await appendJournal(tx, {
        engineerId: null,
        action: "session.desk_result",
        targetType: "session",
        targetId: id,
        details: result.ok
          ? { attemptId: result.attemptId, ok: true, ticketNumber: result.ticketNumber }
          : { attemptId: result.attemptId, ok: false, error: result.error },
      });
      return { deskState: target };
    });
    if (!("mismatch" in outcome)) return outcome;
    throw new ConflictException("Service Desk ответил номером другой заявки — итог не принят");
  }

  /**
   * Деск ответил номером другой заявки: итог не принимаем. Ждущий сеанс переводим в failed,
   * чтобы он не застрял в очереди и инженер привязал его заново; отказ — в журнал.
   */
  private async rejectMismatch(
    tx: DbOrTx,
    id: string,
    deskState: DeskState,
    result: Extract<DeskResult, { ok: true }>,
    expectedTicket: number,
  ): Promise<void> {
    if (deskState === "queued") {
      await tx
        .update(remoteSessions)
        .set({ deskState: "failed", deskError: TICKET_MISMATCH_ERROR })
        .where(eq(remoteSessions.id, id));
    }
    await appendJournal(tx, {
      engineerId: null,
      action: "session.desk_result",
      targetType: "session",
      targetId: id,
      details: {
        attemptId: result.attemptId,
        ok: true,
        ticketNumber: result.ticketNumber,
        rejected: "ticket_mismatch",
        expectedTicket,
      },
    });
  }

  private async apply(tx: DbOrTx, changes: readonly CompanyChange[]): Promise<Omit<SyncResult, "removed">> {
    const known = await this.lockKnown(tx, changes);
    let created = 0;
    let updated = 0;
    for (const change of changes) {
      const current = known.get(change.id);
      if (current === undefined) {
        const [row] = await tx
          .insert(organizations)
          .values({ name: change.name, source: "service-desk", externalId: change.id })
          .returning();
        await this.journal(tx, "organization.created", row.id, { name: change.name });
        known.set(change.id, row);
        created += 1;
      } else if (current.deletedAt !== null || current.name !== change.name) {
        await tx.update(organizations).set({ name: change.name, deletedAt: null }).where(eq(organizations.id, current.id));
        await this.journal(tx, "organization.updated", current.id, {
          name: change.name,
          ...(current.deletedAt !== null ? { restored: true } : {}),
        });
        known.set(change.id, { ...current, name: change.name, deletedAt: null });
        updated += 1;
      }
    }
    return { created, updated };
  }

  /** Клиенты деска из пачки (и удалённые тоже) — одним запросом, с блокировкой строк. */
  private async lockKnown(tx: DbOrTx, changes: readonly CompanyChange[]): Promise<Map<string, Organization>> {
    const ids = [...new Set(changes.map((c) => c.id))];
    if (ids.length === 0) return new Map();
    const rows = await tx
      .select()
      .from(organizations)
      .where(and(eq(organizations.source, "service-desk"), inArray(organizations.externalId, ids)))
      .for("update");
    return new Map(rows.flatMap((row) => (row.externalId === null ? [] : [[row.externalId, row] as const])));
  }

  private async journal(
    tx: DbOrTx,
    action: "organization.created" | "organization.updated",
    id: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await appendJournal(tx, {
      engineerId: null,
      action,
      targetType: "organization",
      targetId: id,
      details: { ...details, by: "service-desk" },
    });
  }

  /**
   * Блокирует строку состояния связки (FOR UPDATE): все записи из деска и включение связки
   * идут по очереди — без гонок вставки одного клиента и взаимных блокировок.
   */
  private async requireEnabled(tx: DbOrTx): Promise<void> {
    const [state] = await tx.select().from(integrationState).where(eq(integrationState.id, 1)).for("update");
    if (!state.enabled) throw new ConflictException(NOT_ENABLED);
  }

  /** Отметка «связь была» — до транзакции, чтобы её не откатил отказ 409. */
  private async touch(): Promise<void> {
    await this.db.update(integrationState).set({ lastExchangeAt: this.clock.now() }).where(eq(integrationState.id, 1));
  }
}
