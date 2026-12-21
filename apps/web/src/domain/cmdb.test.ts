import { type CmdbItem, cmdbLabel, cmdbShortLabel, filterCmdbItems, linkedNote } from "./cmdb";

const item = (over: Partial<CmdbItem> = {}): CmdbItem => ({
  id: "c1",
  name: "БУХ-03",
  cardNo: 512,
  serialNumber: "PF2XK9L1",
  model: "ThinkCentre",
  typeName: "Рабочая станция",
  contactName: "Анна К.",
  linkedTo: null,
  ...over,
});

describe("подписи карточки", () => {
  it("полная: номер, имя, серийный номер", () => {
    expect(cmdbLabel(item())).toBe("№512 · БУХ-03 · PF2XK9L1");
  });
  it("короткая: номер и имя", () => {
    expect(cmdbShortLabel(item())).toBe("№512 · БУХ-03");
  });
  it("без номера и серийного — только имя", () => {
    expect(cmdbLabel(item({ cardNo: null, serialNumber: null }))).toBe("БУХ-03");
    expect(cmdbShortLabel(item({ cardNo: null }))).toBe("БУХ-03");
  });
});

describe("поиск в окне выбора", () => {
  const list = [item(), item({ id: "c2", name: "Касса зал 2", cardNo: 77, serialNumber: "KS-0002" }), item({ id: "c3", name: "Сервер", cardNo: null, serialNumber: null })];
  it("пустой запрос — все", () => {
    expect(filterCmdbItems(list, "  ")).toHaveLength(3);
  });
  it("по имени без учёта регистра и пробелов", () => {
    expect(filterCmdbItems(list, "кассазал").map((i) => i.id)).toEqual(["c2"]);
  });
  it("по номеру карточки, с № и без", () => {
    expect(filterCmdbItems(list, "512").map((i) => i.id)).toEqual(["c1"]);
    expect(filterCmdbItems(list, "№77").map((i) => i.id)).toEqual(["c2"]);
  });
  it("по серийному номеру", () => {
    expect(filterCmdbItems(list, "ks-0002").map((i) => i.id)).toEqual(["c2"]);
  });
});

describe("отметка «привязана к …»", () => {
  it("свободная — нет отметки", () => {
    expect(linkedNote(item(), null)).toBeNull();
  });
  it("у другого ПК — его имя", () => {
    expect(linkedNote(item({ linkedTo: "ACC-PC01" }), null)).toBe("привязана к ACC-PC01");
  });
  it("у этого же ПК — нет отметки", () => {
    expect(linkedNote(item({ linkedTo: "ACC-PC01" }), "c1")).toBeNull();
  });
});
