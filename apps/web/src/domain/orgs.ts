import type { Device } from "./devices";
import type { SessionRecord } from "./sessions";
import { sameMonth } from "./time";

export interface OrgActivity {
  readonly devices: readonly Device[];
  readonly offline: number;
  readonly sessionsMonth: number;
  readonly minutesMonth: number;
  readonly recent: readonly SessionRecord[];
}

/** Сводка по клиенту для карточки «Организации»: его ПК, сеансы и минуты за этот месяц, последние сеансы. */
export function orgActivity(org: string, devices: readonly Device[], sessions: readonly SessionRecord[], now: number, limit = 5): OrgActivity {
  const own = devices.filter((device) => device.org === org);
  const orgSessions = sessions.filter((session) => session.org === org);
  const month = orgSessions.filter((session) => sameMonth(session.startedAt, now));
  return {
    devices: own,
    offline: own.filter((device) => !device.online).length,
    sessionsMonth: month.length,
    minutesMonth: month.reduce((sum, session) => sum + session.durationMin, 0),
    recent: [...orgSessions].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit),
  };
}

const LEGAL_FORM = /^(ООО|ОАО|ЗАО|ПАО|АО|ИП|НКО|ГБУ|МБУ)\s+/i;

/** Две буквы для значка клиента: «ООО «Пример»» → «ПР», «Тест-Маркет» → «ТМ». */
export function orgInitials(name: string): string {
  const words = name.replace(/[«»"']/g, "").trim().replace(LEGAL_FORM, "").split(/[\s-]+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return letters.toUpperCase();
}
