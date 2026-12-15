import { Body, Controller, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import { z } from "zod";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import { optionalBody, uuidParam } from "../common/query";
import { DirectConnectService } from "./direct-connect.service";

const connectSchema = optionalBody(
  z.object({
    ticket: z.string().trim().min(1).max(64).nullish(),
    unattended: z.boolean().optional(),
  }),
);

/** Прямое подключение к привязанному ПК: `POST /api/devices/:id/connect`. */
@Controller("devices")
export class DirectConnectController {
  constructor(@Inject(DirectConnectService) private readonly direct: DirectConnectService) {}

  @Post(":id/connect")
  @HttpCode(201)
  @Requires("connect")
  async connect(
    @Param("id", new ZodPipe(uuidParam)) deviceId: string,
    @Body(new ZodPipe(connectSchema)) body: z.infer<typeof connectSchema>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.direct.connect(engineer, deviceId, body, request.ip ?? null));
  }
}
