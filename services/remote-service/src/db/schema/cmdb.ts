import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Копия активных карточек оборудования клиентов из Service Desk. Правится только полной заменой
 * от переходника деска (PUT /integration/desk/cmdb/snapshot); главная копия — в деске.
 */
export const cmdbItems = pgTable(
  "cmdb_items",
  {
    /** uuid карточки в деске. */
    id: uuid("id").primaryKey(),
    /** uuid клиента в деске — то же, что organizations.external_id клиента из деска. */
    companyId: uuid("company_id").notNull(),
    name: text("name").notNull(),
    /** Номер карточки в деске («№512»), может не быть. */
    cardNo: integer("card_no"),
    serialNumber: text("serial_number"),
    model: text("model"),
    typeName: text("type_name"),
    contactName: text("contact_name"),
    /** Когда карточка последний раз пришла из деска с изменениями. */
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("cmdb_items_company_idx").on(table.companyId),
    check("cmdb_items_card_no_positive", sql`${table.cardNo} IS NULL OR ${table.cardNo} > 0`),
  ],
);

/** Привязки из деска, уже применённые: повтор запроса с тем же requestId ничего не меняет. */
export const deskCmdbRequests = pgTable("desk_cmdb_requests", {
  requestId: uuid("request_id").primaryKey(),
  deviceId: uuid("device_id").notNull(),
  cmdbItemId: uuid("cmdb_item_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
