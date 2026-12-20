import { Controller, Get, Inject, Post, Req } from "@nestjs/common";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { ok } from "../common/api";
import { IntegrationService } from "./integration.service";

/** Связка с деском — для консоли инженера. */
@Controller("integration")
export class IntegrationController {
  constructor(@Inject(IntegrationService) private readonly integration: IntegrationService) {}

  @Get()
  @Requires("view")
  async status() {
    return ok(await this.integration.status());
  }

  @Post("enable")
  @Requires("manage-policies")
  async enable(@CurrentEngineer() engineer: Engineer, @Req() request: AuthedRequest) {
    return ok(await this.integration.enable({ engineerId: engineer.id, ip: request.ip ?? null }));
  }
}
