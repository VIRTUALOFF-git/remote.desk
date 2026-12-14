import { createHmac, randomInt } from "node:crypto";

const CODE_SPACE = 1_000_000;
const CODE_LENGTH = 6;
const UNIQUE_VIOLATION = "23505";

/** 6 цифр из криптостойкого генератора (с ведущими нулями). */
export function generateCode(): string {
  return randomInt(0, CODE_SPACE).toString().padStart(CODE_LENGTH, "0");
}

/**
 * HMAC-SHA256 кода с секретом сервиса. Кодов всего миллион, поэтому sha256 без секрета
 * перебирается за доли секунды; HMAC без секрета из .env перебрать нельзя.
 * Результат детерминирован — по нему код ищется в базе.
 */
export function hashCode(secret: string, code: string): string {
  return createHmac("sha256", secret).update(code).digest("hex");
}

/** Ошибка PostgreSQL «нарушена уникальность» (драйвер может завернуть её в cause). */
export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, cause } = error as { code?: unknown; cause?: unknown };
  return code === UNIQUE_VIOLATION || (cause !== undefined && isUniqueViolation(cause));
}
