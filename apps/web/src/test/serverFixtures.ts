/** Ответы сервиса для тестов консоли: все названия придуманные. */
import type { ServerDevice, ServerOrganization, ServerSession } from "../api/serverTypes";

export const NOW = new Date(2026, 11, 14, 12, 0).getTime();
export const iso = (at: number) => new Date(at).toISOString();
export const MIN = 60_000;

export const ORG: ServerOrganization = { id: "o1", name: "ООО «Пример»", source: "own", externalId: null, consentMode: "unattended-servers", askConsent: false, archived: false, devices: 2, online: 1 };
export const ORG_ALWAYS: ServerOrganization = { ...ORG, id: "o2", name: "Клиника", source: "service-desk", externalId: "11111111-2222-4333-8444-555555555555", consentMode: "always" };

export const PC: ServerDevice = {
  id: "d1", engineId: "184220517", name: "ACC-PC01", userName: "Анна", os: "Windows 11", agentVersion: "1.4.2", kind: "workstation",
  organizationId: "o1", organizationName: ORG.name, groupId: "g1", groupName: "Бухгалтерия", source: "agent", online: true, lastSeenAt: iso(NOW),
  consentOverride: "inherit", askConsent: false,
};
export const SERVER: ServerDevice = { ...PC, id: "d2", engineId: "730118442", name: "SRV-1C", kind: "server", groupId: null, groupName: null, online: false, lastSeenAt: iso(NOW - 45 * MIN) };
export const LOOSE: ServerDevice = { ...PC, id: "d3", engineId: "999000111", name: "NEW-PC", userName: null, os: null, agentVersion: null, organizationId: null, organizationName: null, groupId: null, groupName: null, lastSeenAt: null };

export const SESSION: ServerSession = {
  id: "s1", deviceId: "d1", deviceName: "ACC-PC01", organizationName: ORG.name, engineerId: "e1", engineerName: "Иван Д.", kind: "agent",
  ticket: "10482", startedAt: iso(NOW - 30 * MIN), endedAt: iso(NOW - 10 * MIN), billMinutes: 20, note: "Готово",
  deskState: "sent", deskError: null, billCapped: false,
};
export const LIVE: ServerSession = { ...SESSION, id: "s2", ticket: null, startedAt: iso(NOW - 5 * MIN), endedAt: null, billMinutes: null, note: null, deskState: "none" };
export const GUEST: ServerSession = { ...SESSION, id: "s3", deviceId: null, deviceName: null, organizationName: null, kind: "one-time", startedAt: iso(NOW - 3 * MIN), endedAt: null };
export const LAST_MONTH: ServerSession = { ...SESSION, id: "s4", startedAt: iso(new Date(2026, 10, 30, 10).getTime()), endedAt: iso(new Date(2026, 10, 30, 11).getTime()) };

