import { describe, expect, it } from "vitest";
import type { Device } from "./devices";
import type { SessionRecord } from "./sessions";
import { orgActivity, orgInitials } from "./orgs";

const NOW = new Date(2026, 11, 20, 12).getTime();
const DAY = 86_400_000;
const device = (name: string, org: string, online: boolean): Device => ({ id: name, name, org, user: "u", os: "Windows", online, busy: false, access: "consent", team: "", lastSeen: 0 });
const session = (org: string, startedAt: number, durationMin: number): SessionRecord => ({ id: `${org}-${startedAt}`, startedAt, durationMin, engineer: "Иван", device: "PC", org, unattended: false, recorded: false });

describe("orgActivity", () => {
  const devices = [device("A", "Пример", true), device("B", "Пример", false), device("C", "Демо", true)];
  const sessions = [
    session("Пример", NOW - DAY, 30),
    session("Пример", NOW - 2 * DAY, 60),
    session("Пример", new Date(2026, 10, 15).getTime(), 90),
    session("Демо", NOW - DAY, 10),
  ];

  it("считает компьютеры, сеансы и часы клиента за текущий месяц", () => {
    const a = orgActivity("Пример", devices, sessions, NOW);
    expect(a.devices.map((d) => d.name)).toEqual(["A", "B"]);
    expect(a.offline).toBe(1);
    expect(a.sessionsMonth).toBe(2);
    expect(a.minutesMonth).toBe(90);
  });

  it("последние сеансы — свежие первыми, не больше limit", () => {
    const a = orgActivity("Пример", devices, sessions, NOW, 2);
    expect(a.recent.map((s) => s.durationMin)).toEqual([30, 60]);
  });

  it("клиент без компьютеров и сеансов — нули", () => {
    expect(orgActivity("Новый", devices, sessions, NOW)).toEqual({ devices: [], offline: 0, sessionsMonth: 0, minutesMonth: 0, recent: [] });
  });
});

describe("orgInitials", () => {
  it("берёт буквы из названия без формы собственности и кавычек", () => {
    expect(orgInitials("ООО «Пример»")).toBe("ПР");
    expect(orgInitials("Клиника «Демо»")).toBe("КД");
    expect(orgInitials("Тест-Маркет")).toBe("ТМ");
    expect(orgInitials("ИП Тестов")).toBe("ТЕ");
    expect(orgInitials("  ")).toBe("?");
  });
});
