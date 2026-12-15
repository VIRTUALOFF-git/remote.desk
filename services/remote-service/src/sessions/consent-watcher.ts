import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { and, asc, eq, gte, isNull } from "drizzle-orm";
import { type ConsentResult, directPasses, remoteSessions } from "../db/schema";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import {
  EnginePassError,
  type EnginePassState,
  type EnginePassStateReader,
  type PassStateName,
} from "../devices/engine-sync/engine-pass-client";
import { appendJournal, type JournalAction } from "../journal/journal";

/** Как часто спрашивать сервер соединения об итогах согласия. */
export const CONSENT_POLL_INTERVAL_MS = 15 * 1000;
/** За какой срок смотреть пропуска без итога (итоги на сервере соединения живут не меньше 15 минут). */
export const CONSENT_WATCH_WINDOW_MS = 10 * 60 * 1000;
/** Сколько пропусков проверять за проход. */
const BATCH = 100;
export const CONSENT_DENIED_NOTE = "Пользователь ПК не разрешил подключение";

export const ENGINE_PASS_STATE_READER = Symbol("ENGINE_PASS_STATE_READER");

/** Итог по состоянию пропуска; null — ещё ждём. `used` — пропуск погашен, значит, разрешили. */
const RESULT_OF: Readonly<Record<PassStateName, ConsentResult | null>> = {
  issued: null,
  consent_pending: null,
  used: "allowed",
  consent_allowed: "allowed",
  consent_denied: "denied",
  consent_timeout: "timeout",
  consent_unsupported: "unsupported",
  expired: "expired",
};

/** Запись в журнал по итогу; null — без записи (пропуск так и не предъявили). */
const ACTION_OF: Readonly<Record<ConsentResult, JournalAction | null>> = {
  allowed: "session.consent_allowed",
  denied: "session.consent_denied",
  timeout: "session.consent_timeout",
  unsupported: "session.consent_unsupported",
  expired: null,
};

/** Сеть или ключ: спрашивать дальше в этом проходе бессмысленно. */
const STOP_REASONS = new Set(["unavailable", "unauthorized", "rate-limited"]);

export interface ConsentWatchResult {
  readonly checked: number;
  readonly decided: number;
}

type PendingPass = typeof directPasses.$inferSelect;

/**
 * Раз в 15 секунд узнаёт у сервера соединения, чем кончились запросы согласия пользователя ПК,
 * пишет итог в журнал; при отказе любого вида сам закрывает сеанс (0 минут, заметка).
 * Нет сервера соединения (не настроен) — выключено. Сбой — запись в лог, сервис работает дальше.
 */
@Injectable()
export class ConsentWatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger("ConsentWatcher");
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ENGINE_PASS_STATE_READER) private readonly reader: EnginePassStateReader | null,
  ) {}

  onApplicationBootstrap(): void {
    if (this.reader === null) {
      this.logger.log("Проверка согласия выключена: не заданы ENGINE_ADMIN_URL и ENGINE_SERVICE_TOKEN");
      return;
    }
    this.timer = setInterval(() => void this.runOnce(), CONSENT_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Один проход. null — не состоялся (выключено, уже идёт или непредвиденный сбой). */
  async runOnce(): Promise<ConsentWatchResult | null> {
    if (this.reader === null || this.running) return null;
    this.running = true;
    try {
      return await this.check(this.reader);
    } catch (error) {
      this.logger.error(`Проверка согласия не удалась: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    } finally {
      this.running = false;
    }
  }

  private async check(reader: EnginePassStateReader): Promise<ConsentWatchResult> {
    const since = new Date(this.clock.now().getTime() - CONSENT_WATCH_WINDOW_MS);
    const pending = await this.db
      .select()
      .from(directPasses)
      .where(and(eq(directPasses.consentRequired, true), isNull(directPasses.consentResult), gte(directPasses.issuedAt, since)))
      .orderBy(asc(directPasses.issuedAt))
      .limit(BATCH);
    let checked = 0;
    let decided = 0;
    for (const pass of pending) {
      let state: EnginePassState | null;
      try {
        state = await reader.passState(pass.passId);
      } catch (error) {
        if (!(error instanceof EnginePassError)) throw error;
        this.logger.warn(`Итог согласия по пропуску не получен: ${error.message}`);
        if (STOP_REASONS.has(error.reason)) break;
        continue;
      }
      checked += 1;
      const result = state === null ? null : RESULT_OF[state.state];
      if (state === null || result === null) continue;
      if (await this.settle(pass, result, state.decidedAt ?? this.clock.now())) decided += 1;
    }
    return { checked, decided };
  }

  /** Итог, запись в журнал и (при отказе) закрытие сеанса — одной транзакцией. false — итог уже записан. */
  private async settle(pass: PendingPass, result: ConsentResult, decidedAt: Date): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const marked = await tx
        .update(directPasses)
        .set({ consentResult: result, decidedAt })
        .where(and(eq(directPasses.id, pass.id), isNull(directPasses.consentResult)))
        .returning({ id: directPasses.id });
      if (marked.length === 0) return false;
      const action = ACTION_OF[result];
      if (action === null) return true;

      let sessionClosed = false;
      if (result !== "allowed") {
        const closed = await tx
          .update(remoteSessions)
          .set({ endedAt: this.clock.now(), billMinutes: 0, note: CONSENT_DENIED_NOTE })
          .where(and(eq(remoteSessions.id, pass.sessionId), isNull(remoteSessions.endedAt)))
          .returning({ id: remoteSessions.id });
        sessionClosed = closed.length > 0;
      }
      await appendJournal(tx, {
        engineerId: null,
        action,
        targetType: "session",
        targetId: pass.sessionId,
        details: {
          passId: pass.passId,
          deviceId: pass.deviceId,
          engineerId: pass.engineerId,
          decidedAt: decidedAt.toISOString(),
          sessionClosed,
        },
      });
      return true;
    });
  }
}
