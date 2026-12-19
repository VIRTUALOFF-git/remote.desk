const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** «5 мин назад», «2 ч назад», «3 дн назад». Время из будущего считается «только что». */
export function agoLabel(at: number, now: number = Date.now()): string {
  const ago = Math.max(0, now - at);
  if (ago < MINUTE) return "только что";
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} мин назад`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)} ч назад`;
  return `${Math.floor(ago / DAY)} дн назад`;
}

export function greeting(hour: number): string {
  if (hour < 5) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
}

/** Тот же календарный месяц (по местному времени). */
export function sameMonth(at: number, now: number): boolean {
  const a = new Date(at);
  const b = new Date(now);
  return a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
}

export const pad2 = (value: number): string => String(value).padStart(2, "0");
