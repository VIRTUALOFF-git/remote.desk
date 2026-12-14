import { Body, Controller, Get, HttpCode, Inject, Post, Req } from "@nestjs/common";
import { z } from "zod";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Public, Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import { optionalBody } from "../common/query";
import { QuickCodesService } from "./quick-codes.service";

const issueSchema = optionalBody(z.object({ ticket: z.string().trim().min(1).max(64).nullish() }));
const redeemSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "нужно 6 цифр") });

@Controller("quick-codes")
export class QuickCodesController {
  constructor(@Inject(QuickCodesService) private readonly codes: QuickCodesService) {}

  @Post()
  @Requires("connect")
  async issue(
    @Body(new ZodPipe(issueSchema)) body: z.infer<typeof issueSchema>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.codes.issue(engineer, body.ticket ?? null, request.ip ?? null));
  }

  @Get("active")
  @Requires("connect")
  async active(@CurrentEngineer() engineer: Engineer) {
    return ok(await this.codes.active(engineer));
  }

  /** Открытый путь: код вводит клиент в разовой программе или на странице «только показ». */
  @Public()
  @Post("redeem")
  @HttpCode(200)
  async redeem(@Body(new ZodPipe(redeemSchema)) body: z.infer<typeof redeemSchema>, @Req() request: AuthedRequest) {
    return ok(await this.codes.redeem(body.code, request.ip ?? null));
  }
}
