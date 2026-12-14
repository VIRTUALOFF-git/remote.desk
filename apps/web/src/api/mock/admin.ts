import type { WallTile } from "../../domain/wall";
import type { DeviceDetails, SecurityOption, Settings, WallData } from "../types";
import { ORGS } from "./devices";

// Все названия придуманные; ключи и пароли в командах — только звёздочки.

const CLINIC_TILES: readonly WallTile[] = [
  { deviceId: "412 905 033", name: "REG-01", user: "Регистратура, окно 1", group: "Регистратура", status: "online", cpu: 12 },
  { deviceId: "w-reg-02", name: "REG-02", user: "Регистратура, окно 2", group: "Регистратура", status: "online", cpu: 9 },
  { deviceId: "w-reg-03", name: "REG-03", user: "Регистратура, окно 3", group: "Регистратура", status: "busy", cpu: 31, badge: "Мария Т. в сеансе" },
  { deviceId: "w-reg-04", name: "REG-04", user: "Регистратура, окно 4", group: "Регистратура", status: "online", cpu: 7 },
  { deviceId: "w-kiosk", name: "REG-KIOSK", user: "Терминал очереди", group: "Регистратура", status: "warning", cpu: 96, badge: "ЦП 96%" },
  { deviceId: "w-reg-prn", name: "REG-PRN", user: "Печать талонов", group: "Регистратура", status: "online", cpu: 3 },
  { deviceId: "w-reg-05", name: "REG-05", user: "Старший регистратор", group: "Регистратура", status: "idle", cpu: 2, badge: "Блокировка" },
  { deviceId: "w-reg-06", name: "REG-06", user: "Касса", group: "Регистратура", status: "online", cpu: 14 },
  { deviceId: "w-reg-07", name: "REG-07", user: "Справочная", group: "Регистратура", status: "offline", badge: "Не в сети" },
  { deviceId: "w-reg-09", name: "REG-09", user: "Выдача справок", group: "Регистратура", status: "warning", cpu: 11, badge: "Диск 95%" },
  { deviceId: "412 905 210", name: "SRV-LAB", user: "Сервер анализатора", group: "Лаборатория", status: "online", cpu: 18 },
  { deviceId: "w-lab-01", name: "LAB-01", user: "Лаборант", group: "Лаборатория", status: "online", cpu: 22 },
  { deviceId: "w-doc-01", name: "DOC-01", user: "Кабинет 101", group: "Кабинеты врачей", status: "online", cpu: 15 },
  { deviceId: "w-doc-02", name: "DOC-02", user: "Кабинет 102", group: "Кабинеты врачей", status: "idle", cpu: 1, badge: "Блокировка" },
];

function tileOf(device: DeviceDetails): WallTile {
  if (!device.online) return { deviceId: device.id, name: device.name, user: device.user, group: device.team, status: "offline", badge: "Не в сети" };
  return { deviceId: device.id, name: device.name, user: device.user, group: device.team, status: device.busy ? "busy" : "online", cpu: 10 };
}

export function wallFor(org: string, devices: readonly DeviceDetails[]): WallData {
  const tiles = org === ORGS.clinic ? CLINIC_TILES : devices.filter((d) => d.org === org).map(tileOf);
  return { org, groups: [...new Set(tiles.map((t) => t.group))], tiles, channelMbps: 12 };
}

/** Плитки стены — тоже компьютеры: из них можно открыть сеанс. */
export function wallDevice(id: string): DeviceDetails | undefined {
  const tile = CLINIC_TILES.find((t) => t.deviceId === id);
  if (!tile) return undefined;
  return {
    id: tile.deviceId, name: tile.name, user: tile.user, org: ORGS.clinic, os: "Windows 10 Pro", online: tile.status !== "offline",
    busy: tile.status === "busy", access: "consent", team: tile.group, lastSeen: 0, route: "p2p", latencyMs: 10, agent: "1.4.2", recent: [],
  };
}

const yes = (text = "Да") => ({ text, tone: "green" as const });
const no = (text = "Нет") => ({ text, tone: "gray" as const });
const plain = (text: string) => ({ text });

export const INITIAL_SECURITY: readonly SecurityOption[] = [
  { id: "sd-login", label: "Вход в сеанс только через учётную запись (никаких отдельных паролей)", enabled: true },
  { id: "unattended-code", label: "Без присмотра — подтверждение кодом из Telegram", enabled: true },
  { id: "server-ticket", label: "Подключение к серверу только при открытой заявке", enabled: true },
  { id: "notify-admin", label: "Уведомлять администратора клиента о каждом сеансе", enabled: true },
  { id: "direct-ip", label: "Разрешить прямой IP вне VPN", enabled: false },
  { id: "lockout", label: "Блокировать после 5 неверных кодов на 15 минут", enabled: true },
];

export function settingsWith(security: readonly SecurityOption[]): Settings {
  return {
    policyColumns: ["Без присмотра", "Согласие", "Часы доступа", "Запись", "Файлы", "Код 2FA"],
    policies: [
      { org: ORGS.example, summary: "3 ПК, 1 сервер", cells: [yes("Серверы"), plain("ПК: да, 45 с"), plain("Пн–Пт 8–20"), yes("Всегда"), yes(), no()] },
      { org: ORGS.clinic, summary: "2 ПК, 14 на стене", cells: [yes("Анализаторы"), plain("Да, обязательно"), plain("Круглосуточно"), yes("Всегда"), { text: "Только из базы знаний", tone: "orange" }, yes()] },
      { org: ORGS.port, summary: "1 хранилище", cells: [no(), plain("Да, 30 с"), plain("Пн–Сб 7–22"), plain("По желанию"), yes(), no()] },
      { org: ORGS.market, summary: "2 кассы", cells: [yes("Кассы"), plain("Кассы: нет"), plain("Ночью — только дежурный"), yes("Всегда"), no(), no()] },
    ],
    roles: ["Админ", "Старший", "Инженер"],
    permissions: [
      { label: "Подключаться с согласия", code: "remote.connect", values: [yes("да"), yes("да"), yes("да")] },
      { label: "Без присмотра", code: "remote.unattended", values: [yes("да"), yes("да"), plain("своя команда")] },
      { label: "Командная строка и скрипты", code: "remote.shell", values: [yes("да"), yes("да"), no("нет")] },
      { label: "Смотреть чужие записи", code: "remote.recordings.view", values: [yes("да"), plain("команда"), no("нет")] },
      { label: "Подключиться к чужому сеансу", code: "remote.shadow", values: [yes("да"), yes("да"), no("нет")] },
      { label: "Менять правила", code: "remote.policies.manage", values: [yes("да"), no("нет"), no("нет")] },
    ],
    security,
    retention: { recordingsDays: 90, journalYears: 3 },
    installer: {
      command: "msiexec /i virtualoff-agent.msi /qn ORG=<код организации> TOKEN=•••••• MODE=consent",
      latest: "1.4.2",
      versions: [
        { version: "1.4.2", count: 131 },
        { version: "1.4.1", count: 20 },
        { version: "1.4.0", count: 9 },
        { version: "1.3.9", count: 6 },
        { version: "1.2.4", count: 2 },
      ],
    },
    servers: [
      { name: "Сервер соединений · основной", state: "ok", detail: "168 агентов" },
      { name: "Ретранслятор · основной", state: "ok", detail: "2 сеанса · 6 Мбит/с" },
      { name: "Ретранслятор · резерв", state: "warning", detail: "задержка 120 мс" },
    ],
    routesToday: { direct: 81, relay: 19 },
  };
}
