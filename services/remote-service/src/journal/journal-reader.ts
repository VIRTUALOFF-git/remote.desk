import { and, desc, eq, gte, lt, lte, type SQL } from "drizzle-orm";
import { engineers, journal } from "../db/schema";
import type { DbOrTx } from "../db/types";

/** Запись журнала в ответе API (договор: `JournalEntry`). */
export interface JournalEntryView {
  readonly id: number;
  readonly at: string;
  readonly engineerId: string | null;
  readonly engineerName: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly details: Record<string, unknown>;
  readonly ip: string | null;
}

export interface JournalFilter {
  readonly from?: Date;
  readonly to?: Date;
  readonly engineerId?: string;
  readonly action?: string;
  /** Листание: только записи с id меньше этого. */
  readonly before?: number;
  readonly limit: number;
}

function conditions(filter: JournalFilter): SQL[] {
  const result: SQL[] = [];
  if (filter.from !== undefined) result.push(gte(journal.at, filter.from));
  if (filter.to !== undefined) result.push(lte(journal.at, filter.to));
  if (filter.engineerId !== undefined) result.push(eq(journal.engineerId, filter.engineerId));
  if (filter.action !== undefined) result.push(eq(journal.action, filter.action));
  if (filter.before !== undefined) result.push(lt(journal.id, filter.before));
  return result;
}

/** Журнал только для чтения: новые сверху (по id — он же ключ листания), с именем инженера. */
export async function readJournal(db: DbOrTx, filter: JournalFilter): Promise<JournalEntryView[]> {
  const rows = await db
    .select({
      id: journal.id,
      at: journal.at,
      engineerId: journal.engineerId,
      engineerName: engineers.name,
      action: journal.action,
      targetType: journal.targetType,
      targetId: journal.targetId,
      details: journal.details,
      ip: journal.ip,
    })
    .from(journal)
    .leftJoin(engineers, eq(engineers.id, journal.engineerId))
    .where(and(...conditions(filter)))
    .orderBy(desc(journal.id))
    .limit(filter.limit);
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}
