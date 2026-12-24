import { z } from "zod";
import type { EnginePassConfig } from "../../config";
import type { FetchFn } from "./engine-client";

/** Сколько живёт служебный пропуск (спецификация: 2 минуты). */
export const PASS_TTL_SECONDS = 120;
const TIMEOUT_MS = 10_000;
const PASS_CODE_LENGTH = 8;
/** Имя инженера в окне согласия на ПК — не длиннее 64 символов (договор с сервером соединения). */
export const CONSENT_ENGINEER_MAX = 64;

/** Выписанный сервером соединения одноразовый пропуск. Код наружу — только инженеру, в журнал — никогда. */
export interface EnginePass {
  readonly code: string;
  readonly expiresAt: Date;
  readonly passId: string;
  /** Сервер соединения будет спрашивать разрешение у пользователя ПК. */
  readonly consentRequired: boolean;
}

export interface IssuePassOptions {
  /** Имя инженера: его видит пользователь ПК на плашке и в окне согласия. */
  readonly engineer: string;
  /** Просить согласие пользователя ПК. */
  readonly askConsent?: boolean;
}

/** Пользователь ПК нажал «Прервать»; id — номер события у сервера соединения. */
export interface EngineInterrupt {
  readonly id: string;
  readonly engineId: string;
  readonly at: Date;
}

/** Куда отправлять список ПК с запретом файлов; ответ — умеет ли программа на каждом запрещать. */
export interface EngineFilePolicy {
  setFilesDenied(engineIds: readonly string[]): Promise<ReadonlyMap<string, boolean>>;
}

export interface EngineInterruptSource {
  interrupts(): Promise<readonly EngineInterrupt[]>;
}

export const PASS_STATES = [
  "issued",
  "used",
  "expired",
  "consent_pending",
  "consent_allowed",
  "consent_denied",
  "consent_timeout",
  "consent_unsupported",
  "consent_cancelled",
] as const;
export type PassStateName = (typeof PASS_STATES)[number];

export interface EnginePassState {
  readonly state: PassStateName;
  readonly decidedAt: Date | null;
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
  issuePass(engineId: string, options: IssuePassOptions): Promise<EnginePass>;
}

/** Кто знает, чем кончился пропуск: null — сервер соединения его не знает (404). */
export interface EnginePassStateReader {
  passState(passId: string): Promise<EnginePassState | null>;
}

export const ENGINE_PASS_ISSUER = Symbol("ENGINE_PASS_ISSUER");

const passSchema = z.object({
  code: z.string().length(PASS_CODE_LENGTH),
  expires_at: z.number().int().positive(),
  pass_id: z.string().min(1),
  // Старые версии сервера соединения поле не присылают — значит, не спрашивают.
  consent_required: z.boolean().optional(),
});

const stateSchema = z.object({
  state: z.enum(PASS_STATES),
  decided_at: z.number().int().positive().nullable().optional(),
});

const policiesSchema = z.object({ programs: z.record(z.boolean()) });

const interruptsSchema = z.object({
  interrupts: z.array(z.object({ id: z.string().min(1), device_id: z.string().min(1), at_ms: z.number().int().positive() })),
});

/** Имя для окна согласия и плашки: без управляющих символов, пробелы схлопнуты, не длиннее 64. */
export function consentEngineerName(name: string): string {
  const clean = name.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim();
  const cut = [...clean].slice(0, CONSENT_ENGINEER_MAX).join("").trim();
  return cut === "" ? "Инженер" : cut;
}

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
export class EnginePassClient implements EnginePassIssuer, EnginePassStateReader, EngineFilePolicy, EngineInterruptSource {
  constructor(
    private readonly config: EnginePassConfig,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {}

  async issuePass(engineId: string, options: IssuePassOptions): Promise<EnginePass> {
    if (engineId === "") throw new EnginePassError("not-found", "Пропуск: у устройства нет ID");
    const body = {
      ttl_seconds: PASS_TTL_SECONDS,
      consent: { required: options.askConsent === true, engineer: consentEngineerName(options.engineer) },
    };
    const response = await this.request(`/api/service/devices/${encodeURIComponent(engineId)}/pass`, "POST", body);
    if (!response.ok) {
      throw new EnginePassError(failureOf(response.status), `Пропуск: сервер соединения ответил ${response.status}`);
    }
    const parsed = passSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new EnginePassError("bad-response", "Пропуск: непонятный ответ сервера соединения");
    return {
      code: parsed.data.code,
      expiresAt: new Date(parsed.data.expires_at * 1000),
      passId: parsed.data.pass_id,
      consentRequired: parsed.data.consent_required === true,
    };
  }

  /** `GET /api/service/passes/{pass_id}`: чем кончился пропуск (в том числе запрос согласия). */
  async passState(passId: string): Promise<EnginePassState | null> {
    const response = await this.request(`/api/service/passes/${encodeURIComponent(passId)}`, "GET");
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new EnginePassError(failureOf(response.status), `Состояние пропуска: сервер соединения ответил ${response.status}`);
    }
    const parsed = stateSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new EnginePassError("bad-response", "Состояние пропуска: непонятный ответ сервера соединения");
    const decided = parsed.data.decided_at ?? null;
    return { state: parsed.data.state, decidedAt: decided === null ? null : new Date(decided * 1000) };
  }

  /** Полный список ПК с запретом файлов — заменяет прежний. */
  async setFilesDenied(engineIds: readonly string[]): Promise<ReadonlyMap<string, boolean>> {
    const response = await this.request("/api/service/policies", "POST", { files_denied: engineIds });
    if (!response.ok) {
      throw new EnginePassError(failureOf(response.status), `Запрет файлов: сервер соединения ответил ${response.status}`);
    }
    const parsed = policiesSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new EnginePassError("bad-response", "Запрет файлов: непонятный ответ сервера соединения");
    return new Map(Object.entries(parsed.data.programs));
  }

  /** Где пользователи ПК прервали сеансы за последние сутки. */
  async interrupts(): Promise<readonly EngineInterrupt[]> {
    const response = await this.request("/api/service/interrupts", "GET");
    if (!response.ok) {
      throw new EnginePassError(failureOf(response.status), `Прерывания: сервер соединения ответил ${response.status}`);
    }
    const parsed = interruptsSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new EnginePassError("bad-response", "Прерывания: непонятный ответ сервера соединения");
    return parsed.data.interrupts.map((item) => ({ id: item.id, engineId: item.device_id, at: new Date(item.at_ms) }));
  }

  private async request(path: string, method: "GET" | "POST", body?: unknown): Promise<Response> {
    try {
      return await this.fetchFn(`${this.config.url}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          Accept: "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        // Перенаправление не следуем: ключ в заголовке не должен уйти на чужой адрес.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Текст исходной ошибки не пробрасываем: в нём может оказаться что угодно из запроса.
      throw new EnginePassError("unavailable", "Сервер соединения недоступен или не ответил вовремя");
    }
  }
}
