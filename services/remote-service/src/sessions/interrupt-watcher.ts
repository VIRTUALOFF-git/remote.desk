import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import { and, asc, eq, gt, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { devices, directPasses, quickCodes, remoteSessions, sessionInterrupts } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import type { EngineInterrupt, EngineInterruptSource } from "../devices/engine-sync/engine-pass-client";
import { appendJournal } from "../journal/journal";
import { SessionsService } from "./sessions.service";

export const ENGINE_INTERRUPT_SOURCE = Symbol("ENGINE_INTERRUPT_SOURCE");
export const INTERRUPT_POLL_INTERVAL_MS = 5 * 1000;
/** Сервер соединения отдаёт прерывания сутки — отметки о разобранных держим с запасом. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Раз в 5 секунд узнаёт у сервера соединения, где пользователь ПК нажал «Прервать», и закрывает
 * незакрытые сеансы этого ПК с заметкой «Прервано клиентом». Сеанс, в который инженер уже получил
 * новый пропуск после прерывания, не трогает: работа в нём идёт снова.
 */
@Injectable()
export class InterruptWatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger("InterruptWatcher");
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private failing = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(ENGINE_INTERRUPT_SOURCE) private readonly source: EngineInterruptSource | null,
  ) {}

  onApplicationBootstrap(): void {
    if (this.source === null) return;
    this.timer = setInterval(() => void this.runOnce(), INTERRUPT_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** Один проход: сколько сеансов закрыто; null — не состоялся (выключено, уже идёт или сбой). */
  async runOnce(): Promise<number | null> {
    if (this.source === null || this.running) return null;
    this.running = true;
    try {
      const closed = await this.settle(await this.source.interrupts());
      this.failing = false;
      return closed;
    } catch (error) {
      const text = `Прерывания не прочитаны: ${error instanceof Error ? error.message : String(error)}`;
      if (this.failing) this.logger.debug(text);
      else this.logger.warn(text);
      this.failing = true;
      return null;
    } finally {
      this.running = false;
    }
  }

  private async settle(events: readonly EngineInterrupt[]): Promise<number> {
    if (events.length === 0) return 0;
    await this.db.delete(sessionInterrupts).where(lt(sessionInterrupts.at, new Date(this.clock.now().getTime() - KEEP_MS)));
    const ids = events.map((event) => event.id);
    const known = await this.db.select({ id: sessionInterrupts.id }).from(sessionInterrupts).where(inArray(sessionInterrupts.id, ids));
    const seen = new Set(known.map((row) => row.id));
    let closed = 0;
    for (const event of events) if (!seen.has(event.id)) closed += await this.close(event);
    return closed;
  }

  /** Отметка «разобрано», закрытие сеансов и журнал — одной транзакцией. */
  private async close(event: EngineInterrupt): Promise<number> {
    return this.db.transaction(async (tx) => {
      const marked = await tx
        .insert(sessionInterrupts)
        .values({ id: event.id, engineId: event.engineId, at: event.at })
        .onConflictDoNothing()
        .returning({ id: sessionInterrupts.id });
      if (marked.length === 0) return 0;
      let closed = 0;
      for (const session of await this.openSessions(tx, event)) {
        if (await this.reconnected(tx, session.id, event.at)) continue;
        const finished = await this.sessions.finishInterrupted(tx, session, event.at);
        if (finished === null) continue;
        closed += 1;
        await appendJournal(tx, {
          engineerId: null,
          action: "session.interrupted",
          targetType: "session",
          targetId: session.id,
          details: { engineerId: session.engineerId, engineId: event.engineId, at: event.at.toISOString(), ...finished },
        });
      }
      // Закрывать было нечего (сеанс уже завершила консоль, вход мимо Remote) — само прерывание в журнале остаётся.
      if (closed === 0) {
        await appendJournal(tx, {
          engineerId: null,
          action: "session.interrupted",
          targetType: "device",
          targetId: event.engineId,
          details: { engineId: event.engineId, at: event.at.toISOString(), sessionsClosed: 0 },
        });
      }
      return closed;
    });
  }

  private openSessions(tx: DbOrTx, event: EngineInterrupt) {
    return tx
      .select({ id: remoteSessions.id, engineerId: remoteSessions.engineerId, startedAt: remoteSessions.startedAt })
      .from(remoteSessions)
      .leftJoin(devices, eq(devices.id, remoteSessions.deviceId))
      .leftJoin(quickCodes, eq(quickCodes.id, remoteSessions.quickCodeId))
      .where(
        and(
          isNull(remoteSessions.endedAt),
          lte(remoteSessions.startedAt, event.at),
          or(eq(devices.engineId, event.engineId), eq(quickCodes.engineId, event.engineId)),
        ),
      )
      .orderBy(asc(remoteSessions.id))
      // Сначала блокировка, потом поиск новых пропусков: подключение, идущее прямо сейчас, уже видно.
      .for("update", { of: remoteSessions });
  }

  private async reconnected(tx: DbOrTx, sessionId: string, at: Date): Promise<boolean> {
    const [later] = await tx
      .select({ id: directPasses.id })
      .from(directPasses)
      .where(and(eq(directPasses.sessionId, sessionId), gt(directPasses.issuedAt, at)))
      .limit(1);
    return later !== undefined;
  }
}
