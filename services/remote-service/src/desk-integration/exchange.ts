import { ConflictException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { integrationState } from "../db/schema";
import type { DbOrTx } from "../db/types";

export const NOT_ENABLED = "Связка с Service Desk не включена в Remote";

/** Отметка «связь была» — до транзакции, чтобы её не откатил отказ. */
export async function markExchange(db: DbOrTx, now: Date): Promise<void> {
  await db.update(integrationState).set({ lastExchangeAt: now }).where(eq(integrationState.id, 1));
}

/**
 * Блокирует строку состояния связки (FOR UPDATE): все записи из деска и включение связки
 * идут по очереди. Связка выключена — 409.
 */
export async function lockEnabled(tx: DbOrTx): Promise<void> {
  const [state] = await tx.select().from(integrationState).where(eq(integrationState.id, 1)).for("update");
  if (!state.enabled) throw new ConflictException(NOT_ENABLED);
}
