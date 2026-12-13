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
}

/** Отметки, которые журнал подсвечивает красным. */
export type SessionFlag = "no-ticket" | "outside-hours" | "night-unattended";

const WORK_START_HOUR = 8;
const WORK_END_HOUR = 20;

export function sessionFlags(session: SessionRecord): SessionFlag[] {
  const hour = new Date(session.startedAt).getHours();
  const outsideHours = hour < WORK_START_HOUR || hour >= WORK_END_HOUR;
  const flags: SessionFlag[] = [];
  if (!session.ticket) flags.push("no-ticket");
  if (outsideHours) flags.push("outside-hours");
  if (outsideHours && session.unattended) flags.push("night-unattended");
  return flags;
}

export const FLAG_LABELS: Record<SessionFlag, string> = {
  "no-ticket": "без заявки",
  "outside-hours": "вне рабочих часов",
  "night-unattended": "ночью без присмотра",
};

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} мин`;
  return rest ? `${hours} ч ${rest} мин` : `${hours} ч`;
}
