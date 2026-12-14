import type { Device } from "../../domain/devices";
import type { DeviceDetails } from "../types";

// Все названия, люди и ID — придуманные (репозиторий публичный).
// Адреса — из диапазона 192.0.2.0/24, который зарезервирован для документации.
export const MINUTE = 60_000;
export const ORGS = {
  example: "ООО «Пример»",
  market: "Тест-Маркет",
  clinic: "Клиника «Демо»",
  studio: "Студия «Образец»",
  port: "Порт «Условный»",
} as const;

export const ENGINEERS = { me: "Иван Д.", maria: "Мария Т.", oleg: "Олег П." } as const;

type Extra = Omit<DeviceDetails, keyof Device>;

interface Seed {
  readonly device: Omit<Device, "lastSeen"> & { readonly offlineMin?: number };
  readonly extra: Extra;
}

const SEEDS: readonly Seed[] = [
  {
    device: { id: "184 220 517", name: "ACC-PC01", org: ORGS.example, user: "Бухгалтер, Анна К.", os: "Windows 11 Pro", online: true, busy: true, access: "consent", team: "Первая линия" },
    extra: {
      ip: "192.0.2.44", route: "p2p", latencyMs: 18, cmdb: "КЕ-0412 · Рабочая станция", agent: "1.4.2 · служба Windows",
      ticket: { id: "10482", title: "Не печатает учётная программа на сетевой принтер" },
      recent: [{ when: "Вчера", engineer: ENGINEERS.oleg, durationMin: 38, recorded: true }, { when: "09.12", engineer: ENGINEERS.maria, durationMin: 12, recorded: false }],
    },
  },
  {
    device: { id: "184 220 902", name: "ACC-PC02", org: ORGS.example, user: "Бухгалтерия", os: "Windows 11 Pro", online: false, busy: false, access: "consent", team: "Первая линия", offlineMin: 45 },
    extra: { route: "none", cmdb: "КЕ-0413 · Рабочая станция", agent: "1.4.1", recent: [] },
  },
  {
    device: { id: "730 118 442", name: "SRV-1C", org: ORGS.example, user: "сервер", os: "Windows Server 2022", online: true, busy: false, access: "unattended", team: "Серверная" },
    extra: {
      ip: "192.0.2.5", route: "turn", latencyMs: 41, cmdb: "КЕ-0398 · Сервер", agent: "1.4.2 · до входа в систему",
      ticket: { id: "10477", title: "Медленно открывается база зарплаты" },
      recent: [{ when: "Сегодня", engineer: ENGINEERS.oleg, durationMin: 41, recorded: true }],
    },
  },
  {
    device: { id: "305 118 640", name: "KASSA-02", org: ORGS.market, user: "Касса, зал 2", os: "Windows 10 IoT", online: false, busy: false, access: "unattended", team: "Выездная", offlineMin: 130 },
    extra: {
      ip: "192.0.2.32", route: "none", cmdb: "КЕ-0233 · Кассовый терминал", agent: "1.4.0",
      ticket: { id: "10471", title: "Касса не выгружает чеки" },
      recent: [{ when: "Вчера", engineer: ENGINEERS.maria, durationMin: 1, recorded: true }],
    },
  },
  {
    device: { id: "305 118 777", name: "KASSA-03", org: ORGS.market, user: "Касса, зал 1", os: "Windows 10 IoT", online: true, busy: false, access: "unattended", team: "Выездная" },
    extra: { ip: "192.0.2.33", route: "p2p", latencyMs: 24, cmdb: "КЕ-0234 · Кассовый терминал", agent: "1.4.2", recent: [] },
  },
  {
    device: { id: "412 905 033", name: "REG-01", org: ORGS.clinic, user: "Регистратура, окно 1", os: "Windows 10 Pro", online: true, busy: false, access: "consent", team: "Первая линия" },
    extra: {
      ip: "192.0.2.21", route: "p2p", latencyMs: 9, cmdb: "КЕ-1120 · Рабочая станция", agent: "1.4.1 · есть обновление",
      ticket: { id: "10490", title: "Сканер штрихкодов не видит полисы" },
      recent: [{ when: "Сегодня", engineer: ENGINEERS.maria, durationMin: 22, recorded: true }],
    },
  },
  {
    device: { id: "412 905 210", name: "SRV-LAB", org: ORGS.clinic, user: "Сервер анализатора", os: "Windows Server 2022", online: true, busy: false, access: "unattended", team: "Серверная" },
    extra: { ip: "192.0.2.80", route: "p2p", latencyMs: 11, cmdb: "КЕ-1188 · Анализатор", agent: "1.4.2 · до входа в систему", recent: [] },
  },
  {
    device: { id: "560 771 004", name: "DIR-MAC", org: ORGS.studio, user: "Директор", os: "macOS 15", online: true, busy: true, access: "consent", team: "Первая линия" },
    extra: { ip: "192.0.2.12", route: "p2p", latencyMs: 22, agent: "1.4.2", recent: [{ when: "10.12", engineer: ENGINEERS.oleg, durationMin: 8, recorded: true }] },
  },
  {
    device: { id: "901 556 017", name: "NAS-01", org: ORGS.port, user: "хранилище", os: "Ubuntu 22.04", online: true, busy: false, access: "view-only", team: "Серверная" },
    extra: { ip: "192.0.2.3", route: "turn", latencyMs: 36, cmdb: "КЕ-0915 · Хранилище", agent: "1.3.9 · без экрана, устарел", recent: [] },
  },
];

/** Гость по коду быстрого подключения: в списке устройств его нет, но сеанс открыть можно. */
export const GUEST: DeviceDetails = {
  id: "guest-551208", name: "Гость · по коду", org: ORGS.market, user: "Новый сотрудник", os: "Windows 11", online: true, busy: true,
  access: "consent", team: "Первая линия", lastSeen: 0, route: "turn", latencyMs: 48, agent: "разовая программа",
  ticket: { id: "10495", title: "Не открывается почта у нового сотрудника" }, recent: [],
};

export function devicesAt(now: number): DeviceDetails[] {
  return SEEDS.map(({ device: { offlineMin, ...device }, extra }) => ({
    ...device,
    lastSeen: now - (offlineMin ?? 0) * MINUTE,
    ...extra,
  }));
}

/** Убирает подробности: в списке устройств их нет. */
export function toDevice({ id, name, org, user, os, online, busy, access, team, lastSeen }: DeviceDetails): Device {
  return { id, name, org, user, os, online, busy, access, team, lastSeen };
}
