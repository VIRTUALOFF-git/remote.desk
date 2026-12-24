import type { DeviceConsent } from "../domain/consent";
/**
 * Перевод ответов remote-service в типы, которые показывают экраны консоли.
 * Здесь только чистые функции: без запросов, время передаётся снаружи.
 */
import { cmdbShortLabel, type CmdbItem } from "../domain/cmdb";
import type { AccessMode, Device } from "../domain/devices";
import { formatEngineId } from "../domain/engineId";
import { plural } from "../domain/plural";
import { whenLabel, type SessionRecord } from "../domain/sessions";
import type { ServerActiveCode, ServerCmdbItem, ServerDevice, ServerEngineer, ServerEngineerView, ServerJournalEntry, ServerOrganization, ServerSession } from "./serverTypes";
import type { Attention, DeviceDetails, Engineer, JournalRecord, LiveSession, Overview, Profile, SessionWindow, UnassignedDevice, WaitingCode } from "./types";

const MINUTE = 60_000;

/** Так называется «организация» устройств, которые ещё не разложили. */
export const UNASSIGNED_ORG = "Неразобранные";
const NO_GROUP = "Без группы";
const ONE_TIME_PC = "Разовый ПК";
const HIDDEN_CODE = "••••••";

const time = (value: string | null): number => (value ? Date.parse(value) : 0);

export function toProfile({ name, login, role, source }: ServerEngineer): Profile {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word[0].toUpperCase()).join("") || "?";
  return { name, firstName: words[0] ?? name, initials, login, role, source: source === "service-desk" ? "service-desk" : "own" };
}

export function toEngineer({ id, login, name, role, active, createdAt, source }: ServerEngineerView): Engineer {
  return { id, login, name, role, active, createdAt: time(createdAt), source: source === "service-desk" ? "service-desk" : "own" };
}

/** Без присмотра — только к серверам организаций, где это разрешено правилом. */
export function accessOf(device: Pick<ServerDevice, "kind">, organization: Pick<ServerOrganization, "consentMode"> | undefined): AccessMode {
  return device.kind === "server" && organization?.consentMode === "unattended-servers" ? "unattended" : "consent";
}

export function toDevice(device: ServerDevice, organization: ServerOrganization | undefined, busy: boolean): Device {
  return {
    id: formatEngineId(device.engineId),
    name: device.name,
    org: device.organizationName ?? UNASSIGNED_ORG,
    user: device.userName ?? "",
    os: device.os ?? "",
    online: device.online,
    busy,
    access: accessOf(device, organization),
    team: device.groupName ?? NO_GROUP,
    lastSeen: time(device.lastSeenAt),
    ...(device.protected ? { protected: true } : {}),
    ...(device.cmdb ? { cmdb: device.cmdb } : {}),
  };
}

function durationMin(session: ServerSession, now: number): number {
  const end = session.endedAt ? time(session.endedAt) : now;
  return Math.max(0, Math.round((end - time(session.startedAt)) / MINUTE));
}

export function consentOf(device: Pick<ServerDevice, "consentOverride" | "askConsent">): DeviceConsent {
  return { override: device.consentOverride, ask: device.askConsent };
}

/** Карточка устройства: адреса, маршрута и связи с Service Desk сервис пока не знает. */
export function toDetails(device: ServerDevice, organization: ServerOrganization | undefined, recent: readonly ServerSession[], busy: boolean, now: number): DeviceDetails {
  return {
    ...toDevice(device, organization, busy),
    route: "none",
    agent: device.agentVersion ?? "нет данных",
    ...(device.organizationId ? { consent: consentOf(device), organizationId: device.organizationId } : {}),
    ...(device.files && device.files !== "allowed" ? { fileBan: device.files } : {}),
    kind: device.kind,
    cmdbLinkable: organization?.source === "service-desk",
    recent: recent.map((session) => ({
      when: whenLabel(time(session.startedAt), now),
      engineer: session.engineerName,
      durationMin: durationMin(session, now),
      recorded: false,
    })),
  };
}

export function toUnassigned(device: ServerDevice): UnassignedDevice {
  return {
    id: device.id,
    engineId: formatEngineId(device.engineId),
    name: device.name,
    user: device.userName ?? "",
    os: device.os ?? "",
    online: device.online,
    lastSeen: time(device.lastSeenAt),
  };
}

/** Записей экрана и признака «без присмотра» в ответе сервиса пока нет. */
export function toSessionRecord(session: ServerSession, now: number): SessionRecord {
  return {
    id: session.id,
    startedAt: time(session.startedAt),
    durationMin: durationMin(session, now),
    engineer: session.engineerName,
    device: session.deviceName ?? ONE_TIME_PC,
    org: session.organizationName ?? "",
    ticket: session.ticket ?? undefined,
    unattended: false,
    recorded: false,
    note: session.note ?? undefined,
    ...(session.endedAt ? {} : { live: true }),
    deskState: session.deskState,
    ...(session.deskError ? { deskError: session.deskError } : {}),
    ...(session.billMinutes !== null ? { billMinutes: session.billMinutes } : {}),
    billCapped: session.billCapped,
    ...(typeof session.outsideHours === "boolean" ? { outsideHours: session.outsideHours } : {}),
  };
}

export function toJournalRecord(entry: ServerJournalEntry): JournalRecord {
  return { id: entry.id, at: time(entry.at), engineer: entry.engineerName ?? "система", action: entry.action, ip: entry.ip ?? undefined };
}

