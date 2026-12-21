import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { type DeskAttemptKind, type DeskState, deskOutbox, devices, engineers, organizations, quickCodes, remoteSessions } from "../db/schema";
import type { DbOrTx } from "../db/types";

/** Виды элементов очереди для деска (разбирает remote-bridge). */
export const SESSION_FINISHED: DeskAttemptKind = "session.finished";
export const SESSION_CREATE_TICKET: DeskAttemptKind = "session.create_ticket";
export type DeskOutboxKind = DeskAttemptKind;

/** Имя ПК в комментарии к заявке, если его не знают ни сервис, ни разовая программа. */
export const ONE_TIME_DEVICE = "разовый ПК";
/** Имя от разовой программы — недоверенный текст и попадает в видимый клиенту комментарий: ограничиваем длину. */
const DEVICE_NAME_MAX = 100;

/** Всё, что нужно знать о сеансе, чтобы решить судьбу итога и собрать элемент очереди. */
export interface SessionFacts {
  readonly sessionId: string;
  readonly engineerId: string;
  readonly engineerSource: "own" | "service-desk";
  /** id сотрудника в деске; null у своих учёток Remote. */
  readonly deskEngineerId: string | null;
  readonly ticket: string | null;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly billMinutes: number | null;
  readonly note: string | null;
  readonly deskState: DeskState;
  readonly device: string;
  /** uuid клиента в деске, если ПК у клиента из деска; иначе null. */
  readonly companyId: string | null;
}

/**
 * Элемент `session.finished` без `attemptId` (его добавляет queueForDesk при постановке).
 * type, а не interface: jsonb ждёт Record<string, unknown>.
 */
export type SessionFinishedPayload = {
  readonly sessionId: string;
  readonly ticketNumber: number;
  readonly deskEngineerId: string;
  readonly minutes: number;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly device: string;
  readonly note: string | null;
};

/** Элемент `session.create_ticket`: те же поля без номера, плюс клиент заявки. */
export type SessionCreateTicketPayload = Omit<SessionFinishedPayload, "ticketNumber"> & { readonly companyId: string | null };

function deviceLabel(deviceName: string | null, hostname: string | null): string {
  const name = (deviceName ?? hostname ?? "").trim().slice(0, DEVICE_NAME_MAX);
  return name === "" ? ONE_TIME_DEVICE : name;
}

/** Факты о сеансе одним запросом; undefined — сеанса нет. Внутри транзакции передавайте tx. */
export async function loadSessionFacts(db: DbOrTx, id: string): Promise<SessionFacts | undefined> {
  const [row] = await db
    .select({
      sessionId: remoteSessions.id,
      engineerId: remoteSessions.engineerId,
      engineerSource: engineers.source,
      deskEngineerId: engineers.externalId,
      ticket: remoteSessions.ticket,
      startedAt: remoteSessions.startedAt,
      endedAt: remoteSessions.endedAt,
      billMinutes: remoteSessions.billMinutes,
      note: remoteSessions.note,
      deskState: remoteSessions.deskState,
      deviceName: devices.name,
      hostname: quickCodes.hostname,
      orgSource: organizations.source,
      orgExternalId: organizations.externalId,
    })
    .from(remoteSessions)
    .innerJoin(engineers, eq(engineers.id, remoteSessions.engineerId))
    .leftJoin(devices, eq(devices.id, remoteSessions.deviceId))
    .leftJoin(organizations, eq(organizations.id, devices.organizationId))
    .leftJoin(quickCodes, eq(quickCodes.id, remoteSessions.quickCodeId))
    .where(eq(remoteSessions.id, id))
    .limit(1);
  if (row === undefined) return undefined;
  const { deviceName, hostname, orgSource, orgExternalId, ...rest } = row;
  return {
    ...rest,
    deskEngineerId: rest.engineerSource === "service-desk" ? rest.deskEngineerId : null,
    device: deviceLabel(deviceName, hostname),
    companyId: orgSource === "service-desk" ? orgExternalId : null,
  };
}

function common(facts: SessionFacts): Omit<SessionFinishedPayload, "ticketNumber"> {
  if (facts.deskEngineerId === null || facts.endedAt === null || facts.billMinutes === null) {
    throw new Error(`Сеанс ${facts.sessionId} не готов к отправке в Service Desk`);
  }
  return {
    sessionId: facts.sessionId,
    deskEngineerId: facts.deskEngineerId,
    minutes: facts.billMinutes,
    startedAt: facts.startedAt.toISOString(),
    endedAt: facts.endedAt.toISOString(),
    device: facts.device,
    note: facts.note,
  };
}

export function finishedPayload(facts: SessionFacts, ticketNumber: number): SessionFinishedPayload {
  return { ...common(facts), ticketNumber };
}

export function createTicketPayload(facts: SessionFacts): SessionCreateTicketPayload {
  return { ...common(facts), companyId: facts.companyId };
}

/**
 * Ставит сеанс в очередь для деска: новый attemptId на каждую постановку (завершение или привязка),
 * элемент в desk_outbox и текущая попытка в сеансе. Повторы одного элемента переходник шлёт с тем же
 * attemptId (ключ повтора в деске — `remote:<attemptId>`). Прежние неподтверждённые элементы этого сеанса
 * подтверждаются (now): переходник не отправит устаревшую попытку. Вызывать в той же транзакции, что меняет сеанс.
 */
export async function queueForDesk(
  db: DbOrTx,
  sessionId: string,
  kind: DeskOutboxKind,
  payload: SessionFinishedPayload | SessionCreateTicketPayload,
  now: Date,
): Promise<string> {
  const attemptId = randomUUID();
  await db
    .update(deskOutbox)
    .set({ ackedAt: now })
    .where(and(isNull(deskOutbox.ackedAt), sql`${deskOutbox.payload}->>'sessionId' = ${sessionId}`));
  await db.insert(deskOutbox).values({ kind, payload: { ...payload, attemptId } });
  await db.update(remoteSessions).set({ deskAttemptId: attemptId, deskAttemptKind: kind }).where(eq(remoteSessions.id, sessionId));
  return attemptId;
}
