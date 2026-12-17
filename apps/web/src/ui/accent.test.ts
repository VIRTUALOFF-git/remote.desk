import { ACCENTS, DEFAULT_ACCENT, accentVars, applyAccent, readAccent, saveAccent } from "./accent";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe("accent colour", () => {
  it("offers the same ten colours as Service Desk, green first and by default", () => {
    expect(ACCENTS.map((a) => a.label)).toEqual([
      "Зелёный",
      "Синий",
      "Индиго",
      "Бирюзовый",
      "Оранжевый",
      "Жёлтый",
      "Розовый",
      "Фуксия",
      "Фиолетовый",
      "Серый",
    ]);
    expect(DEFAULT_ACCENT).toBe("green");
    expect(ACCENTS[0].base).toBe("#00A35E");
  });

  it("falls back to green when nothing or something unknown is saved", () => {
    expect(readAccent(memoryStorage())).toBe("green");
    expect(readAccent(memoryStorage({ "remote.accent": "neon" }))).toBe("green");
  });

  it("remembers the chosen colour in this browser", () => {
    const storage = memoryStorage();
    saveAccent("blue", storage);
    expect(readAccent(storage)).toBe("blue");
  });

  it("does not break when the browser forbids storage", () => {
    const broken = memoryStorage();
    broken.getItem = () => {
      throw new Error("blocked");
    };
    broken.setItem = () => {
      throw new Error("blocked");
    };
    expect(readAccent(broken)).toBe("green");
    expect(() => saveAccent("blue", broken)).not.toThrow();
  });

  it("turns a colour into CSS variables with RGB channels", () => {
    expect(accentVars("green")).toEqual({
      "--brand": "0 163 94",
      "--brand-dark": "0 133 77",
      "--brand-darker": "0 102 59",
      "--brand-soft": "230 249 241",
    });
  });

  it("applies the colour to the page", () => {
    const root = document.createElement("div");
    applyAccent("blue", root);
    expect(root.style.getPropertyValue("--brand")).toBe(accentVars("blue")["--brand"]);
    expect(root.dataset.accent).toBe("blue");
  });
});
