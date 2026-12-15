import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";

function messageOf(exception: HttpException): string {
  const body = exception.getResponse();
  if (typeof body === "string") return body;
  const message = (body as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join("; ");
  return typeof message === "string" ? message : exception.message;
}

/** Машинная причина отказа (`code` в теле исключения) — чтобы клиент различал отказы без разбора текста. */
function codeOf(exception: HttpException): string | null {
  const body = exception.getResponse();
  if (typeof body !== "object" || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" && code !== "" ? code : null;
}

/**
 * Любая ошибка уходит как { success: false, data: null, error } (+ `code`, если у отказа есть причина).
 * Подробности — только в лог.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("Api");

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const code = codeOf(exception);
      const body = { success: false, data: null, error: messageOf(exception) };
      response.status(exception.getStatus()).json(code === null ? body : { ...body, code });
      return;
    }
    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    response.status(500).json({ success: false, data: null, error: "Внутренняя ошибка сервиса" });
  }
}
