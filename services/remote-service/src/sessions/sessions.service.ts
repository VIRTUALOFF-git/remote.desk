import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { CurrentEngineer } from "../auth/auth.service";
import { can } from "../auth/roles";
import { type DeskState, devices, remoteSessions } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { liveDevice } from "../devices/devices.service";
import { appendJournal } from "../journal/journal";
import { isOutsideHours, type Rules } from "../rules/rules";
import { effectiveRules } from "../rules/rules.store";
import { AUTO_CLOSED_ERROR, billFor, deskStateOnEnd, ticketNumberOf } from "./desk-billing";
import { finishedPayload, loadSessionFacts, queueForDesk, SESSION_FINISHED } from "./desk-handoff";
import { type SessionFilter, type SessionView, selectSession, selectSessions } from "./session-view";

/** Незакрытый сеанс старше этого закрывается сам. */
export const SESSION_AUTO_CLOSE_MS = 12 * 60 * 60 * 1000;

/** Заметка сеанса, прерванного пользователем ПК (видна и в заявке деска). */
export const INTERRUPTED_NOTE = "Прервано клиентом";

export interface StartSessionInput {
  readonly deviceId: string;
  readonly ticket?: string | null;
  readonly unattended?: boolean;
}

/** Минуты считает сервер (вверх до 5, не больше 240); от консоли — только заметка. */
export interface EndSessionInput {
  readonly note?: string;
}

/** Что записано при завершении — уходит в журнал. */
export interface FinishDetails {
  readonly billMinutes: number;
  readonly billCapped: boolean;
  readonly deskState: DeskState;
}

export type UnattendedDenyReason = "no-permission" | "not-server" | "organization-policy";

export const UNATTENDED_DENY_MESSAGES: Readonly<Record<UnattendedDenyReason, string>> = {
  "no-permission": "Подключение без присмотра доступно только старшему инженеру и администратору",
  "not-server": "Без присмотра можно подключаться только к серверам",
  "organization-policy": "Для этой организации подключение без присмотра не разрешено",
};

/** Отказ «нужен номер заявки»: консоль по коду показывает окно «Номер заявки» и повторяет запрос. */
export const TICKET_REQUIRED = "ticket-required";
export const TICKET_REQUIRED_MESSAGE = "К серверам этого клиента подключаются только с номером заявки";

