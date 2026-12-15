import { z } from "zod";
import type { EnginePassConfig } from "../../config";
import type { FetchFn } from "./engine-client";

/** Сколько живёт служебный пропуск (спецификация: 2 минуты). */
export const PASS_TTL_SECONDS = 120;
const TIMEOUT_MS = 10_000;
const PASS_CODE_LENGTH = 8;

/** Выписанный сервером соединения одноразовый пропуск. Код наружу — только инженеру, в журнал — никогда. */
export interface EnginePass {
  readonly code: string;
  readonly expiresAt: Date;
  readonly passId: string;
}

export type EnginePassFailure = "unauthorized" | "not-found" | "conflict" | "rate-limited" | "unavailable" | "bad-response";

/** Сбой выдачи пропуска. В тексте — только адресат и код ответа, без ключа и тела ответа. */
export class EnginePassError extends Error {
  constructor(
    readonly reason: EnginePassFailure,
    message: string,
  ) {
    super(message);
    this.name = "EnginePassError";
  }
}

/** Кто умеет выписать пропуск: в работе — сервер соединения, в тестах — подделка. */
export interface EnginePassIssuer {
  issuePass(engineId: string): Promise<EnginePass>;
}

export const ENGINE_PASS_ISSUER = Symbol("ENGINE_PASS_ISSUER");

const passSchema = z.object({
  code: z.string().length(PASS_CODE_LENGTH),
  expires_at: z.number().int().positive(),
  pass_id: z.string().min(1),
});

function failureOf(status: number): EnginePassFailure {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not-found";
  if (status === 409) return "conflict";
  if (status === 429) return "rate-limited";
  return "unavailable";
}

/**
 * Клиент служебного пути сервера соединения `POST /api/service/devices/{id}/pass`.
 * Ключ — в заголовке Authorization, без cookie и CSRF. Тот же адрес и TLS, что у синхронизации.
 */
export class EnginePassClient implements EnginePassIssuer {
  constructor(
    private readonly config: EnginePassConfig,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {}

  async issuePass(engineId: string): Promise<EnginePass> {
    if (engineId === "") throw new EnginePassError("not-found", "Пропуск: у устройства нет ID");
    const response = await this.request(engineId);
    if (!response.ok) {
      throw new EnginePassError(failureOf(response.status), `Пропуск: сервер соединения ответил ${response.status}`);
    }
    const parsed = passSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new EnginePassError("bad-response", "Пропуск: непонятный ответ сервера соединения");
    return { code: parsed.data.code, expiresAt: new Date(parsed.data.expires_at * 1000), passId: parsed.data.pass_id };
  }

  private async request(engineId: string): Promise<Response> {
    try {
      return await this.fetchFn(`${this.config.url}/api/service/devices/${encodeURIComponent(engineId)}/pass`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ ttl_seconds: PASS_TTL_SECONDS }),
        // Перенаправление не следуем: ключ в заголовке не должен уйти на чужой адрес.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Текст исходной ошибки не пробрасываем: в нём может оказаться что угодно из запроса.
      throw new EnginePassError("unavailable", "Пропуск: сервер соединения недоступен или не ответил вовремя");
    }
  }
}
