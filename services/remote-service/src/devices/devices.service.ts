import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, ilike, isNull, or, type SQL } from "drizzle-orm";
import { cmdbItems, type ConsentOverride, deviceGroups, devices, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";
import { effectiveRules, loadRuleSet, rulesFor } from "../rules/rules.store";
import { unlinkDevices } from "./cmdb-links";
import { conflictOnDeadlock, isUniqueViolation } from "./db-errors";
import { DEVICE_LOCKED, FILE_BAN_LOCKED, KIND_LOCKED, requirePolicies, RESTORE_LOCKED } from "./device-protection";
import type { Actor } from "./organizations.service";
import { type DeviceView, isProtected, toDeviceView } from "./views";

type DeviceKind = "workstation" | "server";
type DeviceRow = typeof devices.$inferSelect;

export interface DeviceFilter {
  readonly organizationId?: string;
  readonly unassigned?: boolean;
  readonly q?: string;
}

export interface NewDevice {
  readonly engineId: string;
  readonly name: string;
  readonly organizationId: string;
  readonly groupId?: string | null;
  readonly kind?: DeviceKind;
}

export interface DeviceChanges {
  readonly name?: string;
  readonly organizationId?: string | null;
  readonly groupId?: string | null;
  readonly kind?: DeviceKind;
  readonly consentOverride?: ConsentOverride;
}

const DEVICE_NOT_FOUND = "Устройство не найдено";
const ORG_NOT_FOUND = "Организация не найдена";
const GROUP_NOT_FOUND = "Группа не найдена";
const GROUP_OTHER_ORG = "Группа относится к другой организации";
const GROUP_NEEDS_ORG = "Группу можно выбрать только у устройства с организацией";
const engineIdTaken = (engineId: string) => `Компьютер с ID ${engineId} уже есть в списке`;

/** Устройство с этим id, если оно не удалено. */
export const liveDevice = (id: string): SQL => and(eq(devices.id, id), isNull(devices.deletedAt)) as SQL;

/** Экранирует %, _ и \ для поиска по подстроке. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** Устройства: список, карточка, ручное добавление, правка и раскладка «Неразобранных». */
@Injectable()
export class DevicesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(filter: DeviceFilter): Promise<DeviceView[]> {
    const conditions: SQL[] = [isNull(devices.deletedAt)];
    if (filter.organizationId !== undefined) conditions.push(eq(devices.organizationId, filter.organizationId));
    if (filter.unassigned === true) conditions.push(isNull(devices.organizationId));
    if (filter.q !== undefined && filter.q !== "") {
      const pattern = likePattern(filter.q);
      conditions.push(
        or(ilike(devices.name, pattern), ilike(devices.engineId, pattern), ilike(devices.userName, pattern)) as SQL,
      );
    }
    const rows = await this.selectWithNames(this.db)
      .where(and(...conditions))
      .orderBy(asc(devices.name), asc(devices.engineId));
    const rules = await loadRuleSet(this.db);
    const now = this.clock.now();
    return rows.map((row) => toDeviceView(row, now, rulesFor(rules, row.device.organizationId)));
  }

  async get(id: string): Promise<DeviceView> {
    return this.view(this.db, id);
  }

  async create(input: NewDevice, actor: Actor): Promise<DeviceView> {
    try {
      return await this.db.transaction(async (tx) => {
        await this.checkPlacement(tx, input.organizationId, input.groupId ?? null);
        const [taken] = await tx
          .select()
          .from(devices)
          .where(eq(devices.engineId, input.engineId))
          .for("update");
        if (taken !== undefined && taken.deletedAt === null) throw new ConflictException(engineIdTaken(input.engineId));
        if (taken !== undefined) return this.restore(tx, taken, input, actor);
        await this.requireFileBanKept(tx, null, input.organizationId, actor);
        const [created] = await tx
          .insert(devices)
          .values({
            engineId: input.engineId,
            name: input.name,
            organizationId: input.organizationId,
            groupId: input.groupId ?? null,
            kind: input.kind ?? "workstation",
            source: "manual",
          })
          .returning();
        await appendJournal(tx, {
          engineerId: actor.engineerId,
          action: "device.created",
          targetType: "device",
          targetId: created.id,
          details: { ...input },
          ip: actor.ip,
        });
        return this.view(tx, created.id);
      });
    } catch (error) {
      // Гонка двух одновременных добавлений одного ID.
      if (isUniqueViolation(error)) throw new ConflictException(engineIdTaken(input.engineId));
      throw error;
    }
  }

  async update(id: string, changes: DeviceChanges, actor: Actor): Promise<DeviceView> {
    return conflictOnDeadlock(() => this.updateInTx(id, changes, actor));
  }

  private updateInTx(id: string, changes: DeviceChanges, actor: Actor): Promise<DeviceView> {
    return this.db.transaction(async (tx) => {
      // Блокируем строку: «было» в журнале должно совпасть с тем, что меняем.
      const [current] = await tx.select().from(devices).where(liveDevice(id)).for("update").limit(1);
      if (current === undefined) throw new NotFoundException(DEVICE_NOT_FOUND);

      const organizationId = changes.organizationId === undefined ? current.organizationId : changes.organizationId;
      const moved = organizationId !== current.organizationId;
      requirePolicies(actor, current.kind === "server" && changes.kind === "workstation", KIND_LOCKED);
      if (moved) {
        await this.requireCanLeave(tx, current, DEVICE_LOCKED, actor);
        await this.requireFileBanKept(tx, current.organizationId, organizationId, actor);
      }
      // Смена организации сбрасывает группу, если новую не указали в том же запросе.
      const groupId = changes.groupId !== undefined ? changes.groupId : moved ? null : current.groupId;
      // Место прежнее — клиента не блокируем: простая правка не должна ждать его удаления.
      if (moved || groupId !== current.groupId) {
        await this.checkPlacement(tx, organizationId, groupId);
      }

      await tx
        .update(devices)
        .set({ name: changes.name, kind: changes.kind, organizationId, groupId, consentOverride: changes.consentOverride })
        .where(eq(devices.id, id));
      // Карточка оборудования принадлежит клиенту: у ПК другого клиента (или без клиента) её быть не может.
      if (moved) await unlinkDevices(tx, eq(devices.id, id), "device_moved", actor);
      const { consentOverride, ...other } = changes;
      if (moved || Object.values(other).some((value) => value !== undefined)) {
        await appendJournal(tx, {
          engineerId: actor.engineerId,
          action: moved ? "device.assigned" : "device.updated",
          targetType: "device",
          targetId: id,
          details: moved ? { ...other, from: current.organizationId, to: organizationId, groupId } : { ...other },
          ip: actor.ip,
        });
      }
      if (consentOverride !== undefined && consentOverride !== current.consentOverride) {
        await appendJournal(tx, {
          engineerId: actor.engineerId,
          action: "device.consent_changed",
          targetType: "device",
          targetId: id,
          details: { from: current.consentOverride, to: consentOverride },
          ip: actor.ip,
        });
      }
      return this.view(tx, id);
    });
  }

  /** Удаление: ПК пропадает из списков, сеансы и журнал о нём остаются. */
  async remove(id: string, actor: Actor): Promise<{ id: string }> {
    return conflictOnDeadlock(() => this.removeInTx(id, actor));
  }

  private removeInTx(id: string, actor: Actor): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      const [removed] = await tx.select().from(devices).where(liveDevice(id)).for("update").limit(1);
      if (removed === undefined) throw new NotFoundException(DEVICE_NOT_FOUND);
      await this.requireCanLeave(tx, removed, DEVICE_LOCKED, actor);
      await tx.update(devices).set({ deletedAt: this.clock.now() }).where(eq(devices.id, id));
      await unlinkDevices(tx, eq(devices.id, id), "device_deleted", actor);
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "device.deleted",
        targetType: "device",
        targetId: id,
        details: { engineId: removed.engineId, name: removed.name, organizationId: removed.organizationId },
        ip: actor.ip,
      });
      return { id };
    });
  }

  /** Вывести защищённый ПК из клиента может только администратор; строку ПК вызывающий уже заблокировал. */
  private async requireCanLeave(tx: DbOrTx, device: DeviceRow, message: string, actor: Actor): Promise<void> {
    if (device.organizationId === null) return;
    requirePolicies(actor, isProtected(device, await effectiveRules(tx, device.organizationId)), message);
  }

  /** Перенос не должен снимать запрет файлов: без клиента (null) и у ПК не в списке действуют общие правила. */
  private async requireFileBanKept(tx: DbOrTx, from: string | null, to: string | null, actor: Actor): Promise<void> {
    if (from === to || (await effectiveRules(tx, from)).filesAllowed) return;
    requirePolicies(actor, (await effectiveRules(tx, to)).filesAllowed, FILE_BAN_LOCKED);
  }

  /**
   * Тот же ID добавили вручную после удаления: возвращаем прежнюю строку — с ней связана история сеансов.
   * «Сервер» и согласие из карточки остаются прежними: удалить и добавить заново — не способ снять защиту.
   */
  private async restore(tx: DbOrTx, previous: DeviceRow, input: NewDevice, actor: Actor): Promise<DeviceView> {
    if (input.organizationId !== previous.organizationId) await this.requireCanLeave(tx, previous, RESTORE_LOCKED, actor);
    await this.requireFileBanKept(tx, previous.organizationId, input.organizationId, actor);
    const { id } = previous;
    const kind = previous.kind === "server" ? "server" : (input.kind ?? "workstation");
    await tx
      .update(devices)
      .set({
        deletedAt: null,
        name: input.name,
        organizationId: input.organizationId,
        groupId: input.groupId ?? null,
        kind,
      })
      .where(eq(devices.id, id));
    await appendJournal(tx, {
      engineerId: actor.engineerId,
      action: "device.restored",
      targetType: "device",
      targetId: id,
      details: { ...input, kind },
      ip: actor.ip,
    });
    return this.view(tx, id);
  }

  /** Организация существует и не удалена, группа (если есть) — из неё же. */
  private async checkPlacement(tx: DbOrTx, organizationId: string | null, groupId: string | null): Promise<void> {
    if (organizationId !== null) {
      const [org] = await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)))
        // Общая блокировка: удаление организации ждёт, пока ПК в неё не положат (и наоборот).
        .for("share");
      if (org === undefined) throw new NotFoundException(ORG_NOT_FOUND);
    }
    if (groupId === null) return;
    if (organizationId === null) throw new BadRequestException(GROUP_NEEDS_ORG);
    const [group] = await tx.select().from(deviceGroups).where(eq(deviceGroups.id, groupId));
    if (group === undefined) throw new NotFoundException(GROUP_NOT_FOUND);
    if (group.organizationId !== organizationId) throw new BadRequestException(GROUP_OTHER_ORG);
  }

  private selectWithNames(db: DbOrTx) {
    return db
      .select({
        device: devices,
        organizationName: organizations.name,
        groupName: deviceGroups.name,
        cmdbName: cmdbItems.name,
        cmdbCardNo: cmdbItems.cardNo,
        cmdbSerial: cmdbItems.serialNumber,
      })
      .from(devices)
      .leftJoin(organizations, eq(organizations.id, devices.organizationId))
      .leftJoin(deviceGroups, eq(deviceGroups.id, devices.groupId))
      .leftJoin(cmdbItems, eq(cmdbItems.id, devices.cmdbItemId));
  }

  private async view(db: DbOrTx, id: string): Promise<DeviceView> {
    const [row] = await this.selectWithNames(db).where(liveDevice(id)).limit(1);
    if (row === undefined) throw new NotFoundException(DEVICE_NOT_FOUND);
    return toDeviceView(row, this.clock.now(), await effectiveRules(db, row.device.organizationId));
  }
}
