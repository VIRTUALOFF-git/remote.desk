import { ConflictException, Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { deskCmdbRequests, devices, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { setDeviceCmdb } from "../devices/cmdb-links";
import { isDeadlock, isUniqueViolation } from "../devices/db-errors";
import { isOnline } from "../devices/views";
import { applyCmdbSnapshot, type CmdbCard, type CmdbSnapshotResult } from "./cmdb-snapshot";
import { lockEnabled, markExchange } from "./exchange";

/** ПК клиента из деска — для копии в деске. */
export interface DeskDeviceView {
  readonly id: string;
  readonly name: string;
  readonly companyId: string;
  readonly online: boolean;
  readonly lastSeenAt: string | null;
  readonly os: string | null;
  readonly cmdbItemId: string | null;
}

export interface DeskLink {
  readonly cmdbItemId: string | null;
  readonly requestId: string;
  /** uuid сотрудника деска, сделавшего привязку. */
  readonly by: string;
}

/** Гонка с другой привязкой: 503, чтобы переходник повторил запрос (404/409 он закрывает). */
const CMDB_RACE = "Карточку только что привязали к другому ПК — повторите";
export const REQUEST_REUSED = "requestId уже использован для другого запроса";

/** Оборудование из деска: копия карточек, список ПК для деска и привязки, сделанные в деске. */
@Injectable()
export class DeskCmdbService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async applySnapshot(cards: readonly CmdbCard[]): Promise<CmdbSnapshotResult> {
    const now = this.clock.now();
    await markExchange(this.db, now);
    return this.db.transaction(async (tx) => {
      await lockEnabled(tx);
      return applyCmdbSnapshot(tx, cards, now);
    });
  }

  /** ПК в живых организациях из деска (без удалённых) — полный список для копии в деске. */
  async devices(): Promise<DeskDeviceView[]> {
    const now = this.clock.now();
    await markExchange(this.db, now);
    const rows = await this.db
      .select({ device: devices, companyId: organizations.externalId })
      .from(devices)
      .innerJoin(organizations, eq(organizations.id, devices.organizationId))
      .where(and(isNull(devices.deletedAt), eq(organizations.source, "service-desk"), isNull(organizations.deletedAt)))
      .orderBy(asc(devices.name), asc(devices.id));
    return rows.flatMap(({ device, companyId }) =>
      companyId === null
        ? []
        : [
            {
              id: device.id,
              name: device.name,
              companyId: companyId.toLowerCase(),
              online: isOnline(device.lastSeenAt, now),
              lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
              os: device.os,
              cmdbItemId: device.cmdbItemId,
            },
          ],
    );
  }

  /**
   * Привязка, сделанная в деске: те же проверки и «последнее побеждает», что у инженера.
   * Повтор с тем же requestId — без изменений. Отказ (404/409) откатывает и запись о запросе.
   */
  async link(deviceId: string, link: DeskLink): Promise<{ ok: true }> {
    await markExchange(this.db, this.clock.now());
    try {
      await this.db.transaction(async (tx) => {
        await lockEnabled(tx);
        const [fresh] = await tx
          .insert(deskCmdbRequests)
          .values({ requestId: link.requestId, deviceId, cmdbItemId: link.cmdbItemId })
          .onConflictDoNothing()
          .returning({ requestId: deskCmdbRequests.requestId });
        if (fresh === undefined) {
          await requireSameRequest(tx, deviceId, link);
          return;
        }
        await setDeviceCmdb(tx, deviceId, link.cmdbItemId, { kind: "desk", deskEngineerId: link.by, requestId: link.requestId });
      });
    } catch (error) {
      // Одновременная привязка той же карточки или встречный обмен карточками — повторить.
      if (isUniqueViolation(error) || isDeadlock(error)) throw new ServiceUnavailableException(CMDB_RACE);
      throw error;
    }
    return { ok: true };
  }
}

/** Повтор того же запроса — без изменений; тот же requestId с другим ПК или карточкой — 409. */
async function requireSameRequest(tx: DbOrTx, deviceId: string, link: DeskLink): Promise<void> {
  const [done] = await tx.select().from(deskCmdbRequests).where(eq(deskCmdbRequests.requestId, link.requestId));
  // uuid из базы — в нижнем регистре; id ПК из адреса — как пришёл.
  const same = done !== undefined && done.deviceId === deviceId.toLowerCase() && done.cmdbItemId === link.cmdbItemId;
  if (!same) throw new ConflictException(REQUEST_REUSED);
}
