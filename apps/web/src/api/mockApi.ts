import { sameEngineId } from "../domain/engineId";
import { boundLocally, type TicketTarget } from "../domain/sessions";
import { secureRandom } from "../domain/random";
import { ApiError } from "./http";
import type { DeviceDetails, DeviceEdit, RemoteApi, SecurityOption } from "./types";
import { overviewAt, recordingFor, sessionWindowFor, sessionsAt } from "./mock/activity";
import { INITIAL_SECURITY, settingsWith, wallDevice, wallFor } from "./mock/admin";
import { GUEST, MINUTE, ORGS, devicesAt, toDevice } from "./mock/devices";
import { createMockConsent } from "./mock/consentApi";
import { createMockDirectory } from "./mock/directoryApi";
import { SEED_ORGS } from "./mock/directory";

const PASS_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const PASS_LENGTH = 8;
const PASS_TTL_MS = 2 * MINUTE;

/** Тестовый пропуск того же вида, что выдаёт сервер соединения. */
const mockPass = (): string =>
  `invite:${Array.from({ length: PASS_LENGTH }, () => PASS_ALPHABET[Math.floor(secureRandom() * PASS_ALPHABET.length)]).join("")}`;

export interface MockOptions {
  /** Вошёл ли инженер сразу: в тестах экрана входа — нет. */
  readonly signedIn?: boolean;
}

/**
 * Тестовая реализация RemoteApi: всё в памяти, все названия придуманные.
 * Работает в тестах и при разработке (VITE_API=mock).
 */
/** Тестовый uuid клиента в деске: это первая тестовая организация. */
export const MOCK_DESK_COMPANY = "00000000-0000-4000-8000-000000000001";

export function createMockApi(clock: () => number = Date.now, { signedIn = true }: MockOptions = {}): RemoteApi {
  /** Привязки к заявкам в тестовой реализации — в памяти. */
  let bound: ReadonlyMap<string, TicketTarget> = new Map();
  const sessionsNow = () => sessionsAt(clock()).map((s) => {
    const target = bound.get(s.id);
    return target ? boundLocally(s, target) : s;
  });
  let security: readonly SecurityOption[] = INITIAL_SECURITY;
  /** Правки и удаления ПК в тестовой реализации — в памяти. */
  let removed: ReadonlySet<string> = new Set();
  let edits: ReadonlyMap<string, DeviceEdit> = new Map();

  const withEdit = (device: DeviceDetails): DeviceDetails => {
    const seedOrg = SEED_ORGS.find((o) => o.name === device.org);
    const base = { ...device, organizationId: seedOrg?.id, kind: device.access === "unattended" ? ("server" as const) : ("workstation" as const) };
    const edit = edits.get(device.id);
    if (!edit) return base;
    const org = SEED_ORGS.find((o) => o.id === edit.organizationId);
    return { ...base, name: edit.name, kind: edit.kind, organizationId: org?.id, org: org?.name ?? "Неразобранные" };
  };
  const devicesNow = (): DeviceDetails[] => devicesAt(clock()).filter((d) => !removed.has(d.id)).map(withEdit);

  const findDevice = (id: string): DeviceDetails => {
    const found = devicesNow().find((d) => d.id === id) ?? (id === GUEST.id ? GUEST : wallDevice(id));
    if (!found) throw new ApiError(404, "Компьютер не найден");
    return found;
  };
  // Правило согласия есть только у ПК клиентов (в тестовых данных — у всех ПК с агентом).
  const consent = createMockConsent((id) => devicesAt(clock()).find((d) => d.id === id)?.org);
  const { consentFor, ...consentApi } = consent;
  const withConsent = (device: DeviceDetails): DeviceDetails =>
    devicesAt(clock()).some((d) => d.id === device.id) ? { ...device, consent: consentFor(device.id, device.org) } : device;

  const directory = createMockDirectory(clock, signedIn);

  return {
    ...directory,
    getIntegration: async () => ({ connected: true, enabled: true, lastSyncAt: clock() - 2 * MINUTE, pendingOutbox: 0 }),
    enableIntegration: async () => ({ removedOrganizations: 0, movedDevices: 0 }),
    getOverview: async () => overviewAt(clock(), devicesAt(clock())),
    listDevices: async () => devicesNow().map(toDevice),
    getTicketClient: async (companyId) => {
      const org = SEED_ORGS[0];
      if (companyId.toLowerCase() !== MOCK_DESK_COMPANY) return { organization: null, devices: [] };
      return { organization: { id: org.id, name: org.name }, devices: devicesNow().filter((d) => d.org === org.name).map(toDevice) };
    },
    updateDevice: async (deviceId, edit) => {
      if (!devicesNow().some((d) => d.id === deviceId)) throw new ApiError(404, "Компьютер не найден");
      if (!edit.name.trim()) throw new ApiError(400, "Введите имя компьютера");
      edits = new Map([...edits, [deviceId, { ...edit, name: edit.name.trim() }]]);
    },
    deleteDevice: async (deviceId) => {
      if (!devicesNow().some((d) => d.id === deviceId)) return directory.deleteDevice(deviceId);
      removed = new Set([...removed, deviceId]);
    },
    ...consentApi,
    getDevice: async (id) => withConsent(findDevice(id)),
    listSessions: async () => sessionsNow(),
    getRecording: async (sessionId) => {
      const session = sessionsAt(clock()).find((s) => s.id === sessionId);
      if (!session) throw new Error("Запись не найдена");
      return recordingFor(session);
    },
    bindSessionTicket: async (sessionId, target) => {
      if (!sessionId.startsWith("mock-") && !sessionsAt(clock()).some((s) => s.id === sessionId)) throw new ApiError(404, "Сеанс не найден");
      bound = new Map([...bound, [sessionId, target]]);
    },
    getSessionWindow: async (deviceId, options) => {
      const window = sessionWindowFor(findDevice(deviceId), clock());
      // Сеанс из заявки деска: номер берём из адреса, описание придёт из деска.
      return options?.ticket && !window.ticket
        ? { ...window, ticket: { id: String(options.ticket), title: "Заявка из Service Desk", checklist: [] } }
        : window;
    },
    endSession: async (deviceId) => {
      const device = findDevice(deviceId);
      // Как у сервиса для учётки из деска: с заявкой — в очередь, без — ждёт привязки.
      return { sessionId: `mock-${device.id}`, deskState: device.ticket ? "queued" : "none" };
    },
    // В тестовых данных все ПК с агентом привязаны; id устройства в «сервисе» — его ID с пробелами.
    findLinkedDevice: async (engineId) => devicesAt(clock()).find((d) => sameEngineId(d.id, engineId))?.id ?? null,
    connectDirect: async (deviceId) => {
      const device = devicesAt(clock()).find((d) => d.id === deviceId);
      if (!device) throw new ApiError(404, "Компьютер не найден");
      if (!device.online) throw new ApiError(409, "Компьютер не в сети");
      return { engineId: device.id.replace(/\s+/g, ""), pass: mockPass(), expiresAt: clock() + PASS_TTL_MS, sessionId: `direct-${device.id}`, consentRequired: consentFor(device.id, device.org).ask };
    },
    getWall: async (org = ORGS.clinic) => wallFor(org, devicesAt(clock())),
    getSettings: async () => settingsWith(security),
    setSecurityOption: async (id, enabled) => {
      const current = security.find((option) => option.id === id);
      if (!current) throw new Error("Настройка не найдена");
      const updated = { ...current, enabled };
      security = security.map((option) => (option.id === id ? updated : option));
      return updated;
    },
  };
}
