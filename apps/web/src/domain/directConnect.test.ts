import { describeDirectFailure, isDirectPass, isLinkedDevice, isTicketRequired, takeDirectPass } from "./directConnect";

const failure = (status: number, message: string, code?: string) => Object.assign(new Error(message), { status, code });

describe("прямое подключение: служебный пропуск", () => {
  it("узнаёт пропуск invite:<8 символов из алфавита кода>", () => {
    expect(isDirectPass("invite:AB23CD45")).toBe(true);
    expect(isDirectPass("invite:ab23cd45")).toBe(false);
    expect(isDirectPass("invite:AB23CD4")).toBe(false);
    expect(isDirectPass("invite:AB23CD4O")).toBe(false);
    expect(isDirectPass("ab12cd")).toBe(false);
  });

  it("напрямую — только ПК с программой, привязанный к организации", () => {
    expect(isLinkedDevice({ organizationId: "o1", source: "agent" })).toBe(true);
    expect(isLinkedDevice({ organizationId: null, source: "agent" })).toBe(false);
    expect(isLinkedDevice({ organizationId: "o1", source: "manual" })).toBe(false);
  });
});

describe("прямое подключение: понятные ошибки", () => {
  it("403 — предлагает ввести пароль и показывает текст сервиса", () => {
    expect(describeDirectFailure(failure(403, "Компьютер не привязан к организации"))).toEqual({
      message: "Компьютер не привязан к организации. Введите пароль — он показан в программе на компьютере клиента.",
      askPassword: true,
    });
  });

  it("уже понятный текст повторно не дополняется", () => {
    const once = describeDirectFailure(failure(403, "Компьютер не привязан")).message;
    expect(describeDirectFailure(failure(403, once)).message).toBe(once);
    const busy = describeDirectFailure(failure(409, "Конфликт: данные уже изменились или такая запись есть")).message;
    expect(describeDirectFailure(failure(409, busy)).message).toBe(busy);
  });

  it("403 без своего текста — общий понятный текст", () => {
    const result = describeDirectFailure(failure(403, "Недостаточно прав для этого действия"));
    expect(result.askPassword).toBe(true);
    expect(result.message).toMatch(/не привязан к клиенту или у вас нет права/);
  });

  it("«не в сети» и 429 — пароль не предлагает", () => {
    expect(describeDirectFailure(failure(409, "Компьютер не в сети!", "offline"))).toEqual({ message: "Компьютер не в сети.", askPassword: false });
    expect(describeDirectFailure(failure(409, "Компьютер не в сети!"))).toEqual({ message: "Компьютер не в сети.", askPassword: false });
    expect(describeDirectFailure(failure(409, "Конфликт: данные уже изменились или такая запись есть")).message).toMatch(/не в сети или занят/);
    expect(describeDirectFailure(failure(429, "что угодно")).message).toMatch(/Подождите минуту/);
    expect(describeDirectFailure(failure(429, "что угодно", "rate-limited-device")).askPassword).toBe(false);
  });

  it("нужен номер заявки — пароль не предлагаем", () => {
    const refusal = failure(409, "К серверам этого клиента подключаются только с номером заявки", "ticket-required");
    expect(describeDirectFailure(refusal)).toEqual({ message: "К серверам этого клиента подключаются только с номером заявки.", askPassword: false });
    expect(isTicketRequired(refusal)).toBe(true);
    expect(isTicketRequired(failure(409, "не в сети", "offline"))).toBe(false);
    expect(isTicketRequired("ticket-required")).toBe(false);
  });

  it("сервер соединения не знает ПК (409 с причиной) — предлагает пароль", () => {
    expect(describeDirectFailure(failure(409, "Сервер соединения не знает этот ПК — подключайтесь по ID и паролю", "engine-not-found"))).toEqual({
      message: "Сервер соединения не знает этот ПК — подключайтесь по ID и паролю. Введите пароль — он показан в программе на компьютере клиента.",
      askPassword: true,
    });
    expect(describeDirectFailure(failure(409, "Конфликт: данные уже изменились или такая запись есть", "engine-conflict"))).toEqual({
      message: expect.stringMatching(/без пароля.*Введите пароль/),
      askPassword: true,
    });
  });

  it("503 — предлагает пароль, текст сервиса сохраняется", () => {
    expect(describeDirectFailure(failure(503, "Сервер соединения недоступен", "engine-unavailable"))).toEqual({
      message: "Сервер соединения недоступен. Введите пароль — он показан в программе на компьютере клиента.",
      askPassword: true,
    });
    expect(describeDirectFailure(failure(503, "Сервис временно недоступен, попробуйте позже")).message).toMatch(/Сервер соединения не отвечает.*Введите пароль/);
  });

  it("сервис не ответил или что-то другое — текст ошибки как есть", () => {
    expect(describeDirectFailure(failure(0, "Сервис недоступен")).message).toBe("Сервис недоступен");
    expect(describeDirectFailure(new Error("сломалось")).message).toBe("сломалось");
    expect(describeDirectFailure("строка").message).toBe("Не удалось подключиться. Попробуйте ещё раз.");
  });
});

describe("прямое подключение: пропуск уходит в просмотрщик и не остаётся в данных", () => {
  it("кладёт пропуск для ID без пробелов и убирает его из данных окна", () => {
    const store = vi.fn();
    const data = takeDirectPass({ deviceId: "184 220 517", name: "ACC-PC01", directPass: "invite:AB23CD45" }, store);
    expect(store).toHaveBeenCalledWith({ id: "184220517", password: "invite:AB23CD45" });
    expect(data).toEqual({ deviceId: "184 220 517", name: "ACC-PC01" });
    expect(JSON.stringify(data)).not.toContain("invite:");
  });

  it("без пропуска ничего не кладёт", () => {
    const store = vi.fn();
    expect(takeDirectPass({ deviceId: "184 220 517" }, store)).toEqual({ deviceId: "184 220 517" });
    expect(store).not.toHaveBeenCalled();
  });

  it("испорченный пропуск не передаёт", () => {
    const store = vi.fn();
    expect(takeDirectPass({ deviceId: "184 220 517", directPass: "invite:bad" }, store)).toEqual({ deviceId: "184 220 517" });
    expect(store).not.toHaveBeenCalled();
  });
});
