import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, count, eq, isNull } from "drizzle-orm";
import { deskOutbox, integrationState, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { removeOrganization } from "../devices/organization-removal";
import { appendJournal } from "../journal/journal";

export interface IntegrationStatus {
  readonly enabled: boolean;
  readonly enabledAt: string | null;
  readonly lastExchangeAt: string | null;
  readonly lastError: string | null;
  readonly pendingOutbox: number;
}

/** Состояние связки (для консоли) и её включение администратором. */
@Injectable()
export class IntegrationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async status(): Promise<IntegrationStatus> {
    const state = await readState(this.db);
    const [{ value }] = await this.db.select({ value: count() }).from(deskOutbox).where(isNull(deskOutbox.ackedAt));
    return {
      enabled: state.enabled,
      enabledAt: state.enabledAt?.toISOString() ?? null,
      lastExchangeAt: state.lastExchangeAt?.toISOString() ?? null,
      lastError: state.lastError,
      pendingOutbox: value,
    };
  }

  /**
   * Включает связку: ручные организации мягко удаляются (их ПК — в «Неразобранные»),
   * дальше клиенты приходят только из деска. Выключить связку можно только на сервере.
   */
  async enable(actor: { engineerId: string; ip: string | null }): Promise<{ removedOrganizations: number; movedDevices: number }> {
    return this.db.transaction(async (tx) => {
      const [state] = await tx.select().from(integrationState).where(eq(integrationState.id, 1)).for("update");
      if (state.enabled) throw new ConflictException("Связка с Service Desk уже включена");
      const own = await tx
        .select()
        .from(organizations)
        .where(and(eq(organizations.source, "own"), isNull(organizations.deletedAt)))
        .for("update");
      const now = this.clock.now();
      let movedDevices = 0;
      for (const org of own) movedDevices += await removeOrganization(tx, org, now, actor);
      await tx.update(integrationState).set({ enabled: true, enabledAt: now }).where(eq(integrationState.id, 1));
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "integration.enabled",
        targetType: "integration",
        targetId: "service-desk",
        details: { removedOrganizations: own.length, movedDevices },
        ip: actor.ip,
      });
      return { removedOrganizations: own.length, movedDevices };
    });
  }
}

/** Строка состояния связки (её создаёт миграция, она есть всегда). */
export async function readState(db: DbOrTx): Promise<typeof integrationState.$inferSelect> {
  const [state] = await db.select().from(integrationState).where(eq(integrationState.id, 1));
  return state;
}

/** Включена ли связка: от этого зависят запреты на правку клиентов в консоли. */
export async function integrationEnabled(db: DbOrTx): Promise<boolean> {
  return (await readState(db)).enabled;
}
