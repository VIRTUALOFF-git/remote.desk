import { DEFAULT_WORK_HOURS, type OrgRules, type Rules, orderOrgs, rulesProblem, rulesSummary, sameRules, timeOptions, withRule } from "./rules";

const RULES: Rules = { askConsent: false, serversUnattended: false, serverTicketRequired: false, filesAllowed: true, workHours: DEFAULT_WORK_HOURS };
const org = (name: string, own = false): OrgRules => ({ id: name, name, own, version: own ? `v-${name}` : null, rules: RULES });

describe("список клиентов", () => {
  it("свои правила — выше, внутри — по алфавиту; поиск без учёта регистра", () => {
    const orgs = [org("Яблоко"), org("арбуз"), org("Слива", true), org("Банан", true)];
    expect(orderOrgs(orgs, "").map((o) => o.name)).toEqual(["Банан", "Слива", "арбуз", "Яблоко"]);
    expect(orderOrgs(orgs, "  АН ").map((o) => o.name)).toEqual(["Банан"]);
    expect(orderOrgs(orgs, "нет такого")).toEqual([]);
  });

  it("коротко о правилах", () => {
    expect(rulesSummary(RULES)).toBe("без вопроса · серверы закрыты");
    expect(rulesSummary({ ...RULES, askConsent: true, serversUnattended: true })).toBe("спрашивать · серверы открыты");
    expect(rulesSummary({ ...RULES, serversUnattended: true, serverTicketRequired: true })).toBe("без вопроса · серверы по заявке");
    // Без доступа к серверам номер заявки ничего не решает.
    expect(rulesSummary({ ...RULES, serverTicketRequired: true })).toBe("без вопроса · серверы закрыты");
  });
});

describe("правка", () => {
  it("закрыли серверы — требование заявки снимается вместе с ними", () => {
    const strict = { ...RULES, serversUnattended: true, serverTicketRequired: true };
    expect(withRule(strict, { serversUnattended: false })).toEqual(RULES);
    expect(withRule(RULES, { askConsent: true })).toEqual({ ...RULES, askConsent: true });
  });

  it("порядок выбора дней не считается изменением", () => {
    expect(sameRules(RULES, { ...RULES, workHours: { days: [5, 4, 3, 2, 1], from: "08:00", to: "20:00" } })).toBe(true);
    expect(sameRules(RULES, { ...RULES, workHours: { days: [1, 2, 3, 4], from: "08:00", to: "20:00" } })).toBe(false);
    expect(sameRules(RULES, { ...RULES, workHours: { ...DEFAULT_WORK_HOURS, to: "21:00" } })).toBe(false);
    expect(sameRules(RULES, { ...RULES, workHours: null })).toBe(false);
    expect(sameRules({ ...RULES, workHours: null }, { ...RULES, workHours: null })).toBe(true);
    expect(sameRules(RULES, { ...RULES, serverTicketRequired: true })).toBe(false);
    expect(sameRules(RULES, { ...RULES, filesAllowed: false })).toBe(false);
    expect(rulesSummary({ ...RULES, filesAllowed: false })).toBe("без вопроса · серверы закрыты · без файлов");
  });

  it("говорит, что не так с рабочими часами", () => {
    expect(rulesProblem(RULES)).toBeNull();
    expect(rulesProblem({ ...RULES, workHours: null })).toBeNull();
    expect(rulesProblem({ ...RULES, workHours: { ...DEFAULT_WORK_HOURS, days: [] } })).toMatch(/хотя бы один день/);
    expect(rulesProblem({ ...RULES, workHours: { days: [1], from: "20:00", to: "08:00" } })).toMatch(/раньше конца/);
    expect(rulesProblem({ ...RULES, workHours: { days: [1], from: "08:00", to: "24:00" } })).toBeNull();
  });
});

describe("варианты времени", () => {
  it("каждые 15 минут; конец — до 24:00, начало — нет", () => {
    expect(timeOptions("08:00", false).slice(0, 2)).toEqual(["00:00", "00:15"]);
    expect(timeOptions("08:00", false).at(-1)).toBe("23:45");
    expect(timeOptions("20:00", true).at(-1)).toBe("24:00");
  });

  it("сохранённое «нестандартное» время не теряется", () => {
    expect(timeOptions("08:10", false).slice(32, 35)).toEqual(["08:00", "08:10", "08:15"]);
  });
});
