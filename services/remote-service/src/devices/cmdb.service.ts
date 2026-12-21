import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { cmdbItems, devices, organizations } from "../db/schema";
import { DB, type Db } from "../db/types";
import { setDeviceCmdb } from "./cmdb-links";
import { isDeadlock, isUniqueViolation } from "./db-errors";
import { DevicesService } from "./devices.service";
import type { Actor } from "./organizations.service";
import { type CmdbItemView, type DeviceView, toCmdbItemView } from "./views";

const ORG_NOT_FOUND = "Организация не найдена";
const CMDB_RACE = "Карточку только что привязали к другому ПК — обновите и попробуйте снова";
const isUuid = (value: string) => z.string().uuid().safeParse(value).success;

/** Карточки оборудования из деска в консоли: список карточек клиента и привязка ПК инженером. */
@Injectable()
export class CmdbService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(DevicesService) private readonly devicesService: DevicesService,
  ) {}

  /** Карточки клиента из деска (с отметкой привязки); у своей организации карточек нет. */
  async listForOrganization(organizationId: string): Promise<CmdbItemView[]> {
    const [org] = await this.db
      .select({ source: organizations.source, externalId: organizations.externalId })
      .from(organizations)
      .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)));
    if (org === undefined) throw new NotFoundException(ORG_NOT_FOUND);
    if (org.source !== "service-desk" || org.externalId === null || !isUuid(org.externalId)) return [];
    const rows = await this.db
      .select({ item: cmdbItems, deviceId: devices.id, deviceName: devices.name })
      .from(cmdbItems)
      .leftJoin(devices, and(eq(devices.cmdbItemId, cmdbItems.id), isNull(devices.deletedAt)))
      .where(eq(cmdbItems.companyId, org.externalId.toLowerCase()))
      // По возрастанию номера; без номера — в конце (так PostgreSQL сортирует NULL по умолчанию).
      .orderBy(asc(cmdbItems.cardNo), asc(cmdbItems.name));
    return rows.map((row) => toCmdbItemView(row.item, { id: row.deviceId, name: row.deviceName }));
  }

  async setForDevice(deviceId: string, cmdbItemId: string | null, actor: Actor): Promise<DeviceView> {
    try {
      await this.db.transaction((tx) => setDeviceCmdb(tx, deviceId, cmdbItemId, { kind: "engineer", engineerId: actor.engineerId, ip: actor.ip }));
    } catch (error) {
      // Одновременная привязка той же карточки или встречный обмен карточками — повторить.
      if (isUniqueViolation(error) || isDeadlock(error)) throw new ConflictException(CMDB_RACE);
      throw error;
    }
    return this.devicesService.get(deviceId);
  }
}
