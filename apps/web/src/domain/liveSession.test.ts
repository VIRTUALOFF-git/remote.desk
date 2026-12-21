import { NOT_BILLED, billableMinutes, billingText, formatClock, toggleAt } from "./liveSession";

describe("session clock", () => {
  it("formats elapsed time as hh:mm:ss", () => {
    expect(formatClock(0)).toBe("00:00:00");
    expect(formatClock((14 * 60 + 22) * 1000)).toBe("00:14:22");
    expect(formatClock((2 * 3600 + 5) * 1000)).toBe("02:00:05");
    expect(formatClock(-5000)).toBe("00:00:00");
  });
});

describe("billable minutes", () => {
  it("rounds up to the step with a minimum of one step", () => {
    expect(billableMinutes(0)).toBe(5);
    expect(billableMinutes((14 * 60 + 22) * 1000)).toBe(15);
    expect(billableMinutes(15 * 60 * 1000)).toBe(15);
    expect(billableMinutes(16 * 60 * 1000, 10)).toBe(20);
    // Как в сервисе: больше 240 минут не списываем.
    expect(billableMinutes(5 * 60 * 60 * 1000)).toBe(240);
  });
});

describe("toggle", () => {
  it("returns a new list with one item flipped", () => {
    const list = [true, false];
    const next = toggleAt(list, 1);
    expect(next).toEqual([true, true]);
    expect(list).toEqual([true, false]);
  });
});

describe("billingText: что будет со временем после сеанса", () => {
  it("учётка из Service Desk — спишем в заявку", () => {
    expect(billingText("service-desk", 15)).toBe("спишем 15 мин в заявку");
  });
  it("своя учётка Remote — время не будет списано", () => {
    expect(billingText("own", 15)).toBe(NOT_BILLED);
    expect(NOT_BILLED).toBe("время не будет списано: учётка не из Service Desk");
  });
});
