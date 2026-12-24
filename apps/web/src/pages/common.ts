import { sessionWindowUrl } from "../domain/connect";
import { pad2 } from "../domain/time";

/** Подсказка на кнопках, которые заработают вместе с сервером пропусков. */
export const NEEDS_SERVICE = "Заработает после подключения сервера пропусков";

/** Настройки безопасности видят все, меняет администратор. */
export const ADMIN_ONLY = "Менять может только администратор";

/** Почему инженеру недоступны перенос и удаление (сервис проверяет то же самое). */
export const DEVICE_LOCKED = "Компьютер защищён правилами доступа (сервер или запрос согласия): перенести или удалить его может только администратор";
export const ORG_LOCKED = "У клиента свои правила доступа или защищённые компьютеры: удалить его может только администратор";

/** Подсказка на кнопках, которые заработают вместе с интеграцией Service Desk. */
export const NEEDS_DESK = "Заработает после подключения Service Desk";

/** Сколько идёт сеанс: «00:14». */
export function elapsed(startedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000));
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/** Адрес окна сеанса для компьютера. */
export const sessionPath = sessionWindowUrl;

/** Подсказка на кнопках окна сеанса, которые заработают вместе с движком соединения. */
export const NEEDS_ENGINE = "Движок соединения пока этого не умеет — появится позже";
