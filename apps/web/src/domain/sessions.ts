import { TICKET_NUMBER } from "./ticketNumber";
import { pad2 } from "./time";

/** Итог сеанса для Service Desk (как в сервисе). */
/** legacy — сеанс закончился до связки с деском: время списывается в деске вручную. */
export type DeskState = "none" | "queued" | "sent" | "failed" | "own_account" | "legacy";

/** Привязка к заявке: номер существующей или «создать новую». */
export type TicketTarget = { readonly ticket: number } | { readonly create: true };

/** Номер заявки деска из ввода: 1…999 999 999, можно с «№» или «#». null — не номер. */
export function parseTicketInput(value: string): number | null {
  const match = new RegExp(`^[#№]?\\s*(${TICKET_NUMBER})$`).exec(value.trim());
  return match ? Number(match[1]) : null;
}

export const BAD_TICKET_NUMBER = "Введите номер заявки — только цифры, например 1024";

/** Сеанс надо привязать к заявке: закончен, подключение было, итог не ушёл и номера нет (или деск отказал). */
export function needsTicket(session: SessionRecord): boolean {
  if (session.live || session.billMinutes === 0) return false;
  const state = session.deskState ?? "none";
  if (state === "failed") return true;
  return state === "none" && parseTicketInput(session.ticket ?? "") === null;
}

/** Подпись в колонке «Заявка» журнала. */
export function ticketLabel(session: SessionRecord): string {
  const number = session.ticket ? `№${session.ticket}` : "";
  switch (session.deskState ?? "none") {
    case "sent":
      return `${number} · ${session.billMinutes ?? 0} мин`;
    case "queued":
      return `${number || "новая заявка"} · ждёт отправки`;
    case "failed":
      return `не удалось: ${session.deskError ?? "причина неизвестна"}`;
    case "own_account":
      return "время не списано: учётка не из Service Desk";
    case "legacy":
      return number ? `${number} · до связки с деском` : "до связки с деском";
    default:
      return number || "—";
  }
}

/** Строка журнала сразу после привязки — пока не пришёл ответ деска. Исходная запись не меняется. */
export function boundLocally(session: SessionRecord, target: TicketTarget): SessionRecord {
  return { ...session, deskState: "queued", deskError: undefined, ticket: "ticket" in target ? String(target.ticket) : session.ticket };
}

export interface SessionRecord {
  readonly id: string;
  readonly startedAt: number;
  readonly durationMin: number;
  readonly engineer: string;
  readonly device: string;
  readonly org: string;
  readonly ticket?: string;
  readonly unattended: boolean;
  readonly recorded: boolean;
  /** Что происходило: «Передано 12 файлов», «Клиент прервал сеанс»… */
  readonly note?: string;
  /** Оценка клиента 1–5, если он её поставил. */
  readonly rating?: number;
  /** Задачу решили за один сеанс. */
  readonly firstTimeFix?: boolean;
  /** Сеанс ещё идёт. */
  readonly live?: boolean;
  /** Что с итогом для Service Desk; нет — не отправлялся. */
  readonly deskState?: DeskState;
  /** Почему деск отказал (для failed). */
  readonly deskError?: string;
  /** Сколько минут списано (считает сервис). */
  readonly billMinutes?: number;
  /** Списано 240 минут из большего — «проверьте время». */
  readonly billCapped?: boolean;
  /** Начат вне рабочих часов по правилам клиента (решает сервис); нет — старый сеанс, считаем сами. */
  readonly outsideHours?: boolean;
}

/** Отметки, которые журнал подсвечивает красным. */
export type SessionFlag = "no-ticket" | "outside-hours" | "night-unattended" | "check-time";

/** Прежний расчёт 08:00–20:00 — для сеансов, о которых сервис не сохранил пометку. */
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 20;

