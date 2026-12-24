/**
 * Связь окна сеанса со встроенным просмотрщиком ядра (engine/web/embed.js).
 * Просмотрщик живёт в iframe на том же адресе; общаемся только через postMessage.
 */

export type ViewerPhase = "form" | "connecting" | "connected";
export type ViewerRoute = "direct" | "relay" | "pending";
export type ViewerPage = "main" | "clipboard" | "files" | "display" | "video" | "network";

export interface ViewerChannel {
  readonly route: ViewerRoute;
  readonly rttMs: number;
  readonly fps: number;
  readonly resolution: string;
  readonly mbps: number;
}

export type PrivacyState = "unsupported" | "off" | "starting" | "on" | "stopping" | "failed";

/** «Чёрный экран» на ПК клиента: есть ли поддержка и в каком он состоянии. */
export interface ViewerPrivacy {
  readonly supported: boolean;
  readonly state: PrivacyState;
}

/** «Рисовать»: supported = null — ПК ещё не спрашивали. */
export interface ViewerDrawing {
  readonly active: boolean;
  readonly supported: boolean | null;
}

/** Сочетания клавиш из меню «Клавиши» (список — в engine/web/embed.js, KEY_COMBOS). */
export type KeyCombo = "taskManager" | "run" | "switchWindow" | "desktop" | "explorer" | "start";
export type ViewerScale = "fit" | "real" | "stretch";
export type QualityPreset = "auto" | "text" | "smooth";

export type ViewerFiles = "allowed" | "denied" | "not-enforced";

export interface ViewerVideo {
  readonly supported: boolean;
  /** Какой пункт меню «Качество» сейчас действует; null — свои настройки или неизвестно. */
  readonly preset: QualityPreset | null;
  /** applied / pending / rejected / timeout… — как сообщил просмотрщик. */
  readonly status: string;
}

export interface ViewerState {
  readonly phase: ViewerPhase;
  /** Подсказка стартового экрана просмотрщика: «Неверный пароль», «Подключаемся к серверу…». */
  readonly message: string;
  readonly tone: "info" | "error";
  readonly channel: ViewerChannel | null;
  /** Номера мониторов, которые прислал удалённый ПК. */
  readonly displays: readonly number[];
  readonly display: number;
  readonly viewOnly: boolean;
  readonly privacy: ViewerPrivacy;
  readonly drawing: ViewerDrawing;
  /** Служба Windows на ПК (нужна для Ctrl+Alt+Del); null — ПК о ней не сообщал. */
  readonly service: boolean | null;
  readonly scale: ViewerScale;
  readonly video: ViewerVideo;
  /** Файлы: запрещены правилами или запрет есть, но программа на ПК старая и его не исполняет. */
  readonly files: ViewerFiles;
  /** Клиент видит плашку с кнопкой «Прервать»; null — ещё не известно. */
  readonly plaque: boolean | null;
  /** Клиент нажал «Прервать». */
  readonly interrupted: boolean;
}

export type ViewerCommand =
  | { readonly command: "viewOnly"; readonly value: boolean }
  | { readonly command: "page"; readonly value: ViewerPage }
  | { readonly command: "display"; readonly value: number }
  | { readonly command: "ctrlAltDel" }
  | { readonly command: "disconnect" }
  | { readonly command: "closePanel" }
  | { readonly command: "privacy"; readonly value: boolean }
  | { readonly command: "draw"; readonly value: boolean }
  | { readonly command: "keys"; readonly value: KeyCombo }
  | { readonly command: "scale"; readonly value: ViewerScale }
  | { readonly command: "quality"; readonly value: QualityPreset };

const PHASES: readonly string[] = ["form", "connecting", "connected"];
const ROUTES: readonly string[] = ["direct", "relay", "pending"];
const PRIVACY_STATES: readonly string[] = ["unsupported", "off", "starting", "on", "stopping", "failed"];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

function parseChannel(value: unknown): ViewerChannel | null | undefined {
  if (value === null) return null;
  if (!isRecord(value)) return undefined;
  const { route, rttMs, fps, resolution, mbps } = value;
  if (typeof route !== "string" || !ROUTES.includes(route)) return undefined;
  if (!isCount(rttMs) || !isCount(fps) || !isCount(mbps) || typeof resolution !== "string") return undefined;
  return { route: route as ViewerRoute, rttMs, fps, resolution, mbps };
}

// Старый просмотрщик (из кэша браузера) этих полей не шлёт — тогда кнопки просто недоступны.
function parsePrivacy(value: unknown): ViewerPrivacy {
  if (!isRecord(value) || typeof value.state !== "string" || !PRIVACY_STATES.includes(value.state))
    return { supported: false, state: "unsupported" };
  return { supported: value.supported === true, state: value.state as PrivacyState };
}

function parseDrawing(value: unknown): ViewerDrawing {
  if (!isRecord(value)) return { active: false, supported: null };
  return {
    active: value.active === true,
    supported: typeof value.supported === "boolean" ? value.supported : null,
  };
}

const SCALES: readonly string[] = ["fit", "real", "stretch"];
const PRESETS: readonly string[] = ["auto", "text", "smooth"];
const NO_VIDEO: ViewerVideo = { supported: false, preset: null, status: "unsupported" };

