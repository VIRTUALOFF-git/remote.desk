import { agoLabel } from "./time";

/** Как можно подключаться: без присмотра, с согласия клиента или только смотреть. */
export type AccessMode = "unattended" | "consent" | "view-only";

export const ACCESS_LABELS: Record<AccessMode, string> = {
  unattended: "Без присмотра",
  consent: "С согласия",
  "view-only": "Только просмотр",
};

export interface Device {
  readonly id: string;
  readonly name: string;
  readonly org: string;
  readonly user: string;
  readonly os: string;
  readonly online: boolean;
  /** Сейчас к компьютеру уже подключён инженер. */
  readonly busy: boolean;
  readonly access: AccessMode;
  /** Команда инженеров, которая обслуживает компьютер. */
  readonly team: string;
  readonly lastSeen: number;
}

export interface DeviceFilters {
  org?: string;
  team?: string;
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
      (!filters.team || device.team === filters.team) &&
      (!filters.onlineOnly || device.online) &&
      (!filters.unattendedOnly || device.access === "unattended") &&
      (!query || [device.name, device.user, device.id, device.org].some((field) => compact(field).includes(query))),
  );
}

/** Что предложить в строке списка: разбудить, вернуться в свой сеанс или подключиться. */
export type DeviceAction = "connect" | "return" | "wake";

export const ACTION_LABELS: Record<DeviceAction, string> = {
  connect: "Подключиться",
  return: "Вернуться",
  wake: "Разбудить",
};

export function deviceAction(device: Pick<Device, "online" | "busy">): DeviceAction {
  if (!device.online) return "wake";
  return device.busy ? "return" : "connect";
}

export function onlinePercent(online: number, total: number): number {
  return total > 0 ? Math.round((online / total) * 100) : 0;
}

export function lastSeenLabel(device: Pick<Device, "online" | "lastSeen">, now: number = Date.now()): string {
  return device.online ? "в сети" : agoLabel(device.lastSeen, now);
}