/** Почему нельзя подключиться без присмотра; null — можно. */
export function unattendedDenyReason(
  engineer: CurrentEngineer,
  kind: "workstation" | "server",
  rules: Pick<Rules, "serversUnattended">,
): UnattendedDenyReason | null {
  if (!can(engineer.role, "connect-unattended")) return "no-permission";
  if (kind !== "server") return "not-server";
  if (!rules.serversUnattended) return "organization-policy";
  return null;
}

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async start(engineer: CurrentEngineer, input: StartSessionInput, ip: string | null): Promise<SessionView> {
    const [device] = await this.db
      .select({ kind: devices.kind, organizationId: devices.organizationId })
      .from(devices)
      .where(liveDevice(input.deviceId))
      .limit(1);
    if (device === undefined) throw new NotFoundException("Устройство не найдено");

    const unattended = input.unattended === true;
    if (unattended) {
      const rules = await effectiveRules(this.db, device.organizationId);
      const reason = unattendedDenyReason(engineer, device.kind, rules);
      if (reason !== null) {
        await this.journalDenied(engineer, input.deviceId, reason, ip);
        throw new ForbiddenException(UNATTENDED_DENY_MESSAGES[reason]);
      }
      if (rules.serverTicketRequired && ticketNumberOf(input.ticket ?? null) === null) {
        await this.journalDenied(engineer, input.deviceId, TICKET_REQUIRED, ip);
        throw new ConflictException({ message: TICKET_REQUIRED_MESSAGE, code: TICKET_REQUIRED });
      }
    }

    return this.db.transaction((tx) => this.openInTx(tx, engineer, { ...input, unattended }, ip));
  }

  private async journalDenied(engineer: CurrentEngineer, deviceId: string, reason: string, ip: string | null): Promise<void> {
    await appendJournal(this.db, {
      engineerId: engineer.id,
      action: "session.denied",
      targetType: "device",
      targetId: deviceId,
      details: { reason },
      ip,
    });
  }

  /**
   * Открыть сеанс внутри чужой транзакции (проверки — на вызывающем).
   * Нужна прямому подключению: сеанс и запись о пропуске — в одной транзакции.
   * Пометка «вне рабочих часов» ставится здесь по действующему правилу и потом не меняется.
   */
  async openInTx(tx: DbOrTx, engineer: CurrentEngineer, input: StartSessionInput, ip: string | null): Promise<SessionView> {
    const startedAt = this.clock.now();
    const [device] = await tx.select({ organizationId: devices.organizationId }).from(devices).where(eq(devices.id, input.deviceId));
    const { workHours } = await effectiveRules(tx, device?.organizationId ?? null);
    const [row] = await tx
      .insert(remoteSessions)
      .values({
        deviceId: input.deviceId,
        engineerId: engineer.id,
        kind: "agent",
        ticket: input.ticket ?? null,
        startedAt,
        outsideHours: isOutsideHours(workHours, startedAt),
      })
      .returning({ id: remoteSessions.id });
    await appendJournal(tx, {
      engineerId: engineer.id,
      action: "session.started",
      targetType: "session",
      targetId: row.id,
      details: { deviceId: input.deviceId, unattended: input.unattended === true },
      ip,
    });
    return selectSession(tx, row.id);
  }

  /** Закончить может начавший или админ; второй раз — 409 (условное обновление, без гонок). */
  async end(engineer: CurrentEngineer, id: string, input: EndSessionInput, ip: string | null): Promise<SessionView> {
    const [session] = await this.db
      .select({ engineerId: remoteSessions.engineerId })
      .from(remoteSessions)
      .where(eq(remoteSessions.id, id))
      .limit(1);
    if (session === undefined) throw new NotFoundException("Сеанс не найден");
    if (session.engineerId !== engineer.id && engineer.role !== "admin") {
      throw new ForbiddenException("Закончить сеанс может только тот, кто его начал, или администратор");
    }

    return this.db.transaction(async (tx) => {
      const finished = await this.finishInTx(tx, id, this.clock.now(), input.note ?? null, false);
      if (finished === null) throw new ConflictException("Сеанс уже закончен");
      await appendJournal(tx, {
        engineerId: engineer.id,
        action: "session.ended",
        targetType: "session",
        targetId: id,
        details: { ...finished },
        ip,
      });
      return selectSession(tx, id);
    });
  }

  list(filter: SessionFilter): Promise<SessionView[]> {
    return selectSessions(this.db, filter);
  }

  /**
   * Закрывает незакрытые сеансы старше 12 часов: 240 минут и «проверьте время»; в деск само не уходит
   * (failed с причиной AUTO_CLOSED_ERROR — инженер привяжет вручную). Возвращает, сколько закрыто.
   */
  async autoCloseStale(): Promise<number> {
    const now = this.clock.now();
    const border = new Date(now.getTime() - SESSION_AUTO_CLOSE_MS);
    return this.db.transaction(async (tx) => {
      const stale = await tx
        .select({ id: remoteSessions.id, engineerId: remoteSessions.engineerId })
        .from(remoteSessions)
        .where(and(isNull(remoteSessions.endedAt), lt(remoteSessions.startedAt, border)));
      let closed = 0;
      for (const session of stale) {
        const finished = await this.finishInTx(tx, session.id, now, null, true);
        if (finished === null) continue;
        closed += 1;
        await appendJournal(tx, {
          engineerId: null,
          action: "session.auto_closed",
          targetType: "session",
          targetId: session.id,
          details: { engineerId: session.engineerId, ...finished },
        });
      }
      return closed;
    });
  }

  /**
   * Пользователь ПК прервал сеанс: закрыть моментом прерывания, время и деск — как при обычном завершении.
   * Дольше потолка списания — похоже на забытый сеанс: в деск сам не уходит, инженер проверит время.
   */
  finishInterrupted(tx: DbOrTx, session: { readonly id: string; readonly startedAt: Date }, at: Date): Promise<FinishDetails | null> {
    return this.finishInTx(tx, session.id, at, INTERRUPTED_NOTE, billFor(session.startedAt, at).capped);
  }

  /**
   * Закрывает открытый сеанс в транзакции: минуты по длительности, итог для деска — в очередь
   * (учётка из деска и номер заявки), own_account или, при автозакрытии, failed. null — сеанс уже закрыт.
   * Строка блокируется (FOR UPDATE): параллельное завершение получит null, а не двойной итог.
   */
  private async finishInTx(tx: DbOrTx, id: string, endedAt: Date, note: string | null, autoClosed: boolean): Promise<FinishDetails | null> {
    const [open] = await tx
      .select({ startedAt: remoteSessions.startedAt })
      .from(remoteSessions)
      .where(and(eq(remoteSessions.id, id), isNull(remoteSessions.endedAt)))
      .for("update");
    if (open === undefined) return null;

    const bill = billFor(open.startedAt, endedAt);
    await tx
      .update(remoteSessions)
      .set({ endedAt, billMinutes: bill.minutes, billCapped: bill.capped, note })
      .where(eq(remoteSessions.id, id));

    const facts = await loadSessionFacts(tx, id);
    if (facts === undefined) throw new Error(`Сеанс ${id} пропал во время завершения`);
    const ticketNumber = ticketNumberOf(facts.ticket);
    const deskState = deskStateOnEnd(facts.engineerSource, ticketNumber, autoClosed);
    if (deskState === "queued" && ticketNumber !== null) {
      await queueForDesk(tx, id, SESSION_FINISHED, finishedPayload(facts, ticketNumber), endedAt);
    }
    // Автозакрытие: время неизвестно — помечаем «проверьте время» даже если вышло ровно 240.
    const billCapped = bill.capped || autoClosed;
    const deskError = deskState === "failed" ? AUTO_CLOSED_ERROR : null;
    if (deskState !== "none" || billCapped !== bill.capped) {
      await tx.update(remoteSessions).set({ deskState, deskError, billCapped }).where(eq(remoteSessions.id, id));
    }
    return { billMinutes: bill.minutes, billCapped, deskState };
  }
}
