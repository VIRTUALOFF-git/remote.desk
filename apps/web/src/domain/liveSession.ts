import { pad2 } from "./time";

/** Время сеанса: «00:14:22». */
export function formatClock(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  return `${pad2(Math.floor(total / 3600))}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
}

/** Текст для учётки не из деска: её время в заявку не уходит. */
export const NOT_BILLED = "время не будет списано: учётка не из Service Desk";

/** Что будет со временем после сеанса — по источнику учётки инженера. */
export function billingText(source: "own" | "service-desk", minutes: number): string {
  return source === "service-desk" ? `спишем ${minutes} мин в заявку` : NOT_BILLED;
}

/** Больше стольких минут в заявку не списывается (как в сервисе). */
export const BILL_CAP_MIN = 240;

/** Сколько минут спишется в заявку: вверх до шага, не меньше шага и не больше 240. */
export function billableMinutes(elapsedMs: number, step = 5): number {
  const minutes = Math.max(0, elapsedMs) / 60_000;
  return Math.min(BILL_CAP_MIN, Math.max(step, Math.ceil(minutes / step) * step));
}

/** Новый список с переключённым пунктом (исходный не меняется). */
export function toggleAt(list: readonly boolean[], index: number): boolean[] {
  return list.map((value, i) => (i === index ? !value : value));
}
