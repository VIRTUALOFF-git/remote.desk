import { z } from "zod";
import type { WorkHours } from "../db/schema";

/** Правила доступа клиента (или общие) — всегда целиком. */
export interface Rules {
  /** Спрашивать разрешение у пользователя ПК при прямом подключении. */
  readonly askConsent: boolean;
  /** Старшие и администраторы подключаются к серверам без присмотра. */
  readonly serversUnattended: boolean;
  /** К серверу — только с номером заявки. */
  readonly serverTicketRequired: boolean;
  /** Можно ли передавать файлы (любой вход: прямой, по ID и паролю, по коду). */
  readonly filesAllowed: boolean;
  /** null — сеансы вне рабочих часов не помечать. */
  readonly workHours: WorkHours | null;
}

/** Общие правила сразу после установки — те же, что создаёт миграция 0010. */
export const DEFAULT_RULES: Rules = {
  askConsent: false,
  serversUnattended: false,
  serverTicketRequired: false,
  filesAllowed: true,
  workHours: { days: [1, 2, 3, 4, 5], from: "08:00", to: "20:00" },
};

const HH_MM = "(?:[01]\\d|2[0-3]):[0-5]\\d";
const BAD_TIME = "нужно время ЧЧ:ММ";

const workHoursSchema = z
  .object({
    days: z
      .array(z.number().int().min(1, "день — от 1 до 7").max(7, "день — от 1 до 7"))
      .min(1, "выберите хотя бы один день")
      .refine((days) => new Set(days).size === days.length, "дни не должны повторяться")
      .transform((days) => [...days].sort((a, b) => a - b)),
    from: z.string().regex(new RegExp(`^${HH_MM}$`), BAD_TIME),
    to: z.string().regex(new RegExp(`^(?:${HH_MM}|24:00)$`), BAD_TIME),
  })
  .strict()
  // Строки ЧЧ:ММ одинаковой длины сравниваются как время.
  .refine((hours) => hours.from < hours.to, "начало должно быть раньше конца");

export const rulesSchema = z
  .object({
    askConsent: z.boolean(),
    serversUnattended: z.boolean(),
    serverTicketRequired: z.boolean(),
    filesAllowed: z.boolean(),
    workHours: workHoursSchema.nullable(),
  })
  .strict();

function sameHours(a: WorkHours | null, b: WorkHours | null): boolean {
  if (a === null || b === null) return a === b;
  return a.from === b.from && a.to === b.to && a.days.join() === b.days.join();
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

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** День недели и время — всегда московские, какой бы пояс ни был у сервера. */
const MOSCOW = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Moscow",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Начат ли сеанс вне рабочих часов; часы не заданы — не помечаем. */
export function isOutsideHours(workHours: WorkHours | null, startedAt: Date): boolean {
  if (workHours === null) return false;
  const parts = new Map(MOSCOW.formatToParts(startedAt).map((part) => [part.type, part.value]));
  const day = WEEKDAYS.indexOf(parts.get("weekday") ?? "") + 1;
  const time = `${parts.get("hour")}:${parts.get("minute")}`;
  return !workHours.days.includes(day) || time < workHours.from || time >= workHours.to;
}
