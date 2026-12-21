import { BadRequestException } from "@nestjs/common";
import { inArray, sql } from "drizzle-orm";
import { cmdbItems, devices } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { unlinkDevices } from "../devices/cmdb-links";

/** Карточка оборудования из деска (id и companyId — uuid в нижнем регистре). */
export interface CmdbCard {
  readonly id: string;
  readonly companyId: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
}

export interface CmdbSnapshotResult {
  readonly created: number;
  readonly updated: number;
  readonly removed: number;
  /** У скольких ПК сняли привязку (карточка исчезла или ушла к другому клиенту). */
  readonly unlinked: number;
}

export const EMPTY_CMDB_SNAPSHOT = "Пустой список карточек из Service Desk — замена копии отменена";

/** Столько строк в одном запросе: 9 полей × 500 — далеко от предела параметров PostgreSQL. */
const CHUNK = 500;
const FROM_DESK = { engineerId: null, ip: null } as const;

type Row = typeof cmdbItems.$inferSelect;

function chunks<T>(list: readonly T[]): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) parts.push(list.slice(i, i + CHUNK));
  return parts;
}

function differs(row: Row, card: CmdbCard): boolean {
  return (
    row.companyId !== card.companyId ||
    row.name !== card.name ||
    row.cardNo !== card.cardNo ||
    row.serialNumber !== card.serialNumber ||
    row.model !== card.model ||
    row.typeName !== card.typeName ||
    row.contactName !== card.contactName
  );
}

/**
 * Заменяет копию карточек полным списком из деска внутри транзакции: новых добавляет, изменённые
 * обновляет, отсутствующих удаляет. Привязки ПК к удалённым карточкам и к карточкам, ушедшим к другому
 * клиенту, снимаются (журнал, by: service-desk). Пустой список при непустой копии — 400: сбой деска
 * не должен разом отвязать все ПК.
 */
export async function applyCmdbSnapshot(tx: DbOrTx, cards: readonly CmdbCard[], now: Date): Promise<CmdbSnapshotResult> {
  const current = await tx.select().from(cmdbItems);
  if (cards.length === 0 && current.length > 0) throw new BadRequestException(EMPTY_CMDB_SNAPSHOT);
  const known = new Map(current.map((row) => [row.id, row]));
  // Одна карточка дважды — берём последнюю.
  const incoming = [...new Map(cards.map((card) => [card.id, card])).values()];
  const fresh = incoming.filter((card) => !known.has(card.id));
  const changed = incoming.filter((card) => {
    const row = known.get(card.id);
    return row !== undefined && differs(row, card);
  });
  const keep = new Set(incoming.map((card) => card.id));
  const gone = current.filter((row) => !keep.has(row.id)).map((row) => row.id);
  const otherClient = changed.filter((card) => known.get(card.id)?.companyId !== card.companyId).map((card) => card.id);

  let unlinked = 0;
  for (const ids of chunks(gone)) {
    // Блокируем уходящие карточки: идущая сейчас привязка инженера закончится раньше, и мы её снимем.
    await tx.select({ id: cmdbItems.id }).from(cmdbItems).where(inArray(cmdbItems.id, ids)).for("update");
    unlinked += await unlinkDevices(tx, inArray(devices.cmdbItemId, ids), "card_removed", FROM_DESK);
    await tx.delete(cmdbItems).where(inArray(cmdbItems.id, ids));
  }
  for (const ids of chunks(otherClient)) {
    // Так же блокируем: иначе идущая привязка инженера по старому клиенту закончилась бы после снятия.
    await tx.select({ id: cmdbItems.id }).from(cmdbItems).where(inArray(cmdbItems.id, ids)).for("update");
    unlinked += await unlinkDevices(tx, inArray(devices.cmdbItemId, ids), "card_other_client", FROM_DESK);
  }
  for (const part of chunks([...fresh, ...changed])) {
    await tx
      .insert(cmdbItems)
      .values(part.map((card) => ({ ...card, syncedAt: now })))
      .onConflictDoUpdate({
        target: cmdbItems.id,
        set: {
          companyId: sql`excluded.company_id`,
          name: sql`excluded.name`,
          cardNo: sql`excluded.card_no`,
          serialNumber: sql`excluded.serial_number`,
          model: sql`excluded.model`,
          typeName: sql`excluded.type_name`,
          contactName: sql`excluded.contact_name`,
          syncedAt: sql`excluded.synced_at`,
        },
      });
  }
  return { created: fresh.length, updated: changed.length, removed: gone.length, unlinked };
}
