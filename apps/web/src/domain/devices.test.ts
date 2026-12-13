import { filterDevices, lastSeenLabel, type Device } from "./devices";

const devices: Device[] = [
  { id: "123 456 789", name: "ACC-PC01", org: "ООО «Пример»", user: "Иванов И.", os: "Windows 11", online: true, unattended: false, lastSeen: 0 },
  { id: "987 654 321", name: "KASSA-02", org: "Тест-Маркет", user: "Касса", os: "Windows 10", online: false, unattended: true, lastSeen: 0 },
  { id: "555 000 111", name: "DIR-MAC", org: "ООО «Пример»", user: "Петров П.", os: "macOS 15", online: true, unattended: true, lastSeen: 0 },
];

describe("device filters", () => {
  it("returns everything without filters", () => {
    expect(filterDevices(devices, {})).toHaveLength(3);
  });

  it("filters by organization, online and unattended", () => {
    expect(filterDevices(devices, { org: "ООО «Пример»" }).map((d) => d.name)).toEqual(["ACC-PC01", "DIR-MAC"]);
    expect(filterDevices(devices, { onlineOnly: true }).map((d) => d.name)).toEqual(["ACC-PC01", "DIR-MAC"]);
    expect(filterDevices(devices, { unattendedOnly: true }).map((d) => d.name)).toEqual(["KASSA-02", "DIR-MAC"]);
  });

  it("searches by name, user and ID ignoring case and spaces in the ID", () => {
    expect(filterDevices(devices, { query: "kassa" }).map((d) => d.name)).toEqual(["KASSA-02"]);
    expect(filterDevices(devices, { query: "петров" }).map((d) => d.name)).toEqual(["DIR-MAC"]);
    expect(filterDevices(devices, { query: "123456" }).map((d) => d.name)).toEqual(["ACC-PC01"]);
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
