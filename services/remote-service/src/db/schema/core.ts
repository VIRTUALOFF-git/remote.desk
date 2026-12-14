import { bigserial, boolean, index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const engineerRole = pgEnum("engineer_role", ["engineer", "senior", "admin"]);

/** Инженеры. Не удаляются — только выключаются, чтобы журнал оставался понятным. */
export const engineers = pgTable("engineers", {
  id: uuid("id").primaryKey().defaultRandom(),
  login: text("login").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: engineerRole("role").notNull().default("engineer"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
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
