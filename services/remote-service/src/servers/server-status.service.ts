import { Logger } from "@nestjs/common";
import { count, gte, isNull, sql } from "drizzle-orm";
import { devices } from "../db/schema";
import type { Clock, Db } from "../db/types";
import type { FetchFn } from "../devices/engine-sync/engine-client";
import { onlineSince } from "../devices/views";

/** Сколько живёт готовый ответ: частое обновление страницы не нагружает сервер соединения. */
export const SERVER_STATUS_CACHE_MS = 15 * 1000;
const PROBE_TIMEOUT_MS = 3 * 1000;

export type EngineState = "ok" | "down" | "not-configured";

export interface ServerStatusView {
  readonly engine: EngineState;
  readonly devicesOnline: number;
  readonly devicesTotal: number;
  readonly checkedAt: string;
}

/** Состояние сервера соединения и «ПК в сети: N из M». Адрес и текст ошибки остаются в логе. */
export class ServerStatusService {
  private readonly logger = new Logger("ServerStatus");
  private cached: { readonly at: number; readonly view: Promise<ServerStatusView> } | null = null;

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    /** Адрес служебного API; null — сервер соединения не настроен. */
    private readonly url: string | null,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {}

  status(): Promise<ServerStatusView> {
    const now = this.clock.now();
    if (this.cached !== null && now.getTime() - this.cached.at < SERVER_STATUS_CACHE_MS) return this.cached.view;
    // Запоминаем сам запрос: одновременные обращения ждут одну проверку. Сбой базы не запоминаем.
    const entry = { at: now.getTime(), view: this.check(now) };
    this.cached = entry;
    entry.view.catch(() => {
      if (this.cached === entry) this.cached = null;
    });
    return entry.view;
  }

  private async check(now: Date): Promise<ServerStatusView> {
    const [engine, counts] = await Promise.all([this.probe(), this.countDevices(now)]);
    return { engine, ...counts, checkedAt: now.toISOString() };
  }

  /** Любой ответ, кроме 5xx, значит «сервер работает»: вход для проверки не нужен. */
  private async probe(): Promise<EngineState> {
    if (this.url === null) return "not-configured";
    try {
      const response = await this.fetchFn(`${this.url}/`, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.status < 500) return "ok";
      this.logger.warn(`Сервер соединения ответил ${response.status}`);
    } catch (error) {
      this.logger.warn(`Сервер соединения не отвечает: ${error instanceof Error ? error.message : String(error)}`);
    }
    return "down";
  }

  private async countDevices(now: Date): Promise<{ devicesOnline: number; devicesTotal: number }> {
    const [row] = await this.db
      .select({ devicesTotal: count(), devicesOnline: count(sql`case when ${gte(devices.lastSeenAt, onlineSince(now))} then 1 end`) })
      .from(devices)
      .where(isNull(devices.deletedAt));
    return row;
  }
}
