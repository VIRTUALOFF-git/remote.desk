import { pad2 } from "./time";

/** Время сеанса: «00:14:22». */
export function formatClock(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000));
  return `${pad2(Math.floor(total / 3600))}:${pad2(Math.floor((total % 3600) / 60))}:${pad2(total % 60)}`;
}

/** Сколько минут списать в заявку: вверх до шага, но не меньше одного шага. */
export function billableMinutes(elapsedMs: number, step = 5): number {
  const minutes = Math.max(0, elapsedMs) / 60_000;
  return Math.max(step, Math.ceil(minutes / step) * step);
}

/** Новый список с переключённым пунктом (исходный не меняется). */
export function toggleAt(list: readonly boolean[], index: number): boolean[] {
  return list.map((value, i) => (i === index ? !value : value));
}
