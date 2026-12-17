import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { eq, inArray } from "drizzle-orm";
import { devices } from "../../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../../db/types";
import { appendJournal } from "../../journal/journal";
import type { EngineDevice } from "./engine-client";

/** Откуда берётся список ПК: в работе — EngineClient, в тестах — подделка. null — синхронизация выключена. */
export interface EngineDeviceSource {
  listDevices(): Promise<EngineDevice[]>;
}
export const ENGINE_DEVICE_SOURCE = Symbol("ENGINE_DEVICE_SOURCE");

export const SYNC_INTERVAL_MS = 60 * 1000;
/** Ограничение длины запроса IN (...) к базе. */
const CHUNK = 500;

export interface SyncResult {
  readonly imported: number;
  readonly updated: number;
}

type DeviceRow = typeof devices.$inferSelect;

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) result.push(items.slice(i, i + CHUNK));
  return result;
}

/** «Был в сети»: в сети — сейчас; иначе — время ухода от сервера, но не раньше уже известного. */
function lastSeen(device: EngineDevice, known: Date | null, now: Date): Date | null {
  if (device.online) return now;
  if (device.updatedAt === null) return known;
  if (known === null) return device.updatedAt;
  return device.updatedAt > known ? device.updatedAt : known;
}

function changesFor(row: DeviceRow, device: EngineDevice, now: Date): Partial<DeviceRow> | null {
  const next = {
    lastSeenAt: lastSeen(device, row.lastSeenAt, now),
    os: device.platform ?? row.os,
    agentVersion: device.version ?? row.agentVersion,
  };
  const same =
    next.lastSeenAt?.getTime() === row.lastSeenAt?.getTime() && next.os === row.os && next.agentVersion === row.agentVersion;
  return same ? null : next;
}

async function importNew(tx: DbOrTx, device: EngineDevice, now: Date): Promise<boolean> {
  const [created] = await tx
    .insert(devices)
    .values({
      engineId: device.engineId,
      name: device.engineId,
      os: device.platform,
      agentVersion: device.version,
      source: "agent",
      lastSeenAt: lastSeen(device, null, now),
    })
    .onConflictDoNothing({ target: devices.engineId })
    .returning({ id: devices.id });
  if (created === undefined) return false;
  await appendJournal(tx, {
    engineerId: null,
    action: "device.imported",
    targetType: "device",
    targetId: created.id,
    details: { engineId: device.engineId },
  });
  return true;
}

/**
 * Сверяет список ПК сервера соединения с базой: новые ID — в «Неразобранные» (source agent),
 * у известных — «был в сети», версия программы и система. Имя, организацию и группу не трогает.
 * Удалённые ПК не возвращает (новую строку с тем же ID не заводит), но «был в сети» у них обновляет —
 * чтобы после возврата вручную ПК сразу показывался верно.
 */
export async function syncDevices(db: Db, list: readonly EngineDevice[], now: Date): Promise<SyncResult> {
  let imported = 0;
  let updated = 0;
  for (const part of chunks(list)) {
    await db.transaction(async (tx) => {
      const ids = part.map((d) => d.engineId);
      const known = await tx.select().from(devices).where(inArray(devices.engineId, ids));
      const byEngine = new Map(known.map((row) => [row.engineId, row]));
      for (const device of part) {
        const row = byEngine.get(device.engineId);
        if (row === undefined) {
          if (await importNew(tx, device, now)) imported += 1;
          continue;
        }
        const changes = changesFor(row, device, now);
        if (changes === null) continue;
        await tx.update(devices).set(changes).where(eq(devices.id, row.id));
        updated += 1;
      }
    });
  }
  return { imported, updated };
}

/** Раз в минуту читает список ПК у сервера соединения. Сбой — запись в лог, сервис работает дальше. */
@Injectable()
export class EngineSyncService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger("EngineSync");
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENGINE_DEVICE_SOURCE) private readonly source: EngineDeviceSource | null,
  ) {}

  onApplicationBootstrap(): void {
    if (this.source === null) {
      this.logger.log(
        "Синхронизация со сервером соединения выключена: не заданы ENGINE_ADMIN_URL, ENGINE_ADMIN_USERNAME, ENGINE_ADMIN_PASSWORD",
      );
      return;
    }
    void this.runOnce();
    this.timer = setInterval(() => void this.runOnce(), SYNC_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Один проход. null — проход не состоялся (выключено, уже идёт или сбой). */
  async runOnce(): Promise<SyncResult | null> {
    if (this.source === null || this.running) return null;
    this.running = true;
    try {
      const list = await this.source.listDevices();
      const result = await syncDevices(this.db, list, this.clock.now());
      if (result.imported > 0) this.logger.log(`Новых компьютеров в «Неразобранных»: ${result.imported}`);
      return result;
    } catch (error) {
      this.logger.warn(`Не удалось прочитать список ПК: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    } finally {
      this.running = false;
    }
  }
}
