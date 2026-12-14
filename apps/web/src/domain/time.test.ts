import { agoLabel, greeting } from "./time";

describe("greeting", () => {
  it("depends on the hour", () => {
    expect(greeting(3)).toBe("Доброй ночи");
    expect(greeting(9)).toBe("Доброе утро");
    expect(greeting(14)).toBe("Добрый день");
    expect(greeting(20)).toBe("Добрый вечер");
  });
});

describe("ago", () => {
  const now = 10 * 24 * 3600_000;
  it("uses minutes, hours and days and never goes negative", () => {
    expect(agoLabel(now + 5000, now)).toBe("только что");
    expect(agoLabel(now - 2 * 60_000, now)).toBe("2 мин назад");
    expect(agoLabel(now - 3 * 3600_000, now)).toBe("3 ч назад");
    expect(agoLabel(now - 2 * 24 * 3600_000, now)).toBe("2 дн назад");
  });
});
