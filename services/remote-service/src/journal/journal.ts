import { journal } from "../db/schema";
import type { DbOrTx } from "../db/types";

/** События журнала. Каждая область дописывает сюда свои значения. */
export type JournalAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.logout"
  | "engineer.created"
  | "engineer.updated"
  | "engineer.password_reset"
  | "organization.created"
  | "organization.updated"
  | "organization.deleted"
  | "integration.enabled"
  // Правила доступа: общие (цель rules/default) и свои у клиента.
  | "rules.updated"
  | "rules.reset"
  | "group.created"
  | "group.updated"
  | "device.created"
  | "device.updated"
  | "device.assigned"
  | "device.imported"
  | "device.consent_changed"
  | "device.deleted"
  | "device.restored"
  // Привязка ПК к карточке оборудования в Service Desk (из консоли или из деска).
  | "device.cmdb_linked"
  | "device.cmdb_unlinked"
  // Прямое подключение к привязанным ПК (код пропуска в журнал не пишется).
  | "device.direct_pass_issued"
  | "device.direct_pass_denied"
  // Сеансы, коды быстрого подключения.
  | "session.started"
  | "session.ended"
  | "session.auto_closed"
  | "session.denied"
  // Связка с Service Desk: привязка сеанса к заявке и итог от переходника деска.
  | "session.ticket_bound"
  | "session.desk_result"
  // Итог запроса согласия у пользователя ПК (по ответу сервера соединения).
  | "session.consent_allowed"
  | "session.consent_denied"
  | "session.consent_timeout"
  | "session.consent_unsupported"
  | "session.consent_cancelled"
  // Пользователь ПК нажал «Прервать» на плашке (по данным сервера соединения).
  | "session.interrupted"
  | "quick_code.issued"
  | "quick_code.redeemed"
  | "quick_code.connect_pass_issued"
  | "quick_code.connect_pass_denied"
  | "quick_code.redeem_failed";

export interface JournalEntry {
  readonly engineerId: string | null;
  readonly action: JournalAction;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly details?: Record<string, unknown>;
  readonly ip?: string | null;
}

/** Единственный способ писать в журнал. Внутри транзакции передавайте tx. */
export async function appendJournal(db: DbOrTx, entry: JournalEntry): Promise<void> {
  await db.insert(journal).values({
    engineerId: entry.engineerId,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    details: entry.details ?? {},
    ip: entry.ip ?? null,
  });
}
