import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { deskOutbox, integrationState, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { removeOrganization } from "../devices/organization-removal";
import { appendJournal } from "../journal/journal";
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

type Organization = typeof organizations.$inferSelect;

const FROM_DESK = { engineerId: null, ip: null } as const;
const NOT_ENABLED = "Связка с Service Desk не включена в Remote";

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