function parseVideo(value: unknown): ViewerVideo {
  if (!isRecord(value) || value.supported !== true) return NO_VIDEO;
  return {
    supported: true,
    preset: typeof value.preset === "string" && PRESETS.includes(value.preset) ? (value.preset as QualityPreset) : null,
    status: typeof value.status === "string" ? value.status : "idle",
  };
}

/** Сводка от просмотрщика или null, если сообщение чужое или испорчено. */
export function parseViewerMessage(data: unknown): ViewerState | null {
  if (!isRecord(data) || data.source !== "vo-viewer" || data.type !== "state" || !isRecord(data.state)) return null;
  const { phase, message, tone, channel, displays, display, viewOnly } = data.state;
  if (typeof phase !== "string" || !PHASES.includes(phase)) return null;
  if (typeof message !== "string" || (tone !== "info" && tone !== "error")) return null;
  if (!Array.isArray(displays) || !displays.every((d) => Number.isInteger(d) && d >= 0)) return null;
  if (!Number.isInteger(display) || typeof viewOnly !== "boolean") return null;
  const parsed = parseChannel(channel);
  if (parsed === undefined) return null;
  const { privacy, drawing, service, scale, video, files, plaque, interrupted } = data.state;
  return {
    phase: phase as ViewerPhase,
    message,
    tone,
    channel: parsed,
    displays: displays as number[],
    display: display as number,
    viewOnly,
    privacy: parsePrivacy(privacy),
    drawing: parseDrawing(drawing),
    service: typeof service === "boolean" ? service : null,
    scale: typeof scale === "string" && SCALES.includes(scale) ? (scale as ViewerScale) : "fit",
    video: parseVideo(video),
    files: files === "denied" || files === "not-enforced" ? files : "allowed",
    plaque: typeof plaque === "boolean" ? plaque : null,
    interrupted: interrupted === true,
  };
}

export function toViewerMessage(command: ViewerCommand): { source: "vo-console" } & ViewerCommand {
  return { source: "vo-console", ...command };
}

const ROUTE_TEXT: Record<ViewerRoute, string> = {
  direct: "Напрямую (P2P)",
  relay: "Через ретранслятор",
  pending: "Подбираем маршрут",
};

/** Строка состояния под экраном — простыми словами. */
export function describeChannel(channel: ViewerChannel) {
  return {
    route: ROUTE_TEXT[channel.route],
    latency: channel.rttMs > 0 ? `${channel.rttMs} мс` : "—",
    video: [channel.resolution, `${channel.fps} к/с`].filter(Boolean).join(" · "),
    speed: `${channel.mbps.toLocaleString("ru-RU")} Мбит/с`,
  };
}

/** Подсказка на кнопках, которые работают только с подключённым ПК и в режиме управления. */
export const NEEDS_CONTROL = "Доступно, когда компьютер подключён и включено управление";
export const FILES_DENIED = "Передача файлов запрещена правилами этого клиента";
export const FILES_NOT_ENFORCED = "Запрет файлов не действует: обновите программу на компьютере клиента";
export const NEEDS_CONNECTION = "Доступно, когда компьютер подключён";
const PRIVACY_UNAVAILABLE =
  "Чёрный экран недоступен: нужна новая версия программы на ПК, не работает при подключении «без присмотра»";
const PRIVACY_BUSY = "Компьютер переключает чёрный экран — подождите пару секунд";
const DRAW_UNAVAILABLE = "Рисование недоступно: нужно обновить программу на ПК клиента (работает только на Windows)";
const SAS_UNAVAILABLE = "Ctrl+Alt+Del работает только при установленной службе программы на ПК";

export interface ToolState {
  readonly disabled: boolean;
  readonly pressed: boolean;
  /** Что отправить по нажатию: включить (true) или выключить (false). */
  readonly enable: boolean;
  readonly hint: string;
}

/** Состояние кнопок «Чёрный экран», «Рисовать» и Ctrl+Alt+Del по сводке просмотрщика. */
export interface SessionTools {
  readonly privacy: ToolState;
  readonly draw: ToolState;
  readonly sas: ToolState;
}

export function describeTools(state: ViewerState | null, canControl: boolean): SessionTools {
  const live = state?.phase === "connected" ? state : null;
  const connected = live !== null;
  const privacyOn = live?.privacy.state === "on" || live?.privacy.state === "starting";
  // Пока шторка включается или выключается, вторую команду не шлём.
  const privacyBusy = live?.privacy.state === "starting" || live?.privacy.state === "stopping";
  const privacyUsable = live !== null && !privacyBusy && (live.privacy.supported || privacyOn);
  const drawingOn = live?.drawing.active === true;
  const drawUsable = live !== null && live.drawing.supported !== false;
  const sasUsable = live !== null && canControl && live.service !== false;
  const privacy: ToolState = {
    disabled: !privacyUsable,
    pressed: privacyOn,
    enable: !privacyOn,
    hint: !connected ? NEEDS_CONNECTION : privacyBusy ? PRIVACY_BUSY : PRIVACY_UNAVAILABLE,
  };
  const draw: ToolState = {
    disabled: !drawUsable,
    pressed: drawingOn,
    enable: !drawingOn,
    hint: connected ? DRAW_UNAVAILABLE : NEEDS_CONNECTION,
  };
  const sas: ToolState = {
    disabled: !sasUsable,
    pressed: false,
    enable: true,
    hint: connected && canControl ? SAS_UNAVAILABLE : NEEDS_CONTROL,
  };
  return { privacy, draw, sas };
}
