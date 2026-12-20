import { BadRequestException } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import type { Role } from "../auth/roles";
import { BY_DESK } from "../auth/desk-account";
import { engineers } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { dropSessions } from "../engineers/engineers.service";
import { appendJournal } from "../journal/journal";

/** Сотрудник деска с доступом к Remote (роль уже посчитана деском по его галочкам). */
export interface RosterEntry {
  /** id сотрудника в деске (= external_id учётки). */
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
}

export interface RosterResult {
  readonly updated: number;
  readonly deactivated: number;
}

type EngineerRow = typeof engineers.$inferSelect;
type Changes = Partial<Pick<EngineerRow, "name" | "email" | "role" | "active">>;

export const EMPTY_ROSTER = "Пустой список сотрудников из Service Desk — сверка отменена";

/** Что поменять у учётки по строке списка; отключённую список не включает (включает вход). */
function changesFor(row: EngineerRow, entry: RosterEntry | undefined): Changes {
  if (entry === undefined) return row.active ? { active: false } : {};
  return {
    ...(row.name !== entry.name ? { name: entry.name } : {}),
    ...(row.email !== entry.email ? { email: entry.email } : {}),
    ...(row.role !== entry.role ? { role: entry.role } : {}),
  };
}

/**
 * Полный список сотрудников деска с доступом. Учётки из деска, которые есть в списке, —
 * обновить; которых нет — выключить. Отключение и смена роли обрывают входы.
 * Новых учёток не заводит: они появляются при первом входе.
 * Пустой список при активных учётках из деска — 400 (защита от сбоя на стороне деска).
 * Вызывать в транзакции под блокировкой состояния связки.
 */
export async function applyRoster(tx: DbOrTx, roster: readonly RosterEntry[]): Promise<RosterResult> {
  const accounts = await tx.select().from(engineers).where(eq(engineers.source, "service-desk")).orderBy(asc(engineers.id)).for("update");
  if (roster.length === 0 && accounts.some((row) => row.active)) throw new BadRequestException(EMPTY_ROSTER);

  const byId = new Map(roster.map((entry) => [entry.id, entry]));
  let updated = 0;
  let deactivated = 0;
  for (const row of accounts) {
    const changes = changesFor(row, row.externalId === null ? undefined : byId.get(row.externalId));
    if (Object.keys(changes).length === 0) continue;
    await tx.update(engineers).set(changes).where(eq(engineers.id, row.id));
    if (changes.active === false || changes.role !== undefined) await dropSessions(tx, row.id);
    await appendJournal(tx, {
      engineerId: null,
      action: "engineer.updated",
      targetType: "engineer",
      targetId: row.id,
      details: { changes, by: BY_DESK },
    });
    if (changes.active === false) deactivated += 1;
    else updated += 1;
  }
  return { updated, deactivated };
}
