import { z } from "zod";

const configSchema = z.object({
  /** Строка сервиса: роль без права править журнал. */
  DATABASE_URL: z.string().url(),
  /** Необязательно: роль-владелец таблиц, под ней идут миграции при старте. */
  MIGRATION_DATABASE_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
  /**
   * Секрет HMAC для кодов быстрого подключения. Код — всего 6 цифр (миллион вариантов),
   * поэтому простой sha256 из утёкшей таблицы перебирается за доли секунды;
   * без секрета, который лежит только в .env, хеш перебрать нельзя.
   */
  QUICK_CODE_SECRET: z.string().min(32, "QUICK_CODE_SECRET: нужно не меньше 32 символов"),
});

export type AppConfig = z.infer<typeof configSchema>;

export const APP_CONFIG = Symbol("APP_CONFIG");

/** Неверные настройки — сервис не стартует (fail-fast). */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = configSchema.parse(env);
  // Незаданное поле не оставляем ключом со значением undefined.
  if (parsed.MIGRATION_DATABASE_URL === undefined) {
    const { MIGRATION_DATABASE_URL: _unused, ...rest } = parsed;
    return rest;
  }
  return parsed;
}

/** Под какой строкой идут миграции: владелец таблиц, если задан, иначе — строка сервиса. */
export function migrationUrl(config: AppConfig): string {
  return config.MIGRATION_DATABASE_URL ?? config.DATABASE_URL;
}
