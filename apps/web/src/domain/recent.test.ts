import { describe, expect, it } from "vitest";
import type { Device } from "./devices";
import type { SessionRecord } from "./sessions";
import { recentDevices } from "./recent";

const device = (id: string, name: string): Device => ({ id, name, org: "Пример", user: "u", os: "Windows", online: true, busy: false, access: "consent", team: "", lastSeen: 0 });
const session = (device: string, startedAt: number): SessionRecord => ({ id: `${device}-${startedAt}`, startedAt, durationMin: 5, engineer: "Иван", device, org: "Пример", unattended: false, recorded: false });

describe("recentDevices", () => {
  const devices = [device("1", "ACC-PC01"), device("2", "SRV-1C"), device("3", "DIR-MAC"), device("4", "REG-09")];

  it("берёт ПК из последних сеансов, свежие первыми, без повторов", () => {
    const sessions = [session("SRV-1C", 10), session("ACC-PC01", 30), session("SRV-1C", 40), session("DIR-MAC", 20)];
    expect(recentDevices(sessions, devices).map((d) => d.name)).toEqual(["SRV-1C", "ACC-PC01", "DIR-MAC"]);
  });

  it("пропускает ПК, которых больше нет в списке, и не больше limit", () => {
    const sessions = [session("OLD-PC", 50), session("REG-09", 40), session("ACC-PC01", 30)];
    expect(recentDevices(sessions, devices, 1).map((d) => d.name)).toEqual(["REG-09"]);
  });

  it("нет сеансов — пусто", () => {
    expect(recentDevices([], devices)).toEqual([]);
  });
});

describe("recentDevices — одинаковые имена", () => {
  it("различает ПК с одним именем у разных клиентов", () => {
    const a = { ...device("1", "BUH-PC"), org: "Пример" };
    const b = { ...device("2", "BUH-PC"), org: "Демо" };
    const s = { ...session("BUH-PC", 10), org: "Демо" };
    expect(recentDevices([s], [a, b]).map((d) => d.id)).toEqual(["2"]);
  });
});
