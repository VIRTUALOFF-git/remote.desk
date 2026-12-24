import type { cmdbItems, ConsentOverride, devices, organizations } from "../db/schema";
import type { Rules } from "../rules/rules";

/** Устройство «в сети», если отмечалось не раньше чем 2 минуты назад. */
export const ONLINE_WINDOW_MS = 2 * 60 * 1000;

export function onlineSince(now: Date): Date {
  return new Date(now.getTime() - ONLINE_WINDOW_MS);
}

/** Итог для ПК: спрашивать ли разрешение у пользователя; настройка в карточке ПК сильнее правила. */
export function resolveAskConsent(override: ConsentOverride, rules: Pick<Rules, "askConsent">): boolean {
  if (override === "ask") return true;
  if (override === "skip") return false;
  return rules.askConsent;
}

/** ПК защищён правилами: сервер, запрос согласия (карточка ПК сильнее правил клиента) или запрет файлов. */
export function isProtected(
  device: { readonly kind: "workstation" | "server"; readonly consentOverride: ConsentOverride },
  rules: Pick<Rules, "askConsent" | "filesAllowed">,
): boolean {
  return device.kind === "server" || !rules.filesAllowed || resolveAskConsent(device.consentOverride, rules);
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
  /** uuid клиента в Service Desk (только у клиентов из деска), иначе null. */
  readonly externalId: string | null;
  /** Действующие правила клиента (свои или общие): серверы без присмотра и согласие. */
  readonly consentMode: "always" | "unattended-servers";
  readonly askConsent: boolean;
  /** Свои правила или защищённые ПК: удалить может только администратор. */
  readonly protected: boolean;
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

/** Карточка оборудования в деске, к которой привязан ПК (коротко — для списков и окна сеанса). */
export interface DeviceCmdbView {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
}

type CmdbItemRow = typeof cmdbItems.$inferSelect;

/** Карточка клиента для окна выбора: к какому ПК уже привязана (null — свободна). */
export interface CmdbItemView {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
  readonly linkedDevice: { readonly id: string; readonly name: string } | null;
}

export function toCmdbItemView(item: CmdbItemRow, linked: { id: string | null; name: string | null }): CmdbItemView {
  return {
    id: item.id,
    name: item.name,
    cardNo: item.cardNo,
    serialNumber: item.serialNumber,
    model: item.model,
    typeName: item.typeName,
    contactName: item.contactName,
    linkedDevice: linked.id !== null && linked.name !== null ? { id: linked.id, name: linked.name } : null,
  };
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
  readonly consentOverride: ConsentOverride;
  /** Вычисленный итог: спрашивать ли разрешение при прямом подключении. */
  readonly askConsent: boolean;
  /** Защищён правилами клиента: вывести из клиента или удалить может только администратор. */
  readonly protected: boolean;
  /** Файлы: разрешены, запрещены, запрет не действует (старая программа) или сервер соединения его ещё не подтвердил. */
  readonly files: "allowed" | "denied" | "update-program" | "unconfirmed";
  /** Карточка оборудования в деске; null — не привязан. */
  readonly cmdb: DeviceCmdbView | null;
}

export interface Counts {
  readonly devices: number;
  readonly online: number;
  /** Защищены при любых правилах: серверы и «всегда спрашивать» в карточке. */
  readonly locked: number;
  /** Рабочие станции «как у клиента»: защищены, когда правила требуют согласия. */
  readonly inheriting: number;
}

export const NO_COUNTS: Counts = { devices: 0, online: 0, locked: 0, inheriting: 0 };

export function toOrganizationView(row: OrganizationRow, counts: Counts, rules: Rules, ownRules: boolean): OrganizationView {
  return {
    id: row.id,
    name: row.name,
    source: row.source,
    externalId: row.source === "service-desk" ? row.externalId : null,
    consentMode: rules.serversUnattended ? "unattended-servers" : "always",
    askConsent: rules.askConsent,
    protected: ownRules || counts.locked > 0 || (rules.askConsent && counts.inheriting > 0) || (!rules.filesAllowed && counts.devices > 0),
    archived: row.archived,
    devices: counts.devices,
    online: counts.online,
  };
}

export interface DeviceWithNames {
  readonly device: DeviceRow;
  readonly organizationName: string | null;
  readonly groupName: string | null;
  readonly cmdbName: string | null;
  readonly cmdbCardNo: number | null;
  readonly cmdbSerial: string | null;
}

function filesState(rules: Pick<Rules, "filesAllowed">, supported: boolean | null): DeviceView["files"] {
  if (rules.filesAllowed) return "allowed";
  if (supported === null) return "unconfirmed";
  return supported ? "denied" : "update-program";
}

export function toDeviceView(row: DeviceWithNames, now: Date, rules: Rules): DeviceView {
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
    consentOverride: d.consentOverride,
    askConsent: resolveAskConsent(d.consentOverride, rules),
    protected: d.organizationId !== null && isProtected(d, rules),
    files: filesState(rules, d.fileBanSupported),
    cmdb:
      d.cmdbItemId !== null && row.cmdbName !== null
        ? { id: d.cmdbItemId, name: row.cmdbName, cardNo: row.cmdbCardNo, serialNumber: row.cmdbSerial }
        : null,
  };
}
