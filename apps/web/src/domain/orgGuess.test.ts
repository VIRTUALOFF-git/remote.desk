import { describe, expect, it } from "vitest";
import type { Device } from "./devices";
import { guessOrg, namePrefix } from "./orgGuess";

const device = (name: string, org: string): Device => ({ id: name, name, org, user: "u", os: "Windows", online: true, busy: false, access: "consent", team: "", lastSeen: 0 });

describe("namePrefix", () => {
  it("отрезает номер в конце имени", () => {
    expect(namePrefix("ACC-PC03")).toBe("ACC-PC");
    expect(namePrefix("kassa_12")).toBe("KASSA");
    expect(namePrefix("SRV1C")).toBe("SRV1C");
  });

  it("не считает признаком стандартные имена Windows и короткие приставки", () => {
    expect(namePrefix("DESKTOP-7K2M")).toBeNull();
    expect(namePrefix("LAPTOP-QW3")).toBeNull();
    expect(namePrefix("PC-1")).toBeNull();
  });
});

describe("guessOrg", () => {
  const devices = [device("ACC-PC01", "ООО «Пример»"), device("ACC-PC02", "ООО «Пример»"), device("KASSA-01", "Тест-Маркет"), device("ACC-PC09", "Студия")];

  it("предлагает организацию, где больше всего ПК с похожим именем", () => {
    expect(guessOrg("ACC-PC03", devices)).toEqual({ org: "ООО «Пример»", like: ["ACC-PC01", "ACC-PC02"] });
  });

  it("нет похожих имён — подсказки нет", () => {
    expect(guessOrg("DESKTOP-7K2M", devices)).toBeNull();
    expect(guessOrg("MINI-PC", devices)).toBeNull();
  });
});
