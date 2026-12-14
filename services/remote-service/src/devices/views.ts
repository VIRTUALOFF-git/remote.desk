import type { devices, organizations } from "../db/schema";

/** Устройство «в сети», если отмечалось не раньше чем 2 минуты назад. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;

export function onlineSince(now: Date): Date {
  return new Date(now.getTime() - ONLINE_WINDOW_MS);
}

export function isOnline(lastSeenAt: Date | null, now: Date): boolean {
  return lastSeenAt !== null && lastSeenAt.getTime() >= onlineSince(now).getTime();
}

type OrganizationRow = typeof organizations.$inferSelect;
type DeviceRow = typeof devices.$inferSelect;

export interface OrganizationView {
  readonly id: string;
  readonly name: string;
  readonly source: OrganizationRow["source"];
  readonly consentMode: OrganizationRow["consentMode"];
  readonly archived: boolean;
  readonly devices: number;
  readonly online: number;
}

export interface GroupView {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly devices: number;
}

export interface DeviceView {
  readonly id: string;
  readonly engineId: string;
  readonly name: string;
  readonly userName: string | null;
  readonly os: string | null;
  readonly agentVersion: string | null;
  readonly kind: DeviceRow["kind"];
  readonly organizationId: string | null;
  readonly organizationName: string | null;
  readonly groupId: string | null;
  readonly groupName: string | null;
  readonly source: DeviceRow["source"];
  readonly online: boolean;
  readonly lastSeenAt: string | null;
}

export interface Counts {
  readonly devices: number;
  readonly online: number;
}

export const NO_COUNTS: Counts = { devices: 0, online: 0 };

export function toOrganizationView(row: OrganizationRow, counts: Counts): OrganizationView {
  return {
    id: row.id,
    name: row.name,
    source: row.source,
    consentMode: row.consentMode,
    archived: row.archived,
    devices: counts.devices,
    online: counts.online,
  };
}

export interface DeviceWithNames {
  readonly device: DeviceRow;
  readonly organizationName: string | null;
  readonly groupName: string | null;
}

export function toDeviceView(row: DeviceWithNames, now: Date): DeviceView {
  const d = row.device;
  return {
    id: d.id,
    engineId: d.engineId,
    name: d.name,
    userName: d.userName,
    os: d.os,
    agentVersion: d.agentVersion,
    kind: d.kind,
    organizationId: d.organizationId,
    organizationName: row.organizationName,
    groupId: d.groupId,
    groupName: row.groupName,
    source: d.source,
    online: isOnline(d.lastSeenAt, now),
    lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  };
}
