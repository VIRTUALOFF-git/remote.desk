import type { Role } from "../api/types";
import type { SessionRecord } from "./sessions";
import { sameMonth } from "./time";

export type Permission = "view" | "connect" | "manage-devices" | "connect-unattended" | "manage-engineers" | "manage-policies";

/** Таблица прав — как в сервисе (services/remote-service/src/auth/roles.ts). Решает сервис; здесь — только показать. */
const PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  engineer: ["view", "connect", "manage-devices"],
  senior: ["view", "connect", "manage-devices", "connect-unattended"],
  admin: ["view", "connect", "manage-devices", "connect-unattended", "manage-engineers", "manage-policies"],
};

const RIGHT_LABELS: readonly { readonly id: Permission; readonly label: string }[] = [
  { id: "view", label: "Видеть устройства и журнал" },
  { id: "connect", label: "Подключаться с согласия клиента" },
  { id: "manage-devices", label: "Привязывать и править компьютеры" },
  { id: "connect-unattended", label: "Подключаться без присмотра" },
  { id: "manage-engineers", label: "Заводить инженеров и менять роли" },
  { id: "manage-policies", label: "Менять правила подключения" },
];

export const ROLE_HINTS: Readonly<Record<Role, string>> = {
  engineer: "Подключается к клиентам с их согласия, видит журнал.",
  senior: "Как инженер, плюс подключение без присмотра.",
  admin: "Всё, включая инженеров и правила подключения.",
};

export function roleRights(role: Role): { readonly id: Permission; readonly label: string; readonly allowed: boolean }[] {
  return RIGHT_LABELS.map((right) => ({ ...right, allowed: PERMISSIONS[role].includes(right.id) }));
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
