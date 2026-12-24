import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, pgEnum, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { cmdbItems } from "./cmdb";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const organizationSource = pgEnum("organization_source", ["own", "service-desk"]);
export const consentMode = pgEnum("consent_mode", ["always", "unattended-servers"]);
export const deviceKind = pgEnum("device_kind", ["workstation", "server"]);
export const deviceSource = pgEnum("device_source", ["agent", "manual"]);

export const CONSENT_OVERRIDES = ["inherit", "ask", "skip"] as const;
export type ConsentOverride = (typeof CONSENT_OVERRIDES)[number];

/** Организации-клиенты. Записи из Service Desk будут правиться только там (на будущее). */
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  source: organizationSource("source").notNull().default("own"),
  externalId: text("external_id"),
  /** Не читается и не пишется с миграции 0010: правила — в access_rules. Столбец удалит отдельная миграция. */
  consentMode: consentMode("consent_mode").notNull().default("always"),
  /** Как и consent_mode: больше не используется, правила — в access_rules. */
  askConsent: boolean("ask_consent").notNull().default(false),
  archived: boolean("archived").notNull().default(false),
  /** Удалена: скрыта отовсюду, компьютеры ушли в «Неразобранные»; строка нужна истории сеансов. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [
  // Клиент деска приходит по своему id. Удалённый тоже держит id: если клиент вернётся в деске, запись восстановится.
  uniqueIndex("organizations_desk_external_uq")
    .on(table.externalId)
    .where(sql`${table.source} = 'service-desk'`),
]);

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
    /** Умеет ли программа на ПК запрещать файлы; null — запрета не было или сервер соединения не ответил. */
    fileBanSupported: boolean("file_ban_supported"),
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
    /** Согласие пользователя ПК: ask — всегда спрашивать, skip — нет, inherit — как у организации. */
    consentOverride: text("consent_override").$type<ConsentOverride>().notNull().default("inherit"),
    /** Карточка оборудования в деске (uuid); одна карточка — только у одного ПК. Главный по привязкам — Remote. */
    cmdbItemId: uuid("cmdb_item_id").references(() => cmdbItems.id),
    /** Удалён: скрыт из списков, синхронизация его не возвращает; ручное добавление того же ID — возвращает. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    check("devices_consent_override_check", sql`${table.consentOverride} IN ('ask', 'skip', 'inherit')`),
    foreignKey({
      name: "devices_group_same_org_fk",
      columns: [table.groupId, table.organizationId],
      foreignColumns: [deviceGroups.id, deviceGroups.organizationId],
    }),
    check("devices_group_needs_org", sql`${table.groupId} IS NULL OR ${table.organizationId} IS NOT NULL`),
    index("devices_organization_idx").on(table.organizationId),
    index("devices_group_idx").on(table.groupId),
    uniqueIndex("devices_cmdb_item_uq").on(table.cmdbItemId).where(sql`${table.cmdbItemId} IS NOT NULL`),
  ],
);