const startOfDay = (at: number): number => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

const startOfMonth = (at: number): number => {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
};

/** С какого момента брать сеансы для главной: с начала месяца. */
export const monthStart = (now: number): string => new Date(startOfMonth(now)).toISOString();

export interface OverviewSources {
  readonly devices: readonly ServerDevice[];
  readonly organizations: readonly ServerOrganization[];
  /** Сеансы с начала месяца. */
  readonly sessions: readonly ServerSession[];
  readonly codes: readonly ServerActiveCode[];
  /** Значения кодов, выданных в этой вкладке: сервис второй раз их не покажет. */
  readonly knownCodes: ReadonlyMap<string, string>;
  readonly now: number;
}

function liveOf(session: ServerSession, devices: readonly ServerDevice[], organizations: readonly ServerOrganization[]): LiveSession {
  const device = devices.find((d) => d.id === session.deviceId);
  const organization = organizations.find((o) => o.name === session.organizationName);
  return {
    id: session.id,
    deviceId: device ? formatEngineId(device.engineId) : "",
    device: session.deviceName ?? ONE_TIME_PC,
    org: session.organizationName ?? "",
    engineer: session.engineerName,
    ticket: session.ticket ?? undefined,
    source: session.kind === "one-time" ? "one-time" : (organization?.source ?? "own"),
    startedAt: time(session.startedAt),
  };
}

function attentionOf(noTicket: number, unassigned: number): Attention[] {
  const items: Attention[] = [];
  if (noTicket > 0) {
    const text = `${noTicket} ${plural(noTicket, ["сеанс", "сеанса", "сеансов"])} сегодня без заявки`;
    items.push({ id: "no-ticket", level: "critical", text, action: { label: "привязать", to: "/sessions" } });
  }
  if (unassigned > 0) {
    const text = `${unassigned} ${plural(unassigned, ["устройство ждёт", "устройства ждут", "устройств ждут"])} разбора`;
    items.push({ id: "unassigned", level: "warning", text, action: { label: "разобрать", to: "/unassigned" } });
  }
  return items;
}

function waitingOf(code: ServerActiveCode, knownCodes: ReadonlyMap<string, string>): WaitingCode {
  return { id: code.id, value: knownCodes.get(code.id) ?? HIDDEN_CODE, ticket: code.ticket ?? undefined, expiresAt: time(code.expiresAt) };
}

/** Главная: всё считается из настоящих устройств, сеансов и кодов. */
export function buildOverview({ devices, organizations, sessions, codes, knownCodes, now }: OverviewSources): Overview {
  const today = sessions.filter((s) => time(s.startedAt) >= startOfDay(now));
  const month = sessions.filter((s) => time(s.startedAt) >= startOfMonth(now));
  const noTicketToday = today.filter((s) => !s.ticket).length;
  return {
    devicesOnline: devices.filter((d) => d.online).length,
    devicesTotal: devices.length,
    sessionsToday: today.length,
    minutesToday: today.reduce((sum, s) => sum + durationMin(s, now), 0),
    noTicketToday,
    oneTimeToday: today.filter((s) => s.kind === "one-time").length,
    live: sessions.filter((s) => !s.endedAt).map((s) => liveOf(s, devices, organizations)),
    organizations: organizations
      .filter((o) => !o.archived)
      .map((o) => ({ name: o.name, devices: o.devices, online: o.online, sessionsPerMonth: month.filter((s) => s.organizationName === o.name).length, source: o.source })),
    attention: attentionOf(noTicketToday, devices.filter((d) => d.organizationId === null).length),
    waitingCodes: codes.map((code) => waitingOf(code, knownCodes)),
  };
}

export interface WindowSources {
  readonly device: ServerDevice;
  readonly organization: ServerOrganization | undefined;
  readonly session: ServerSession;
  readonly engineer: string;
}

/**
 * Окно сеанса. Канал, чат и скрипты пришлёт движок соединения, когда окно
 * подключим к нему; до тех пор — честные «нет данных».
 */
export function sessionWindowOf({ device, organization, session, engineer }: WindowSources): SessionWindow {
  return {
    deviceId: formatEngineId(device.engineId),
    name: device.name,
    user: device.userName ?? "",
    org: device.organizationName ?? UNASSIGNED_ORG,
    ...(device.cmdb ? { cmdb: cmdbShortLabel(device.cmdb) } : {}),
    engineer,
    startedAt: time(session.startedAt),
    monitors: 1,
    recording: false,
    channel: { route: "none", latencyMs: 0, codec: "—", resolution: "—", fps: 0, mbps: 0, encryption: "—" },
    ticket: session.ticket ? { id: session.ticket, title: "Описание заявки появится после подключения Service Desk", checklist: [] } : undefined,
    system: [
      { label: "Система", value: device.os ?? "нет данных" },
      { label: "Агент", value: device.agentVersion ?? "нет данных" },
      { label: "Организация", value: organization?.name ?? UNASSIGNED_ORG },
    ],
    chat: [],
    scripts: [],
  };
}

export function toCmdbItem(item: ServerCmdbItem): CmdbItem {
  return {
    id: item.id,
    name: item.name,
    cardNo: item.cardNo,
    serialNumber: item.serialNumber,
    model: item.model,
    typeName: item.typeName,
    contactName: item.contactName,
    linkedTo: item.linkedDevice?.name ?? null,
  };
}
