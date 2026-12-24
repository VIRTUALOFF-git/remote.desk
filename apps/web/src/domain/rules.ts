import { pad2 } from "./time";

/** Рабочие часы по Москве: дни 1 (понедельник) … 7, начало включается, конец — нет. */
export interface WorkHours {
  readonly days: readonly number[];
  readonly from: string;
  /** До «24:00» — до полуночи. */
  readonly to: string;
}

/** Правила доступа клиента (или общие) — всегда целиком. */
export interface Rules {
  readonly askConsent: boolean;
  readonly serversUnattended: boolean;
  readonly serverTicketRequired: boolean;
  /** Можно ли передавать файлы (при любом входе). */
  readonly filesAllowed: boolean;
  /** null — сеансы вне рабочих часов не помечать. */
  readonly workHours: WorkHours | null;
}

export interface OrgRules {
  readonly id: string;
  readonly name: string;
  /** Свои правила; false — действуют общие. */
  readonly own: boolean;
  /** Версия своих правил (null — своих нет): по ней сервис видит, что их уже изменил другой. */
  readonly version: string | null;
  /** Действующие правила. */
  readonly rules: Rules;
}

/** Какие правила клиента видел администратор: свои (null — их не было) и общие, на которых построена форма. */
export interface SeenRules {
  readonly version: string | null;
  readonly defaultsVersion: string;
}

export interface VersionedRules {
  readonly rules: Rules;
  readonly version: string;
}

export interface RulesOverview {
  readonly defaults: Rules;
  readonly defaultsVersion: string;
  readonly organizations: readonly OrgRules[];
}

/** С чего начать, когда пометку рабочих часов включают заново. */
export const DEFAULT_WORK_HOURS: WorkHours = { days: [1, 2, 3, 4, 5], from: "08:00", to: "20:00" };

export const WEEK: readonly { readonly day: number; readonly short: string; readonly full: string }[] = [
  { day: 1, short: "Пн", full: "Понедельник" },
  { day: 2, short: "Вт", full: "Вторник" },
  { day: 3, short: "Ср", full: "Среда" },
  { day: 4, short: "Чт", full: "Четверг" },
  { day: 5, short: "Пт", full: "Пятница" },
  { day: 6, short: "Сб", full: "Суббота" },
  { day: 7, short: "Вс", full: "Воскресенье" },
];

const sortedDays = (days: readonly number[]): number[] => [...days].sort((a, b) => a - b);

function sameHours(a: WorkHours | null, b: WorkHours | null): boolean {
  if (a === null || b === null) return a === b;
  return a.from === b.from && a.to === b.to && sortedDays(a.days).join() === sortedDays(b.days).join();
}

export function sameRules(a: Rules, b: Rules): boolean {
  return (
    a.askConsent === b.askConsent &&
    a.serversUnattended === b.serversUnattended &&
    a.serverTicketRequired === b.serverTicketRequired &&
    a.filesAllowed === b.filesAllowed &&
    sameHours(a.workHours, b.workHours)
  );
}

/** Правка черновика. Серверы закрыли — требование заявки снимается: без доступа оно ничего не решает. */
export function withRule(rules: Rules, change: Partial<Rules>): Rules {
  const next = { ...rules, ...change };
  return next.serversUnattended ? next : { ...next, serverTicketRequired: false };
}

export function toggleDay(hours: WorkHours, day: number): WorkHours {
  return { ...hours, days: hours.days.includes(day) ? hours.days.filter((d) => d !== day) : sortedDays([...hours.days, day]) };
}

/** Почему такие правила нельзя сохранить; null — можно. */
export function rulesProblem({ workHours }: Rules): string | null {
  if (workHours === null) return null;
  if (workHours.days.length === 0) return "Выберите хотя бы один день";
  // «ЧЧ:ММ» одинаковой длины сравниваются как время.
  if (workHours.from >= workHours.to) return "Начало рабочих часов должно быть раньше конца";
  return null;
}

export function rulesSummary(rules: Rules): string {
  const servers = !rules.serversUnattended ? "серверы закрыты" : rules.serverTicketRequired ? "серверы по заявке" : "серверы открыты";
  return `${rules.askConsent ? "спрашивать" : "без вопроса"} · ${servers}${rules.filesAllowed === false ? " · без файлов" : ""}`;
}

/** Клиенты для списка: со своими правилами — выше, дальше по алфавиту. */
export function orderOrgs(orgs: readonly OrgRules[], query: string): OrgRules[] {
  const wanted = query.trim().toLowerCase();
  return orgs
    .filter((org) => org.name.toLowerCase().includes(wanted))
    .sort((a, b) => Number(b.own) - Number(a.own) || a.name.localeCompare(b.name, "ru"));
}

/** Отказ сервиса: с момента чтения правила изменил другой администратор. */
export function isRulesConflict(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === "rules-changed";
}

const STEP_MIN = 15;
const DAY_MIN = 24 * 60;

/** Варианты поля времени: каждые 15 минут и текущее значение, даже если оно между ними. */
export function timeOptions(current: string, allowMidnight: boolean): string[] {
  const last = allowMidnight ? DAY_MIN : DAY_MIN - STEP_MIN;
  const steps = Array.from({ length: last / STEP_MIN + 1 }, (_, i) => `${pad2(Math.floor((i * STEP_MIN) / 60))}:${pad2((i * STEP_MIN) % 60)}`);
  return [...new Set([...steps, current])].sort();
}
