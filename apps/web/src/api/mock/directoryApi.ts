import { normalizeEngineId, sameEngineId } from "../../domain/engineId";
import { createQuickCode } from "../../domain/quickCode";
import { ApiError, errorText } from "../http";
import type { Engineer, OrgRef, RemoteApi, UnassignedDevice } from "../types";
import { devicesAt } from "./devices";
import { DEMO_PROFILE, SEED_ORGS, type SeedOrg, seedEngineers, seedJournal, seedUnassigned } from "./directory";

const MAX_LOGIN_FAILURES = 5;
const MIN_DEMO_PASSWORD = 8;

type DirectoryApi = Pick<
  RemoteApi,
  | "getProfile"
  | "login"
  | "getAuthOptions"
  | "loginWithDesk"
  | "logout"
  | "listEngineers"
  | "createEngineer"
  | "updateEngineer"
  | "setEngineerPassword"
  | "listOrganizations"
  | "createOrganization"
  | "listGroups"
  | "listOrgSummaries"
  | "renameOrganization"
  | "deleteOrganization"
  | "listUnassigned"
  | "assignDevice"
  | "addDevice"
  | "deleteDevice"
  | "createQuickCode"
  | "getQuickCode"
  | "connectQuickCode"
  | "listJournal"
>;

/**
 * Тестовые вход, инженеры, организации и «Неразобранные» — в памяти.
 * Вход: логин demo и любой пароль от 8 символов; после 5 ошибок — «слишком много попыток».
 */
export function createMockDirectory(clock: () => number, signedInAtStart: boolean): DirectoryApi {
  let signedIn = signedInAtStart;
  let failures = 0;
  let engineers: readonly Engineer[] = seedEngineers(clock());
  let orgs: readonly SeedOrg[] = SEED_ORGS;
  let unassigned: readonly UnassignedDevice[] = seedUnassigned(clock());
  let added: readonly string[] = [];
  let issued = 0;

  const engineerById = (id: string): Engineer => {
    const found = engineers.find((e) => e.id === id);
    if (!found) throw new ApiError(404, "Инженер не найден");
    return found;
  };

  /** Учётки из деска меняются только в деске — как у сервиса. */
  const ownEngineerById = (id: string): Engineer => {
    const found = engineerById(id);
    if (found.source !== "own") throw new ApiError(409, "Изменяется в Service Desk");
    return found;
  };

  const toRef = ({ id, name }: OrgRef): OrgRef => ({ id, name });

  const orgById = (id: string): SeedOrg => {
    const found = orgs.find((o) => o.id === id);
    if (!found) throw new ApiError(404, "Организация не найдена");
    return found;
  };

  const idTaken = (engineId: string): boolean =>
    [...devicesAt(clock()).map((d) => d.id), ...unassigned.map((d) => d.engineId), ...added].some((id) => sameEngineId(id, engineId));

  return {
    getProfile: async () => {
      if (!signedIn) throw new ApiError(401, errorText(401));
      return DEMO_PROFILE;
    },
    login: async (login, password) => {
      if (failures >= MAX_LOGIN_FAILURES) throw new ApiError(429, errorText(429));
      if (login !== DEMO_PROFILE.login || password.length < MIN_DEMO_PASSWORD) {
        failures += 1;
        throw new ApiError(401, "Неверный логин или пароль");
      }
      failures = 0;
      signedIn = true;
      return DEMO_PROFILE;
    },
    logout: async () => {
      signedIn = false;
    },
    // В демо связки с деском нет: кнопки входа через деск не показываем.
    getAuthOptions: async () => ({ deskLoginUrl: null }),
    loginWithDesk: async () => {
      throw new ApiError(503, "Вход через Service Desk не настроен");
    },

    listEngineers: async () => [...engineers],
    createEngineer: async ({ login, name, role }) => {
      if (engineers.some((e) => e.login === login)) throw new ApiError(409, "Такой логин уже есть");
      const engineer: Engineer = { id: `e-${engineers.length + 1}`, login, name, role, active: true, createdAt: clock(), source: "own" };
      engineers = [...engineers, engineer];
      return engineer;
    },
    updateEngineer: async (id, change) => {
      const updated = { ...ownEngineerById(id), ...change };
      engineers = engineers.map((e) => (e.id === id ? updated : e));
      return updated;
    },
    setEngineerPassword: async (id) => {
      ownEngineerById(id);
    },

    listOrganizations: async () => orgs.map(toRef),
    createOrganization: async (raw) => {
      const name = raw.trim();
      if (!name) throw new ApiError(400, "Введите название организации");
      if (orgs.some((o) => o.name === name)) throw new ApiError(409, "Такая организация уже есть");
      const org: SeedOrg = { id: `org-${orgs.length + 1}`, name, source: "own" };
      orgs = [...orgs, org];
      return toRef(org);
    },
    listGroups: async (organizationId) => {
      const org = orgs.find((o) => o.id === organizationId);
      const teams = [...new Set(devicesAt(clock()).filter((d) => d.org === org?.name).map((d) => d.team))];
      return teams.map((name, index) => ({ id: `${organizationId}-g${index + 1}`, name }));
    },

    listOrgSummaries: async () =>
      orgs.map((org) => {
        const own = devicesAt(clock()).filter((d) => d.org === org.name);
        return { ...org, devices: own.length, online: own.filter((d) => d.online).length };
      }),
    renameOrganization: async (id, raw) => {
      const name = raw.trim();
      if (!name) throw new ApiError(400, "Введите название организации");
      const renamed = { ...orgById(id), name };
      orgs = orgs.map((o) => (o.id === id ? renamed : o));
      return toRef(renamed);
    },
    deleteOrganization: async (id) => {
      const org = orgById(id);
      orgs = orgs.filter((o) => o.id !== id);
      return devicesAt(clock()).filter((d) => d.org === org.name).length;
    },

    listUnassigned: async () => [...unassigned],
    assignDevice: async (id) => {
      if (!unassigned.some((d) => d.id === id)) throw new ApiError(404, "Компьютер не найден");
      unassigned = unassigned.filter((d) => d.id !== id);
    },
    addDevice: async ({ engineId }) => {
      const normalized = normalizeEngineId(engineId);
      if (!normalized) throw new ApiError(400, "ID компьютера — от 8 до 12 цифр");
      if (idTaken(normalized)) throw new ApiError(409, "Компьютер с таким ID уже есть");
      added = [...added, normalized];
    },

    // Только «Неразобранные»; ПК клиентов удаляет mockApi.
    deleteDevice: async (engineId) => {
      if (!unassigned.some((d) => sameEngineId(d.engineId, engineId))) throw new ApiError(404, "Компьютер не найден");
      unassigned = unassigned.filter((d) => !sameEngineId(d.engineId, engineId));
    },

    createQuickCode: async (ticket) => {
      issued += 1;
      const code = createQuickCode({ engineer: DEMO_PROFILE.login, ticket, now: clock() });
      return { id: `code-${issued}`, value: code.value, ticket: code.ticket, expiresAt: code.expiresAt };
    },
    // В тестовых данных программы клиента нет — код всегда ждёт ввода.
    getQuickCode: async (id) => ({ id, state: "waiting" }),
    connectQuickCode: async () => {
      throw new ApiError(409, "Клиент ещё не ввёл код");
    },
    listJournal: async () => seedJournal(clock()),
  };
}
