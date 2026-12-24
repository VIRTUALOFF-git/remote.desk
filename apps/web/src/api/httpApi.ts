/**
 * Настоящая реализация RemoteApi поверх remote-service
 * (договор: docs/specs/2026-12-14-remote-service-api.md).
 * Тестовой реализацией не пользуется: чего в сервисе нет, того в боевой консоли нет.
 */
import { deskLoginLink } from "../domain/auth";
import { describeDirectFailure, isLinkedDevice, isTicketRequired } from "../domain/directConnect";
import { formatEngineId, normalizeEngineId, sameEngineId } from "../domain/engineId";
import type { OrgRules, RulesOverview, VersionedRules } from "../domain/rules";
import { ApiError, createHttp, type HttpOptions } from "./http";
import {
  buildOverview,
  consentOf,
  monthStart,
  sessionWindowOf,
  toCmdbItem,
  toDetails,
  toDevice,
  toEngineer,
  toJournalRecord,
  toProfile,
  toSessionRecord,
  toUnassigned,
} from "./httpMappers";
import type {
  ServerActiveCode,
  ServerAuthOptions,
  ServerCmdbItem,
  ServerDeskLogin,
  ServerDevice,
  ServerDirectPass,
  ServerEngineer,
  ServerEngineerView,
  ServerGroup,
  ServerIssuedCode,
  ServerJournalEntry,
  ServerOrganization,
  ServerSession,
  ServerStatusReply,
} from "./serverTypes";
import type { ServerQuickCodeStatus, ServerQuickPass } from "./serverTypes";
import type { DirectConnectOptions, DirectPass, PermissionTable, QuickCodeStatus, RemoteApi, Role, SessionWindow } from "./types";

export interface HttpApiOptions extends HttpOptions {
  readonly clock?: () => number;
}

/** Сколько сеансов просить за раз: столько разрешает сервис. */
const PAGE = 200;
const RECENT_PER_DEVICE = 5;
const OWN_SESSIONS_LOOKUP = 20;
const UNATTENDED_ROLES: readonly Role[] = ["senior", "admin"];

const seg = (value: string): string => encodeURIComponent(value);
const isOpen = (session: ServerSession): boolean => !session.endedAt;

interface Located {
  readonly device: ServerDevice;
  readonly organization: ServerOrganization | undefined;
}

function toQuickCodeStatus(status: ServerQuickCodeStatus): QuickCodeStatus {
  return {
    id: status.id,
    state: status.state,
    engineId: status.engineId ?? undefined,
    hostname: status.hostname ?? undefined,
    sessionId: status.sessionId ?? undefined,
    registeredAs: status.registeredAs
      ? { name: status.registeredAs.name, organizationName: status.registeredAs.organizationName ?? undefined }
      : undefined,
  };
}

function toDirectPass(issued: ServerDirectPass): DirectPass {
  return {
    engineId: issued.engineId.replace(/[\s-]+/g, ""),
    pass: issued.pass,
    expiresAt: Date.parse(issued.expiresAt),
    sessionId: issued.session.id,
    consentRequired: issued.consentRequired === true,
  };
}

