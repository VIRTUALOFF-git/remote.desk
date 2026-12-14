import { Body, Controller, Get, HttpCode, HttpException, Inject, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ok, ZodPipe } from "../common/api";
import { clearedSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from "../common/cookies";
import { APP_CONFIG, type AppConfig } from "../config";
import { AuthService, type CurrentEngineer as Engineer } from "./auth.service";
import { type AuthedRequest, CurrentEngineer, Public } from "./decorators";
import { PASSWORD_MAX } from "./password";

const loginSchema = z.object({
  login: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(PASSWORD_MAX),
});
type LoginBody = z.infer<typeof loginSchema>;

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginBody,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(body.login, body.password, request.ip ?? null);
    if (!result.ok && result.reason === "blocked") throw new HttpException("Слишком много попыток. Подождите 15 минут", 429);
    if (!result.ok) throw new UnauthorizedException("Неверный логин или пароль");
    response.setHeader("Set-Cookie", sessionCookie(result.token, this.config.COOKIE_SECURE));
    return ok(result.engineer);
  }

  @Post("logout")
  @HttpCode(200)
  async logout(
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    if (token !== null) await this.auth.logout(token, engineer.id, request.ip ?? null);
    response.setHeader("Set-Cookie", clearedSessionCookie(this.config.COOKIE_SECURE));
    return ok(null);
  }

  @Get("me")
  me(@CurrentEngineer() engineer: Engineer) {
    return ok(engineer);
  }
}
