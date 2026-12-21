import { TICKET_NUMBER } from "../common/ticket-number";
import type { DeskState } from "../db/schema";

/** Шаг округления и потолок списания (решения владельца 21.12.2026). */
export const BILL_STEP_MIN = 5;
export const BILL_CAP_MIN = 240;
const STEP_MS = BILL_STEP_MIN * 60_000;

export interface Bill {
  readonly minutes: number;
  /** Длительность больше потолка: списано 240, сеанс помечается «проверьте время». */
  readonly capped: boolean;
}

/** Минуты к списанию: вверх до 5, не меньше 5, не больше 240. Считается целыми шагами — без ошибок округления. */
export function billFor(startedAt: Date, endedAt: Date): Bill {
  const elapsedMs = Math.max(0, endedAt.getTime() - startedAt.getTime());
  const minutes = Math.max(1, Math.ceil(elapsedMs / STEP_MS)) * BILL_STEP_MIN;
  return minutes > BILL_CAP_MIN ? { minutes: BILL_CAP_MIN, capped: true } : { minutes, capped: false };
}

/** Номер заявки деска: 1–999 999 999, можно с «№» или «#» впереди. */
const TICKET_INPUT = new RegExp(`^[#№]?\\s*(${TICKET_NUMBER})$`);

/** Номер заявки из поля `ticket` сеанса; null — номера нет или это не номер деска (например «SD-7»). */
export function ticketNumberOf(ticket: string | null): number | null {
  const match = ticket === null ? null : TICKET_INPUT.exec(ticket.trim());
  return match === null ? null : Number(match[1]);
}

/** Причина у автозакрытого сеанса: время неизвестно, в деск само не уходит (решение владельца 21.12.2026). */
export const AUTO_CLOSED_ERROR = "Сеанс закрыт автоматически — проверьте время";

type EndState = Extract<DeskState, "queued" | "none" | "own_account" | "failed">;

/**
 * Состояние итога сразу после завершения: учётка не из деска итог не шлёт; автозакрытие — failed
 * (инженер проверит время и привяжет вручную); без номера — ждёт привязки; с номером — в очередь.
 */
export function deskStateOnEnd(source: "own" | "service-desk", ticketNumber: number | null, autoClosed: boolean): EndState {
  if (source === "own") return "own_account";
  if (autoClosed) return "failed";
  return ticketNumber === null ? "none" : "queued";
}
