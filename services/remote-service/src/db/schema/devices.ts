import { boolean, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

// Минимальная версия ровно по договору API — нужна области «Сеансы», пока «Устройства» делаются
// параллельно. При слиянии берётся полная версия из области «Устройства».

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const consentMode = pgEnum("consent_mode", ["always", "unattended-servers"]);
export const deviceKind = pgEnum("device_kind", ["workstation", "server"]);
export const deviceSource = pgEnum("device_source", ["agent", "manual"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  source: text("source").$type<"own" | "service-desk">().notNull().default("own"),
  externalId: text("external_id"),
  consentMode: consentMode("consent_mode").notNull().default("always"),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
});

export const deviceGroups = pgTable("device_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: text("name").notNull(),
});

export const devices = pgTable("devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  engineId: text("engine_id").notNull().unique(),
  name: text("name").notNull(),
  userName: text("user_name"),
  os: text("os"),
  agentVersion: text("agent_version"),
  kind: deviceKind("kind").notNull().default("workstation"),
  organizationId: uuid("organization_id").references(() => organizations.id),
  groupId: uuid("group_id").references(() => deviceGroups.id),
  source: deviceSource("source").notNull().default("agent"),
  externalId: text("external_id"),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  createdAt: createdAt(),
});
