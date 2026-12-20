import { Body, Controller, Get, HttpCode, Inject, Post, Put, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { Public } from "../auth/decorators";
import { deskName } from "../auth/desk-ticket";
import { ok, ZodPipe } from "../common/api";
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
/** Сотрудников с доступом к Remote немного; тело всё равно не больше общего лимита (64 КБ). */
const MAX_ROSTER = 1000;
const engineersSnapshot = z.object({
  engineers: z
    .array(
      z
        .object({
          id: z.string().trim().min(1, "не может быть пустым").max(200),
          email: z.string().trim().min(1, "не может быть пустой").max(254),
          name: z.string().max(1000),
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

/** Раздел для переходника деска: без входа инженера, только по ключу интеграции. */
@Public()
@UseGuards(DeskKeyGuard)
@Controller("integration/desk")
export class DeskIntegrationController {
  constructor(@Inject(DeskSyncService) private readonly sync: DeskSyncService) {}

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

  @Get("outbox")
  async outbox(@Query(new ZodPipe(outboxQuery)) query: z.infer<typeof outboxQuery>) {
    return ok(await this.sync.pendingOutbox(query.limit));
  }

  @Post("outbox/ack")
  @HttpCode(200)
  async ack(@Body(new ZodPipe(ack)) body: z.infer<typeof ack>) {
    return ok(await this.sync.ack(body.ids));
  }
}