export function createHttpApi({ clock = Date.now, ...options }: HttpApiOptions = {}): RemoteApi {
  /** Значения кодов, выданных в этой вкладке: сервис показывает код только один раз. */
  const knownCodes = new Map<string, string>();
  /** Какой сеанс открыт из окна сеанса для компьютера (ключ — ID компьютера). */
  const openSessions = new Map<string, string>();
  /** Выход или истёкший вход: то, что помнили для прежнего инженера, следующему не достаётся. */
  const forget = () => {
    knownCodes.clear();
    openSessions.clear();
  };
  const http = createHttp({
    ...options,
    onUnauthorized: () => {
      forget();
      options.onUnauthorized?.();
    },
  });
  /** Окно, которое уже открывается: повторный запрос не заводит второй сеанс. */
  const opening = new Map<string, Promise<SessionWindow>>();

  const me = () => http.get<ServerEngineer>("/auth/me");
  const devices = () => http.get<ServerDevice[]>("/devices");
  const organizations = () => http.get<ServerOrganization[]>("/organizations");

  /** Экраны знают компьютер по его ID в движке соединения, сервис — по своему id. */
  const locate = async (engineId: string): Promise<Located> => {
    const [list, orgs] = await Promise.all([devices(), organizations()]);
    const device = list.find((d) => sameEngineId(d.engineId, engineId));
    if (!device) throw new ApiError(404, "Компьютер не найден");
    return { device, organization: orgs.find((o) => o.id === device.organizationId) };
  };

  const findOwnOpenSession = async (deviceId: string, engineerId: string): Promise<ServerSession | undefined> => {
    const sessions = await http.get<ServerSession[]>("/sessions", { deviceId, engineerId, limit: OWN_SESSIONS_LOOKUP });
    return sessions.find((s) => isOpen(s) && s.engineerId === engineerId);
  };

  /** Номер заявки для тела запроса: только если он есть. */
  const ticketField = (ticket: number | undefined) => (ticket ? { ticket: String(ticket) } : {});

  /** Пропуск для прямого подключения; ошибки — понятным текстом с тем же кодом ответа. */
  const issuePass = async (deviceId: string, options: DirectConnectOptions = {}): Promise<ServerDirectPass> => {
    try {
      return await http.post<ServerDirectPass>(`/devices/${seg(deviceId)}/connect`, options);
    } catch (error) {
      if (error instanceof ApiError && error.status !== 404) throw new ApiError(error.status, describeDirectFailure(error).message, error.code);
      throw error;
    }
  };

  /**
   * Привязанный ПК открываем по пропуску (он же открывает сеанс). Отказ 403, 503 или 409 по причине
   * не «не в сети» — обычный сеанс с плашкой «введите пароль»; старый сервис без прямого
   * подключения (404) — обычный сеанс без плашки. «Не в сети» и 429 — окно ошибки,
   * «нужен номер заявки» — окно «Номер заявки».
   */
  const startDirect = async (
    device: ServerDevice,
    unattended: boolean,
    existing: ServerSession | undefined,
    ticket: number | undefined,
  ): Promise<{ session: ServerSession; directPass?: string; notice?: string } | null> => {
    try {
      // Сервис при своём открытом сеансе выдаёт пропуск в него же, второй сеанс не открывает.
      const issued = await issuePass(device.id, { unattended, ...ticketField(ticket) });
      return { session: issued.session, directPass: issued.pass };
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 404) return null;
      // Нет права, сервер соединения не готов или не знает ПК — обычный сеанс, инженер вводит пароль.
      if (!describeDirectFailure(error).askPassword) throw error;
      return { session: existing ?? (await startSession(device.id, unattended, ticket)), notice: error.message };
    }
  };

  const startSession = (deviceId: string, unattended: boolean | undefined, ticket?: number) =>
    http.post<ServerSession>("/sessions", { deviceId, unattended, ...ticketField(ticket) });

  const openWindow = async (engineId: string, requestPass: boolean, ticket: number | undefined): Promise<SessionWindow> => {
    const [engineer, { device, organization }] = await Promise.all([me(), locate(engineId)]);
    const existing = await findOwnOpenSession(device.id, engineer.id);
    const unattended = toDevice(device, organization, false).access === "unattended" && UNATTENDED_ROLES.includes(engineer.role);
    // Пропуск уже у просмотрщика и сеанс открыт (карточка «Подключиться») — второй не просим.
    const wantsPass = isLinkedDevice(device) && (requestPass || !existing);
    const open = async () => {
      const direct = wantsPass ? await startDirect(device, unattended, existing, ticket) : null;
      // Сеанс из ответа свежее: сервис мог дописать в него номер заявки.
      return { direct, session: direct?.session ?? existing ?? (await startSession(device.id, unattended, ticket)) };
    };
    const { direct, session } = await open().catch(async (error: unknown) => {
      // Пароль уже введён и ждёт просмотрщика: вход по ID и паролю правила не касаются — обычный сеанс, без вопроса о заявке.
      if (requestPass || !isTicketRequired(error)) throw error;
      return { direct: null, session: await startSession(device.id, undefined, ticket) };
    });
    openSessions.set(engineId, session.id);
    const window = sessionWindowOf({ device, organization, session, engineer: engineer.name });
    return { ...window, ...(direct?.directPass ? { directPass: direct.directPass } : {}), ...(direct?.notice ? { notice: direct.notice } : {}) };
  };

  return {
    getProfile: async () => toProfile(await me()),
    getIntegration: async () => {
      const s = await http.get<{ enabled: boolean; lastExchangeAt: string | null; lastError: string | null; pendingOutbox: number }>("/integration");
      return {
        connected: s.lastExchangeAt !== null,
        enabled: s.enabled,
        ...(s.lastExchangeAt !== null ? { lastSyncAt: Date.parse(s.lastExchangeAt) } : {}),
        pendingOutbox: s.pendingOutbox,
        ...(s.lastError !== null ? { lastError: s.lastError } : {}),
      };
    },
    enableIntegration: async () => http.post<{ removedOrganizations: number; movedDevices: number }>("/integration/enable", {}),

    getOverview: async () => {
      const [deviceList, orgs, sessions, codes] = await Promise.all([
        devices(),
        organizations(),
        http.get<ServerSession[]>("/sessions", { from: monthStart(clock()), limit: PAGE }),
        http.get<ServerActiveCode[]>("/quick-codes/active"),
      ]);
      return buildOverview({ devices: deviceList, organizations: orgs, sessions, codes, knownCodes, now: clock() });
    },

    listDevices: async () => {
      const [deviceList, orgs, sessions] = await Promise.all([devices(), organizations(), http.get<ServerSession[]>("/sessions", { limit: PAGE })]);
      const busy = new Set(sessions.filter(isOpen).map((s) => s.deviceId));
      return deviceList.map((d) => toDevice(d, orgs.find((o) => o.id === d.organizationId), busy.has(d.id)));
    },

    getTicketClient: async (companyId) => {
      const [deviceList, orgs, sessions] = await Promise.all([devices(), organizations(), http.get<ServerSession[]>("/sessions", { limit: PAGE })]);
      const wanted = companyId.toLowerCase();
      const org = orgs.find((o) => o.source === "service-desk" && !o.archived && o.externalId?.toLowerCase() === wanted);
      if (!org) return { organization: null, devices: [] };
      const busy = new Set(sessions.filter(isOpen).map((s) => s.deviceId));
      return {
        organization: { id: org.id, name: org.name },
        devices: deviceList.filter((d) => d.organizationId === org.id).map((d) => toDevice(d, org, busy.has(d.id))),
      };
    },

    getDevice: async (id) => {
      const { device, organization } = await locate(id);
      const recent = await http.get<ServerSession[]>("/sessions", { deviceId: device.id, limit: RECENT_PER_DEVICE });
      return toDetails(device, organization, recent, recent.some(isOpen), clock());
    },

    listSessions: async () => (await http.get<ServerSession[]>("/sessions", { limit: PAGE })).map((s) => toSessionRecord(s, clock())),
    getRecording: async () => {
      throw new ApiError(404, "Записи экрана пока не ведутся");
    },

    getSessionWindow: (deviceId, { requestPass = true, ticket } = {}) => {
      const pending = opening.get(deviceId);
      if (pending) return pending;
      const next = openWindow(deviceId, requestPass, ticket).finally(() => opening.delete(deviceId));
      opening.set(deviceId, next);
      return next;
    },

    endSession: async (deviceId, { note }) => {
      let sessionId = openSessions.get(deviceId);
      if (!sessionId) {
        const [engineer, { device }] = await Promise.all([me(), locate(deviceId)]);
        sessionId = (await findOwnOpenSession(device.id, engineer.id))?.id;
      }
      if (!sessionId) throw new ApiError(409, "Открытый сеанс не найден");
      let ended: ServerSession;
      try {
        ended = await http.post<ServerSession>(`/sessions/${seg(sessionId)}/end`, { note: note.trim() || undefined });
      } catch (error) {
        // Сеанс уже закончен или его нет — запомненный id больше не нужен.
        if (error instanceof ApiError && (error.status === 404 || error.status === 409)) openSessions.delete(deviceId);
        throw error;
      }
      openSessions.delete(deviceId);
      return { sessionId: ended.id, deskState: ended.deskState };
    },

    bindSessionTicket: async (sessionId, target) => {
      await http.post(`/sessions/${seg(sessionId)}/ticket`, target);
    },

    getRules: () => http.get<RulesOverview>("/rules"),
    setDefaultRules: (rules, version) => http.put<VersionedRules>("/rules/default", { rules, version }),
    setOrganizationRules: (organizationId, rules, { version, defaultsVersion }) =>
      http.put<OrgRules>(`/rules/organizations/${seg(organizationId)}`, { rules, version, ...(version === null ? { defaultsVersion } : {}) }),
    resetOrganizationRules: (organizationId, version) =>
      http.delete<OrgRules>(`/rules/organizations/${seg(organizationId)}${version === null ? "" : `?version=${seg(version)}`}`),
    getPermissions: () => http.get<PermissionTable>("/rules/permissions"),
    getServerStatus: async () => {
      const { checkedAt, ...status } = await http.get<ServerStatusReply>("/servers/status");
      return { ...status, checkedAt: Date.parse(checkedAt) };
    },

    login: async (login, password) => toProfile(await http.post<ServerEngineer>("/auth/login", { login, password })),
    getAuthOptions: async () => {
      const options = await http.get<ServerAuthOptions | null>("/auth/options");
      return { deskLoginUrl: deskLoginLink(options?.deskLoginUrl) };
    },
    loginWithDesk: async (ticket) => {
      const signedIn = await http.post<ServerDeskLogin>("/auth/desk", { ticket });
      return signedIn.next ? { ...toProfile(signedIn), next: signedIn.next } : toProfile(signedIn);
    },
    logout: async () => {
      try {
        await http.post("/auth/logout");
      } finally {
        forget();
      }
    },

    listEngineers: async () => (await http.get<ServerEngineerView[]>("/engineers")).map(toEngineer),
    createEngineer: async (engineer) => toEngineer(await http.post<ServerEngineerView>("/engineers", engineer)),
    updateEngineer: async (id, change) => toEngineer(await http.patch<ServerEngineerView>(`/engineers/${seg(id)}`, change)),
    setEngineerPassword: async (id, password) => {
      await http.post(`/engineers/${seg(id)}/password`, { password });
    },

    listOrganizations: async () => (await organizations()).filter((o) => !o.archived).map(({ id, name }) => ({ id, name })),
    createOrganization: async (name) => {
      const { id, name: saved } = await http.post<ServerOrganization>("/organizations", { name: name.trim() });
      return { id, name: saved };
    },
    listGroups: async (organizationId) => (await http.get<ServerGroup[]>(`/organizations/${seg(organizationId)}/groups`)).map(({ id, name }) => ({ id, name })),

    listOrgSummaries: async () =>
      (await organizations()).filter((o) => !o.archived).map(({ id, name, devices: count, online, source, protected: locked }) => ({ id, name, devices: count, online, source, ...(locked ? { protected: true } : {}) })),
    renameOrganization: async (id, name) => {
      const saved = await http.patch<ServerOrganization>(`/organizations/${seg(id)}`, { name: name.trim() });
      return { id: saved.id, name: saved.name };
    },
    deleteOrganization: async (id) => (await http.delete<{ id: string; devices: number }>(`/organizations/${seg(id)}`)).devices,

    setDeviceConsent: async (deviceId, consentOverride) => {
      const { device } = await locate(deviceId);
      return consentOf(await http.patch<ServerDevice>(`/devices/${seg(device.id)}`, { consentOverride }));
    },

    listUnassigned: async () => (await http.get<ServerDevice[]>("/devices", { unassigned: true })).map(toUnassigned),
    assignDevice: async (id, { organizationId, groupId }) => {
      await http.patch(`/devices/${seg(id)}`, groupId ? { organizationId, groupId } : { organizationId });
    },
    addDevice: async ({ engineId, name, organizationId, kind }) => {
      const normalized = normalizeEngineId(engineId);
      if (!normalized) throw new ApiError(400, "ID компьютера — от 8 до 12 цифр");
      await http.post("/devices", { engineId: normalized, name: name.trim(), organizationId, kind });
    },

    updateDevice: async (deviceId, { name, organizationId, kind }) => {
      const { device } = await locate(deviceId);
      const moved = organizationId !== device.organizationId;
      // Группа принадлежит клиенту: при смене клиента сервис сам её сбросит.
      await http.patch(`/devices/${seg(device.id)}`, { name: name.trim(), kind, ...(moved ? { organizationId } : {}) });
    },
    deleteDevice: async (deviceId) => {
      const { device } = await locate(deviceId);
      await http.delete(`/devices/${seg(device.id)}`);
    },
    listCmdbItems: async (deviceId) => {
      const { device } = await locate(deviceId);
      if (!device.organizationId) return [];
      return (await http.get<ServerCmdbItem[]>(`/organizations/${seg(device.organizationId)}/cmdb-items`)).map(toCmdbItem);
    },
    setDeviceCmdb: async (deviceId, cmdbItemId) => {
      const { device } = await locate(deviceId);
      await http.put(`/devices/${seg(device.id)}/cmdb`, { cmdbItemId });
    },
    findDeviceById: async (serviceId) => {
      try {
        return formatEngineId((await http.get<ServerDevice>(`/devices/${seg(serviceId)}`)).engineId);
      } catch (error) {
        // Нет такого ПК (или id не того вида) — «Компьютер не найден в Remote».
        if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
        throw error;
      }
    },

    createQuickCode: async (ticket) => {
      const issued = await http.post<ServerIssuedCode>("/quick-codes", ticket ? { ticket } : {});
      knownCodes.set(issued.id, issued.code);
      return { id: issued.id, value: issued.code, ticket: issued.ticket ?? undefined, expiresAt: Date.parse(issued.expiresAt) };
    },
    findLinkedDevice: async (engineId) => {
      const found = (await http.get<ServerDevice[]>("/devices", { q: engineId.replace(/[\s-]+/g, "") })).find((d) => sameEngineId(d.engineId, engineId));
      return found && isLinkedDevice(found) ? found.id : null;
    },
    connectDirect: async (deviceId, options) => toDirectPass(await issuePass(deviceId, options)),
    getQuickCode: async (id) => toQuickCodeStatus(await http.get<ServerQuickCodeStatus>(`/quick-codes/${seg(id)}`)),
    connectQuickCode: async (id) => {
      const issued = await http.post<ServerQuickPass>(`/quick-codes/${seg(id)}/connect`, {});
      return { ...issued, engineId: issued.engineId.replace(/[\s-]+/g, ""), expiresAt: Date.parse(issued.expiresAt) };
    },
    listJournal: async () => (await http.get<ServerJournalEntry[]>("/journal", { limit: PAGE })).map(toJournalRecord),
  };
}
