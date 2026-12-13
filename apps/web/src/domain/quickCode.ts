/**
 * Код быстрого подключения: 6 цифр, 15 минут, одноразовый, привязан к инженеру.
 * Настоящий код будет выдавать и проверять remote-service; здесь — те же правила для экрана.
 */
import { secureRandom } from "./random";

export const CODE_TTL_MS = 15 * 60 * 1000;
const CODE_SPACE = 1_000_000;

export interface QuickCode {
  readonly value: string;
  readonly engineer: string;
  readonly ticket?: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

interface CreateOptions {
  engineer: string;
  ticket?: string;
  now?: number;
  /** Источник случайности в [0, 1); в тестах подменяется. */
  random?: () => number;
}

export function createQuickCode({ engineer, ticket, now = Date.now(), random = secureRandom }: CreateOptions): QuickCode {
  const value = String(Math.floor(random() * CODE_SPACE)).padStart(6, "0");
  return { value, engineer, ticket, createdAt: now, expiresAt: now + CODE_TTL_MS };
}

export function isExpired(code: QuickCode, now: number = Date.now()): boolean {
  return now >= code.expiresAt;
}

export function formatCode(value: string): string {
  return `${value.slice(0, 3)} ${value.slice(3)}`;
}

export function remainingLabel(code: QuickCode, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.ceil((code.expiresAt - now) / 1000));
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}
