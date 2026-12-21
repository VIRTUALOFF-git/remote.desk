import { ConflictException, NotFoundException } from "@nestjs/common";
import { and, eq, inArray, isNotNull, isNull, ne, type SQL } from "drizzle-orm";
import { cmdbItems, devices, organizations } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";

/** Кто меняет привязку: инженер в консоли или сотрудник деска через переходник. */
export type CmdbActor =
  | { readonly kind: "engineer"; readonly engineerId: string; readonly ip: string | null }
  | { readonly kind: "desk"; readonly deskEngineerId: string; readonly requestId: string };

/** Кто снимает привязку без явной команды (перенос, удаление): инженер или деск (engineerId null). */
export interface SystemActor {
  readonly engineerId: string | null;
  readonly ip: string | null;
}

/** Почему привязку сняли без явной команды «Отвязать». */
export type UnlinkReason = "moved_to_other_device" | "card_removed" | "card_other_client" | "device_moved" | "device_deleted";

export interface CmdbChange {
  readonly changed: boolean;
  readonly cmdbItemId: string | null;
}

export const DEVICE_NOT_FOUND = "Устройство не найдено";
export const CMDB_NOT_FOUND = "Карточка оборудования не найдена";
export const NOT_DESK_DEVICE = "Сначала отнесите ПК к клиенту из Service Desk";
export const OTHER_CLIENT_CARD = "Карточка оборудования относится к другому клиенту";

type CmdbItem = typeof cmdbItems.$inferSelect;

/**
 * Привязывает ПК к карточке (cmdbItemId) или отвязывает (null) внутри транзакции.
 * Карточка уже у другого ПК — снимается с того («последнее побеждает»). Блокировки: сначала карточка,
 * потом ПК — две привязки одной карточки идут по очереди. Встречный обмен (ПК1 ← карточка 2 и
 * ПК2 ← карточка 1 одновременно) может дать взаимную блокировку: PostgreSQL обрывает одну
 * транзакцию (40P01), службы отвечают 409 «повторите».
 */
export async function setDeviceCmdb(tx: DbOrTx, deviceId: string, cmdbItemId: string | null, actor: CmdbActor): Promise<CmdbChange> {
  const item = cmdbItemId === null ? null : await lockItem(tx, cmdbItemId);
  const [device] = await tx
    .select({ id: devices.id, organizationId: devices.organizationId, cmdbItemId: devices.cmdbItemId })
    .from(devices)
    .where(and(eq(devices.id, deviceId), isNull(devices.deletedAt)))
    .for("update");
  if (device === undefined) throw new NotFoundException(DEVICE_NOT_FOUND);
  if (item === null) return unlinkOne(tx, device, actor);

  await requireSameClient(tx, device.organizationId, item.companyId);
  if (device.cmdbItemId === item.id) return { changed: false, cmdbItemId: item.id };
  const taken = await tx
    .update(devices)
    .set({ cmdbItemId: null })
    .where(and(eq(devices.cmdbItemId, item.id), ne(devices.id, deviceId)))
    .returning({ id: devices.id });
  for (const other of taken) {
    await journal(tx, "device.cmdb_unlinked", other.id, actor, { cmdbItemId: item.id, reason: "moved_to_other_device", toDeviceId: deviceId });
  }
  await tx.update(devices).set({ cmdbItemId: item.id }).where(eq(devices.id, deviceId));
  await journal(tx, "device.cmdb_linked", deviceId, actor, { cmdbItemId: item.id, name: item.name, cardNo: item.cardNo, previous: device.cmdbItemId });
  return { changed: true, cmdbItemId: item.id };
}

/**
 * Снимает привязки у ПК по условию (перенос, удаление ПК или клиента, карточка ушла из деска).
 * Каждое снятие — запись в журнале с причиной. Возвращает, у скольких ПК сняли.
 */
export async function unlinkDevices(tx: DbOrTx, where: SQL, reason: UnlinkReason, actor: SystemActor): Promise<number> {
  const linked = await tx
    .select({ id: devices.id, cmdbItemId: devices.cmdbItemId })
    .from(devices)
    .where(and(where, isNotNull(devices.cmdbItemId)))
    .for("update");
  if (linked.length === 0) return 0;
  await tx.update(devices).set({ cmdbItemId: null }).where(inArray(devices.id, linked.map((row) => row.id)));
  for (const row of linked) {
    await appendJournal(tx, {
      engineerId: actor.engineerId,
      action: "device.cmdb_unlinked",
      targetType: "device",
      targetId: row.id,
      details: { cmdbItemId: row.cmdbItemId, reason, ...(actor.engineerId === null ? { by: "service-desk" } : {}) },
      ip: actor.ip,
    });
  }
  return linked.length;
}

async function lockItem(tx: DbOrTx, cmdbItemId: string): Promise<CmdbItem> {
  const [item] = await tx.select().from(cmdbItems).where(eq(cmdbItems.id, cmdbItemId)).for("update");
  if (item === undefined) throw new NotFoundException(CMDB_NOT_FOUND);
  return item;
}

/** ПК — у клиента из деска, и это клиент карточки. */
async function requireSameClient(tx: DbOrTx, organizationId: string | null, companyId: string): Promise<void> {
  if (organizationId === null) throw new ConflictException(NOT_DESK_DEVICE);
  const [org] = await tx
    .select({ source: organizations.source, externalId: organizations.externalId })
    .from(organizations)
    .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)));
  if (org === undefined || org.source !== "service-desk" || org.externalId === null) throw new ConflictException(NOT_DESK_DEVICE);
  // uuid из базы — в нижнем регистре, id клиента из деска — как пришёл.
  if (org.externalId.toLowerCase() !== companyId.toLowerCase()) throw new ConflictException(OTHER_CLIENT_CARD);
}

async function unlinkOne(tx: DbOrTx, device: { id: string; cmdbItemId: string | null }, actor: CmdbActor): Promise<CmdbChange> {
  if (device.cmdbItemId === null) return { changed: false, cmdbItemId: null };
  await tx.update(devices).set({ cmdbItemId: null }).where(eq(devices.id, device.id));
  await journal(tx, "device.cmdb_unlinked", device.id, actor, { cmdbItemId: device.cmdbItemId });
  return { changed: true, cmdbItemId: null };
}

async function journal(
  tx: DbOrTx,
  action: "device.cmdb_linked" | "device.cmdb_unlinked",
  deviceId: string,
  actor: CmdbActor,
  details: Record<string, unknown>,
): Promise<void> {
  await appendJournal(
    tx,
    actor.kind === "engineer"
      ? { engineerId: actor.engineerId, action, targetType: "device", targetId: deviceId, details, ip: actor.ip }
      : {
          engineerId: null,
          action,
          targetType: "device",
          targetId: deviceId,
          details: { ...details, by: "service-desk", deskEngineerId: actor.deskEngineerId, requestId: actor.requestId },
        },
  );
}
