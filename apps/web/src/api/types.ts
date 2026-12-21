import type { ConsentOverride, DeviceConsent, OrgConsent } from "../domain/consent";
import type { DeskState, TicketTarget } from "../domain/sessions";
import type { Device } from "../domain/devices";
import type { SessionRecord } from "../domain/sessions";
import type { VersionCount } from "../domain/settings";
import type { WallTile } from "../domain/wall";
import type { CmdbItem } from "../domain/cmdb";

/** Откуда пришла запись: из Service Desk, заведена у нас или разовый ПК по коду. */
export type Source = "service-desk" | "own" | "one-time";

/** Тон подсветки в таблицах и плашках. */
export type Tone = "green" | "blue" | "gray" | "red" | "orange";

/** Роль инженера: что ему разрешено, решает сервис. */
export type Role = "engineer" | "senior" | "admin";

export const ROLE_LABELS: Record<Role, string> = { engineer: "Инженер", senior: "Старший", admin: "Админ" };

export interface Profile {
  readonly name: string;
  readonly firstName: string;
  readonly initials: string;
  readonly login: string;
  readonly role: Role;
  /** Откуда учётка: от этого зависит, спишется ли время в заявку. */
  readonly source: "own" | "service-desk";
}

/** Ответ входа через Service Desk: профиль и (если вход из заявки) куда перейти. */
export interface DeskLogin extends Profile {
  readonly next?: string;
}

/** Учётная запись инженера (экран «Инженеры», только для админа). */
export interface Engineer {
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly role: Role;
  readonly active: boolean;
  readonly createdAt: number;
  /** own — заведён в Remote; service-desk — пришёл из деска и меняется только там. */
  readonly source: EngineerSource;
}

export type EngineerSource = "own" | "service-desk";

/** Что показать на экране входа: адрес входа через Service Desk или null, если связка не настроена. */
export interface AuthOptions {
  readonly deskLoginUrl: string | null;
}

export interface NewEngineer {
  readonly login: string;
  readonly name: string;
  readonly role: Role;
  readonly password: string;
}

export interface EngineerChange {
  readonly name?: string;
  readonly role?: Role;
  readonly active?: boolean;
}

/** Организация для выпадашек: id и название. */
export interface OrgRef {
  readonly id: string;
  readonly name: string;
}

export interface GroupRef {
  readonly id: string;
  readonly name: string;
}

export type DeviceKind = "workstation" | "server";

/** Компьютер без организации — лежит в «Неразобранных». */
export interface UnassignedDevice {
  /** Идентификатор записи в сервисе. */
  readonly id: string;
  /** ID компьютера в движке соединения, группами по три. */
  readonly engineId: string;
  readonly name: string;
  readonly user: string;
  readonly os: string;
  readonly online: boolean;
  readonly lastSeen: number;
}

export interface Assignment {
  readonly organizationId: string;
  readonly groupId?: string;
}

/** Правка ПК из карточки: имя, клиент (null — в «Неразобранные») и тип. */
export interface DeviceEdit {
  readonly name: string;
  readonly organizationId: string | null;
  readonly kind: DeviceKind;
}

/** Клиент на экране «Организации»: сколько у него компьютеров и сколько в сети. */
/** Клиент заявки Service Desk в Remote. */
export interface TicketClient {
  /** null — клиент ещё не пришёл из деска (или удалён). */
  readonly organization: OrgRef | null;
  /** Компьютеры клиента; пусто, если клиента нет. */
  readonly devices: readonly Device[];
}

export interface OrgSummary extends OrgRef {
  readonly devices: number;
  readonly online: number;
  readonly source: Source;
}

export interface NewDevice {
  readonly engineId: string;
  readonly name: string;
  readonly organizationId: string;
  readonly kind: DeviceKind;
}

/** Код быстрого подключения, только что выданный сервисом: значение видно один раз. */
export interface IssuedCode {
  readonly id: string;
  readonly value: string;
  readonly ticket?: string;
  readonly expiresAt: number;
}

/** waiting — ждёт клиента; redeemed — клиент ввёл код; expired — истёк; closed — сеанс по коду закрыт. */
export type QuickCodeState = "waiting" | "redeemed" | "expired" | "closed";

