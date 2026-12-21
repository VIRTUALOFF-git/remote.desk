/**
 * Маленький клиент remote-service: JSON, cookie входа, разбор ответа { success, data, error }.
 * Любая ошибка превращается в ApiError с понятным русским текстом и кодом ответа.
 */

/** Ошибка запроса к сервису. status 0 — сервис не ответил вообще. */
export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const TEXTS: Record<number, string> = {
  0: "Сервис недоступен — проверьте связь и попробуйте ещё раз",
  400: "Неверные данные",
  401: "Нужно войти заново",
  403: "Недостаточно прав для этого действия",
  404: "Не найдено",
  409: "Конфликт: данные уже изменились или такая запись есть",
  429: "Слишком много попыток. Подождите несколько минут и попробуйте снова",
};

/** Текст ошибки по коду ответа, когда сервис своего текста не прислал. */
export function errorText(status: number): string {
  return TEXTS[status] ?? (status >= 500 ? "Сервис временно недоступен, попробуйте позже" : "Не удалось выполнить запрос");
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export interface Http {
  get<T>(path: string, query?: Query): Promise<T>;
  post<T>(path: string, body?: unknown): Promise<T>;
  patch<T>(path: string, body: unknown): Promise<T>;
  put<T>(path: string, body: unknown): Promise<T>;
  delete<T>(path: string): Promise<T>;
}

export interface HttpOptions {
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
  /** Сервис ответил 401 — консоль показывает экран входа. */
  readonly onUnauthorized?: () => void;
}

interface Envelope {
  readonly success?: boolean;
  readonly data?: unknown;
  readonly error?: unknown;
  /** Машинная причина отказа рядом с текстом ошибки (например, у прямого подключения). */
  readonly code?: unknown;
}

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function readEnvelope(response: Response): Promise<Envelope | null> {
  const text = await response.text();
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" ? (parsed as Envelope) : null;
  } catch {
    return null;
  }
}

/** Сервис присылает ошибку строкой (с причиной в поле code конверта) или объектом { code, message }. */
function toError(status: number, error: unknown, envelopeCode?: unknown): ApiError {
  const fallback = errorText(status === 200 ? 500 : status);
  const reason = typeof envelopeCode === "string" && envelopeCode ? envelopeCode : undefined;
  if (typeof error === "string" && error.trim()) return new ApiError(status, error, reason);
  if (error && typeof error === "object") {
    const { message, code } = error as { message?: unknown; code?: unknown };
    return new ApiError(status, typeof message === "string" && message.trim() ? message : fallback, typeof code === "string" ? code : undefined);
  }
  return new ApiError(status, fallback, reason);
}

export function createHttp({ baseUrl = "/api", fetch: send = globalThis.fetch.bind(globalThis), onUnauthorized }: HttpOptions = {}): Http {
  const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    let response: Response;
    try {
      response = await send(`${baseUrl}${path}`, {
        method,
        credentials: "include",
        headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, errorText(0));
    }
    const envelope = await readEnvelope(response);
    if (response.status === 401) onUnauthorized?.();
    if (!response.ok || envelope?.success === false) throw toError(response.status, envelope?.error, envelope?.code);
    if (envelope === null && response.status === 204) return null as T;
    // Ответ не от сервиса (например, страница вместо API) — не выдаём его за данные.
    if (envelope?.success !== true) throw new ApiError(502, errorText(502));
    return (envelope.data ?? null) as T;
  };

  return {
    get: (path, query) => request("GET", withQuery(path, query)),
    post: (path, body) => request("POST", path, body),
    patch: (path, body) => request("PATCH", path, body),
    put: (path, body) => request("PUT", path, body),
    delete: (path) => request("DELETE", path),
  };
}
