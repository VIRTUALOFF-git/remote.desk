import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const organizationSource = pgEnum("organization_source", ["own", "service-desk"]);
export const consentMode = pgEnum("consent_mode", ["always", "unattended-servers"]);
export const deviceKind = pgEnum("device_kind", ["workstation", "server"]);
export const deviceSource = pgEnum("device_source", ["agent", "manual"]);

/** Организации-клиенты. Записи из Service Desk будут правиться только там (на будущее). */
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  source: organizationSource("source").notNull().default("own"),
  externalId: text("external_id"),
  consentMode: consentMode("consent_mode").notNull().default("always"),
  archived: boolean("archived").notNull().default(false),
  createdAt: createdAt(),
});

/** Группы устройств внутри организации. Имя уникально в пределах организации. */
export const deviceGroups = pgTable(
  "device_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
  },
  (table) => [
    unique("device_groups_org_name_uq").on(table.organizationId, table.name),
    // Нужен для составной ссылки из devices: группа + её организация.
    unique("device_groups_id_org_uq").on(table.id, table.organizationId),
  ],
);

/**
 * Компьютеры. organization_id пусто — «Неразобранные».
 * Группа обязана принадлежать той же организации: составная ссылка (group_id, organization_id)
 * и запрет группы без организации.
 */
export const devices = pgTable(
  "devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    engineId: text("engine_id").notNull().unique(),
    name: text("name").notNull(),
    userName: text("user_name"),
    os: text("os"),
    agentVersion: text("agent_version"),
    kind: deviceKind("kind").notNull().default("workstation"),
    organizationId: uuid("organization_id").references(() => organizations.id),
    groupId: uuid("group_id"),
    source: deviceSource("source").notNull().default("agent"),
    externalId: text("external_id"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "devices_group_same_org_fk",
      columns: [table.groupId, table.organizationId],
      foreignColumns: [deviceGroups.id, deviceGroups.organizationId],
    }),
    check("devices_group_needs_org", sql`${table.groupId} IS NULL OR ${table.organizationId} IS NOT NULL`),
    index("devices_organization_idx").on(table.organizationId),
    index("devices_group_idx").on(table.groupId),
  ],
);
