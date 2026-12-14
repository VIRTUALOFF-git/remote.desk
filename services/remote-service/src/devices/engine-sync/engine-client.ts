import { z } from "zod";
import type { EngineAdminConfig } from "../../config";

/** Компьютер в списке сервера соединения — только то, что нам нужно. */
export interface EngineDevice {
  readonly engineId: string;
  readonly online: boolean;
  readonly version: string | null;
  readonly platform: string | null;
  /** Когда сервер последний раз менял состояние (для «не в сети» — когда ушёл). */
  readonly updatedAt: Date | null;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export class EngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EngineError";
  }
}

const SESSION_COOKIE = "cd_admin_session";
/** Больше сервер соединения за раз не отдаёт. */
const PAGE_LIMIT = 200;
/** Защита от бесконечного листания: 1000 страниц = 200 000 ПК. */
const MAX_PAGES = 1000;
const TIMEOUT_MS = 15_000;
const MOBILE_PLATFORMS = new Set(["ios", "android"]);
/** Не компьютеры: браузерные просмотрщики (web-), консольные клиенты (cli-), служебные (C-). */
const NOT_PC_PREFIXES = ["web-", "cli-", "C-"];

const overviewSchema = z.object({
  devices: z.array(
    z.object({
      id: z.string().min(1),
      online: z.boolean(),
      kind: z.string().optional(),
      client_version: z.string().nullish(),
      client_platform: z.string().nullish(),
      updated_at: z.number().nullish(),
    }),
  ),
  devices_page: z.object({ total: z.number() }),
});
type RawDevice = z.infer<typeof overviewSchema>["devices"][number];

/** Компьютер, а не телефон и не браузерный просмотрщик — так же, как делит сам сервер соединения. */
export function isPc(device: RawDevice): boolean {
  if (device.kind !== undefined && device.kind !== "device") return false;
  if (NOT_PC_PREFIXES.some((prefix) => device.id.startsWith(prefix))) return false;
  return !MOBILE_PLATFORMS.has((device.client_platform ?? "").toLowerCase());
}

function toEngineDevice(device: RawDevice): EngineDevice {
  const seconds = device.updated_at ?? 0;
  return {
    engineId: device.id,
    online: device.online,
    version: device.client_version || null,
    platform: device.client_platform || null,
    updatedAt: seconds > 0 ? new Date(seconds * 1000) : null,
  };
}

function sessionFrom(response: Response): string | null {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const cookies = headers.getSetCookie?.() ?? [headers.get("set-cookie") ?? ""];
  for (const cookie of cookies) {
    const first = cookie.split(";")[0].trim();
    if (first.startsWith(`${SESSION_COOKIE}=`) && first.length > SESSION_COOKIE.length + 1) return first;
  }
  return null;
}

/**
 * Клиент служебного API сервера соединения (только чтение списка ПК).
 * Вход — логином и паролем администратора сервера соединения, дальше — cookie.
 * Для GET-запросов CSRF-токен сервер не требует.
 */
export class EngineClient {
  private session: string | null = null;

  constructor(
    private readonly config: EngineAdminConfig,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
  ) {}

  async listDevices(): Promise<EngineDevice[]> {
    const result: EngineDevice[] = [];
    for (let pageNo = 0, offset = 0; pageNo < MAX_PAGES; pageNo += 1) {
      const page = await this.readPage(offset);
      result.push(...page.devices.filter(isPc).map(toEngineDevice));
      offset += page.devices.length;
      if (page.devices.length < PAGE_LIMIT || offset >= page.devices_page.total) break;
    }
    return result;
  }

  /** Страница списка; вход истёк (401) — входим заново один раз и повторяем. */
  private async readPage(offset: number): Promise<z.infer<typeof overviewSchema>> {
    let response = await this.getOverview(offset);
    if (response.status === 401) {
      this.session = null;
      response = await this.getOverview(offset);
    }
    if (!response.ok) throw new EngineError(`Список ПК: сервер соединения ответил ${response.status}`);
    const parsed = overviewSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new EngineError("Список ПК: непонятный ответ сервера соединения");
    return parsed.data;
  }

  private async getOverview(offset: number): Promise<Response> {
    const session = this.session ?? (await this.login());
    const query = new URLSearchParams({
      device_kind: "pc",
      device_filter: "all",
      device_sort: "device_id",
      device_order: "asc",
      device_limit: String(PAGE_LIMIT),
      device_offset: String(offset),
    });
    return this.fetchFn(`${this.config.url}/api/admin/overview?${query.toString()}`, {
      method: "GET",
      headers: { Cookie: session, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private async login(): Promise<string> {
    const response = await this.fetchFn(`${this.config.url}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ username: this.config.username, password: this.config.password }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401) throw new EngineError("Вход в сервер соединения: неверная учётка администратора");
    if (response.status === 429) throw new EngineError("Вход в сервер соединения: слишком много попыток, сервер ждёт");
    if (!response.ok) throw new EngineError(`Вход в сервер соединения: ответ ${response.status}`);
    const session = sessionFrom(response);
    if (session === null) throw new EngineError("Вход в сервер соединения: нет cookie входа в ответе");
    this.session = session;
    return session;
  }
}
