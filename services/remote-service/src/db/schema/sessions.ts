import { sql } from "drizzle-orm";
import { check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { engineers } from "./core";
import { devices } from "./devices";

export const sessionKind = pgEnum("session_kind", ["agent", "one-time"]);

/**
 * Коды быстрого подключения: 6 цифр, 15 минут, один раз. Хранится только HMAC кода.
 * Двух неиспользованных кодов с одним хешем быть не может (уникальный частичный индекс);
 * истёкшие неиспользованные с тем же хешем сервис удаляет перед выдачей нового.
 */
export const quickCodes = pgTable(
  "quick_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: text("code_hash").notNull(),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    ticket: text("ticket"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("quick_codes_unused_hash_uq").on(table.codeHash).where(sql`${table.usedAt} is null`),
    index("quick_codes_engineer_idx").on(table.engineerId),
  ],
);

/** Сеансы подключения. Для разового ПК (по коду) устройства нет. Закончить можно один раз. */
export const remoteSessions = pgTable(
  "remote_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: uuid("device_id").references(() => devices.id),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    kind: sessionKind("kind").notNull().default("agent"),
    quickCodeId: uuid("quick_code_id")
      .unique()
      .references(() => quickCodes.id),
    ticket: text("ticket"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    billMinutes: integer("bill_minutes"),
    note: text("note"),
  },
  (table) => [
    check("remote_sessions_bill_minutes_check", sql`${table.billMinutes} >= 0`),
    index("remote_sessions_started_idx").on(table.startedAt),
    index("remote_sessions_device_idx").on(table.deviceId),
    index("remote_sessions_engineer_idx").on(table.engineerId),
  ],
);
