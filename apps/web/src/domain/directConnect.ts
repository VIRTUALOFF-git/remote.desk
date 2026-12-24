/**
 * Прямое подключение к ПК, привязанному к организации: без ID и пароля
 * (docs/specs/2026-12-15-direct-connect.md). Сервис выдаёт служебный пропуск,
 * консоль передаёт его просмотрщику через sessionStorage — пропуск нигде не показывается.
 */
import { errorText } from "../api/http";

/** Служебный пропуск: «invite:» и 8 символов из алфавита кода (без 0, 1, I, O). */
const DIRECT_PASS = /^invite:[2-9A-HJ-NP-Z]{8}$/;

export function isDirectPass(value: string): boolean {
  return DIRECT_PASS.test(value);
}

/** Напрямую можно только к ПК с установленной программой, привязанному к организации. */
export function isLinkedDevice(device: { readonly organizationId: string | null; readonly source: string }): boolean {
  return device.organizationId !== null && device.source === "agent";
}

export interface DirectFailure {
  readonly message: string;
  /** Предложить инженеру обычный путь — ID и пароль. */
  readonly askPassword: boolean;
}

const ASK_PASSWORD = "Введите пароль — он показан в программе на компьютере клиента.";

const DEFAULT_TEXT: Record<number, string> = {
  403: `Без пароля к этому компьютеру не подключиться: он не привязан к клиенту или у вас нет права на такое подключение. ${ASK_PASSWORD}`,
  409: "Компьютер сейчас не в сети или занят — подключиться не получилось. Попробуйте позже.",
  429: "Слишком много подключений подряд. Подождите минуту и попробуйте снова.",
  503: "Сервер соединения не отвечает. Попробуйте через минуту.",
};

/** 409 с причиной не «не в сети»: сервер соединения не знает ПК или не выдал пропуск. */
const NO_PASS_TEXT = "Сервер соединения не пускает к этому компьютеру без пароля";

/** Причина отказа сервиса «ПК не в сети» — тут пароль не поможет. */
const OFFLINE = "offline";

/** Сервис пускает к серверу этого клиента только с номером заявки: нужен номер, а не пароль. */
const TICKET_REQUIRED = "ticket-required";

export function isTicketRequired(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === TICKET_REQUIRED;
}

/**
 * Когда предложить пароль: 403 (нет права или не привязан), 503 (сервер соединения не готов)
 * и 409 с причиной, кроме «не в сети» и «нужен номер заявки». 409 без причины (старый сервис) и 429 — нет.
 */
function shouldAskPassword(status: number, code: unknown): boolean {
  if (status === 403 || status === 503) return true;
  return status === 409 && typeof code === "string" && code !== "" && code !== OFFLINE && code !== TICKET_REQUIRED;
}

function withAskPassword(status: number, own: string | null): string {
  if (own?.endsWith(ASK_PASSWORD)) return own;
  if (own) return `${sentence(own)} ${ASK_PASSWORD}`;
  if (status === 403) return DEFAULT_TEXT[403];
  return `${sentence(status === 409 ? NO_PASS_TEXT : DEFAULT_TEXT[status])} ${ASK_PASSWORD}`;
}

const sentence = (text: string): string => `${text.trim().replace(/[.!]+$/, "")}.`;

/** Свой текст сервиса — если он не совпадает с общим текстом по коду ответа. */
function serviceText(status: number, message: string): string | null {
  return message.trim() && message !== errorText(status) ? message : null;
}

/** Ошибка сервиса при выдаче пропуска → понятный текст и нужно ли предложить пароль. */
export function describeDirectFailure(error: unknown): DirectFailure {
  if (!(error instanceof Error)) return { message: "Не удалось подключиться. Попробуйте ещё раз.", askPassword: false };
  const { status, code } = error as { status?: unknown; code?: unknown };
  if (typeof status !== "number" || !(status in DEFAULT_TEXT)) return { message: error.message, askPassword: false };
  const own = status === 429 ? null : serviceText(status, error.message);
  if (shouldAskPassword(status, code)) return { message: withAskPassword(status, own), askPassword: true };
  return { message: own ? sentence(own) : DEFAULT_TEXT[status], askPassword: false };
}

/**
 * Отдаёт пропуск просмотрщику (store кладёт его в sessionStorage вкладки)
 * и возвращает данные окна уже без пропуска — в состояние экрана он не попадает.
 */
export function takeDirectPass<T extends { readonly deviceId: string; readonly directPass?: string }>(
  data: T,
  store: (target: { id: string; password: string }) => void,
): Omit<T, "directPass"> {
  const { directPass, ...rest } = data;
  if (directPass && isDirectPass(directPass)) store({ id: data.deviceId.replace(/[\s-]+/g, ""), password: directPass });
  return rest;
}
