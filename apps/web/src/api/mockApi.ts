import type { Device } from "../domain/devices";
import type { SessionRecord } from "../domain/sessions";
import type { Overview, RemoteApi } from "./types";

// Все названия, люди и ID — придуманные (репозиторий публичный).
const MINUTE = 60_000;

function devicesAt(now: number): Device[] {
  return [
    { id: "184 220 517", name: "ACC-PC01", org: "ООО «Пример»", user: "Бухгалтерия", os: "Windows 11", online: true, unattended: false, lastSeen: now },
    { id: "184 220 902", name: "ACC-PC02", org: "ООО «Пример»", user: "Бухгалтерия", os: "Windows 11", online: false, unattended: false, lastSeen: now - 45 * MINUTE },
    { id: "305 118 640", name: "KASSA-02", org: "Тест-Маркет", user: "Касса", os: "Windows 10", online: false, unattended: true, lastSeen: now - 130 * MINUTE },
    { id: "305 118 777", name: "KASSA-03", org: "Тест-Маркет", user: "Касса", os: "Windows 10", online: true, unattended: true, lastSeen: now },
    { id: "412 905 033", name: "REG-01", org: "Клиника «Демо»", user: "Регистратура", os: "Windows 11", online: true, unattended: false, lastSeen: now },
    { id: "412 905 210", name: "SRV-LAB", org: "Клиника «Демо»", user: "Сервер анализатора", os: "Windows Server 2022", online: true, unattended: true, lastSeen: now },
    { id: "560 771 004", name: "DIR-MAC", org: "Студия «Образец»", user: "Директор", os: "macOS 15", online: false, unattended: false, lastSeen: now - 3 * 24 * 60 * MINUTE },
  ];
}

function sessionsAt(now: number): SessionRecord[] {
  const day = new Date(now);
  const at = (daysAgo: number, hour: number, minute = 0) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysAgo, hour, minute).getTime();
  return [
    { id: "s-101", startedAt: at(0, 10, 5), durationMin: 25, engineer: "Инженер 1", device: "ACC-PC01", org: "ООО «Пример»", ticket: "10482", unattended: false, recorded: true },
    { id: "s-102", startedAt: at(0, 11, 40), durationMin: 12, engineer: "Инженер 2", device: "REG-01", org: "Клиника «Демо»", unattended: false, recorded: true },
    { id: "s-103", startedAt: at(1, 2, 15), durationMin: 40, engineer: "Инженер 1", device: "SRV-LAB", org: "Клиника «Демо»", ticket: "10471", unattended: true, recorded: true },
    { id: "s-104", startedAt: at(1, 15, 0), durationMin: 95, engineer: "Инженер 3", device: "KASSA-03", org: "Тест-Маркет", ticket: "10466", unattended: true, recorded: false },
    { id: "s-105", startedAt: at(2, 21, 30), durationMin: 8, engineer: "Инженер 2", device: "DIR-MAC", org: "Студия «Образец»", unattended: false, recorded: true },
  ];
}

function overviewAt(now: number): Overview {
  return {
    devicesOnline: 4,
    devicesTotal: 7,
    sessionsToday: 2,
    oneTimeToday: 1,
    live: [
      { id: "l-1", device: "ACC-PC01", org: "ООО «Пример»", engineer: "Инженер 1", ticket: "10482", source: "service-desk", startedAt: now - 14 * MINUTE },
      { id: "l-2", device: "Гость · по коду", org: "Тест-Маркет", engineer: "Инженер 2", ticket: "10495", source: "one-time", startedAt: now - 3 * MINUTE },
      { id: "l-3", device: "DIR-MAC", org: "Студия «Образец»", engineer: "Инженер 3", source: "own", startedAt: now - 22 * MINUTE },
    ],
    organizations: [
      { name: "ООО «Пример»", devices: 2, online: 1, sessionsPerMonth: 18, source: "service-desk" },
      { name: "Тест-Маркет", devices: 2, online: 1, sessionsPerMonth: 11, source: "service-desk" },
      { name: "Клиника «Демо»", devices: 2, online: 2, sessionsPerMonth: 9, source: "service-desk" },
      { name: "Студия «Образец»", devices: 1, online: 0, sessionsPerMonth: 3, source: "own" },
    ],
    attention: [
      { id: "a-1", level: "critical", text: "2 сеанса без заявки" },
      { id: "a-2", level: "warning", text: "KASSA-02 не в сети 2 ч, есть открытая заявка" },
      { id: "a-3", level: "info", text: "1 разовый ПК предлагает сделать постоянным" },
    ],
  };
}

export function createMockApi(clock: () => number = Date.now): RemoteApi {
  return {
    getOverview: async () => overviewAt(clock()),
    listDevices: async () => devicesAt(clock()),
    listSessions: async () => sessionsAt(clock()),
  };
}
