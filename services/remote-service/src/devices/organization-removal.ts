import { and, eq, isNull, type SQL } from "drizzle-orm";
import { devices, organizations } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";
import { deleteOwnRules } from "../rules/rules.store";
import { unlinkDevices } from "./cmdb-links";

export interface RemovalActor {
  /** null — изменение пришло из Service Desk. */
  readonly engineerId: string | null;
  readonly ip: string | null;
}

/**
 * Мягко удаляет живого клиента внутри транзакции: его ПК — в «Неразобранные» (без группы),
 * его правила доступа — убираются, клиенту — deleted_at, запись в журнал. Строку клиента вызывающий уже заблокировал (FOR UPDATE).
 * Возвращает, сколько ПК ушло в «Неразобранные».
 */
export async function removeOrganization(
  tx: DbOrTx,
  org: { readonly id: string; readonly name: string },
  now: Date,
  actor: RemovalActor,
): Promise<number> {
  const live = and(eq(devices.organizationId, org.id), isNull(devices.deletedAt)) as SQL;
  // Порядок блокировок: клиент (у вызывающего) → все его живые ПК. Привязка в консоли блокирует ПК
  // (FOR UPDATE) и ждёт нас; после переноса она увидит ПК без клиента и откажет (409). Иначе
  // привязка, сделанная между снятием и переносом, ушла бы в «Неразобранные» вместе с ПК.
  await tx.select({ id: devices.id }).from(devices).where(live).for("update");
  // ПК уходят в «Неразобранные» — без клиента карточки оборудования у них быть не может.
  await unlinkDevices(tx, live, "device_moved", actor);
  const moved = await tx
    .update(devices)
    .set({ organizationId: null, groupId: null })
    .where(live)
    .returning({ id: devices.id });
  const rules = await deleteOwnRules(tx, org.id);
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
      // Свои правила клиента: после удаления их больше нигде не видно.
      ...(rules === null ? {} : { rules }),
      ...(actor.engineerId === null ? { by: "service-desk" } : {}),
    },
    ip: actor.ip,
  });
  return moved.length;
}
