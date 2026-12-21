import type { CmdbItem } from "../../domain/cmdb";
import { ORGS } from "./devices";

// Карточки оборудования — придуманные (репозиторий публичный).

/** Карточка в тестовых данных: org — имя клиента, как у тестовых ПК. */
export interface MockCmdbItem extends Omit<CmdbItem, "linkedTo"> {
  readonly org: string;
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const MOCK_CMDB: readonly MockCmdbItem[] = [
  { id: id(512), org: ORGS.example, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: "ThinkCentre M70q", typeName: "Рабочая станция", contactName: "Анна К." },
  { id: id(513), org: ORGS.example, name: "БУХ-04", cardNo: 513, serialNumber: "PF2XK9L2", model: "ThinkCentre M70q", typeName: "Рабочая станция", contactName: null },
  { id: id(398), org: ORGS.example, name: "Сервер 1С", cardNo: 398, serialNumber: "SRV0398X", model: "PowerEdge T150", typeName: "Сервер", contactName: null },
  { id: id(1120), org: ORGS.clinic, name: "Регистратура 1", cardNo: 1120, serialNumber: "RG1120A", model: null, typeName: "Рабочая станция", contactName: null },
];

/** Привязки в начале: ID ПК → id карточки. */
export const MOCK_CMDB_LINKS: readonly (readonly [string, string])[] = [
  ["184 220 517", id(512)],
  ["730 118 442", id(398)],
];

/** id тестового ПК «в сервисе» для ссылки «Подключиться» из деска: это SRV-1C. */
export const MOCK_SERVICE_DEVICE = "00000000-0000-4000-8000-000000000101";
export const MOCK_SERVICE_DEVICES: ReadonlyMap<string, string> = new Map([[MOCK_SERVICE_DEVICE, "730 118 442"]]);
