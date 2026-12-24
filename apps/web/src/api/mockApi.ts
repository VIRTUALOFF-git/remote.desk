import { sameEngineId } from "../domain/engineId";
import { boundLocally, type TicketTarget } from "../domain/sessions";
import { secureRandom } from "../domain/random";
import { ApiError } from "./http";
import type { DeviceDetails, DeviceEdit, RemoteApi } from "./types";
import { overviewAt, recordingFor, sessionWindowFor, sessionsAt } from "./mock/activity";
import { GUEST, MINUTE, devicesAt, toDevice } from "./mock/devices";
import { createMockDirectory } from "./mock/directoryApi";
import { createMockRules } from "./mock/rulesApi";
import { SEED_ORGS } from "./mock/directory";
import { MOCK_CMDB, MOCK_CMDB_LINKS, MOCK_SERVICE_DEVICES } from "./mock/cmdb";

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
  /** Правки и удаления ПК в тестовой реализации — в памяти. */
  let removed: ReadonlySet<string> = new Set();
  let edits: ReadonlyMap<string, DeviceEdit> = new Map();
  /** Привязки ПК к карточкам оборудования: ID ПК → id карточки. */
  let cmdbLinks: ReadonlyMap<string, string> = new Map(MOCK_CMDB_LINKS);

  const directory = createMockDirectory(clock, signedIn);
  // Согласие есть только у ПК клиентов (в тестовых данных — у всех ПК с агентом).
  const { consentFor, rulesFor, ...rulesApi } = createMockRules(directory.listOrganizations, (id) => devicesAt(clock()).find((d) => d.id === id)?.org);

  /** Режим доступа к серверу и защита от переноса — по действующим правилам клиента, как в сервисе. */
  const withAccess = (raw: DeviceDetails): DeviceDetails => {
    const locked = raw.organizationId !== undefined && (raw.kind === "server" || consentFor(raw.id, raw.org).ask);
    const device = locked ? { ...raw, protected: true } : raw;
    if (device.access === "view-only") return device;
    return { ...device, access: device.kind === "server" && rulesFor(device.org).serversUnattended ? "unattended" : "consent" };
  };
  /** К серверу по правилу клиента — только с номером заявки. */
  const requireTicket = (device: DeviceDetails, ticket: string | number | undefined): void => {
    const { serversUnattended, serverTicketRequired } = rulesFor(device.org);
    if (device.kind !== "server" || !serversUnattended || !serverTicketRequired || ticket) return;
    throw new ApiError(409, "К серверам этого клиента подключаются только с номером заявки", "ticket-required");
  };

  const withCmdb = (device: DeviceDetails): DeviceDetails => {
    // Карточка чужого клиента (ПК перенесли) не показывается — как сервис снимает такую привязку.
    const card = MOCK_CMDB.find((item) => item.id === cmdbLinks.get(device.id) && item.org === device.org);
    return {
      ...device,
      cmdbLinkable: device.organizationId !== undefined,
      ...(card ? { cmdb: { id: card.id, name: card.name, cardNo: card.cardNo, serialNumber: card.serialNumber } } : {}),
    };
  };
  const withEdit = (device: DeviceDetails): DeviceDetails => {
    const seedOrg = SEED_ORGS.find((o) => o.name === device.org);
    const base = { ...device, organizationId: seedOrg?.id, kind: device.access === "unattended" ? ("server" as const) : ("workstation" as const) };
    const edit = edits.get(device.id);
    if (!edit) return withCmdb(base);
    const org = SEED_ORGS.find((o) => o.id === edit.organizationId);
    return withCmdb({ ...base, name: edit.name, kind: edit.kind, organizationId: org?.id, org: org?.name ?? "Неразобранные" });
  };
  const devicesNow = (): DeviceDetails[] => devicesAt(clock()).filter((d) => !removed.has(d.id)).map(withEdit).map(withAccess);

  const findDevice = (id: string): DeviceDetails => {
    const found = devicesNow().find((d) => d.id === id) ?? (id === GUEST.id ? GUEST : undefined);
    if (!found) throw new ApiError(404, "Компьютер не найден");
    return found;
  };
  const withConsent = (device: DeviceDetails): DeviceDetails =>
    devicesAt(clock()).some((d) => d.id === device.id) ? { ...device, consent: consentFor(device.id, device.org) } : device;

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
    listCmdbItems: async (deviceId) => {
      const device = devicesNow().find((d) => d.id === deviceId);
      if (!device) throw new ApiError(404, "Компьютер не найден");
      const holder = (itemId: string) => devicesNow().find((d) => cmdbLinks.get(d.id) === itemId)?.name ?? null;
      return MOCK_CMDB.filter((item) => item.org === device.org).map(({ org: _org, ...item }) => ({ ...item, linkedTo: holder(item.id) }));
    },
    setDeviceCmdb: async (deviceId, cmdbItemId) => {
      const device = devicesNow().find((d) => d.id === deviceId);
      if (!device) throw new ApiError(404, "Компьютер не найден");
      const rest = [...cmdbLinks].filter(([pc, item]) => pc !== deviceId && item !== cmdbItemId);
      if (cmdbItemId === null) {
        cmdbLinks = new Map(rest);
        return;
      }
      const item = MOCK_CMDB.find((i) => i.id === cmdbItemId);
      if (!item) throw new ApiError(404, "Карточка оборудования не найдена");
      if (!device.cmdbLinkable) throw new ApiError(409, "Сначала отнесите ПК к клиенту из Service Desk");
      if (item.org !== device.org) throw new ApiError(409, "Карточка оборудования относится к другому клиенту");
      // «Последнее побеждает»: у прежнего ПК карточка снимается.
      cmdbLinks = new Map([...rest, [deviceId, cmdbItemId]]);
    },
    findDeviceById: async (serviceId) => MOCK_SERVICE_DEVICES.get(serviceId.toLowerCase()) ?? null,
    ...rulesApi,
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
      const device = findDevice(deviceId);
      if (options?.requestPass !== false) requireTicket(device, options?.ticket);
      const window = sessionWindowFor(device, clock());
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
    connectDirect: async (deviceId, options) => {
      const device = devicesNow().find((d) => d.id === deviceId);
      if (!device) throw new ApiError(404, "Компьютер не найден");
      if (!device.online) throw new ApiError(409, "Компьютер не в сети");
      requireTicket(device, options?.ticket);
      return { engineId: device.id.replace(/\s+/g, ""), pass: mockPass(), expiresAt: clock() + PASS_TTL_MS, sessionId: `direct-${device.id}`, consentRequired: consentFor(device.id, device.org).ask };
    },
    getServerStatus: async () => {
      const list = devicesNow();
      return { engine: "ok", devicesOnline: list.filter((d) => d.online).length, devicesTotal: list.length, checkedAt: clock() };
    },
  };
}
