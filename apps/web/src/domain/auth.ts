import { ApiError } from "../api/http";
import type { Profile } from "../api/types";

const TOO_MANY_TEXT = "Слишком много попыток. Подождите 15 минут и попробуйте снова";

/** Что сказать инженеру, если войти не получилось. */
export function loginErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return "Неверный логин или пароль";
  if (error instanceof ApiError && error.status === 429) return TOO_MANY_TEXT;
  return error instanceof Error ? error.message : String(error);
}

export const BAD_DESK_TICKET_TEXT = "Пропуск недействителен, войдите заново из Service Desk";
export const DESK_LOGIN_OFF_TEXT = "Вход через Service Desk не настроен";

/** Пропуск из Service Desk: деск кладёт его во фрагмент адреса (#ticket=…), чтобы он не попал в журналы. */
export function readDeskTicket(hash: string): string | null {
  const pair = hash
    .replace(/^#/, "")
    .split("&")
    .find((part) => part.startsWith("ticket="));
  if (!pair) return null;
  // Не URLSearchParams: тот превращает «+» в пробел и портит пропуск.
  let ticket: string;
  try {
    ticket = decodeURIComponent(pair.slice("ticket=".length)).trim();
  } catch {
    return null;
  }
  return ticket || null;
}

/** Что сказать, если войти через Service Desk не получилось. Причину отказа сервис не раскрывает. */
export function deskLoginErrorText(error: unknown): string {
  if (!(error instanceof ApiError)) return BAD_DESK_TICKET_TEXT;
  if (error.status === 503) return DESK_LOGIN_OFF_TEXT;
  if (error.status === 429) return TOO_MANY_TEXT;
  if (error.status === 0 || error.status >= 500) return error.message;
  return BAD_DESK_TICKET_TEXT;
}

/** Адрес кнопки «Войти через Service Desk»: только http(s), иначе кнопки нет. */
export function deskLoginLink(url: unknown): string | null {
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : null;
}

/** Куда вернуть после входа: только на свою страницу консоли, не на экран входа. */
export function returnPath(from: unknown): string {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//") || from.startsWith("/login")) return "/";
  return from;
}

export function isAdmin(profile: Pick<Profile, "role"> | undefined): boolean {
  return profile?.role === "admin";
}
