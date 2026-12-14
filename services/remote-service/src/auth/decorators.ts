import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Request } from "express";
import type { CurrentEngineer as Engineer } from "./auth.service";
import type { Permission } from "./roles";

export const IS_PUBLIC = "isPublic";
export const REQUIRES = "requires";

export type AuthedRequest = Request & { engineer?: Engineer };

/** Доступно без входа. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Нужно это разрешение. */
export const Requires = (permission: Permission) => SetMetadata(REQUIRES, permission);

/** Достаёт инженера из запроса; на открытом маршруте его нет — это ошибка разработчика. */
export function engineerOf(request: AuthedRequest): Engineer {
  if (request.engineer === undefined) throw new Error("CurrentEngineer на открытом маршруте");
  return request.engineer;
}

/** Инженер, сделавший запрос. Есть на всех маршрутах, кроме @Public. */
export const CurrentEngineer = createParamDecorator((_data: unknown, ctx: ExecutionContext): Engineer =>
  engineerOf(ctx.switchToHttp().getRequest<AuthedRequest>()),
);
