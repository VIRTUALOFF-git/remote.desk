/**
 * Что присылает remote-service — ровно по договору API
 * (docs/specs/2026-12-14-remote-service-api.md). Время — строки ISO 8601.
 */
import type { ConsentOverride } from "../domain/consent";
import type { DeskState } from "../domain/sessions";
import type { DeviceKind, Role } from "./types";

export interface ServerEngineer {
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly role: Role;
  /** Откуда учётка; старый сервис поля не отдаёт. */
  readonly source?: "own" | "service-desk";
}

/** `POST /auth/desk`: учётка и адрес перехода (null — на главную). */
export interface ServerDeskLogin extends ServerEngineer {
  readonly next?: string | null;
}

export interface ServerEngineerView extends ServerEngineer {
  readonly active: boolean;
  readonly createdAt: string;
  readonly source: "own" | "service-desk";
}

export interface ServerAuthOptions {
  readonly deskLoginUrl: string | null;
}

export interface ServerOrganization {
  readonly id: string;
  readonly name: string;
  readonly source: "own" | "service-desk";
  /** uuid клиента в Service Desk (только у клиентов из деска), иначе null. */
  readonly externalId: string | null;
  /** Действующие правила клиента — свои или общие: серверы без присмотра и согласие. */
  readonly consentMode: "always" | "unattended-servers";
  readonly askConsent: boolean;
  /** Свои правила или защищённые ПК; у старого сервиса поля нет. */
  readonly protected?: boolean;
  readonly archived: boolean;
  readonly devices: number;
  readonly online: number;
}

export interface ServerGroup {
  readonly id: string;
  readonly organizationId: string;
  readonly name: string;
  readonly devices: number;
}

export interface ServerCmdbCard {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
}

export interface ServerCmdbItem extends ServerCmdbCard {
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
  readonly linkedDevice: { readonly id: string; readonly name: string } | null;
}

export interface ServerDevice {
  /** Файлы по правилам клиента; у старого сервиса поля нет. */
  readonly files?: "allowed" | "denied" | "update-program" | "unconfirmed";
  readonly id: string;
  readonly engineId: string;
  readonly name: string;
  readonly userName: string | null;
  readonly os: string | null;
  readonly agentVersion: string | null;
  readonly kind: DeviceKind;
  readonly organizationId: string | null;
  readonly organizationName: string | null;
  readonly groupId: string | null;
  readonly groupName: string | null;
  readonly source: "agent" | "manual";
  readonly online: boolean;
  readonly lastSeenAt: string | null;
  readonly consentOverride: ConsentOverride;
  /** Итог, посчитанный сервисом: спрашивать ли разрешение. */
  readonly askConsent: boolean;
  /** Защищён правилами (сервер или запрос согласия); у старого сервиса поля нет. */
  readonly protected?: boolean;
  /** Карточка оборудования в деске; у старого сервиса поля нет. */
  readonly cmdb?: ServerCmdbCard | null;
}

export interface ServerSession {
  readonly id: string;
  readonly deviceId: string | null;
  readonly deviceName: string | null;
  readonly organizationName: string | null;
  readonly engineerId: string;
  readonly engineerName: string;
  readonly kind: "agent" | "one-time";
  readonly ticket: string | null;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly billMinutes: number | null;
  readonly note: string | null;
  readonly deskState: DeskState;
  readonly deskError: string | null;
  readonly billCapped: boolean;
  /** Начат вне рабочих часов по правилам клиента; null — сеанс до правил, у старого сервиса поля нет. */
  readonly outsideHours?: boolean | null;
}

/** `GET /servers/status`. */
export interface ServerStatusReply {
  readonly engine: "ok" | "down" | "not-configured";
  readonly devicesOnline: number;
  readonly devicesTotal: number;
  readonly checkedAt: string;
}

/** Ответ POST /devices/:id/connect: служебный пропуск и открытый вместе с ним сеанс. */
export interface ServerDirectPass {
  readonly engineId: string;
  readonly pass: string;
  readonly expiresAt: string;
  readonly session: ServerSession;
  /** На ПК появится окно «Разрешить / Отклонить». */
  readonly consentRequired: boolean;
}

export interface ServerIssuedCode {
  readonly id: string;
  readonly code: string;
  readonly ticket: string | null;
  readonly expiresAt: string;
}

export interface ServerActiveCode {
  readonly id: string;
  readonly ticket: string | null;
  readonly expiresAt: string;
}

export interface ServerJournalEntry {
  readonly id: string;
  readonly at: string;
  readonly engineerId: string | null;
  readonly engineerName: string | null;
  readonly action: string;
  readonly targetType: string | null;
  readonly targetId: string | null;
  readonly details: unknown;
  readonly ip: string | null;
}

/** `GET /quick-codes/:id`. */
export interface ServerQuickCodeStatus {
  readonly id: string;
  readonly ticket: string | null;
  readonly expiresAt: string;
  readonly state: "waiting" | "redeemed" | "expired" | "closed";
  readonly engineId: string | null;
  readonly hostname: string | null;
  readonly sessionId: string | null;
  readonly registeredAs: { readonly name: string; readonly organizationName: string | null } | null;
}

/** `POST /quick-codes/:id/connect`. */
export interface ServerQuickPass {
  readonly engineId: string;
  readonly pass: string;
  readonly expiresAt: string;
  readonly sessionId: string;
  readonly consentRequired: true;
}
