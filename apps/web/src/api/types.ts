import type { Device } from "../domain/devices";
import type { SessionRecord } from "../domain/sessions";

/** Откуда пришла запись: из Service Desk, заведена у нас или разовый ПК по коду. */
export type Source = "service-desk" | "own" | "one-time";

export interface Organization {
  readonly name: string;
  readonly devices: number;
  readonly online: number;
  readonly sessionsPerMonth: number;
  readonly source: Source;
}

export interface LiveSession {
  readonly id: string;
  readonly device: string;
  readonly org: string;
  readonly engineer: string;
  readonly ticket?: string;
  readonly source: Source;
  readonly startedAt: number;
}

export interface Attention {
  readonly id: string;
  readonly level: "critical" | "warning" | "info";
  readonly text: string;
}

export interface Overview {
  readonly devicesOnline: number;
  readonly devicesTotal: number;
  readonly sessionsToday: number;
  readonly oneTimeToday: number;
  readonly live: readonly LiveSession[];
  readonly organizations: readonly Organization[];
  readonly attention: readonly Attention[];
}

/**
 * Всё, что консоль берёт у remote-service. Пока сервиса нет — работает
 * тестовая реализация (mockApi), потом подменим на настоящую без правки экранов.
 */
export interface RemoteApi {
  getOverview(): Promise<Overview>;
  listDevices(): Promise<Device[]>;
  listSessions(): Promise<SessionRecord[]>;
}
