import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { CurrentEngineer } from "../auth/auth.service";
import { can } from "../auth/roles";
import { devices, organizations, remoteSessions } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { liveDevice } from "../devices/devices.service";
import { appendJournal } from "../journal/journal";
import { type SessionFilter, type SessionView, selectSession, selectSessions } from "./session-view";

/** Незакрытый сеанс старше этого закрывается сам. */
export const SESSION_AUTO_CLOSE_MS = 12 * 60 * 60 * 1000;

export interface StartSessionInput {
  readonly deviceId: string;
  readonly ticket?: string | null;
  readonly unattended?: boolean;
}

export interface EndSessionInput {
  readonly billMinutes?: number;
  readonly note?: string;
}

export type UnattendedDenyReason = "no-permission" | "not-server" | "organization-policy";

export const UNATTENDED_DENY_MESSAGES: Readonly<Record<UnattendedDenyReason, string>> = {
  "no-permission": "Подключение без присмотра доступно только старшему инженеру и администратору",
  "not-server": "Без присмотра можно подключаться только к серверам",
  "organization-policy": "Для этой организации подключение без присмотра не разрешено",
};

export interface DeviceForConnect {
  readonly kind: "workstation" | "server";
  readonly consentMode: "always" | "unattended-servers" | null;
}

/** Почему нельзя подключиться без присмотра; null — можно. */
export function unattendedDenyReason(engineer: CurrentEngineer, device: DeviceForConnect): UnattendedDenyReason | null {
  if (!can(engineer.role, "connect-unattended")) return "no-permission";
  if (device.kind !== "server") return "not-server";
  if (device.consentMode !== "unattended-servers") return "organization-policy";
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
      .select({ kind: devices.kind, consentMode: organizations.consentMode })
      .from(devices)
      .leftJoin(organizations, eq(organizations.id, devices.organizationId))
      .where(liveDevice(input.deviceId))
      .limit(1);
    if (device === undefined) throw new NotFoundException("Устройство не найдено");

    const unattended = input.unattended === true;
    const reason = unattended ? unattendedDenyReason(engineer, device) : null;
    if (reason !== null) {
      await appendJournal(this.db, {
        engineerId: engineer.id,
        action: "session.denied",
        targetType: "device",
        targetId: input.deviceId,
        details: { reason },
        ip,
      });
      throw new ForbiddenException(UNATTENDED_DENY_MESSAGES[reason]);
    }

    return this.db.transaction((tx) => this.openInTx(tx, engineer, { ...input, unattended }, ip));
  }

  /**
   * Открыть сеанс внутри чужой транзакции (проверки — на вызывающем).
   * Нужна прямому подключению: сеанс и запись о пропуске — в одной транзакции.
   */
  async openInTx(tx: DbOrTx, engineer: CurrentEngineer, input: StartSessionInput, ip: string | null): Promise<SessionView> {
    const [row] = await tx
      .insert(remoteSessions)
      .values({
        deviceId: input.deviceId,
        engineerId: engineer.id,
        kind: "agent",
        ticket: input.ticket ?? null,
        startedAt: this.clock.now(),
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
      const ended = await tx
        .update(remoteSessions)
        .set({ endedAt: this.clock.now(), billMinutes: input.billMinutes ?? null, note: input.note ?? null })
        .where(and(eq(remoteSessions.id, id), isNull(remoteSessions.endedAt)))
        .returning({ id: remoteSessions.id });
      if (ended.length === 0) throw new ConflictException("Сеанс уже закончен");
      await appendJournal(tx, {
        engineerId: engineer.id,
        action: "session.ended",
        targetType: "session",
        targetId: id,
        details: { billMinutes: input.billMinutes ?? null },
        ip,
      });
      return selectSession(tx, id);
    });
  }

  list(filter: SessionFilter): Promise<SessionView[]> {
    return selectSessions(this.db, filter);
  }

  /** Закрывает незакрытые сеансы старше 12 часов. Возвращает, сколько закрыто. */
  async autoCloseStale(): Promise<number> {
    const now = this.clock.now();
    const border = new Date(now.getTime() - SESSION_AUTO_CLOSE_MS);
    return this.db.transaction(async (tx) => {
      const closed = await tx
        .update(remoteSessions)
        .set({ endedAt: now })
        .where(and(isNull(remoteSessions.endedAt), lt(remoteSessions.startedAt, border)))
        .returning({ id: remoteSessions.id, engineerId: remoteSessions.engineerId });
      for (const session of closed) {
        await appendJournal(tx, {
          engineerId: null,
          action: "session.auto_closed",
          targetType: "session",
          targetId: session.id,
          details: { engineerId: session.engineerId },
        });
      }
      return closed.length;
    });
  }
}
