/**
 * Настоящая реализация RemoteApi поверх remote-service
 * (договор: docs/specs/2026-12-14-remote-service-api.md).
 * Чего в сервисе пока нет — стена экранов и настройки — берётся из тестовой реализации.
 */
import { normalizeEngineId, sameEngineId } from "../domain/engineId";
import { ApiError, createHttp, type HttpOptions } from "./http";
import { buildOverview, monthStart, sessionWindowOf, toDetails, toDevice, toEngineer, toJournalRecord, toProfile, toSessionRecord, toUnassigned } from "./httpMappers";
import { createMockApi } from "./mockApi";
import type {
  ServerActiveCode,
  ServerDevice,
  ServerEngineer,
  ServerEngineerView,
  ServerGroup,
  ServerIssuedCode,
  ServerJournalEntry,
  ServerOrganization,
  ServerSession,
} from "./serverTypes";
import type { RemoteApi, Role, SessionWindow } from "./types";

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
  const fallback = createMockApi(clock);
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

  const openWindow = async (engineId: string): Promise<SessionWindow> => {
    const [engineer, { device, organization }] = await Promise.all([me(), locate(engineId)]);
    const existing = await findOwnOpenSession(device.id, engineer.id);
    const unattended = toDevice(device, organization, false).access === "unattended" && UNATTENDED_ROLES.includes(engineer.role);
    const session = existing ?? (await http.post<ServerSession>("/sessions", { deviceId: device.id, unattended }));
    openSessions.set(engineId, session.id);
    return sessionWindowOf({ device, organization, session, engineer: engineer.name });
  };

  return {
    getProfile: async () => toProfile(await me()),
    getIntegration: async () => ({ connected: false }),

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

    getDevice: async (id) => {
      const { device, organization } = await locate(id);
      const recent = await http.get<ServerSession[]>("/sessions", { deviceId: device.id, limit: RECENT_PER_DEVICE });
      return toDetails(device, organization, recent, recent.some(isOpen), clock());
    },

    listSessions: async () => (await http.get<ServerSession[]>("/sessions", { limit: PAGE })).map((s) => toSessionRecord(s, clock())),
    getRecording: async () => {
      throw new ApiError(404, "Записи экрана пока не ведутся");
    },

    getSessionWindow: (deviceId) => {
      const pending = opening.get(deviceId);
      if (pending) return pending;
      const next = openWindow(deviceId).finally(() => opening.delete(deviceId));
      opening.set(deviceId, next);
      return next;
    },

    endSession: async (deviceId, { billMinutes, note }) => {
      let sessionId = openSessions.get(deviceId);
      if (!sessionId) {
        const [engineer, { device }] = await Promise.all([me(), locate(deviceId)]);
        sessionId = (await findOwnOpenSession(device.id, engineer.id))?.id;
      }
      if (!sessionId) throw new ApiError(409, "Открытый сеанс не найден");
      try {
        await http.post(`/sessions/${seg(sessionId)}/end`, { billMinutes, note: note.trim() || undefined });
      } catch (error) {
        // Сеанс уже закончен или его нет — запомненный id больше не нужен.
        if (error instanceof ApiError && (error.status === 404 || error.status === 409)) openSessions.delete(deviceId);
        throw error;
      }
      openSessions.delete(deviceId);
    },

    getWall: (org) => fallback.getWall(org),
    getSettings: () => fallback.getSettings(),
    setSecurityOption: (id, enabled) => fallback.setSecurityOption(id, enabled),

    login: async (login, password) => toProfile(await http.post<ServerEngineer>("/auth/login", { login, password })),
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

    listUnassigned: async () => (await http.get<ServerDevice[]>("/devices", { unassigned: true })).map(toUnassigned),
    assignDevice: async (id, { organizationId, groupId }) => {
      await http.patch(`/devices/${seg(id)}`, groupId ? { organizationId, groupId } : { organizationId });
    },
    addDevice: async ({ engineId, name, organizationId, kind }) => {
      const normalized = normalizeEngineId(engineId);
      if (!normalized) throw new ApiError(400, "ID компьютера — от 8 до 12 цифр");
      await http.post("/devices", { engineId: normalized, name: name.trim(), organizationId, kind });
    },

    createQuickCode: async (ticket) => {
      const issued = await http.post<ServerIssuedCode>("/quick-codes", ticket ? { ticket } : {});
      knownCodes.set(issued.id, issued.code);
      return { id: issued.id, value: issued.code, ticket: issued.ticket ?? undefined, expiresAt: Date.parse(issued.expiresAt) };
    },
    listJournal: async () => (await http.get<ServerJournalEntry[]>("/journal", { limit: PAGE })).map(toJournalRecord),
  };
}
