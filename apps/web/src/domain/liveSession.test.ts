import { billableMinutes, formatClock, toggleAt } from "./liveSession";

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
