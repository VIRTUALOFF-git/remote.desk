import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Inject,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ok, ZodPipe } from "../common/api";
import { clearedSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from "../common/cookies";
import { APP_CONFIG, type AppConfig, deskLoginUrl } from "../config";
import { AuthService, type CurrentEngineer as Engineer } from "./auth.service";
import { type AuthedRequest, CurrentEngineer, Public } from "./decorators";
import { DeskLoginService } from "./desk-login.service";
import { PASSWORD_MAX } from "./password";

const loginSchema = z.object({
  login: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(PASSWORD_MAX),
});
type LoginBody = z.infer<typeof loginSchema>;

const deskLoginSchema = z.object({ ticket: z.string().min(1).max(8192) });
type DeskLoginBody = z.infer<typeof deskLoginSchema>;

const TOO_MANY = "Слишком много попыток. Подождите 15 минут";
const BAD_DESK_TICKET = "Пропуск недействителен, войдите заново из Service Desk";

@Controller("auth")
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DeskLoginService) private readonly deskLogin: DeskLoginService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Что показать на странице входа: кнопку «Войти через Service Desk» (адрес) или ничего (null). */
  @Public()
  @Get("options")
  options() {
    return ok({ deskLoginUrl: deskLoginUrl(this.config) });
  }

  /** Вход по пропуску из Service Desk. Любой отказ — один общий текст, причина — только в журнале. */
  @Public()
  @Post("desk")
  @HttpCode(200)
  async desk(
    @Body(new ZodPipe(deskLoginSchema)) body: DeskLoginBody,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.deskLogin.login(body.ticket, request.ip ?? null);
    if (!result.ok && result.reason === "unavailable") throw new ServiceUnavailableException("Вход через Service Desk не настроен");
    if (!result.ok && result.reason === "blocked") throw new HttpException(TOO_MANY, 429);
    if (!result.ok) throw new UnauthorizedException(BAD_DESK_TICKET);
    response.setHeader("Set-Cookie", sessionCookie(result.token, this.config.COOKIE_SECURE));
    // next — куда консоли перейти после входа (страница заявки); null — на главную.
    return ok({ ...result.engineer, next: result.next });
  }

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginBody,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(body.login, body.password, request.ip ?? null);
    if (!result.ok && result.reason === "blocked") throw new HttpException(TOO_MANY, 429);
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
