import { Controller, Get, Inject } from "@nestjs/common";
import { Requires } from "../auth/decorators";
import { ok } from "../common/api";
import { ServerStatusService } from "./server-status.service";

@Controller("servers")
export class ServersController {
  constructor(@Inject(ServerStatusService) private readonly servers: ServerStatusService) {}

  @Get("status")
  @Requires("view")
  async status() {
    return ok(await this.servers.status());
  }
}
