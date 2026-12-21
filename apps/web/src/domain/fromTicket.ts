import { ticketFromSearch } from "./connect";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ссылка из заявки Service Desk: номер заявки и (если у заявки есть клиент) uuid клиента в деске. */
export interface TicketLink {
  readonly ticket: number;
  readonly company: string | null;
}

/** Параметры страницы /from-ticket; null — ссылка повреждена (клиент указан, но не uuid — тоже повреждена). */
export function readTicketLink(search: URLSearchParams): TicketLink | null {
  const ticket = ticketFromSearch(search.get("ticket"));
  if (ticket === null) return null;
  const company = search.get("company");
  if (company === null) return { ticket, company: null };
  return UUID.test(company) ? { ticket, company } : null;
}