export function sessionFlags(session: SessionRecord): SessionFlag[] {
  const hour = new Date(session.startedAt).getHours();
  const night = hour < WORK_START_HOUR || hour >= WORK_END_HOUR;
  const outsideHours = session.outsideHours ?? night;
  const flags: SessionFlag[] = [];
  if (needsTicket(session)) flags.push("no-ticket");
  if (outsideHours) flags.push("outside-hours");
  if (outsideHours && night && session.unattended) flags.push("night-unattended");
  if (session.billCapped) flags.push("check-time");
  return flags;
}

export const FLAG_LABELS: Record<SessionFlag, string> = {
  "no-ticket": "без заявки",
  "outside-hours": "вне рабочих часов",
  "night-unattended": "ночью без присмотра",
  "check-time": "проверьте время",
};

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} мин`;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}

const startOfDay = (at: number): number => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

const clock = (date: Date): string => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

/** «Сегодня 10:28», «Вчера 18:05» или «10.12 09:45». */
export function whenLabel(at: number, now: number = Date.now()): string {
  const date = new Date(at);
  const today = startOfDay(now);
  const yesterday = startOfDay(today - 1);
  if (at >= today) return `Сегодня ${clock(date)}`;
  if (at >= yesterday) return `Вчера ${clock(date)}`;
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)} ${clock(date)}`;
}

export interface SessionStats {
  readonly count: number;
  readonly hours: number;
  readonly firstTimeFixPercent: number | null;
  readonly averageRating: number | null;
  readonly attention: number;
}

const sameMonth = (a: number, b: number): boolean => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth();
};

/** Плитки журнала: всё считается за текущий месяц. */
export function sessionStats(sessions: readonly SessionRecord[], now: number = Date.now()): SessionStats {
  const month = sessions.filter((s) => sameMonth(s.startedAt, now));
  const minutes = month.reduce((sum, s) => sum + s.durationMin, 0);
  const judged = month.filter((s) => s.firstTimeFix !== undefined);
  const rated = month.flatMap((s) => (s.rating === undefined ? [] : [s.rating]));
  return {
    count: month.length,
    hours: Math.round((minutes / 60) * 10) / 10,
    firstTimeFixPercent: judged.length ? Math.round((judged.filter((s) => s.firstTimeFix).length / judged.length) * 100) : null,
    averageRating: rated.length ? Math.round((rated.reduce((a, b) => a + b, 0) / rated.length) * 10) / 10 : null,
    attention: month.filter((s) => sessionFlags(s).length > 0).length,
  };
}

export interface SessionFilters {
  engineer?: string;
  org?: string;
}

export function filterSessions(sessions: readonly SessionRecord[], filters: SessionFilters): SessionRecord[] {
  return sessions.filter((s) => (!filters.engineer || s.engineer === filters.engineer) && (!filters.org || s.org === filters.org));
}

/**
 * Значение ячейки CSV: кавычки удваиваются, а текст, похожий на формулу,
 * получает апостроф — чтобы таблица у клиента ничего не выполнила.
 */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Выгрузка журнала для клиента: CSV с разделителем «;», как ждёт русский Excel. */
export function sessionsToCsv(sessions: readonly SessionRecord[]): string {
  const header = ["Когда", "Инженер", "Компьютер", "Клиент", "Заявка", "Длительность, мин", "Отметки"];
  const rows = sessions.map((s) => {
    const date = new Date(s.startedAt);
    const when = `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()} ${clock(date)}`;
    const marks = [s.note, ...sessionFlags(s).filter((f) => f !== "no-ticket").map((f) => FLAG_LABELS[f])].filter(Boolean).join(", ");
    return [when, s.engineer, s.device, s.org, s.ticket ?? "без заявки", String(s.durationMin), marks];
  });
  return [header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n");
}

/** Быстрые фильтры журнала над таблицей. */
export type SessionView = "all" | "today" | "attention" | "no-ticket";

const sameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString();

export function matchesView(session: SessionRecord, view: SessionView, now: number): boolean {
  if (view === "today") return sameDay(session.startedAt, now);
  if (view === "attention") return sessionFlags(session).length > 0;
  if (view === "no-ticket") return needsTicket(session);
  return true;
}
