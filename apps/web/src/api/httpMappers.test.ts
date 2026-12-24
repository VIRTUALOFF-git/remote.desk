import {
  UNASSIGNED_ORG,
  accessOf,
  buildOverview,
  sessionWindowOf,
  toDetails,
  toDevice,
  toEngineer,
  toJournalRecord,
  toProfile,
  toSessionRecord,
  toUnassigned,
} from "./httpMappers";

import { GUEST, LAST_MONTH, LIVE, LOOSE, MIN, NOW, ORG, ORG_ALWAYS, PC, SERVER, SESSION, iso } from "../test/serverFixtures";

describe("profile and engineers", () => {
  it("builds the profile with first name and initials", () => {
    expect(toProfile({ id: "e1", login: "ivan", name: "Иван Демо", role: "admin" })).toEqual({ name: "Иван Демо", firstName: "Иван", initials: "ИД", login: "ivan", role: "admin", source: "own" });
    expect(toProfile({ id: "e2", login: "x", name: "Олег", role: "engineer" }).initials).toBe("О");
    expect(toProfile({ id: "e3", login: "x", name: "  ", role: "engineer" }).initials).toBe("?");
  });

  it("профиль несёт источник учётки; старый сервис без source — своя учётка", () => {
    expect(toProfile({ id: "e1", login: "ivan", name: "Иван Демо", role: "senior", source: "service-desk" }).source).toBe("service-desk");
    expect(toProfile({ id: "e1", login: "ivan", name: "Иван Демо", role: "senior" } as never).source).toBe("own");
  });

  it("converts an engineer with the creation time", () => {
    expect(toEngineer({ id: "e1", login: "ivan", name: "Иван", role: "senior", active: false, createdAt: iso(NOW), source: "own" })).toEqual({
      id: "e1", login: "ivan", name: "Иван", role: "senior", active: false, createdAt: NOW, source: "own",
    });
  });
});

describe("devices", () => {
  it("allows unattended access only to servers of organizations that permit it", () => {
    expect(accessOf(SERVER, ORG)).toBe("unattended");
    expect(accessOf(PC, ORG)).toBe("consent");
    expect(accessOf(SERVER, ORG_ALWAYS)).toBe("consent");
    expect(accessOf(SERVER, undefined)).toBe("consent");
  });

  it("converts a device for the list, with the ID grouped by three", () => {
    expect(toDevice(PC, ORG, false)).toEqual({
      id: "184 220 517", name: "ACC-PC01", org: ORG.name, user: "Анна", os: "Windows 11", online: true, busy: false,
      access: "consent", team: "Бухгалтерия", lastSeen: NOW,
    });
  });

  it("puts a device without organization into «Неразобранные»", () => {
    const device = toDevice(LOOSE, undefined, true);
    expect(device).toMatchObject({ org: UNASSIGNED_ORG, user: "", os: "", team: "Без группы", lastSeen: 0, busy: true });
  });

  it("adds details and recent sessions for the device card", () => {
    const details = toDetails(SERVER, ORG, [SESSION, LIVE], false, NOW);
    expect(details).toMatchObject({ id: "730 118 442", route: "none", agent: "1.4.2", access: "unattended" });
    expect(details.recent).toEqual([
      { when: "Сегодня 11:30", engineer: "Иван Д.", durationMin: 20, recorded: false },
      { when: "Сегодня 11:55", engineer: "Иван Д.", durationMin: 5, recorded: false },
    ]);
    expect(toDetails(LOOSE, undefined, [], false, NOW).agent).toBe("нет данных");
  });

  it("converts an unassigned device", () => {
    expect(toUnassigned(LOOSE)).toEqual({ id: "d3", engineId: "999 000 111", name: "NEW-PC", user: "", os: "", online: true, lastSeen: 0 });
  });
});

describe("sessions", () => {
  it("converts a finished session", () => {
    expect(toSessionRecord(SESSION, NOW)).toEqual({
      id: "s1", startedAt: NOW - 30 * MIN, durationMin: 20, engineer: "Иван Д.", device: "ACC-PC01", org: ORG.name,
      ticket: "10482", unattended: false, recorded: false, note: "Готово",
      deskState: "sent", billMinutes: 20, billCapped: false,
    });
  });

  it("идущий сеанс помечен live; причина отказа деска переносится", () => {
    expect(toSessionRecord(LIVE, NOW)).toMatchObject({ live: true, deskState: "none" });
    expect(toSessionRecord({ ...SESSION, deskState: "failed", deskError: "Заявка закрыта" }, NOW)).toMatchObject({ deskState: "failed", deskError: "Заявка закрыта" });
  });

  it("пометка «вне рабочих часов» — от сервиса; у старых сеансов (null) её нет", () => {
    expect(toSessionRecord({ ...SESSION, outsideHours: true }, NOW).outsideHours).toBe(true);
    expect(toSessionRecord({ ...SESSION, outsideHours: false }, NOW).outsideHours).toBe(false);
    expect(toSessionRecord({ ...SESSION, outsideHours: null }, NOW)).not.toHaveProperty("outsideHours");
  });

  it("counts a running session up to now and names a one-time PC", () => {
    expect(toSessionRecord(LIVE, NOW)).toMatchObject({ durationMin: 5, ticket: undefined, note: undefined });
    expect(toSessionRecord(GUEST, NOW)).toMatchObject({ device: "Разовый ПК", org: "" });
  });

  it("converts a journal entry", () => {
    expect(toJournalRecord({ id: "j1", at: iso(NOW), engineerId: null, engineerName: null, action: "auth.login", targetType: null, targetId: null, details: {}, ip: null })).toEqual({
      id: "j1", at: NOW, engineer: "система", action: "auth.login", ip: undefined,
    });
    expect(toJournalRecord({ id: "j2", at: iso(NOW), engineerId: "e1", engineerName: "Иван", action: "x", targetType: null, targetId: null, details: null, ip: "198.51.100.1" }).ip).toBe("198.51.100.1");
  });
});

