import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { readCookie, SESSION_COOKIE } from "../common/cookies";
import { AuthService } from "./auth.service";
import { type AuthedRequest, IS_PUBLIC, REQUIRES } from "./decorators";
import { can, type Permission } from "./roles";

/** Стоит на всех маршрутах: без входа — 401, без нужного права — 403. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    const engineer = token ? await this.auth.authenticate(token) : null;
    if (engineer === null) throw new UnauthorizedException("Войдите в систему");
    request.engineer = engineer;

    const needed = this.reflector.getAllAndOverride<Permission | undefined>(REQUIRES, targets);
    if (needed !== undefined && !can(engineer.role, needed)) throw new ForbiddenException("Недостаточно прав");
    return true;
  }
}
