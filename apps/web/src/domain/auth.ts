import { ApiError } from "../api/http";
import type { Profile } from "../api/types";

/** Что сказать инженеру, если войти не получилось. */
export function loginErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return "Неверный логин или пароль";
  if (error instanceof ApiError && error.status === 429) return "Слишком много попыток. Подождите 15 минут и попробуйте снова";
  return error instanceof Error ? error.message : String(error);
}

/** Куда вернуть после входа: только на свою страницу консоли, не на экран входа. */
export function returnPath(from: unknown): string {
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//") || from.startsWith("/login")) return "/";
  return from;
}

export function isAdmin(profile: Pick<Profile, "role"> | undefined): boolean {
  return profile?.role === "admin";
}
