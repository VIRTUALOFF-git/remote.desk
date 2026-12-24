import { type ConsentOverride, type DeviceConsent, resolveConsent } from "../../domain/consent";
import { sameEngineId } from "../../domain/engineId";
import { DEFAULT_WORK_HOURS, type OrgRules, type Rules } from "../../domain/rules";
import { ApiError } from "../http";
import type { OrgRef, PermissionTable, RemoteApi } from "../types";
import { SEED_ORGS } from "./directory";

type RulesApi = Pick<
  RemoteApi,
  "getRules" | "setDefaultRules" | "setOrganizationRules" | "resetOrganizationRules" | "getPermissions" | "setDeviceConsent"
>;

export interface MockRules extends RulesApi {
  /** Действующие правила клиента с таким названием. */
  rulesFor(orgName: string): Rules;
  /** Согласие в карточке ПК и итог по правилам его клиента. */
  consentFor(deviceId: string, orgName: string): DeviceConsent;
}

/** В демо серверы открыты: видно подключение без присмотра. */
const DEMO_RULES: Rules = { askConsent: false, serversUnattended: true, serverTicketRequired: false, workHours: DEFAULT_WORK_HOURS };

const ALL = ["admin", "senior", "engineer"] as const;
const DEMO_PERMISSIONS: PermissionTable = {
  roles: [
    { id: "admin", label: "Админ" },
    { id: "senior", label: "Старший" },
    { id: "engineer", label: "Инженер" },
  ],
  permissions: [
    { id: "view", label: "Видеть устройства и журнал", roles: ALL },
    { id: "connect", label: "Подключаться к компьютерам", roles: ALL },
    { id: "manage-devices", label: "Привязывать и править компьютеры", roles: ALL },
    { id: "connect-unattended", label: "Подключаться к серверам без присмотра", roles: ["admin", "senior"] },
    { id: "manage-engineers", label: "Заводить инженеров и менять роли", roles: ["admin"] },
    { id: "manage-policies", label: "Менять правила подключения", roles: ["admin"] },
  ],
};

/** Тестовые правила доступа и согласие в карточках ПК: в памяти. */
export function createMockRules(listOrgs: () => Promise<readonly OrgRef[]>, deviceOrg: (deviceId: string) => string | undefined): MockRules {
  let defaults = DEMO_RULES;
  let own: ReadonlyMap<string, Rules> = new Map();
  let overrides: ReadonlyArray<readonly [string, ConsentOverride]> = [];

  const view = ({ id, name }: OrgRef): OrgRules => ({ id, name, own: own.has(id), rules: own.get(id) ?? defaults });
  const orgById = async (id: string): Promise<OrgRef> => {
    const org = (await listOrgs()).find((o) => o.id === id);
    if (!org) throw new ApiError(404, "Организация не найдена");
    return org;
  };
  const rulesFor = (orgName: string): Rules => own.get(SEED_ORGS.find((o) => o.name === orgName)?.id ?? "") ?? defaults;
  const overrideOf = (deviceId: string): ConsentOverride => overrides.find(([id]) => sameEngineId(id, deviceId))?.[1] ?? "inherit";
  const consentFor = (deviceId: string, orgName: string): DeviceConsent => {
    const override = overrideOf(deviceId);
    return { override, ask: resolveConsent(override, rulesFor(orgName).askConsent) };
  };

  return {
    rulesFor,
    consentFor,
    getRules: async () => ({ defaults, organizations: (await listOrgs()).map(view) }),
    setDefaultRules: async (rules) => {
      defaults = rules;
      return rules;
    },
    setOrganizationRules: async (id, rules) => {
      const org = await orgById(id);
      own = new Map([...own, [id, rules]]);
      return view(org);
    },
    resetOrganizationRules: async (id) => {
      const org = await orgById(id);
      own = new Map([...own].filter(([orgId]) => orgId !== id));
      return view(org);
    },
    getPermissions: async () => DEMO_PERMISSIONS,
    setDeviceConsent: async (deviceId, override) => {
      const org = deviceOrg(deviceId);
      if (org === undefined) throw new ApiError(404, "Компьютер не найден");
      overrides = [...overrides.filter(([id]) => !sameEngineId(id, deviceId)), [deviceId, override]];
      return consentFor(deviceId, org);
    },
  };
}
