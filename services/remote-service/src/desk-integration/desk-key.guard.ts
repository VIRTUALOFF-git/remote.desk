import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { LoginLimiter } from "../auth/login-limiter";
import { APP_CONFIG, type AppConfig, deskKeyHash } from "../config";
import { CLOCK, type Clock } from "../db/types";
import { bearerKey, keyMatches } from "./desk-key";

export const DESK_KEY_LIMITER = Symbol("DESK_KEY_LIMITER");

/**
 * Раздел /api/integration/desk — только с ключом переходника деска.
 * Связка не настроена — 503; после 5 неверных ключей с одного адреса за 15 минут — 429.
 */
@Injectable()
export class DeskKeyGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DESK_KEY_LIMITER) private readonly limiter: LoginLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const hash = deskKeyHash(this.config);
    if (hash === null) throw new ServiceUnavailableException("Связка с Service Desk не настроена");
    const request = context.switchToHttp().getRequest<Request>();
    const keys = [`desk-key:${request.ip ?? "?"}`];
    const ticket = this.limiter.attempt(keys);
    if (ticket === null) throw new HttpException("Слишком много попыток, попробуйте позже", HttpStatus.TOO_MANY_REQUESTS);
    const key = bearerKey(request.headers.authorization);
    if (key === null || !keyMatches(key, hash)) throw new UnauthorizedException("Неверный ключ интеграции");
    this.limiter.forgive(keys, ticket);
    return true;
  }
}

/** Ограничитель попыток ключа — на часах сервиса, чтобы тесты могли их двигать. */
export const deskKeyLimiterProvider = {
  provide: DESK_KEY_LIMITER,
  inject: [CLOCK],
  useFactory: (clock: Clock) => new LoginLimiter(() => clock.now().getTime()),
};
