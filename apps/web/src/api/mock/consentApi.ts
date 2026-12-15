import { type ConsentOverride, type DeviceConsent, type OrgConsent, resolveConsent } from "../../domain/consent";
import { sameEngineId } from "../../domain/engineId";
import { ApiError } from "../http";
import type { RemoteApi } from "../types";
import { SEED_ORGS } from "./directory";

type ConsentApi = Pick<RemoteApi, "listOrganizationConsent" | "setOrganizationConsent" | "setDeviceConsent">;

export interface MockConsent extends ConsentApi {
  /** Правило и итог для ПК клиента с таким названием. */
  consentFor(deviceId: string, orgName: string): DeviceConsent;
}

/** Тестовые настройки согласия: в памяти, у всех клиентов по умолчанию «не спрашивать». */
export function createMockConsent(deviceOrg: (deviceId: string) => string | undefined): MockConsent {
  let orgs: readonly OrgConsent[] = SEED_ORGS.map(({ id, name }) => ({ id, name, askConsent: false }));
  let overrides: ReadonlyArray<readonly [string, ConsentOverride]> = [];

  const orgAsks = (name: string): boolean => orgs.find((o) => o.name === name)?.askConsent === true;
  const overrideOf = (deviceId: string): ConsentOverride => overrides.find(([id]) => sameEngineId(id, deviceId))?.[1] ?? "inherit";
  const consentFor = (deviceId: string, orgName: string): DeviceConsent => {
    const override = overrideOf(deviceId);
    return { override, ask: resolveConsent(override, orgAsks(orgName)) };
  };

  return {
    consentFor,
    listOrganizationConsent: async () => [...orgs],
    setOrganizationConsent: async (organizationId, askConsent) => {
      const current = orgs.find((o) => o.id === organizationId);
      if (!current) throw new ApiError(404, "Организация не найдена");
      const updated = { ...current, askConsent };
      orgs = orgs.map((o) => (o.id === organizationId ? updated : o));
      return updated;
    },
    setDeviceConsent: async (deviceId, override) => {
      const org = deviceOrg(deviceId);
      if (org === undefined) throw new ApiError(404, "Компьютер не найден");
      overrides = [...overrides.filter(([id]) => !sameEngineId(id, deviceId)), [deviceId, override]];
      return consentFor(deviceId, org);
    },
  };
}
