import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { and, eq, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { devices, quickCodes, remoteSessions } from "../db/schema";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import type { EngineFilePolicy } from "../devices/engine-sync/engine-pass-client";
import { loadRuleSet, rulesFor } from "../rules/rules.store";

export const ENGINE_FILE_POLICY = Symbol("ENGINE_FILE_POLICY");

/** Как часто сверять список с сервером соединения: ловит перенос ПК между клиентами и сбои связи. */
export const FILE_POLICY_INTERVAL_MS = 15 * 1000;
/** Ограничение длины запроса IN (...) к базе. */
const CHUNK = 500;
/** Разовый ПК держим под запретом и после «Завершить»: соединение с ним может ещё жить. */
export const ONE_TIME_BAN_MS = 24 * 60 * 60 * 1000;
/** Другие ID сервер соединения не знает и отвергает вместе со всем списком. */
const ENGINE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Запрет файлов по правилам клиентов: серверу соединения отправляется полный список ID, а он передаёт
 * запрет программам на ПК. В ответ приходит, умеет ли программа запрещать, — для пометки «обновите программу».
 * Сбой — запись в лог (один раз на череду), сервис работает дальше, следующий проход повторит.
 */
@Injectable()
export class FilePolicyService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger("FilePolicy");
  private timer: NodeJS.Timeout | null = null;
  private failing = false;
  private running: Promise<boolean> | null = null;
  private queued: Promise<boolean> | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENGINE_FILE_POLICY) private readonly engine: EngineFilePolicy | null,
  ) {}

  onApplicationBootstrap(): void {
    if (this.engine === null) {
      this.logger.log("Запрет файлов не отправляется: не заданы ENGINE_ADMIN_URL и ENGINE_SERVICE_TOKEN");
      return;
    }
    void this.sync();
    this.timer = setInterval(() => void this.sync(), FILE_POLICY_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Отправить действующий список; true — сервер соединения его принял. Проходы идут по одному, а все,
   * кто позвал во время прохода, получают общий следующий — он прочитает базу уже после их вызова.
   */
  sync(): Promise<boolean> {
    const { engine } = this;
    if (engine === null) return Promise.resolve(false);
    if (this.running === null) {
      this.running = this.push(engine).finally(() => {
        this.running = null;
      });
      return this.running;
    }
    this.queued ??= this.running.then(() => {
      this.queued = null;
      return this.sync();
    });
    return this.queued;
  }

  private async push(engine: EngineFilePolicy): Promise<boolean> {
    try {
      const programs = await engine.setFilesDenied(await this.denied());
      await this.savePrograms(programs);
      this.failing = false;
      return true;
    } catch (error) {
      const text = `Запрет файлов не отправлен: ${error instanceof Error ? error.message : String(error)}`;
      if (this.failing) this.logger.debug(text);
      else this.logger.warn(text);
      this.failing = true;
      return false;
    }
  }

  /** ПК с запретом. Удалённые из списка тоже: удаление ПК в Remote не должно открывать файлы при входе по паролю. */
  private async denied(): Promise<string[]> {
    const rules = await loadRuleSet(this.db);
    const known = await this.db.select({ engineId: devices.engineId, organizationId: devices.organizationId }).from(devices);
    const ids = new Set(known.filter((device) => !rulesFor(rules, device.organizationId).filesAllowed).map((device) => device.engineId));
    if (!rules.defaults.filesAllowed) {
      // ПК по коду клиента не знает — для него общие правила.
      const since = new Date(this.clock.now().getTime() - ONE_TIME_BAN_MS);
      const registered = new Set(known.map((device) => device.engineId));
      const oneTime = await this.db
        .select({ engineId: quickCodes.engineId })
        .from(quickCodes)
        .innerJoin(remoteSessions, eq(remoteSessions.quickCodeId, quickCodes.id))
        .where(and(isNotNull(quickCodes.engineId), or(isNull(remoteSessions.endedAt), gte(quickCodes.usedAt, since))));
      for (const { engineId } of oneTime) if (engineId !== null && !registered.has(engineId)) ids.add(engineId);
    }
    return [...ids].filter((id) => ENGINE_ID.test(id)).sort();
  }

  /** Пишем только изменившееся: проход идёт каждые 15 секунд. Запрет сняли — прежний ответ забываем. */
  private async savePrograms(programs: ReadonlyMap<string, boolean>): Promise<void> {
    const marked = await this.db.select({ id: devices.id, engineId: devices.engineId }).from(devices).where(isNotNull(devices.fileBanSupported));
    const stale = marked.filter((device) => !programs.has(device.engineId)).map((device) => device.id);
    for (let i = 0; i < stale.length; i += CHUNK) {
      await this.db.update(devices).set({ fileBanSupported: null }).where(inArray(devices.id, stale.slice(i, i + CHUNK)));
    }
    for (const supported of [true, false]) {
      const ids = [...programs].filter(([, value]) => value === supported).map(([id]) => id);
      for (let i = 0; i < ids.length; i += CHUNK) {
        await this.db
          .update(devices)
          .set({ fileBanSupported: supported })
          .where(and(inArray(devices.engineId, ids.slice(i, i + CHUNK)), sql`${devices.fileBanSupported} IS DISTINCT FROM ${supported}`));
      }
    }
  }
}