/** Состояние своего кода: какой ПК ввёл код в разовой программе. */
export interface QuickCodeStatus {
  readonly id: string;
  readonly state: QuickCodeState;
  /** ID ПК в движке; нет — код ввели не в разовой программе. */
  readonly engineId?: string;
  /** Имя ПК от программы клиента — недоверенный текст, выводить только как текст. */
  readonly hostname?: string;
  readonly sessionId?: string;
  /** ID уже есть в системе — как ПК записан у нас. */
  readonly registeredAs?: { readonly name: string; readonly organizationName?: string };
}

/** Что сервис даёт для прямого подключения к привязанному ПК. */
export interface DirectConnectOptions {
  readonly ticket?: string;
  readonly unattended?: boolean;
}

/** Служебный пропуск: одноразовый, живёт 2 минуты; инженеру не показывается. */
export interface DirectPass {
  /** ID компьютера в движке соединения, только цифры. */
  readonly engineId: string;
  /** «invite:<8 символов>» — уходит просмотрщику через sessionStorage. */
  readonly pass: string;
  readonly expiresAt: number;
  /** Сеанс, который сервис открыл вместе с выдачей пропуска. */
  readonly sessionId: string;
  /** На ПК появится окно «Разрешить / Отклонить» — подключение ждёт ответа пользователя. */
  readonly consentRequired: boolean;
}

/** Строка журнала действий. */
export interface JournalRecord {
  readonly id: string;
  readonly at: number;
  readonly engineer: string;
  readonly action: string;
  readonly ip?: string;
}

/** Связь с Service Desk: без неё сервис работает сам по себе. */
export interface Integration {
  /** Переходник деска хоть раз приходил с верным ключом. */
  readonly connected: boolean;
  /** Связка включена администратором: клиенты — только из деска. */
  readonly enabled: boolean;
  readonly lastSyncAt?: number;
  readonly pendingOutbox: number;
  readonly lastError?: string;
}

export interface Organization {
  readonly name: string;
  readonly devices: number;
  readonly online: number;
  readonly sessionsPerMonth: number;
  readonly source: Source;
}

export interface LiveSession {
  readonly id: string;
  readonly deviceId: string;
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
  /** Куда ведёт ссылка «привязать», «обновить»… */
  readonly action?: { readonly label: string; readonly to: string };
}

/** Код быстрого подключения, который ещё ждёт клиента. */
export interface WaitingCode {
  readonly id?: string;
  /** Значение кода сервис отдаёт один раз; если код выдан не здесь — показываем точки. */
  readonly value: string;
  readonly ticket?: string;
  readonly expiresAt: number;
}

export interface Overview {
  readonly devicesOnline: number;
  readonly devicesTotal: number;
  readonly sessionsToday: number;
  readonly minutesToday: number;
  readonly noTicketToday: number;
  readonly oneTimeToday: number;
  readonly live: readonly LiveSession[];
  readonly organizations: readonly Organization[];
  readonly attention: readonly Attention[];
  readonly waitingCodes: readonly WaitingCode[];
}

export type Route = "p2p" | "turn" | "none";

export interface DeviceDetails extends Device {
  /** Адрес в сети клиента. */
  readonly ip?: string;
  readonly route: Route;
  readonly latencyMs?: number;
  /** Можно ли привязать к карточке оборудования: только ПК клиента из Service Desk. */
  readonly cmdbLinkable?: boolean;
  readonly agent: string;
  readonly ticket?: { readonly id: string; readonly title: string };
  readonly recent: readonly { readonly when: string; readonly engineer: string; readonly durationMin: number; readonly recorded: boolean }[];
  /** Согласие пользователя ПК; нет — ПК не привязан к клиенту, правило не действует. */
  readonly consent?: DeviceConsent;
  /** Для окна «Изменить»: id клиента в сервисе (нет — ПК в «Неразобранных») и тип. */
  readonly organizationId?: string;
  readonly kind?: DeviceKind;
}

export type RecordingEventKind = "consent" | "action" | "script" | "snapshot" | "file" | "end";

