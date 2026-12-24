import { sql } from "drizzle-orm";
import { boolean, jsonb, pgTable, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { engineers } from "./core";
import { organizations } from "./devices";

/** Рабочие часы по Москве: дни 1 (понедельник) … 7, начало включается, конец — нет («24:00» — до полуночи). */
export interface WorkHours {
  readonly days: readonly number[];
  readonly from: string;
  readonly to: string;
}

/**
 * Правила доступа. Строка без клиента — общие «По умолчанию» (ровно одна, создаёт миграция 0010),
 * строка с клиентом — его свои правила целиком; нет строки — действуют общие.
 */
export const accessRules = pgTable(
  "access_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** null — общие правила. */
    organizationId: uuid("organization_id").references(() => organizations.id),
    askConsent: boolean("ask_consent").notNull(),
    serversUnattended: boolean("servers_unattended").notNull(),
    serverTicketRequired: boolean("server_ticket_required").notNull(),
    /** Файлы между ПК клиента и инженером; запрет исполняет программа на ПК. */
    filesAllowed: boolean("files_allowed").notNull().default(true),
    /** null — сеансы вне рабочих часов не помечать. */
    workHours: jsonb("work_hours").$type<WorkHours>(),
    /** Меняется при каждом сохранении: по ней видно, что правила уже изменил другой администратор. */
    version: uuid("version").notNull().defaultRandom(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** null — создано миграцией. */
    updatedBy: uuid("updated_by").references(() => engineers.id),
  },
  (table) => [
    uniqueIndex("access_rules_organization_uq").on(table.organizationId).where(sql`${table.organizationId} IS NOT NULL`),
    uniqueIndex("access_rules_default_uq").on(sql`(${table.organizationId} IS NULL)`).where(sql`${table.organizationId} IS NULL`),
  ],
);
