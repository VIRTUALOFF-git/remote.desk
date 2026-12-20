import { createPublicKey, type KeyObject } from "node:crypto";
import { z } from "zod";

/** Пустая строка из compose (`${VAR:-}`) — то же, что не заданная переменная. */
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === "" ? undefined : value), schema.optional());

/** Открытый ключ Ed25519 из base64 от DER (SPKI); null — строка не такой ключ. */
function parseEd25519(base64: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(base64, "base64"), format: "der", type: "spki" });
    return key.asymmetricKeyType === "ed25519" ? key : null;
  } catch {
    return null;
  }
}

const configSchema = z.object({
  /** Строка сервиса: роль без права править журнал. */
  DATABASE_URL: z.string().url(),
  /** Необязательно: роль-владелец таблиц, под ней идут миграции при старте. */
  MIGRATION_DATABASE_URL: optional(z.string().url()),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  /** Служебный API сервера соединения (список ПК). Не задан — синхронизация выключена. */
  ENGINE_ADMIN_URL: optional(z.string().url()),
  ENGINE_ADMIN_USERNAME: optional(z.string()),
  ENGINE_ADMIN_PASSWORD: optional(z.string()),
  /**
   * Служебный ключ сервера соединения для выдачи пропусков прямого подключения
   * (тот же адрес, что ENGINE_ADMIN_URL). Не задан — прямое подключение выключено.
   */
  ENGINE_SERVICE_TOKEN: optional(z.string().min(32, "ENGINE_SERVICE_TOKEN: нужно не меньше 32 символов")),
  /**
   * Секрет HMAC для кодов быстрого подключения. Код — всего 6 цифр (миллион вариантов),
   * поэтому простой sha256 из утёкшей таблицы перебирается за доли секунды;
   * без секрета, который лежит только в .env, хеш перебрать нельзя.
   */
  QUICK_CODE_SECRET: z.string().min(32, "QUICK_CODE_SECRET: нужно не меньше 32 символов"),
  /**
   * SHA-256 ключа интеграции с Service Desk (64 hex). Сам ключ лежит только у переходника деска.
   * Не задан — раздел /api/integration/desk выключен.
   */
  DESK_INTEGRATION_KEY_HASH: optional(
    z.string().regex(/^[0-9a-fA-F]{64}$/, "DESK_INTEGRATION_KEY_HASH: нужен SHA-256 ключа, 64 hex-знака"),
  ),
  /**
   * Открытый ключ Ed25519 деска (base64 от DER SPKI одной строкой): им проверяются пропуска
   * входа через Service Desk. Не задан — вход через деск отвечает 503.
   */
  DESK_LOGIN_PUBLIC_KEY: optional(
    z
      .string()
      .trim()
      .refine((value) => parseEd25519(value) !== null, "DESK_LOGIN_PUBLIC_KEY: нужен открытый ключ Ed25519, base64 от DER (SPKI)"),
  ),
  /** Адрес деска (https://…) для кнопки «Войти через Service Desk». Не задан — кнопки нет. */
  DESK_URL: optional(
    z
      .string()
      .url("DESK_URL: неверный адрес")
      .refine((value) => value.startsWith("https://"), "DESK_URL: нужен адрес https://")
      .transform((value) => value.replace(/\/+$/, "")),
  ),
});

export type AppConfig = z.infer<typeof configSchema>;

export const APP_CONFIG = Symbol("APP_CONFIG");

/** Неверные настройки — сервис не стартует (fail-fast). */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = configSchema.parse(env);
  // Незаданные поля не оставляем ключами со значением undefined.
  return Object.fromEntries(Object.entries(parsed).filter(([, value]) => value !== undefined)) as AppConfig;
}

/** Под какой строкой идут миграции: владелец таблиц, если задан, иначе — строка сервиса. */
export function migrationUrl(config: AppConfig): string {
  return config.MIGRATION_DATABASE_URL ?? config.DATABASE_URL;
}

export interface EngineAdminConfig {
  readonly url: string;
  readonly username: string;
  readonly password: string;
}

/** Куда и под какой учёткой ходить за списком ПК; null — чего-то не хватает, синхронизация выключена. */
export function engineAdmin(config: AppConfig): EngineAdminConfig | null {
  const { ENGINE_ADMIN_URL: url, ENGINE_ADMIN_USERNAME: username, ENGINE_ADMIN_PASSWORD: password } = config;
  if (url === undefined || username === undefined || password === undefined) return null;
  return { url: url.replace(/\/+$/, ""), username, password };
}

export interface EnginePassConfig {
  readonly url: string;
  readonly token: string;
}

/** Куда и с каким ключом просить пропуск прямого подключения; null — выключено. */
export function enginePass(config: AppConfig): EnginePassConfig | null {
  const { ENGINE_ADMIN_URL: url, ENGINE_SERVICE_TOKEN: token } = config;
  if (url === undefined || token === undefined) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

/** Хеш ключа интеграции с деском (нижний регистр); null — связка не настроена. */
export function deskKeyHash(config: AppConfig): string | null {
  return config.DESK_INTEGRATION_KEY_HASH?.toLowerCase() ?? null;
}

/** Ключ проверки пропусков входа через деск; null — вход через деск не настроен. */
export function deskLoginKey(config: AppConfig): KeyObject | null {
  return config.DESK_LOGIN_PUBLIC_KEY === undefined ? null : parseEd25519(config.DESK_LOGIN_PUBLIC_KEY);
}

/** Куда вести кнопку «Войти через Service Desk»; null — кнопки нет. */
export function deskLoginUrl(config: AppConfig): string | null {
  return config.DESK_URL === undefined ? null : `${config.DESK_URL}/remote-login`;
}