export interface Recording {
  readonly sessionId: string;
  readonly durationSec: number;
  readonly events: readonly { readonly atSec: number; readonly kind: RecordingEventKind; readonly text: string }[];
}

export interface ChatMessage {
  readonly from: "client" | "engineer";
  readonly text: string;
}

/** Всё, что показывает окно сеанса (кроме самого видео). */
export interface SessionWindow {
  readonly deviceId: string;
  readonly name: string;
  readonly user: string;
  readonly org: string;
  /** Карточка оборудования в деске коротко («№512 · БУХ-03»), если ПК привязан. */
  readonly cmdb?: string;
  readonly engineer: string;
  readonly startedAt: number;
  readonly monitors: number;
  readonly recording: boolean;
  readonly channel: {
    readonly route: Route;
    readonly latencyMs: number;
    readonly codec: string;
    readonly resolution: string;
    readonly fps: number;
    readonly mbps: number;
    readonly encryption: string;
  };
  readonly ticket?: {
    readonly id: string;
    readonly title: string;
    readonly checklist: readonly { readonly text: string; readonly done: boolean }[];
    readonly hint?: string;
  };
  readonly system: readonly { readonly label: string; readonly value: string; readonly warn?: boolean }[];
  readonly chat: readonly ChatMessage[];
  readonly scripts: readonly { readonly name: string; readonly shell: string }[];
  /** Служебный пропуск для прямого подключения: страница сразу передаёт его просмотрщику и убирает. */
  readonly directPass?: string;
  /** Почему подключение идёт по паролю, хотя ПК в системе (например, сервис отказал в пропуске). */
  readonly notice?: string;
}

/** Минуты считает сервис; от консоли — только заметка инженера. */
export interface EndSessionOptions {
  readonly note: string;
}

/** Что сервис ответил на завершение: сеанс и что будет с итогом для деска. */
export interface EndedSession {
  readonly sessionId: string;
  readonly deskState: DeskState;
}

export interface WallData {
  readonly org: string;
  readonly groups: readonly string[];
  readonly tiles: readonly WallTile[];
  /** Общий канал на всю стену. */
  readonly channelMbps: number;
}

/** Ячейка таблицы правил: текст и подсветка. */
export interface Cell {
  readonly text: string;
  readonly tone?: Tone;
}

export interface Policy {
  readonly org: string;
  readonly summary: string;
  readonly cells: readonly Cell[];
}

export interface SecurityOption {
  readonly id: string;
  readonly label: string;
  readonly enabled: boolean;
}

export interface ServerStatus {
  readonly name: string;
  readonly state: "ok" | "warning" | "down";
  readonly detail: string;
}

export interface Settings {
  readonly policyColumns: readonly string[];
  readonly policies: readonly Policy[];
  readonly roles: readonly string[];
  readonly permissions: readonly { readonly label: string; readonly code: string; readonly values: readonly Cell[] }[];
  readonly security: readonly SecurityOption[];
  readonly retention: { readonly recordingsDays: number; readonly journalYears: number };
  readonly installer: { readonly command: string; readonly latest: string; readonly versions: readonly VersionCount[] };
  readonly servers: readonly ServerStatus[];
  readonly routesToday: { readonly direct: number; readonly relay: number };
}

/**
 * Всё, что консоль берёт у remote-service. Настоящая реализация — httpApi,
 * тестовая (mockApi) — для тестов и разработки.
 */
export interface RemoteApi {
  getProfile(): Promise<Profile>;
  getIntegration(): Promise<Integration>;
  /** Включить связку с деском (только администратор). Возвращает, сколько ручных клиентов и ПК затронуто. */
  enableIntegration(): Promise<{ removedOrganizations: number; movedDevices: number }>;
  getOverview(): Promise<Overview>;
  listDevices(): Promise<Device[]>;
  getDevice(id: string): Promise<DeviceDetails>;
  listSessions(): Promise<SessionRecord[]>;
  getRecording(sessionId: string): Promise<Recording>;
  /** requestPass: false — пропуск уже передан просмотрщику (карточка «Подключиться»), второй не просить. */
  /** requestPass: false — пропуск уже передан просмотрщику (карточка «Подключиться»), второй не просить; ticket — номер заявки деска. */
  getSessionWindow(deviceId: string, options?: { readonly requestPass?: boolean; readonly ticket?: number }): Promise<SessionWindow>;
  endSession(deviceId: string, options: EndSessionOptions): Promise<EndedSession>;
  /** Привязать закрытый сеанс к заявке Service Desk: номер существующей или «создать заявку». */
  bindSessionTicket(sessionId: string, target: TicketTarget): Promise<void>;
  getWall(org?: string): Promise<WallData>;
  getSettings(): Promise<Settings>;
  setSecurityOption(id: string, enabled: boolean): Promise<SecurityOption>;

