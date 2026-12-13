export interface Device {
  readonly id: string;
  readonly name: string;
  readonly org: string;
  readonly user: string;
  readonly os: string;
  readonly online: boolean;
  /** Доступ без присмотра разрешён правилами организации. */
  readonly unattended: boolean;
  readonly lastSeen: number;
}

export interface DeviceFilters {
  org?: string;
  onlineOnly?: boolean;
  unattendedOnly?: boolean;
  query?: string;
}

const compact = (text: string): string => text.toLowerCase().replace(/\s+/g, "");

export function filterDevices(devices: readonly Device[], filters: DeviceFilters): Device[] {
  const query = compact(filters.query ?? "");
  return devices.filter(
    (device) =>
      (!filters.org || device.org === filters.org) &&
      (!filters.onlineOnly || device.online) &&
      (!filters.unattendedOnly || device.unattended) &&
      (!query || [device.name, device.user, device.id, device.org].some((field) => compact(field).includes(query))),
  );
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function lastSeenLabel(device: Pick<Device, "online" | "lastSeen">, now: number = Date.now()): string {
  if (device.online) return "в сети";
  const ago = Math.max(0, now - device.lastSeen);
  if (ago < MINUTE) return "только что";
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)} мин назад`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)} ч назад`;
  return `${Math.floor(ago / DAY)} дн назад`;
}
