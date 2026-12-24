import type { PermissionTable, Role } from "../api/types";
import type { SessionRecord } from "./sessions";
import { sameMonth } from "./time";

export const ROLE_HINTS: Readonly<Record<Role, string>> = {
  engineer: "Подключается к клиентам с их согласия, видит журнал.",
  senior: "Как инженер, плюс подключение без присмотра.",
  admin: "Всё, включая инженеров и правила подключения.",
};

/** Что разрешает роль — по таблице прав, которую отдаёт сервис. */
export function roleRights(table: PermissionTable, role: Role): { readonly id: string; readonly label: string; readonly allowed: boolean }[] {
  return table.permissions.map(({ id, label, roles }) => ({ id, label, allowed: roles.includes(role) }));
}

export interface EngineerStats {
  readonly sessionsMonth: number;
  readonly avgMinutes: number | null;
  readonly rating: number | null;
  readonly recent: readonly SessionRecord[];
}

const average = (values: readonly number[]): number | null => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null);

/** Цифры инженера за текущий месяц по журналу сеансов. */
export function engineerStats(name: string, sessions: readonly SessionRecord[], now: number, limit = 5): EngineerStats {
  const own = sessions.filter((session) => session.engineer === name);
  const month = own.filter((session) => sameMonth(session.startedAt, now));
  const avg = average(month.map((session) => session.durationMin));
  return {
    sessionsMonth: month.length,
    avgMinutes: avg === null ? null : Math.round(avg),
    rating: average(month.flatMap((session) => (session.rating ? [session.rating] : []))),
    recent: [...own].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit),
  };
}
