import { countByStatus, deviceAction, filterDevices, lastSeenLabel, onlinePercent, type Device } from "./devices";

const base = { os: "Windows 11", busy: false, team: "Первая линия", lastSeen: 0 } as const;

const devices: Device[] = [
  { ...base, id: "123 456 789", name: "ACC-PC01", org: "ООО «Пример»", user: "Иванов И.", online: true, access: "consent" },
  { ...base, id: "987 654 321", name: "KASSA-02", org: "Тест-Маркет", user: "Касса", online: false, access: "unattended", team: "Выездная" },
  { ...base, id: "555 000 111", name: "DIR-MAC", org: "ООО «Пример»", user: "Петров П.", online: true, access: "unattended", os: "macOS 15" },
];

describe("device filters", () => {
  it("returns everything without filters", () => {
    expect(filterDevices(devices, {})).toHaveLength(3);
  });

  it("filters by organization, team, online and unattended", () => {
    expect(filterDevices(devices, { org: "ООО «Пример»" }).map((d) => d.name)).toEqual(["ACC-PC01", "DIR-MAC"]);
    expect(filterDevices(devices, { team: "Выездная" }).map((d) => d.name)).toEqual(["KASSA-02"]);
    expect(filterDevices(devices, { status: "online" }).map((d) => d.name)).toEqual(["ACC-PC01", "DIR-MAC"]);
    expect(filterDevices(devices, { status: "offline" }).map((d) => d.name)).toEqual(["KASSA-02"]);
    expect(filterDevices(devices, { status: "all" })).toHaveLength(3);
    expect(filterDevices(devices, { unattendedOnly: true }).map((d) => d.name)).toEqual(["KASSA-02", "DIR-MAC"]);
  });

  it("searches by name, user and ID ignoring case and spaces in the ID", () => {
    expect(filterDevices(devices, { query: "kassa" }).map((d) => d.name)).toEqual(["KASSA-02"]);
    expect(filterDevices(devices, { query: "петров" }).map((d) => d.name)).toEqual(["DIR-MAC"]);
    expect(filterDevices(devices, { query: "123456" }).map((d) => d.name)).toEqual(["ACC-PC01"]);
  });
});

describe("status counts for the filter row", () => {
  it("counts all, online and offline devices", () => {
    expect(countByStatus(devices)).toEqual({ all: 3, online: 2, offline: 1 });
    expect(countByStatus([])).toEqual({ all: 0, online: 0, offline: 0 });
  });
});

describe("device action", () => {
  it("offers to wake an offline computer, return to a busy one and connect otherwise", () => {
    expect(deviceAction(devices[1])).toBe("wake");
    expect(deviceAction({ ...devices[0], busy: true })).toBe("return");
    expect(deviceAction(devices[0])).toBe("connect");
  });
});

describe("online share", () => {
  it("rounds the percent and survives an empty list", () => {
    expect(onlinePercent(142, 168)).toBe(85);
    expect(onlinePercent(0, 0)).toBe(0);
  });
});

describe("last seen", () => {
  const now = 10 * 24 * 3600_000;
  it("says 'в сети' for online devices", () => {
    expect(lastSeenLabel({ online: true, lastSeen: 0 }, now)).toBe("в сети");
  });
  it("uses minutes, hours and days", () => {
    expect(lastSeenLabel({ online: false, lastSeen: now - 30_000 }, now)).toBe("только что");
    expect(lastSeenLabel({ online: false, lastSeen: now - 5 * 60_000 }, now)).toBe("5 мин назад");
    expect(lastSeenLabel({ online: false, lastSeen: now - 2 * 3600_000 }, now)).toBe("2 ч назад");
    expect(lastSeenLabel({ online: false, lastSeen: now - 3 * 24 * 3600_000 }, now)).toBe("3 дн назад");
  });
});
