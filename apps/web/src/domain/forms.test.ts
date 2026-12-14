import { newDeviceProblem, newEngineerProblem, passwordProblem } from "./forms";

describe("adding a PC by ID", () => {
  const good = { engineId: "184 220 517", name: "ACC-PC01", organizationId: "o1" };

  it("accepts a filled form", () => {
    expect(newDeviceProblem(good)).toBeNull();
  });

  it("names the first problem", () => {
    expect(newDeviceProblem({ ...good, engineId: "12" })).toBe("ID компьютера — от 8 до 12 цифр");
    expect(newDeviceProblem({ ...good, name: "  " })).toBe("Введите имя компьютера");
    expect(newDeviceProblem({ ...good, organizationId: "" })).toBe("Выберите организацию");
  });
});

describe("adding an engineer", () => {
  const good = { login: "maria.t", name: "Мария Т.", password: "long-enough" };

  it("accepts a filled form", () => {
    expect(newEngineerProblem(good)).toBeNull();
  });

  it("checks the login, the name and the password", () => {
    expect(newEngineerProblem({ ...good, login: "м" })).toMatch(/Логин/);
    expect(newEngineerProblem({ ...good, login: "has space" })).toMatch(/Логин/);
    expect(newEngineerProblem({ ...good, name: " " })).toBe("Введите имя инженера");
    expect(newEngineerProblem({ ...good, password: "short" })).toBe("Пароль — не короче 10 символов");
  });

  it("checks a new password on its own", () => {
    expect(passwordProblem("1234567890")).toBeNull();
    expect(passwordProblem("123456789")).toBe("Пароль — не короче 10 символов");
  });
});
