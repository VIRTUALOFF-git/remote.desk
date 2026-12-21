import { cmdbShortLabel } from "../../domain/cmdb";
import type { SessionRecord } from "../../domain/sessions";
import type { DeviceDetails, Overview, Recording, SessionWindow } from "../types";
import { ENGINEERS, MINUTE, ORGS } from "./devices";

// Все названия, люди и номера заявок — придуманные.

export function sessionsAt(now: number): SessionRecord[] {
  const day = new Date(now);
  const at = (daysAgo: number, hour: number, minute = 0) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysAgo, hour, minute).getTime();
  return [
    { id: "s-101", startedAt: at(0, 10, 28), durationMin: 15, engineer: ENGINEERS.me, device: "ACC-PC01", org: ORGS.example, ticket: "10482", unattended: false, recorded: true, note: "Файл 1 · скрипт 1", rating: 5, firstTimeFix: true, deskState: "sent", billMinutes: 15 },
    { id: "s-102", startedAt: at(0, 9, 50), durationMin: 22, engineer: ENGINEERS.maria, device: "REG-01", org: ORGS.clinic, ticket: "10490", unattended: false, recorded: true, note: "Без замечаний", rating: 5, firstTimeFix: true, deskState: "queued", billMinutes: 25 },
    { id: "s-103", startedAt: at(0, 6, 12), durationMin: 41, engineer: ENGINEERS.oleg, device: "SRV-1C", org: ORGS.example, unattended: true, recorded: true, firstTimeFix: false },
    { id: "s-104", startedAt: at(0, 8, 40), durationMin: 6, engineer: ENGINEERS.maria, device: "NAS-01", org: ORGS.port, ticket: "10466", unattended: false, recorded: false, note: "Только просмотр", firstTimeFix: true, deskState: "failed", deskError: "Заявка №10466 уже закрыта", billMinutes: 10 },
    { id: "s-105", startedAt: at(1, 18, 5), durationMin: 38, engineer: ENGINEERS.oleg, device: "ACC-PC01", org: ORGS.example, ticket: "10461", unattended: false, recorded: true, note: "Передано 12 файлов", rating: 4, firstTimeFix: false, deskState: "sent", billMinutes: 240, billCapped: true },
    { id: "s-106", startedAt: at(1, 16, 30), durationMin: 10, engineer: ENGINEERS.me, device: "SRV-LAB", org: ORGS.clinic, ticket: "10455", unattended: true, recorded: true, note: "Перезагрузка с возвратом", rating: 5, firstTimeFix: true, deskState: "own_account", billMinutes: 10 },
    { id: "s-107", startedAt: at(1, 14, 2), durationMin: 1, engineer: ENGINEERS.maria, device: "KASSA-02", org: ORGS.market, ticket: "10471", unattended: true, recorded: true, note: "Клиент прервал сеанс", rating: 3 },
    { id: "s-108", startedAt: at(4, 21, 30), durationMin: 8, engineer: ENGINEERS.oleg, device: "DIR-MAC", org: ORGS.studio, ticket: "10440", unattended: false, recorded: true, rating: 5, firstTimeFix: true },
  ];
}

