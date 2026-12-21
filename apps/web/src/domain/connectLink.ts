import { sessionWindowUrl, ticketFromSearch, ticketSessionUrl } from "./connect";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «Подключиться» из Service Desk: ПК по id в Remote и, если есть, номер заявки. */
export interface ConnectLink {
  readonly deviceId: string;
  readonly ticket: number | null;
}

export function readConnectLink(deviceId: string, ticket: string | null): ConnectLink | null {
  if (!UUID.test(deviceId)) return null;
  return { deviceId: deviceId.toLowerCase(), ticket: ticketFromSearch(ticket) };
}

/** Окно сеанса консоли открывается по ID ПК в движке; с заявкой — сеанс сразу привязан к ней. */
export function connectTargetUrl(engineId: string, ticket: number | null): string {
  return ticket === null ? sessionWindowUrl(engineId) : ticketSessionUrl(engineId, ticket);
}
