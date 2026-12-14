import { ApiError } from "../api/http";
import { isAdmin, loginErrorText, returnPath } from "./auth";

describe("sign-in texts", () => {
  it("explains a wrong login or password", () => {
    expect(loginErrorText(new ApiError(401, "Нужно войти заново"))).toBe("Неверный логин или пароль");
  });

  it("explains the lock after too many attempts", () => {
    expect(loginErrorText(new ApiError(429, "x"))).toBe("Слишком много попыток. Подождите 15 минут и попробуйте снова");
  });

  it("passes other errors through", () => {
    expect(loginErrorText(new ApiError(0, "Сервис недоступен"))).toBe("Сервис недоступен");
    expect(loginErrorText(new Error("сбой"))).toBe("сбой");
    expect(loginErrorText("строка")).toBe("строка");
  });
});

describe("where to return after sign-in", () => {
  it("returns to the page the engineer opened", () => {
    expect(returnPath("/devices?q=SRV")).toBe("/devices?q=SRV");
  });

  it("goes home instead of the login page or another site", () => {
    expect(returnPath(undefined)).toBe("/");
    expect(returnPath("/login")).toBe("/");
    expect(returnPath("//example.com/x")).toBe("/");
    expect(returnPath("https://example.com")).toBe("/");
    expect(returnPath(42)).toBe("/");
  });
});

describe("roles", () => {
  it("knows who is an admin", () => {
    expect(isAdmin({ role: "admin" })).toBe(true);
    expect(isAdmin({ role: "senior" })).toBe(false);
    expect(isAdmin(undefined)).toBe(false);
  });
});
