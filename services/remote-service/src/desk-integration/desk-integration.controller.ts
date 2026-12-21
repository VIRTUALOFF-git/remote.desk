import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { Public } from "../auth/decorators";
import { deskName } from "../auth/desk-ticket";
import { ok, ZodPipe } from "../common/api";
import { uuidParam } from "../common/query";
import { ticketNumberSchema } from "../common/ticket-number";
import { DeskCmdbService } from "./desk-cmdb.service";
import { DeskKeyGuard } from "./desk-key.guard";
import { DeskSyncService } from "./desk-sync.service";

const MAX_BATCH = 5000;
const companyId = z.string().uuid("неверный идентификатор клиента");
const companyName = z.string().trim().min(1, "не может быть пустым").max(200);
/** Удалять клиентов пачка не может: только полная сверка, у неё есть предохранитель. */
const NO_REMOVAL_IN_BATCH = "Удаление клиентов — только через полную сверку";
const changes = z.object({
  companies: z
    .array(z.object({ id: companyId, name: companyName, active: z.boolean().refine((v) => v, NO_REMOVAL_IN_BATCH) }))
    .max(MAX_BATCH),
});
const snapshot = z.object({
  companies: z.array(z.object({ id: companyId, name: companyName })).max(MAX_BATCH),
});
/** До 1000 сотрудников за раз; тело — до DESK_ROSTER_BODY_LIMIT (1 МБ, см. body-guards). */
const MAX_ROSTER = 1000;
const engineersSnapshot = z.object({
  engineers: z
    .array(
      z
        .object({
          id: z.string().trim().min(1, "не может быть пустым").max(200),
          email: z.string().trim().min(1, "не может быть пустой").max(254),
          name: z.string().max(200),
          role: z.enum(["engineer", "senior", "admin"]),
        })
        // Имя — как при входе по пропуску: обрезается до 120 знаков, пустое заменяется почтой.
        .transform((entry) => ({ ...entry, name: deskName(entry.name, entry.email) })),
    )
    .max(MAX_ROSTER),
});
const heartbeat = z.object({ lastError: z.string().max(500).nullable() });
const outboxQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });
const ack = z.object({ ids: z.array(z.string().regex(/^\d{1,15}$/)).max(200) });
/** Причина отказа деска: до 300 знаков (длиннее — обрезаем, чтобы не застрял элемент очереди). */
const DESK_ERROR_MAX = 300;
const attemptId = z.string().uuid();
const sessionResult = z.discriminatedUnion("ok", [
  z.object({ attemptId, ok: z.literal(true), ticketNumber: ticketNumberSchema }),
  z.object({
    attemptId,
    ok: z.literal(false),
    error: z.string().trim().min(1, "не может быть пустой").max(2000).transform((text) => text.slice(0, DESK_ERROR_MAX)),
  }),
]);

/** До 20 000 карточек за раз; тело — до DESK_CMDB_BODY_LIMIT (8 МБ, см. body-guards). */
const MAX_CMDB = 20_000;
const lowerUuid = (message: string) => z.string().uuid(message).transform((value) => value.toLowerCase());
/** Необязательный текст карточки: пустое и одни пробелы — null. */
const cardText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => {
      const trimmed = (value ?? "").trim();
      return trimmed === "" ? null : trimmed;
    });
const cmdbSnapshot = z.object({
  items: z
    .array(
      z.object({
        id: lowerUuid("неверный идентификатор карточки"),
        companyId: lowerUuid("неверный идентификатор клиента"),
        name: z.string().trim().min(1, "не может быть пустым").max(300),
        cardNo: z.number().int().min(1).max(2_147_483_647).nullable(),
        serialNumber: cardText(200),
        model: cardText(300),
        typeName: cardText(200),
        contactName: cardText(300),
      }),
    )
    .max(MAX_CMDB),
});
const deskLink = z.object({
  cmdbItemId: lowerUuid("неверный идентификатор карточки").nullable(),
  requestId: z.string().uuid("неверный идентификатор запроса"),
  by: z.string().uuid("неверный идентификатор сотрудника"),
});

/** Раздел для переходника деска: без входа инженера, только по ключу интеграции. */
@Public()
@UseGuards(DeskKeyGuard)
@Controller("integration/desk")
export class DeskIntegrationController {
  constructor(
    @Inject(DeskSyncService) private readonly sync: DeskSyncService,
    @Inject(DeskCmdbService) private readonly cmdb: DeskCmdbService,
  ) {}

  @Post("heartbeat")
  @HttpCode(200)
  async heartbeat(@Body(new ZodPipe(heartbeat)) body: z.infer<typeof heartbeat>) {
    return ok(await this.sync.heartbeat(body.lastError));
  }

  @Put("companies")
  async companies(@Body(new ZodPipe(changes)) body: z.infer<typeof changes>) {
    return ok(await this.sync.applyCompanies(body.companies.map(({ id, name }) => ({ id, name }))));
  }

  @Post("companies/snapshot")
  @HttpCode(200)
  async snapshot(@Body(new ZodPipe(snapshot)) body: z.infer<typeof snapshot>) {
    return ok(await this.sync.applySnapshot(body.companies));
  }

  /** Полный список сотрудников деска с доступом: обновляет и выключает учётки из деска. */
  @Put("engineers/snapshot")
  async engineers(@Body(new ZodPipe(engineersSnapshot)) body: z.infer<typeof engineersSnapshot>) {
    return ok(await this.sync.applyEngineers(body.engineers));
  }

  /** Полный список активных карточек оборудования клиентов: заменяет копию в Remote. */
  @Put("cmdb/snapshot")
  async cmdbSnapshot(@Body(new ZodPipe(cmdbSnapshot)) body: z.infer<typeof cmdbSnapshot>) {
    return ok(await this.cmdb.applySnapshot(body.items));
  }

  /** ПК клиентов из деска с «в сети» и привязкой — полный список для копии в деске. */
  @Get("devices")
  async devices() {
    return ok(await this.cmdb.devices());
  }

  /** Привязка ПК к карточке, сделанная в деске (null — отвязать). */
  @Post("devices/:id/cmdb")
  @HttpCode(200)
  async deviceCmdb(@Param("id", new ZodPipe(uuidParam)) id: string, @Body(new ZodPipe(deskLink)) body: z.infer<typeof deskLink>) {
    return ok(await this.cmdb.link(id, body));
  }

  @Get("outbox")
  async outbox(@Query(new ZodPipe(outboxQuery)) query: z.infer<typeof outboxQuery>) {
    return ok(await this.sync.pendingOutbox(query.limit));
  }

  @Post("outbox/ack")
  @HttpCode(200)
  async ack(@Body(new ZodPipe(ack)) body: z.infer<typeof ack>) {
    return ok(await this.sync.ack(body.ids));
  }

  /** Итог по сеансу: время списано и комментарий в заявке — или почему не получилось. */
  @Post("sessions/:id/result")
  @HttpCode(200)
  async sessionResult(
    @Param("id", new ZodPipe(uuidParam)) id: string,
    @Body(new ZodPipe(sessionResult)) body: z.infer<typeof sessionResult>,
  ) {
    return ok(await this.sync.sessionResult(id, body));
  }
}
