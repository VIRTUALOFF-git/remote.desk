import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { CurrentEngineer } from "../auth/auth.service";
import { type DeskState, remoteSessions } from "../db/schema";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { appendJournal } from "../journal/journal";
import {
  createTicketPayload,
  finishedPayload,
  loadSessionFacts,
  queueForDesk,
  SESSION_CREATE_TICKET,
  SESSION_FINISHED,
  type SessionFacts,
} from "./desk-handoff";
import { type SessionView, selectSession } from "./session-view";

/** Номер существующей заявки или «создать новую». */
export type TicketTarget = { readonly ticket: number } | { readonly create: true };

export const LEGACY_SESSION = "Сеанс до связки с Service Desk — время списывайте в деске вручную";

/** Привязать можно, пока итог не ушёл: не отправлялся (none) или деск отказал (failed). */
const BINDABLE: readonly DeskState[] = ["none", "failed"];

/** Проверки привязки: кто, когда и для какой учётки. Бросает понятную ошибку API. */
export function assertCanBind(engineer: CurrentEngineer, facts: SessionFacts): void {
  if (facts.engineerId !== engineer.id && engineer.role !== "admin") {
    throw new ForbiddenException("Привязать сеанс к заявке может только тот, кто его вёл, или администратор");
  }
  if (facts.endedAt === null) throw new ConflictException("Сеанс ещё идёт — привязать его можно после завершения");
  // Учётка — раньше состояния: у своей учётки состояние own_account, и «уже привязан» сбивало бы с толку.
  if (facts.engineerSource !== "service-desk") {
    throw new ConflictException("Учётка инженера не из Service Desk — время в заявку не списать");
  }
  // Сеансы до связки (legacy) и закрытые без минут (до 0008 минуты не всегда записывались) — только вручную в деске.
  if (facts.deskState === "legacy" || facts.billMinutes === null) throw new ConflictException(LEGACY_SESSION);
  // Отказ клиента закрывает сеанс с 0 минут: подключения не было, списывать нечего.
  if (facts.billMinutes === 0) throw new ConflictException("Сеанс не начался — привязывать к заявке нечего");
  if (!BINDABLE.includes(facts.deskState)) throw new ConflictException("Сеанс уже привязан к заявке");
}

/** Привязка закрытого сеанса к заявке деска (сразу после сеанса или позже из журнала). */
@Injectable()
export class SessionTicketService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async bind(engineer: CurrentEngineer, id: string, target: TicketTarget, ip: string | null): Promise<SessionView> {
    return this.db.transaction(async (tx) => {
      // Блокировка строки: две привязки одного сеанса идут по очереди, вторая получит 409.
      const [locked] = await tx.select({ id: remoteSessions.id }).from(remoteSessions).where(eq(remoteSessions.id, id)).for("update");
      const facts = locked === undefined ? undefined : await loadSessionFacts(tx, id);
      if (facts === undefined) throw new NotFoundException("Сеанс не найден");
      assertCanBind(engineer, facts);

      if ("ticket" in target) {
        await queueForDesk(tx, id, SESSION_FINISHED, finishedPayload(facts, target.ticket), this.clock.now());
        await tx.update(remoteSessions).set({ deskState: "queued", deskError: null, ticket: String(target.ticket) }).where(eq(remoteSessions.id, id));
      } else {
        // companyId может быть null — деск создаст заявку без клиента.
        await queueForDesk(tx, id, SESSION_CREATE_TICKET, createTicketPayload(facts), this.clock.now());
        await tx.update(remoteSessions).set({ deskState: "queued", deskError: null }).where(eq(remoteSessions.id, id));
      }
      await appendJournal(tx, {
        engineerId: engineer.id,
        action: "session.ticket_bound",
        targetType: "session",
        targetId: id,
        details: "ticket" in target ? { ticket: target.ticket } : { create: true },
        ip,
      });
      return selectSession(tx, id);
    });
  }
}