export function overviewAt(now: number, devices: readonly DeviceDetails[]): Overview {
  return {
    devicesOnline: devices.filter((d) => d.online).length,
    devicesTotal: devices.length,
    sessionsToday: 6,
    minutesToday: 252,
    noTicketToday: 1,
    oneTimeToday: 1,
    live: [
      { id: "l-1", deviceId: "184 220 517", device: "ACC-PC01", org: ORGS.example, engineer: ENGINEERS.me, ticket: "10482", source: "service-desk", startedAt: now - 14 * MINUTE },
      { id: "l-2", deviceId: "guest-551208", device: "Гость · по коду", org: ORGS.market, engineer: ENGINEERS.maria, ticket: "10495", source: "one-time", startedAt: now - 3 * MINUTE },
      { id: "l-3", deviceId: "560 771 004", device: "DIR-MAC", org: ORGS.studio, engineer: ENGINEERS.oleg, source: "own", startedAt: now - 22 * MINUTE },
    ],
    organizations: [
      { name: ORGS.example, devices: 3, online: 2, sessionsPerMonth: 18, source: "service-desk" },
      { name: ORGS.market, devices: 2, online: 1, sessionsPerMonth: 11, source: "service-desk" },
      { name: ORGS.clinic, devices: 2, online: 2, sessionsPerMonth: 9, source: "service-desk" },
      { name: ORGS.studio, devices: 1, online: 1, sessionsPerMonth: 3, source: "own" },
      { name: ORGS.port, devices: 1, online: 1, sessionsPerMonth: 2, source: "service-desk" },
    ],
    attention: [
      { id: "a-1", level: "critical", text: "1 сеанс сегодня без заявки", action: { label: "привязать", to: "/sessions" } },
      { id: "a-2", level: "warning", text: "Агент на NAS-01 устарел", action: { label: "обновить", to: "/settings/installers" } },
      { id: "a-3", level: "warning", text: "KASSA-02 не в сети 2 ч, есть открытая заявка" },
      { id: "a-4", level: "info", text: "1 разовый ПК предлагает сделать постоянным" },
    ],
    waitingCodes: [
      { value: "482913", ticket: "10495", expiresAt: now + 14 * MINUTE + 12_000 },
      { value: "907340", expiresAt: now + 6 * MINUTE + 40_000 },
    ],
  };
}

export function recordingFor(session: SessionRecord): Recording {
  const durationSec = session.durationMin * 60;
  const at = (share: number) => Math.round(durationSec * share);
  return {
    sessionId: session.id,
    durationSec,
    events: [
      { atSec: 0, kind: "consent", text: session.unattended ? "Подключение без присмотра по правилу" : "Клиент разрешил управление" },
      { atSec: at(0.08), kind: "action", text: "Открыт «Диспетчер устройств»" },
      { atSec: at(0.25), kind: "script", text: "Скрипт: перезапуск службы печати" },
      { atSec: at(0.38), kind: "snapshot", text: "Снимок экрана → в заявку" },
      { atSec: at(0.6), kind: "file", text: "Передан файл driver.zip (18 МБ)" },
      { atSec: durationSec, kind: "end", text: "Сеанс завершён инженером" },
    ],
  };
}

export function sessionWindowFor(device: DeviceDetails, now: number): SessionWindow {
  return {
    deviceId: device.id,
    name: device.name,
    user: device.user,
    org: device.org,
    ...(device.cmdb ? { cmdb: cmdbShortLabel(device.cmdb) } : {}),
    engineer: ENGINEERS.me,
    startedAt: now - (14 * 60 + 22) * 1000,
    monitors: device.os.startsWith("Windows") ? 2 : 1,
    recording: true,
    channel: {
      route: device.route === "none" ? "turn" : device.route,
      latencyMs: device.latencyMs ?? 40,
      codec: "H.264",
      resolution: "1920×1080",
      fps: 60,
      mbps: 2.1,
      encryption: "DTLS-SRTP",
    },
    ticket: device.ticket && {
      ...device.ticket,
      checklist: [
        { text: "Проверить очередь печати", done: true },
        { text: "Проверить связь с принтером", done: true },
        { text: "Переустановить драйвер", done: false },
      ],
      hint: "В 3 похожих заявках помогал перезапуск службы печати и очистка её очереди.",
    },
    system: [
      { label: "Процессор", value: "загрузка 23%" },
      { label: "Память", value: "16 ГБ · занято 9,8" },
      { label: "Диск C:", value: "свободно 7 ГБ из 237", warn: true },
      { label: "Без перезагрузки", value: "12 дней" },
      { label: "Принтеры", value: "Сетевой принтер (ошибка), PDF" },
      { label: "Агент", value: device.agent },
    ],
    chat: [
      { from: "client", text: "Здравствуйте! Я на месте, могу отойти?" },
      { from: "engineer", text: "Да, конечно. Минут 10, потом проверим печать вместе." },
    ],
    scripts: [
      { name: "Перезапустить службу печати", shell: "PowerShell" },
      { name: "Очистить временные файлы", shell: "PowerShell" },
      { name: "Сбросить кэш учётной программы", shell: "cmd" },
      { name: "Проверить диск и SMART", shell: "PowerShell" },
    ],
  };
}
