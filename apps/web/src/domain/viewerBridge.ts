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
}

export type ViewerCommand =
  | { readonly command: "viewOnly"; readonly value: boolean }
  | { readonly command: "page"; readonly value: ViewerPage }
  | { readonly command: "display"; readonly value: number }
  | { readonly command: "ctrlAltDel" }
  | { readonly command: "disconnect" }
  | { readonly command: "closePanel" };

const PHASES: readonly string[] = ["form", "connecting", "connected"];
const ROUTES: readonly string[] = ["direct", "relay", "pending"];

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
  return { phase: phase as ViewerPhase, message, tone, channel: parsed, displays: displays as number[], display: display as number, viewOnly };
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
