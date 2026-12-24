import { Body, Controller, Delete, Get, Inject, Param, Put, Query, Req } from "@nestjs/common";
import { z } from "zod";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { permissionTable } from "../auth/roles";
import { ok, ZodPipe } from "../common/api";
import { uuidParam } from "../common/query";
import { FilePolicyService } from "../file-policy/file-policy.service";
import type { Actor } from "../devices/organizations.service";
import { rulesSchema } from "./rules";
import { RulesService } from "./rules.service";

/** version — та, что пришла при чтении: разошлась с базой — 409, чужая правка не затирается. */
const defaultsBody = z.object({ rules: rulesSchema, version: uuidParam }).strict();
const ownBody = z
  .object({ rules: rulesSchema, version: uuidParam.nullable(), defaultsVersion: uuidParam.optional() })
  .strict()
  .refine((body) => body.version !== null || body.defaultsVersion !== undefined, {
    path: ["defaultsVersion"],
    message: "нужна версия общих правил, раз своих у клиента нет",
  });
const resetQuery = z.object({ version: uuidParam.optional() });
const idPipe = new ZodPipe(uuidParam);

const actorOf = (engineer: Engineer, request: AuthedRequest): Actor => ({ engineerId: engineer.id, role: engineer.role, ip: request.ip ?? null });

/** Правила по клиентам: видят все, меняет только администратор. */
@Controller("rules")
export class RulesController {
  constructor(
    @Inject(RulesService) private readonly rules: RulesService,
    @Inject(FilePolicyService) private readonly files: FilePolicyService,
  ) {}

  /** Правила сохранены: запрет файлов отправляем сразу, ответа консоль не ждёт (повтор — по таймеру). */
  private saved<T>(result: T) {
    void this.files.sync();
    return ok(result);
  }

  @Get()
  @Requires("view")
  async overview() {
    return ok(await this.rules.overview());
  }

  /** Таблица прав ролей — та же, по которой решает страж. */
  @Get("permissions")
  @Requires("view")
  permissions() {
    return ok(permissionTable());
  }

  @Put("default")
  @Requires("manage-policies")
  async setDefaults(
    @Body(new ZodPipe(defaultsBody)) body: z.infer<typeof defaultsBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return this.saved(await this.rules.setDefaults(body.rules, body.version, actorOf(engineer, request)));
  }

  @Put("organizations/:id")
  @Requires("manage-policies")
  async setOwn(
    @Param("id", idPipe) id: string,
    @Body(new ZodPipe(ownBody)) body: z.infer<typeof ownBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return this.saved(await this.rules.setOwn(id, body.rules, body, actorOf(engineer, request)));
  }

  @Delete("organizations/:id")
  @Requires("manage-policies")
  async resetOwn(
    @Param("id", idPipe) id: string,
    @Query(new ZodPipe(resetQuery)) query: z.infer<typeof resetQuery>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return this.saved(await this.rules.resetOwn(id, query.version ?? null, actorOf(engineer, request)));
  }
}