  login(login: string, password: string): Promise<Profile>;
  getAuthOptions(): Promise<AuthOptions>;
  /** Вход по одноразовому пропуску из Service Desk. */
  loginWithDesk(ticket: string): Promise<DeskLogin>;
  logout(): Promise<void>;

  listEngineers(): Promise<Engineer[]>;
  createEngineer(engineer: NewEngineer): Promise<Engineer>;
  updateEngineer(id: string, change: EngineerChange): Promise<Engineer>;
  setEngineerPassword(id: string, password: string): Promise<void>;

  listOrganizations(): Promise<OrgRef[]>;
  createOrganization(name: string): Promise<OrgRef>;
  listGroups(organizationId: string): Promise<GroupRef[]>;
  /** Клиенты со счётчиками компьютеров (экран «Организации»). */
  listOrgSummaries(): Promise<OrgSummary[]>;
  /** Клиент заявки по uuid клиента в деске и его компьютеры (страница «Подключение по заявке»). */
  getTicketClient(companyId: string): Promise<TicketClient>;
  renameOrganization(id: string, name: string): Promise<OrgRef>;
  /** Удаляет клиента; его компьютеры уходят в «Неразобранные». Возвращает, сколько их ушло. */
  deleteOrganization(id: string): Promise<number>;

  /** Клиенты и их правило «спрашивать разрешение» (менять может только админ). */
  listOrganizationConsent(): Promise<OrgConsent[]>;
  setOrganizationConsent(organizationId: string, askConsent: boolean): Promise<OrgConsent>;
  /** deviceId — ID компьютера в движке, как во всех экранах. */
  setDeviceConsent(deviceId: string, override: ConsentOverride): Promise<DeviceConsent>;

  listUnassigned(): Promise<UnassignedDevice[]>;
  assignDevice(id: string, assignment: Assignment): Promise<void>;
  addDevice(device: NewDevice): Promise<void>;
  /** deviceId — ID компьютера в движке, как во всех экранах. */
  updateDevice(deviceId: string, edit: DeviceEdit): Promise<void>;
  /** Убирает ПК из списков; история сеансов остаётся. Вернуть — «Добавить ПК по ID». */
  deleteDevice(deviceId: string): Promise<void>;
  /** Карточки оборудования клиента этого ПК (deviceId — ID компьютера в движке). */
  listCmdbItems(deviceId: string): Promise<CmdbItem[]>;
  /** Привязать ПК к карточке оборудования (null — отвязать). */
  setDeviceCmdb(deviceId: string, cmdbItemId: string | null): Promise<void>;
  /** ID компьютера в движке по id ПК в сервисе (ссылка из деска); нет такого — null. */
  findDeviceById(serviceId: string): Promise<string | null>;

  createQuickCode(ticket?: string): Promise<IssuedCode>;
  getQuickCode(id: string): Promise<QuickCodeStatus>;
  /** «Открыть сеанс» с ПК, где ввели код: пропуск всегда с окном «Разрешить» у клиента. */
  connectQuickCode(id: string): Promise<DirectPass>;

  /** id устройства в сервисе, если ПК с таким ID в движке привязан к организации; иначе null. */
  findLinkedDevice(engineId: string): Promise<string | null>;
  /** Пропуск для прямого подключения (deviceId — id устройства в сервисе). */
  connectDirect(deviceId: string, options?: DirectConnectOptions): Promise<DirectPass>;
  listJournal(): Promise<JournalRecord[]>;
}
