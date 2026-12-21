import { TICKET_NUMBER } from "./ticketNumber";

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
export const DEFAULT_VIEWER_PATH = "/control/";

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

/** Просмотрщик во встроенном режиме — внутри окна сеанса, без своей панели (engine/web/embed.js). */
export function embeddedViewerUrl(id: string, { viewOnly = false }: { viewOnly?: boolean } = {}): string {
  const params = new URLSearchParams({ id, embed: "1" });
  if (viewOnly) params.set("view", "1");
  return `${DEFAULT_VIEWER_PATH}?${params.toString()}`;
}

/** ID устройства из адреса окна сеанса: только цифры, пробелы и дефисы убираем. null — это не ID. */
export function deviceIdFrom(input: string): string | null {
  const digits = input.replace(/[\s-]+/g, "");
  return DEVICE_ID.test(digits) ? digits : null;
}

/** Окно сеанса консоли для компьютера; mode=view — только просмотр. */
export function sessionWindowUrl(id: string, mode?: "view"): string {
  return `/session/${encodeURIComponent(id)}${mode ? `?mode=${mode}` : ""}`;
}

/** Окно сеанса, привязанного к заявке Service Desk: номер уйдёт в сервис при открытии сеанса. */
export function ticketSessionUrl(id: string, ticket: number): string {
  return `${sessionWindowUrl(id)}?${new URLSearchParams({ ticket: String(ticket) }).toString()}`;
}

/** Номер заявки из адреса: целое 1…999 999 999, иначе null. */
export function ticketFromSearch(value: string | null): number | null {
  return value !== null && new RegExp(`^${TICKET_NUMBER}$`).test(value) ? Number(value) : null;
}

/** Пароль устройства в ядре — ровно 6 символов без пробелов. */
const DEVICE_PASSWORD = /^\S{6}$/;

export function isDevicePassword(input: string): boolean {
  return DEVICE_PASSWORD.test(input.trim());
}

/**
 * Ключ, по которому просмотрщик (engine/web/prefill.js) забирает пароль.
 * Запись живёт минуту: окно сеанса должно успеть открыться и загрузить просмотрщик.
 * sessionStorage копируется в вкладку, открытую через window.open, и живёт только в ней;
 * просмотрщик стирает запись сразу после чтения.
 */
export const HANDOFF_KEY = "vo.connect.handoff";

interface HandoffStorage {
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface OpenedTab {
  opener: unknown;
}

export interface LaunchDeps {
  readonly storage: HandoffStorage;
  readonly open: (url: string) => OpenedTab | null;
  readonly assign: (url: string) => void;
  readonly now: number;
}

/** Столько живёт запись для просмотрщика (как в engine/web/prefill.js). */
const HANDOFF_TTL_MS = 60_000;

/** Ждёт ли просмотрщика этой вкладки свежий пароль или пропуск для этого ID (запись не трогаем). */
export function hasHandoffFor(storage: { getItem(key: string): string | null }, id: string, now: number): boolean {
  try {
    const data: unknown = JSON.parse(storage.getItem(HANDOFF_KEY) ?? "null");
    if (!data || typeof data !== "object") return false;
    const { id: savedId, pwd, at } = data as { id?: unknown; pwd?: unknown; at?: unknown };
    const fresh = typeof at === "number" && now - at >= 0 && now - at <= HANDOFF_TTL_MS;
    return fresh && savedId === id.replace(/[\s-]+/g, "") && typeof pwd === "string" && pwd.length > 0;
  } catch {
    return false;
  }
}

/** Кладёт пароль (или служебный пропуск) для просмотрщика этой вкладки. */
export function writeHandoff(storage: HandoffStorage, { id, password }: { id: string; password: string }, now: number): void {
  storage.setItem(HANDOFF_KEY, JSON.stringify({ id, pwd: password.trim(), at: now }));
}

/**
 * Открывает окно сеанса и передаёт пароль мимо адресной строки.
 * Встроенный в окно просмотрщик живёт на том же адресе и забирает пароль из того же хранилища вкладки.
 */
export function launchViewer({ id, password }: { id: string; password: string }, deps: LaunchDeps): void {
  const url = sessionWindowUrl(id);
  writeHandoff(deps.storage, { id, password }, deps.now);
  const tab = deps.open(url);
  if (!tab) {
    // Новые вкладки заблокированы — открываем здесь же, запись нужна этой вкладке.
    deps.assign(url);
    return;
  }
  tab.opener = null;
  // Новая вкладка уже получила свою копию, в консоли пароль не храним.
  deps.storage.removeItem(HANDOFF_KEY);
}
