import { ApiError } from "../api/http";
import { deskLoginErrorText, deskLoginLink, deskNextPath, isAdmin, loginErrorText, readDeskTicket, returnPath } from "./auth";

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

describe("sign-in through Service Desk", () => {
  it("reads the ticket from the address fragment", () => {
    expect(readDeskTicket("#ticket=abc.def-123")).toBe("abc.def-123");
    expect(readDeskTicket("#other=1&ticket=xyz")).toBe("xyz");
    expect(readDeskTicket("#ticket=a+b/c%3D")).toBe("a+b/c=");
  });

  it("has no ticket when the fragment is empty or has none", () => {
    expect(readDeskTicket("")).toBeNull();
    expect(readDeskTicket("#")).toBeNull();
    expect(readDeskTicket("#ticket=")).toBeNull();
    expect(readDeskTicket("#ticket=%20%20")).toBeNull();
    expect(readDeskTicket("#foo=bar")).toBeNull();
    expect(readDeskTicket("#ticket=%E0%A4%A")).toBeNull();
  });

  it("explains why the sign-in did not work", () => {
    expect(deskLoginErrorText(new ApiError(401, "x"))).toBe("Пропуск недействителен, войдите заново из Service Desk");
    expect(deskLoginErrorText(new ApiError(400, "x"))).toBe("Пропуск недействителен, войдите заново из Service Desk");
    expect(deskLoginErrorText(new ApiError(503, "x"))).toBe("Вход через Service Desk не настроен");
    expect(deskLoginErrorText(new ApiError(429, "x"))).toBe("Слишком много попыток. Подождите 15 минут и попробуйте снова");
    expect(deskLoginErrorText(new ApiError(0, "Сервис недоступен — проверьте связь"))).toBe("Сервис недоступен — проверьте связь");
    expect(deskLoginErrorText(new ApiError(500, "Сервис временно недоступен"))).toBe("Сервис временно недоступен");
    expect(deskLoginErrorText(new Error("сбой"))).toBe("Пропуск недействителен, войдите заново из Service Desk");
  });

  it("accepts only a web address for the Service Desk button", () => {
    expect(deskLoginLink("https://desk.example.test/remote-login")).toBe("https://desk.example.test/remote-login");
    expect(deskLoginLink("http://desk.example.test/remote-login")).toBe("http://desk.example.test/remote-login");
    expect(deskLoginLink("javascript:alert(1)")).toBeNull();
    expect(deskLoginLink("/relative")).toBeNull();
    expect(deskLoginLink("")).toBeNull();
    expect(deskLoginLink(null)).toBeNull();
    expect(deskLoginLink(42)).toBeNull();
  });
});

describe("deskNextPath: куда перейти после входа через Service Desk", () => {
  const DEVICE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  it("окно сеанса ПК из деска — как есть, с номером заявки и без", () => {
    expect(deskNextPath(`/connect/${DEVICE}`)).toBe(`/connect/${DEVICE}`);
    expect(deskNextPath(`/connect/${DEVICE}?ticket=1024`)).toBe(`/connect/${DEVICE}?ticket=1024`);
  });
  it.each([["/connect/184220517"], [`/connect/${DEVICE}?ticket=0`], [`/connect/${DEVICE}?ticket=1024&x=1`], [`//evil.example.test/connect/${DEVICE}`]])(
    "кривой адрес подключения — на главную (%s)",
    (value) => {
      expect(deskNextPath(value)).toBe("/");
    },
  );
  const GOOD = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
  it("страница заявки — как есть", () => {
    expect(deskNextPath(GOOD)).toBe(GOOD);
  });
  it("заявка без клиента — тоже страница заявки", () => {
    expect(deskNextPath("/from-ticket?ticket=1024")).toBe("/from-ticket?ticket=1024");
  });
  it.each([[undefined], [null], [""], ["/devices"], ["https://evil.example.test/"], ["//evil.example.test"], [`${GOOD}&x=1`], ["/from-ticket?ticket=1024&company="], [42]])(
    "иначе — на главную (%s)",
    (value) => {
      expect(deskNextPath(value)).toBe("/");
    },
  );
});
