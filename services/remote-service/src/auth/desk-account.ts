import { and, asc, eq } from "drizzle-orm";
import { engineers } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { dropSessions } from "../engineers/engineers.service";
import { appendJournal } from "../journal/journal";
import type { DeskTicketClaims } from "./desk-ticket";

type EngineerRow = typeof engineers.$inferSelect;

/** Пометка «сделано деском» в журнале. */
export const BY_DESK = "service-desk";
/** Суффикс логина, если почта уже занята своей учёткой Remote. */
export const DESK_LOGIN_SUFFIX = "#sd";
/** Сколько вариантов логина пробовать: почта, почта#sd, почта#sd2 … */
const LOGIN_CANDIDATES = 10;

/** Варианты логина для новой учётки из деска: почта в нижнем регистре, затем с суффиксом. */
export function deskLoginCandidates(email: string): string[] {
  const base = email.trim().toLowerCase();
  return Array.from({ length: LOGIN_CANDIDATES }, (_, i) =>
    i === 0 ? base : `${base}${DESK_LOGIN_SUFFIX}${i === 1 ? "" : String(i)}`,
  );
}

async function createAccount(tx: DbOrTx, claims: DeskTicketClaims): Promise<EngineerRow> {
  for (const login of deskLoginCandidates(claims.email)) {
    const [row] = await tx
      .insert(engineers)
      .values({ login, name: claims.name, email: claims.email, role: claims.role, source: "service-desk", externalId: claims.sub })
      .onConflictDoNothing({ target: engineers.login })
      .returning();
    if (row === undefined) continue;
    await appendJournal(tx, {
      engineerId: null,
      action: "engineer.created",
      targetType: "engineer",
      targetId: row.id,
      details: { login: row.login, role: row.role, by: BY_DESK },
    });
    return row;
  }
  throw new Error("Не удалось подобрать свободный логин для учётки из Service Desk");
}

/** Что поменять у существующей учётки по пропуску: имя, почта, роль и включение. */
function changesFor(row: EngineerRow, claims: DeskTicketClaims): Partial<Pick<EngineerRow, "name" | "email" | "role" | "active">> {
  return {
    ...(row.name !== claims.name ? { name: claims.name } : {}),
    ...(row.email !== claims.email ? { email: claims.email } : {}),
    ...(row.role !== claims.role ? { role: claims.role } : {}),
    ...(!row.active ? { active: true } : {}),
  };
}

/**
 * Учётка сотрудника деска по id в деске (sub): нет — завести, есть — обновить и включить;
 * при смене роли прежние входы учётки обрываются.
 * Вызывать внутри транзакции, где уже взята блокировка состояния связки:
 * так два одновременных первых входа одного сотрудника не заведут две учётки.
 */
export async function upsertDeskAccount(tx: DbOrTx, claims: DeskTicketClaims): Promise<EngineerRow> {
  const [current] = await tx
    .select()
    .from(engineers)
    .where(and(eq(engineers.source, "service-desk"), eq(engineers.externalId, claims.sub)))
    .orderBy(asc(engineers.id))
    .for("update");
  if (current === undefined) return createAccount(tx, claims);

  const changes = changesFor(current, claims);
  if (Object.keys(changes).length === 0) return current;
  const [row] = await tx.update(engineers).set(changes).where(eq(engineers.id, current.id)).returning();
  // Роль сменилась — прежние входы обрываются, как при сверке списка (новая сессия откроется после).
  if (changes.role !== undefined) await dropSessions(tx, current.id);
  await appendJournal(tx, {
    engineerId: null,
    action: "engineer.updated",
    targetType: "engineer",
    targetId: current.id,
    details: { changes, by: BY_DESK },
  });
  return row;
}
