import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { type DeskState, devices, engineers, organizations, remoteSessions } from "../db/schema";
import type { DbOrTx } from "../db/types";

/** Сеанс в ответе API (договор: `Session`). */
export interface SessionView {
  readonly id: string;
  readonly deviceId: string | null;
  readonly deviceName: string | null;
  readonly organizationName: string | null;
  readonly engineerId: string;
  readonly engineerName: string;
  readonly kind: "agent" | "one-time";
  readonly ticket: string | null;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly billMinutes: number | null;
  readonly note: string | null;
  readonly deskState: DeskState;
  readonly deskError: string | null;
  readonly billCapped: boolean;
  /** Начат вне рабочих часов по правилу на момент старта; null — сеанс до этого выпуска. */
  readonly outsideHours: boolean | null;
}

export interface SessionFilter {
  readonly id?: string;
  readonly from?: Date;
  readonly to?: Date;
  readonly deviceId?: string;
  readonly engineerId?: string;
  readonly limit: number;
}

const columns = {
  id: remoteSessions.id,
  deviceId: remoteSessions.deviceId,
  deviceName: devices.name,
  organizationName: organizations.name,
  engineerId: remoteSessions.engineerId,
  engineerName: engineers.name,
  kind: remoteSessions.kind,
  ticket: remoteSessions.ticket,
  startedAt: remoteSessions.startedAt,
  endedAt: remoteSessions.endedAt,
  billMinutes: remoteSessions.billMinutes,
  note: remoteSessions.note,
  deskState: remoteSessions.deskState,
  deskError: remoteSessions.deskError,
  billCapped: remoteSessions.billCapped,
  outsideHours: remoteSessions.outsideHours,
};

function conditions(filter: SessionFilter): SQL[] {
  const result: SQL[] = [];
  if (filter.id !== undefined) result.push(eq(remoteSessions.id, filter.id));
  if (filter.from !== undefined) result.push(gte(remoteSessions.startedAt, filter.from));
  if (filter.to !== undefined) result.push(lte(remoteSessions.startedAt, filter.to));
  if (filter.deviceId !== undefined) result.push(eq(remoteSessions.deviceId, filter.deviceId));
  if (filter.engineerId !== undefined) result.push(eq(remoteSessions.engineerId, filter.engineerId));
  return result;
}

/** Сеансы с именами устройства, организации и инженера; новые сверху. */
export async function selectSessions(db: DbOrTx, filter: SessionFilter): Promise<SessionView[]> {
  const rows = await db
    .select(columns)
    .from(remoteSessions)
    .innerJoin(engineers, eq(engineers.id, remoteSessions.engineerId))
    .leftJoin(devices, eq(devices.id, remoteSessions.deviceId))
    .leftJoin(organizations, eq(organizations.id, devices.organizationId))
    .where(and(...conditions(filter)))
    .orderBy(desc(remoteSessions.startedAt), desc(remoteSessions.id))
    .limit(filter.limit);
  return rows.map((row) => ({
    ...row,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
  }));
}

/** Один сеанс по id; вызывается сразу после записи, поэтому он обязан найтись. */
export async function selectSession(db: DbOrTx, id: string): Promise<SessionView> {
  const [view] = await selectSessions(db, { id, limit: 1 });
  if (view === undefined) throw new Error(`Сеанс ${id} не найден после записи`);
  return view;
}
