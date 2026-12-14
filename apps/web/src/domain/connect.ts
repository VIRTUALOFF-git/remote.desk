/**
 * Что инженер ввёл в поле «Подключиться» на главной.
 * Сейчас подключаемся только по ID устройства; имя ПК и код клиента
 * заработают вместе с сервисом (поиск по базе и выдача пропусков).
 */
export type ConnectTarget =
  | { readonly kind: "device"; readonly id: string }
  | { readonly kind: "code" }
  | { readonly kind: "name" }
  | { readonly kind: "empty" };

/** Код клиента — ровно 6 цифр (см. quickCode). ID устройства длиннее. */
const CLIENT_CODE = /^\d{6}$/;
const DEVICE_ID = /^\d{7,12}$/;

/** Адрес просмотрщика на нашем сервере. */
export const DEFAULT_VIEWER_PATH = "/control";

export function parseConnectTarget(input: string): ConnectTarget {
  const trimmed = input.trim();
  if (!trimmed) return { kind: "empty" };
  const digits = trimmed.replace(/[\s-]+/g, "");
  if (CLIENT_CODE.test(digits)) return { kind: "code" };
  if (DEVICE_ID.test(digits)) return { kind: "device", id: digits };
  return { kind: "name" };
}

/** Адрес просмотрщика с подставленным ID. Пароль в адрес не кладём никогда. */
export function viewerUrl(id: string, base: string = DEFAULT_VIEWER_PATH): string {
  return `${base}?${new URLSearchParams({ id }).toString()}`;
}
