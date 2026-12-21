import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from "@nestjs/common";
import { z } from "zod";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import { ticketNumberSchema } from "../common/ticket-number";
import { isoDate, listLimit, optionalBody, uuidParam } from "../common/query";
import { SessionTicketService } from "./session-ticket.service";
import { SessionsService } from "./sessions.service";

const ticket = z.string().trim().min(1).max(64);

const startSchema = z.object({
  deviceId: z.string().uuid(),
  ticket: ticket.nullish(),
  unattended: z.boolean().optional(),
});

/** Минуты считает сервер; лишнее поле billMinutes от старых вкладок консоли молча отбрасывается. */
const endSchema = optionalBody(
  z.object({
    note: z.string().trim().max(2000).optional(),
  }),
);

/** Номер заявки деска (1…999 999 999) или создание новой. Лишние поля — 400. */
const bindSchema = z.union([
  z.object({ ticket: ticketNumberSchema }).strict(),
  z.object({ create: z.literal(true) }).strict(),
]);

const listSchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  deviceId: z.string().uuid().optional(),
  engineerId: z.string().uuid().optional(),
  limit: listLimit,
});

@Controller("sessions")
export class SessionsController {
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(SessionTicketService) private readonly tickets: SessionTicketService,
  ) {}

  @Post()
  @Requires("connect")
  async start(
    @Body(new ZodPipe(startSchema)) body: z.infer<typeof startSchema>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.sessions.start(engineer, body, request.ip ?? null));
  }

  @Post(":id/end")
  @HttpCode(200)
  @Requires("connect")
  async end(
    @Param("id", new ZodPipe(uuidParam)) id: string,
    @Body(new ZodPipe(endSchema)) body: z.infer<typeof endSchema>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.sessions.end(engineer, id, body, request.ip ?? null));
  }

  /** Привязать закрытый сеанс к заявке Service Desk: номер существующей или «создать заявку». */
  @Post(":id/ticket")
  @HttpCode(200)
  @Requires("connect")
  async bindTicket(
    @Param("id", new ZodPipe(uuidParam)) id: string,
    @Body(new ZodPipe(bindSchema)) body: z.infer<typeof bindSchema>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.tickets.bind(engineer, id, body, request.ip ?? null));
  }

  @Get()
  @Requires("view")
  async list(@Query(new ZodPipe(listSchema)) query: z.infer<typeof listSchema>) {
    return ok(await this.sessions.list(query));
  }
}
