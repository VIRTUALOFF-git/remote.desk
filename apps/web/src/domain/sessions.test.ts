import { formatDuration, sessionFlags, type SessionRecord } from "./sessions";

const base: SessionRecord = {
  id: "s1",
  startedAt: new Date(2026, 11, 14, 10, 0).getTime(),
  durationMin: 25,
  engineer: "Инженер 1",
  device: "ACC-PC01",
  org: "ООО «Пример»",
  ticket: "10482",
  unattended: false,
  recorded: true,
};

describe("session flags", () => {
  it("has no flags for a normal daytime session with a ticket", () => {
    expect(sessionFlags(base)).toEqual([]);
  });

  it("flags a session without a ticket", () => {
    expect(sessionFlags({ ...base, ticket: undefined })).toContain("no-ticket");
  });

  it("flags work outside 08:00–20:00 and unattended night access", () => {
    const night = new Date(2026, 11, 14, 2, 30).getTime();
    expect(sessionFlags({ ...base, startedAt: night })).toContain("outside-hours");
    expect(sessionFlags({ ...base, startedAt: night, unattended: true })).toContain("night-unattended");
    expect(sessionFlags({ ...base, unattended: true })).not.toContain("night-unattended");
  });
});

describe("duration", () => {
  it("formats minutes as hours and minutes", () => {
    expect(formatDuration(25)).toBe("25 мин");
    expect(formatDuration(60)).toBe("1 ч");
    expect(formatDuration(95)).toBe("1 ч 35 мин");
  });
});
