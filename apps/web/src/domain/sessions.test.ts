import { filterSessions, matchesView, formatDuration, sessionFlags, sessionStats, sessionsToCsv, whenLabel, type SessionRecord } from "./sessions";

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

describe("when label", () => {
  const now = new Date(2026, 11, 14, 12, 0).getTime();
  it("says today and yesterday, otherwise the date", () => {
    expect(whenLabel(new Date(2026, 11, 14, 10, 28).getTime(), now)).toBe("Сегодня 10:28");
    expect(whenLabel(new Date(2026, 11, 13, 18, 5).getTime(), now)).toBe("Вчера 18:05");
    expect(whenLabel(new Date(2026, 11, 10, 9, 45).getTime(), now)).toBe("10.12 09:45");
  });
});

describe("session stats", () => {
  const now = new Date(2026, 11, 14, 12, 0).getTime();
  const sessions: SessionRecord[] = [
    { ...base, id: "a", durationMin: 60, rating: 5, firstTimeFix: true },
    { ...base, id: "b", durationMin: 30, rating: 4, firstTimeFix: false, ticket: undefined },
    { ...base, id: "c", durationMin: 30, firstTimeFix: true },
    { ...base, id: "old", startedAt: new Date(2026, 10, 30, 10, 0).getTime(), durationMin: 600, rating: 1 },
  ];

  it("counts only the current month", () => {
    const stats = sessionStats(sessions, now);
    expect(stats.count).toBe(3);
    expect(stats.hours).toBe(2);
    expect(stats.firstTimeFixPercent).toBe(67);
    expect(stats.averageRating).toBe(4.5);
    expect(stats.attention).toBe(1);
  });

  it("returns empty numbers for a month without sessions", () => {
    const stats = sessionStats([], now);
    expect(stats).toEqual({ count: 0, hours: 0, firstTimeFixPercent: null, averageRating: null, attention: 0 });
  });
});

describe("session filters", () => {
  const sessions: SessionRecord[] = [base, { ...base, id: "b", engineer: "Инженер 2", org: "Тест-Маркет" }];
  it("filters by engineer and organization", () => {
    expect(filterSessions(sessions, {}).map((s) => s.id)).toEqual(["s1", "b"]);
    expect(filterSessions(sessions, { engineer: "Инженер 2" }).map((s) => s.id)).toEqual(["b"]);
    expect(filterSessions(sessions, { org: "ООО «Пример»" }).map((s) => s.id)).toEqual(["s1"]);
  });
});

describe("csv export", () => {
  it("writes a header and escapes quotes, semicolons and formulas", () => {
    const csv = sessionsToCsv([
      { ...base, note: 'Файл "отчёт"; скрипт' },
      { ...base, id: "x", device: "=HYPERLINK()", ticket: undefined },
    ]);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe("Когда;Инженер;Компьютер;Клиент;Заявка;Длительность, мин;Отметки");
    expect(lines[1]).toBe('14.12.2026 10:00;Инженер 1;ACC-PC01;ООО «Пример»;10482;25;"Файл ""отчёт""; скрипт"');
    expect(lines[2]).toContain(";'=HYPERLINK();");
    expect(lines[2]).toContain(";без заявки;");
  });

  it("neutralises formulas hidden behind a leading tab", () => {
    const csv = sessionsToCsv([{ ...base, device: "\t=1+1" }]);
    expect(csv.split("\r\n")[1]).toContain(";'\t=1+1;");
  });
});

describe("quick views of the journal", () => {
  const now = new Date(2026, 11, 14, 18, 0).getTime();
  const yesterday = { ...base, id: "s2", startedAt: new Date(2026, 11, 13, 11, 0).getTime() };
  const noTicket = { ...base, id: "s3", ticket: undefined };
  const night = { ...base, id: "s4", startedAt: new Date(2026, 11, 14, 2, 0).getTime() };

  it("all shows everything", () => {
    expect([base, yesterday, noTicket, night].filter((s) => matchesView(s, "all", now))).toHaveLength(4);
  });

  it("today keeps only sessions started today", () => {
    expect([base, yesterday, noTicket, night].filter((s) => matchesView(s, "today", now)).map((s) => s.id)).toEqual(["s1", "s3", "s4"]);
  });

  it("attention keeps sessions with any red flag", () => {
    expect([base, yesterday, noTicket, night].filter((s) => matchesView(s, "attention", now)).map((s) => s.id)).toEqual(["s3", "s4"]);
  });

  it("no-ticket keeps sessions without a ticket", () => {
    expect([base, yesterday, noTicket, night].filter((s) => matchesView(s, "no-ticket", now)).map((s) => s.id)).toEqual(["s3"]);
  });
});
