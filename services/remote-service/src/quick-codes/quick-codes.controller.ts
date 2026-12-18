import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import { z } from "zod";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Public, Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import { optionalBody, uuidParam } from "../common/query";
import { DirectConnectService } from "../sessions/direct-connect.service";
import { QuickCodesService } from "./quick-codes.service";

const issueSchema = optionalBody(z.object({ ticket: z.string().trim().min(1).max(64).nullish() }));
// Из имени ПК вырезаем управляющие, невидимые и переворачивающие текст символы: имя выводится инженеру,
// и подделать его под «BUH-01» с помощью невидимых знаков не должно получаться.
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const HOSTNAME_MAX = 64;
const redeemSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, "нужно 6 цифр"),
  engineId: z.string().regex(/^\d{1,64}$/, "ID — только цифры, до 64").nullish(),
  hostname: z
    .string()
    .max(HOSTNAME_MAX * 4)
    .transform((value) => value.normalize("NFC").replace(UNSAFE_CHARS, "").trim())
    .refine((value) => value.length <= HOSTNAME_MAX, `имя ПК — до ${HOSTNAME_MAX} символов`)
    .nullish(),
});

@Controller("quick-codes")
export class QuickCodesController {
  constructor(
    @Inject(QuickCodesService) private readonly codes: QuickCodesService,
    @Inject(DirectConnectService) private readonly direct: DirectConnectService,
  ) {}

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

  @Get(":id")
  @Requires("connect")
  async status(@Param("id", new ZodPipe(uuidParam)) id: string, @CurrentEngineer() engineer: Engineer) {
    return ok(await this.codes.status(engineer, id));
  }

  /** «Открыть сеанс»: клиент ввёл код в разовой программе — пропуск к его ПК (всегда с согласием). */
  @Post(":id/connect")
  @Requires("connect")
  async connect(
    @Param("id", new ZodPipe(uuidParam)) id: string,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.direct.connectQuickCode(engineer, id, request.ip ?? null));
  }

  /** Открытый путь: код вводит клиент в разовой программе или на странице «только показ». */
  @Public()
  @Post("redeem")
  @HttpCode(200)
  async redeem(@Body(new ZodPipe(redeemSchema)) body: z.infer<typeof redeemSchema>, @Req() request: AuthedRequest) {
    const client = { engineId: body.engineId ?? null, hostname: body.hostname || null };
    return ok(await this.codes.redeem(body.code, request.ip ?? null, client));
  }
}
