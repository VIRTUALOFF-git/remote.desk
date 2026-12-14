import { pad2 } from "../domain/time";

/** Подсказка на кнопках, которые заработают вместе с сервером пропусков. */
export const NEEDS_SERVICE = "Заработает после подключения сервера пропусков";

/** Подсказка на кнопках, которые заработают вместе с интеграцией Service Desk. */
export const NEEDS_DESK = "Заработает после подключения Service Desk";

/** Сколько идёт сеанс: «00:14». */
export function elapsed(startedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000));
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** Адрес окна сеанса для компьютера. */
export const sessionPath = (deviceId: string, mode?: "view"): string =>
  `/session/${encodeURIComponent(deviceId)}${mode ? `?mode=${mode}` : ""}`;

/** Подсказка на кнопках окна сеанса, которые заработают вместе с движком соединения. */
export const NEEDS_ENGINE = "Заработает, когда окно сеанса подключим к движку соединения";
