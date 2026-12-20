import { sql } from "drizzle-orm";
import { bigserial, boolean, check, index, jsonb, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core";

/** Состояние связки с Service Desk — одна строка (id = 1), создаётся миграцией. */
export const integrationState = pgTable(
  "integration_state",
  {
    id: smallint("id").primaryKey().default(1),
    enabled: boolean("enabled").notNull().default(false),
    enabledAt: timestamp("enabled_at", { withTimezone: true }),
    /** Когда переходник деска последний раз приходил с верным ключом. */
    lastExchangeAt: timestamp("last_exchange_at", { withTimezone: true }),
    /** Последняя ошибка, о которой сообщил переходник (null — всё хорошо). */
    lastError: text("last_error"),
  },
  (table) => [check("integration_state_single_row", sql`${table.id} = 1`)],
);

/** Итоги для деска. Переходник забирает неподтверждённые и подтверждает; строки не удаляются. */
export const deskOutbox = pgTable(
  "desk_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ackedAt: timestamp("acked_at", { withTimezone: true }),
  },
  (table) => [index("desk_outbox_pending_idx").on(table.id).where(sql`${table.ackedAt} IS NULL`)],
);
