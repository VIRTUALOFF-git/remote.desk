import { searchCommands, type Command } from "./commands";

const ITEMS: Command[] = [
  { id: "page:/devices", group: "Страницы", label: "Устройства", to: "/devices" },
  { id: "page:/sessions", group: "Страницы", label: "Сеансы", to: "/sessions" },
  { id: "pc:1", group: "Компьютеры", label: "SRV-1C", hint: "ООО «Пример» · ID 730 118 442", to: "/devices?q=730118442" },
  { id: "pc:2", group: "Компьютеры", label: "ACC-PC01", hint: "ООО «Пример» · Анна К.", to: "/devices?q=ACC-PC01" },
  { id: "pc:3", group: "Компьютеры", label: "KASSA-02", hint: "Тест-Маркет", to: "/devices?q=KASSA-02" },
];

describe("searchCommands", () => {
  it("keeps the given order when nothing is typed", () => {
    expect(searchCommands(ITEMS, "").map((c) => c.id)).toEqual(["page:/devices", "page:/sessions", "pc:1", "pc:2", "pc:3"]);
  });

  it("finds by name, client or user regardless of case", () => {
    expect(searchCommands(ITEMS, "acc").map((c) => c.id)).toEqual(["pc:2"]);
    expect(searchCommands(ITEMS, "пример").map((c) => c.id)).toEqual(["pc:1", "pc:2"]);
    expect(searchCommands(ITEMS, "анна").map((c) => c.id)).toEqual(["pc:2"]);
  });

  it("finds by ID typed with or without spaces", () => {
    expect(searchCommands(ITEMS, "730118").map((c) => c.id)).toEqual(["pc:1"]);
    expect(searchCommands(ITEMS, "730 118").map((c) => c.id)).toEqual(["pc:1"]);
  });

  it("needs every word and puts names that start with the query first", () => {
    expect(searchCommands(ITEMS, "пример srv").map((c) => c.id)).toEqual(["pc:1"]);
    expect(searchCommands(ITEMS, "с").map((c) => c.id)[0]).toBe("page:/sessions");
  });

  it("returns nothing for gibberish and respects the limit", () => {
    expect(searchCommands(ITEMS, "щщщ")).toEqual([]);
    expect(searchCommands(ITEMS, "", 2)).toHaveLength(2);
  });
});