describe("overview", () => {
  const overview = () =>
    buildOverview({
      devices: [PC, SERVER, LOOSE],
      organizations: [ORG, ORG_ALWAYS, { ...ORG, id: "o3", name: "Архив", archived: true }],
      sessions: [SESSION, LIVE, GUEST, LAST_MONTH],
      codes: [
        { id: "c1", ticket: "10495", expiresAt: iso(NOW + 10 * MIN) },
        { id: "c2", ticket: null, expiresAt: iso(NOW + 5 * MIN) },
      ],
      knownCodes: new Map([["c1", "482913"]]),
      now: NOW,
    });

  it("counts devices and today's sessions", () => {
    expect(overview()).toMatchObject({ devicesOnline: 2, devicesTotal: 3, sessionsToday: 3, minutesToday: 28, noTicketToday: 1, oneTimeToday: 1 });
  });

  it("lists live sessions with their source", () => {
    expect(overview().live).toEqual([
      { id: "s2", deviceId: "184 220 517", device: "ACC-PC01", org: ORG.name, engineer: "Иван Д.", ticket: undefined, source: "own", startedAt: NOW - 5 * MIN },
      { id: "s3", deviceId: "", device: "Разовый ПК", org: "", engineer: "Иван Д.", ticket: "10482", source: "one-time", startedAt: NOW - 3 * MIN },
    ]);
  });

  it("lists active organizations with this month's sessions", () => {
    expect(overview().organizations).toEqual([
      { name: ORG.name, devices: 2, online: 1, sessionsPerMonth: 2, source: "own" },
      { name: "Клиника", devices: 2, online: 1, sessionsPerMonth: 0, source: "service-desk" },
    ]);
  });

  it("asks to sort out new devices and to attach a ticket", () => {
    expect(overview().attention).toEqual([
      { id: "no-ticket", level: "critical", text: "1 сеанс сегодня без заявки", action: { label: "привязать", to: "/sessions" } },
      { id: "unassigned", level: "warning", text: "1 устройство ждёт разбора", action: { label: "разобрать", to: "/unassigned" } },
    ]);
  });

  it("shows waiting codes, hiding values issued elsewhere", () => {
    expect(overview().waitingCodes).toEqual([
      { id: "c1", value: "482913", ticket: "10495", expiresAt: NOW + 10 * MIN },
      { id: "c2", value: "••••••", ticket: undefined, expiresAt: NOW + 5 * MIN },
    ]);
  });

  it("has nothing to ask about when everything is in order", () => {
    const quiet = buildOverview({ devices: [PC], organizations: [ORG], sessions: [SESSION], codes: [], knownCodes: new Map(), now: NOW });
    expect(quiet.attention).toEqual([]);
  });
});

describe("session window", () => {
  it("shows the real device and session, with placeholders for what the engine does not report yet", () => {
    const window = sessionWindowOf({ device: PC, organization: ORG, session: SESSION, engineer: "Иван Д." });
    expect(window).toMatchObject({ deviceId: "184 220 517", name: "ACC-PC01", user: "Анна", org: ORG.name, engineer: "Иван Д.", startedAt: NOW - 30 * MIN, recording: false });
    expect(window.ticket?.id).toBe("10482");
    expect(window.system).toContainEqual({ label: "Агент", value: "1.4.2" });
    expect(sessionWindowOf({ device: LOOSE, organization: undefined, session: LIVE, engineer: "Иван Д." })).toMatchObject({ org: UNASSIGNED_ORG, ticket: undefined });
  });
});

describe("карточка оборудования в данных ПК", () => {
  it("toDevice переносит карточку, без неё — поля нет", () => {
    const card = { id: "c-512", name: "БУХ-03", cardNo: 512, serialNumber: null };
    expect(toDevice({ ...PC, cmdb: card }, ORG, false).cmdb).toEqual(card);
    expect(toDevice({ ...PC, cmdb: null }, ORG, false)).not.toHaveProperty("cmdb");
    expect(toDevice(PC, ORG, false)).not.toHaveProperty("cmdb");
  });
});
