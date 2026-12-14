import type { NextFunction, Request, Response } from "express";
import { fail } from "./api";

/** Тело запроса больше этого — 413 (nginx консоли пускает не больше 64 КБ). */
export const BODY_LIMIT = "64kb";

const METHODS_WITH_BODY = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function hasBody(request: Request): boolean {
  const length = Number(request.headers["content-length"] ?? 0);
  return length > 0 || request.headers["transfer-encoding"] !== undefined;
}

/**
 * Тело — только JSON. Форма (urlencoded, multipart, text/plain) с чужого или соседнего сайта
 * может прийти с cookie входа; запрос с JSON браузер из чужого источника без CORS не отправит.
 */
export function requireJsonBody(request: Request, response: Response, next: NextFunction): void {
  if (!METHODS_WITH_BODY.has(request.method) || !hasBody(request)) {
    next();
    return;
  }
  const type = (request.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (type === "application/json") {
    next();
    return;
  }
  response.status(415).json(fail("Тело запроса должно быть в формате JSON"));
}

interface BodyParserError {
  readonly type?: unknown;
  readonly status?: unknown;
}

/** Ошибки разбора тела — в формате API, без подробностей парсера. */
export function bodyErrorHandler(error: unknown, _request: Request, response: Response, next: NextFunction): void {
  const { type, status } = (error ?? {}) as BodyParserError;
  if (type === "entity.parse.failed") {
    response.status(400).json(fail("Неверный JSON в запросе"));
    return;
  }
  if (type === "entity.too.large") {
    response.status(413).json(fail("Запрос слишком большой"));
    return;
  }
  if (typeof status === "number" && status >= 400 && status < 500) {
    response.status(status).json(fail("Неверный запрос"));
    return;
  }
  next(error);
}
