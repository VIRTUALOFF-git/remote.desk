import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import {
  type CreateEngineerInput,
  createEngineerSchema,
  EngineersService,
  passwordSchema,
  type UpdateEngineerInput,
  updateEngineerSchema,
} from "./engineers.service";

const uuidPipe = new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException("Неверный идентификатор") });

/** Инженеры: заводит, меняет и выключает только администратор (право manage-engineers). */
@Controller("engineers")
@Requires("manage-engineers")
export class EngineersController {
  constructor(@Inject(EngineersService) private readonly engineers: EngineersService) {}

  @Get()
  async list() {
    return ok(await this.engineers.list());
  }

  @Post()
  async create(
    @Body(new ZodPipe(createEngineerSchema)) body: CreateEngineerInput,
    @CurrentEngineer() actor: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.engineers.create(body, actor, request.ip ?? null));
  }

  @Patch(":id")
  async update(
    @Param("id", uuidPipe) id: string,
    @Body(new ZodPipe(updateEngineerSchema)) body: UpdateEngineerInput,
    @CurrentEngineer() actor: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.engineers.update(id, body, actor, request.ip ?? null));
  }

  @Post(":id/password")
  @HttpCode(200)
  async resetPassword(
    @Param("id", uuidPipe) id: string,
    @Body(new ZodPipe(passwordSchema)) body: { password: string },
    @CurrentEngineer() actor: Engineer,
    @Req() request: AuthedRequest,
  ) {
    await this.engineers.resetPassword(id, body.password, actor, request.ip ?? null);
    return ok(null);
  }
}
