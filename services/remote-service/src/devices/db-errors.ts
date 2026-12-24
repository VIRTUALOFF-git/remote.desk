import { ConflictException } from "@nestjs/common";

const UNIQUE_VIOLATION = "23505";
const DEADLOCK_DETECTED = "40P01";

/** Код ошибки PostgreSQL (у pg и PGlite — поле code, иногда в cause). */
function hasPgCode(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 3 && typeof current === "object" && current !== null; depth += 1) {
    if ((current as { code?: unknown }).code === code) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Нарушение уникальности в PostgreSQL. */
export function isUniqueViolation(error: unknown): boolean {
  return hasPgCode(error, UNIQUE_VIOLATION);
}

/** Взаимная блокировка: PostgreSQL оборвал одну из транзакций, её можно повторить. */
export function isDeadlock(error: unknown): boolean {
  return hasPgCode(error, DEADLOCK_DETECTED);
}

const BUSY = "Компьютер или клиента прямо сейчас меняет кто-то ещё — повторите";

/** Взаимная блокировка — 409 «повторите», а не 500; прочие ошибки — как есть. */
export async function conflictOnDeadlock<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (isDeadlock(error)) throw new ConflictException(BUSY);
    throw error;
  }
}
