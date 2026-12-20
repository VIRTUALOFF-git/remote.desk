import { sql } from "drizzle-orm";
import { bigserial, boolean, check, index, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const engineerRole = pgEnum("engineer_role", ["engineer", "senior", "admin"]);

export const engineerSource = pgEnum("engineer_source", ["own", "service-desk"]);

/**
 * Инженеры. Не удаляются — только выключаются, чтобы журнал оставался понятным.
 * Учётки из Service Desk (source = service-desk) заводятся при первом входе через деск,
 * имя, почта, роль и активность у них — только из деска, пароля нет.
 */
export const engineers = pgTable(
  "engineers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    login: text("login").notNull().unique(),
    name: text("name").notNull(),
    passwordHash: text("password_hash"),
    role: engineerRole("role").notNull().default("engineer"),
    active: boolean("active").notNull().default(true),
    source: engineerSource("source").notNull().default("own"),
    /** id сотрудника в деске (только у service-desk). */
    externalId: text("external_id"),
    email: text("email"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("engineers_desk_external_uq")
      .on(table.externalId)
      .where(sql`${table.source} = 'service-desk'`),
    // Без пароля может быть только учётка из деска.
    check("engineers_password_source", sql`${table.passwordHash} IS NOT NULL OR ${table.source} = 'service-desk'`),
    // У учётки из деска всегда есть id сотрудника в деске.
    check("engineers_desk_external_id", sql`${table.source} <> 'service-desk' OR ${table.externalId} IS NOT NULL`),
  ],
);

/** Использованные пропуска входа через деск: второй раз тот же jti не примется. Старше суток можно чистить. */
export const deskTicketsUsed = pgTable("desk_tickets_used", {
  jti: text("jti").primaryKey(),
  usedAt: timestamp("used_at", { withTimezone: true }).notNull(),
});

/** Входы в консоль. Хранится только хеш токена: утечка таблицы не даёт войти. */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("auth_sessions_engineer_idx").on(table.engineerId)],
);

/** Журнал: только дописывание (запрет правки — триггеры из src/db/sql/journal-guard.sql). */
export const journal = pgTable(
  "journal",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    engineerId: uuid("engineer_id").references(() => engineers.id),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    ip: text("ip"),
  },
  (table) => [index("journal_at_idx").on(table.at)],
);
