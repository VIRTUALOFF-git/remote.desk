import { and, eq, isNull, type SQL } from "drizzle-orm";
import { devices, organizations } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";
import { unlinkDevices } from "./cmdb-links";

export interface RemovalActor {
  /** null — изменение пришло из Service Desk. */
  readonly engineerId: string | null;
  readonly ip: string | null;
}

/**
 * Мягко удаляет живого клиента внутри транзакции: его ПК — в «Неразобранные» (без группы),
 * клиенту — deleted_at, запись в журнал. Строку клиента вызывающий уже заблокировал (FOR UPDATE).
 * Возвращает, сколько ПК ушло в «Неразобранные».
 */
export async function removeOrganization(
  tx: DbOrTx,
  org: { readonly id: string; readonly name: string },
  now: Date,
  actor: RemovalActor,
): Promise<number> {
  // ПК уходят в «Неразобранные» — без клиента карточки оборудования у них быть не может.
  await unlinkDevices(tx, and(eq(devices.organizationId, org.id), isNull(devices.deletedAt)) as SQL, "device_moved", actor);
  const moved = await tx
    .update(devices)
    .set({ organizationId: null, groupId: null })
    .where(and(eq(devices.organizationId, org.id), isNull(devices.deletedAt)))
    .returning({ id: devices.id });
  await tx.update(organizations).set({ deletedAt: now }).where(eq(organizations.id, org.id));
  await appendJournal(tx, {
    engineerId: actor.engineerId,
    action: "organization.deleted",
    targetType: "organization",
    targetId: org.id,
    details: {
      name: org.name,
      devices: moved.length,
      deviceIds: moved.map((d) => d.id),
      ...(actor.engineerId === null ? { by: "service-desk" } : {}),
    },
    ip: actor.ip,
  });
  return moved.length;
}
