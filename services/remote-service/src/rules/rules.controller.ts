import { Body, Controller, Delete, Get, Inject, Param, Put, Req } from "@nestjs/common";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { permissionTable } from "../auth/roles";
import { ok, ZodPipe } from "../common/api";
import { uuidParam } from "../common/query";
import type { Actor } from "../devices/organizations.service";
import { type Rules, rulesSchema } from "./rules";
import { RulesService } from "./rules.service";

const rulesPipe = new ZodPipe<Rules>(rulesSchema);
const idPipe = new ZodPipe(uuidParam);

const actorOf = (engineer: Engineer, request: AuthedRequest): Actor => ({ engineerId: engineer.id, role: engineer.role, ip: request.ip ?? null });

/** Правила по клиентам: видят все, меняет только администратор. */
@Controller("rules")
export class RulesController {
  constructor(@Inject(RulesService) private readonly rules: RulesService) {}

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
  async setDefaults(@Body(rulesPipe) body: Rules, @CurrentEngineer() engineer: Engineer, @Req() request: AuthedRequest) {
    return ok(await this.rules.setDefaults(body, actorOf(engineer, request)));
  }

  @Put("organizations/:id")
  @Requires("manage-policies")
  async setOwn(
    @Param("id", idPipe) id: string,
    @Body(rulesPipe) body: Rules,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.rules.setOwn(id, body, actorOf(engineer, request)));
  }

  @Delete("organizations/:id")
  @Requires("manage-policies")
  async resetOwn(@Param("id", idPipe) id: string, @CurrentEngineer() engineer: Engineer, @Req() request: AuthedRequest) {
    return ok(await this.rules.resetOwn(id, actorOf(engineer, request)));
  }
}
