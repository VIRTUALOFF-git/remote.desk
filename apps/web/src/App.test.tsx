import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "./App";
import { ApiError } from "./api/http";
import { createMockApi } from "./api/mockApi";
import { FIXED_NOW, failingApi, renderWithApi } from "./test/render";
import { DevicesPage } from "./pages/DevicesPage";
import { HomePage } from "./pages/HomePage";
import { QuickConnectPage } from "./pages/QuickConnectPage";
import { SessionsPage } from "./pages/SessionsPage";

describe("console shell", () => {
  it("shows the menu, the desk status and the home page", async () => {
    const api = createMockApi(() => FIXED_NOW);
    // Меню сверяет время обмена с настоящими часами, поэтому «свежий обмен» считаем от них.
    vi.spyOn(api, "getIntegration").mockResolvedValue({ connected: true, enabled: true, lastSyncAt: Date.now() - 2 * 60_000, pendingOutbox: 0 });
    renderWithApi(<App />, { api });
    const nav = await screen.findByRole("navigation", { name: "Разделы" });
    expect(within(nav).getByRole("link", { name: "Главная" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByText("Идут сейчас")).toBeInTheDocument();
    expect(await screen.findByText("Связан с Service Desk")).toBeInTheDocument();
  });

  it("opens a section that is not in the mockup as a placeholder", async () => {
    renderWithApi(<App />, { route: "/audit" });
    expect(await screen.findByText(/в разработке/)).toBeInTheDocument();
  });

  it("opens settings sections instead of placeholders", async () => {
    renderWithApi(<App />, { route: "/policies" });
    expect(await screen.findByRole("heading", { name: "Настройки удалённого доступа" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Правила по клиентам" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Правила по клиентам" })).toHaveAttribute("aria-selected", "true");
  });

  it("в меню один пункт «Настройки», разделы настроек — только вкладками", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />);
    const nav = await screen.findByRole("navigation", { name: "Разделы" });
    for (const hidden of ["Пользователи и роли", "Политики доступа", "Установщики агента", "Интеграции", "Серверы", "Оформление"]) {
      expect(within(nav).queryByRole("link", { name: hidden })).not.toBeInTheDocument();
    }
    await user.click(within(nav).getByRole("link", { name: "Настройки" }));
    expect(await screen.findByRole("tab", { name: "Правила по клиентам" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: "Интеграции" }));
    expect(screen.getByRole("tab", { name: "Интеграции" })).toHaveAttribute("aria-selected", "true");
    expect(within(nav).getByRole("link", { name: "Настройки" })).toHaveAttribute("aria-current", "page");
  });

  it("открывает вкладку настроек по ссылке /settings/servers", async () => {
    renderWithApi(<App />, { route: "/settings/servers" });
    expect(await screen.findByRole("tab", { name: "Серверы" })).toHaveAttribute("aria-selected", "true");
  });

  it("searches devices from the header", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />);
    await user.click(await screen.findByRole("button", { name: /Найти компьютер/ }));
    const dialog = screen.getByRole("dialog", { name: "Быстрый поиск" });
    await user.type(within(dialog).getByRole("combobox"), "SRV");
    expect(await within(dialog).findByRole("option", { name: /SRV-1C/ })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Enter}");
    expect(screen.queryByRole("dialog", { name: "Быстрый поиск" })).not.toBeInTheDocument();
    const list = await screen.findByRole("region", { name: "Список устройств" });
    expect(await within(list).findByText("SRV-1C")).toBeInTheDocument();
    expect(within(list).queryByText("KASSA-03")).not.toBeInTheDocument();
  });

  it("opens the quick search with Ctrl+K and goes to a page", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />);
    await screen.findByRole("button", { name: /Найти компьютер/ });
    await user.keyboard("{Control>}k{/Control}");
    const dialog = screen.getByRole("dialog", { name: "Быстрый поиск" });
    await user.type(within(dialog).getByRole("combobox"), "стена");
    await user.click(within(dialog).getByRole("option", { name: /Стена экранов/ }));
    expect(screen.queryByRole("dialog", { name: "Быстрый поиск" })).not.toBeInTheDocument();
    expect(await screen.findByRole("group", { name: "Размер плиток" })).toBeInTheDocument();
  });

  it("moves through results with arrows and closes with Esc", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />);
    await user.click(await screen.findByRole("button", { name: /Найти компьютер/ }));
    const box = within(screen.getByRole("dialog", { name: "Быстрый поиск" })).getByRole("combobox");
    await user.keyboard("{ArrowDown}");
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    await user.type(box, "щщщ");
    expect(screen.getByText(/Ничего не нашли/)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Быстрый поиск" })).not.toBeInTheDocument();
  });
});

describe("home", () => {
  it("greets the engineer and lists live sessions with their source", async () => {
    renderWithApi(<HomePage now={FIXED_NOW} />);
    expect(await screen.findByText("Гость · по коду")).toBeInTheDocument();
    expect(screen.getAllByText("разовый").length).toBeGreaterThan(0);
    expect(await screen.findByRole("heading", { name: /Добрый день, Иван/ })).toBeInTheDocument();
    expect(screen.getByText("Коды, ждут клиента")).toBeInTheDocument();
  });

  it("opens the viewer with the device ID typed in the connect field", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    await user.click(await screen.findByRole("button", { name: "По ID и паролю" }));
    await user.type(screen.getByLabelText("Подключиться"), "555 666 777");
    await user.type(screen.getByLabelText("Пароль"), "ab12cd");
    await user.click(screen.getByRole("button", { name: "Подключиться" }));
    expect(openViewer).toHaveBeenCalledWith({ id: "555666777", password: "ab12cd" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("asks for the six-character password before connecting by ID", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    await user.type(await screen.findByLabelText("Подключиться"), "555666777{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent(/не привязан.*пароль/i);
    await user.type(screen.getByLabelText("Пароль"), "ab1{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/6 символов/);
    expect(openViewer).not.toHaveBeenCalled();
  });

  it("к привязанному ПК подключается по ID без пароля — пропуск нигде не виден", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    const { container } = renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    await user.type(await screen.findByLabelText("Подключиться"), "184 220 517{Enter}");
    await vi.waitFor(() => expect(openViewer).toHaveBeenCalledTimes(1));
    expect(openViewer.mock.calls[0][0]).toEqual({ id: "184220517", password: expect.stringMatching(/^invite:[2-9A-HJ-NP-Z]{8}$/) });
    expect(container.innerHTML).not.toContain("invite:");
    expect(screen.queryByLabelText("Пароль")).not.toBeInTheDocument();
  });

  it("сервис отказал (403) — просит пароль и подключает по нему", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    const api = { ...createMockApi(() => FIXED_NOW), connectDirect: () => Promise.reject(new ApiError(403, "Компьютер не привязан к организации")) };
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />, { api });
    await user.type(await screen.findByLabelText("Подключиться"), "184220517{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent("Компьютер не привязан к организации. Введите пароль");
    await user.type(screen.getByLabelText("Пароль"), "ab12cd{Enter}");
    expect(openViewer).toHaveBeenCalledWith({ id: "184220517", password: "ab12cd" });
  });

  it("ПК не в сети (409) или сервис недоступен — понятный текст, пароль не просит", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    await user.type(await screen.findByLabelText("Подключиться"), "184 220 902{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent("Компьютер не в сети.");
    expect(openViewer).not.toHaveBeenCalled();
  });

  it("если поиск ПК не удался — подключение по паролю всё равно доступно", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />, { api: failingApi("findLinkedDevice") });
    await user.type(await screen.findByLabelText("Подключиться"), "184220517{Enter}");
    expect(await screen.findByRole("status")).toHaveTextContent(/пароль/i);
    expect(openViewer).not.toHaveBeenCalled();
  });

  it("ищет ПК по имени в списке и подсказывает, если такого нет", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    const field = await screen.findByLabelText("Подключиться");

    await user.type(field, "SRV");
    const list = screen.getByRole("list", { name: "Подходящие компьютеры" });
    expect(within(list).getByRole("button", { name: /SRV-1C/ })).toBeEnabled();

    await user.clear(field);
    await user.type(field, "НЕТ-ТАКОГО{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/нет в списке/);

    await user.clear(field);
    await user.type(field, "482913{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/код клиента/i);

    await user.clear(field);
    await user.type(field, "{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/Введите ID/);

    expect(openViewer).not.toHaveBeenCalled();
  });

  it("показывает недавние ПК, плитки дня и способ «Код для клиента»", async () => {
    const user = userEvent.setup();
    renderWithApi(<HomePage now={FIXED_NOW} />);
    expect(await screen.findByText("Недавние:")).toBeInTheDocument();
    expect(screen.getByText("Ушло в заявки сегодня")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "привязать" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Код для клиента" }));
    expect(screen.getByRole("button", { name: "Код для клиента" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Перейти к коду" })).toBeInTheDocument();
    expect(screen.getByLabelText("Подключиться")).toHaveAttribute("placeholder", "Номер заявки (можно пусто)");
    expect(screen.queryByText("Недавние:")).not.toBeInTheDocument();
  });

  it("передаёт номер заявки в «Быстрое подключение»", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { route: "/" });
    await user.click(await screen.findByRole("button", { name: "Код для клиента" }));
    await user.type(screen.getByLabelText("Подключиться"), "10495{Enter}");
    expect(await screen.findByPlaceholderText("Номер заявки")).toHaveValue("10495");
  });

  it("открывается, даже если список ПК не загрузился", async () => {
    renderWithApi(<HomePage now={FIXED_NOW} />, { api: failingApi("listDevices") });
    expect(await screen.findByRole("heading", { name: /Добрый день, Иван/ })).toBeInTheDocument();
    expect(screen.queryByText("Недавние:")).not.toBeInTheDocument();
  });

  it("shows an error instead of an empty page when loading fails", async () => {
    renderWithApi(<HomePage now={FIXED_NOW} />, { api: failingApi("getOverview") });
    expect(await screen.findByRole("alert")).toHaveTextContent("сервис недоступен");
  });
});

describe("devices", () => {
  it("filters online devices and opens a device card", async () => {
    const user = userEvent.setup();
    renderWithApi(<DevicesPage now={FIXED_NOW} />);
    expect(await screen.findByText("KASSA-02")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^В сети/ }));
    expect(screen.getByRole("button", { name: /^В сети/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("KASSA-02")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /REG-01 ID 412/ }));
    expect(await screen.findByRole("heading", { name: "REG-01" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /REG-01 ID 412/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("filters by client with the custom dropdown", async () => {
    const user = userEvent.setup();
    renderWithApi(<DevicesPage now={FIXED_NOW} />);
    await screen.findByText("KASSA-02");
    await user.click(screen.getByRole("button", { name: /^Клиент:/ }));
    await user.click(screen.getByRole("option", { name: "Клиника «Демо»" }));
    const list = screen.getByRole("region", { name: "Список устройств" });
    expect(within(list).queryByText("KASSA-02")).not.toBeInTheDocument();
    expect(within(list).getByText("REG-01")).toBeInTheDocument();
  });

  it("says when nothing matches the search", async () => {
    const user = userEvent.setup();
    renderWithApi(<DevicesPage now={FIXED_NOW} />);
    await user.type(await screen.findByLabelText("Поиск устройства"), "нет-такого");
    expect(screen.getByText("Ничего не найдено")).toBeInTheDocument();
  });
});

describe("quick connect", () => {
  it("creates a six-digit code valid for 15 minutes and bound to the ticket", async () => {
    const user = userEvent.setup();
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} />);
    await user.type(screen.getByPlaceholderText("Номер заявки"), "10495");
    await user.click(screen.getByRole("button", { name: "Создать код" }));
    const card = await screen.findByRole("region", { name: "Код для клиента" });
    expect(within(card).getByText(/^\d{3} \d{3}$/)).toBeInTheDocument();
    expect(within(card).getByText("15:00")).toBeInTheDocument();
    expect(within(card).getByText(/заявка #10495/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Создать код" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Скопировать код" }));
    expect(await screen.findByText(/Скопировано|Не удалось скопировать/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Отменить код" }));
    expect(screen.queryByRole("region", { name: "Код для клиента" })).not.toBeInTheDocument();
  });

  it("asks the service for the code and sends the ticket", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const issue = vi.spyOn(api, "createQuickCode").mockResolvedValue({ id: "c1", value: "482913", ticket: "10495", expiresAt: FIXED_NOW + 10 * 60_000 });
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} />, { api });
    await user.type(screen.getByPlaceholderText("Номер заявки"), "10495");
    await user.click(screen.getByRole("button", { name: "Создать код" }));
    expect(issue).toHaveBeenCalledWith("10495");
    const card = await screen.findByRole("region", { name: "Код для клиента" });
    expect(within(card).getByText("482 913")).toBeInTheDocument();
    expect(within(card).getByText("10:00")).toBeInTheDocument();
  });

  it("issues a code without a ticket and shows a service error", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const issue = vi.spyOn(api, "createQuickCode").mockRejectedValueOnce(new Error("Сервис недоступен"));
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} />, { api });
    await user.click(screen.getByRole("button", { name: "Создать код" }));
    expect(issue).toHaveBeenCalledWith(undefined);
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось создать код: Сервис недоступен");
    expect(screen.queryByRole("region", { name: "Код для клиента" })).not.toBeInTheDocument();
  });

  it("program: shows the client's PC after the code is entered and opens the session with consent", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "createQuickCode").mockResolvedValue({ id: "c1", value: "482913", expiresAt: FIXED_NOW + 10 * 60_000 });
    const status = vi
      .spyOn(api, "getQuickCode")
      .mockResolvedValue({ id: "c1", state: "redeemed", engineId: "123456789", hostname: "BUH-01", sessionId: "s1" });
    const connect = vi.spyOn(api, "connectQuickCode").mockResolvedValue({
      engineId: "123456789",
      pass: "invite:Qw3Er5Ty",
      expiresAt: FIXED_NOW + 120_000,
      sessionId: "s1",
      consentRequired: true,
    });
    const openViewer = vi.fn();
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} openViewer={openViewer} />, { api });
    await user.click(screen.getByRole("button", { name: "Создать код" }));
    expect(await screen.findByText(/ПК BUH-01 · ID 123 456 789/)).toBeInTheDocument();
    expect(status).toHaveBeenCalledWith("c1");
    await user.click(screen.getByRole("button", { name: "Открыть сеанс" }));
    expect(connect).toHaveBeenCalledWith("c1");
    expect(openViewer).toHaveBeenCalledWith({ id: "123456789", password: "invite:Qw3Er5Ty" });
    expect(await screen.findByText(/нажать «Разрешить»/)).toBeInTheDocument();
  });

  it("program: open session is disabled until the client enters the code; errors are shown", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "createQuickCode").mockResolvedValue({ id: "c2", value: "111222", expiresAt: FIXED_NOW + 10 * 60_000 });
    const status = vi.spyOn(api, "getQuickCode").mockResolvedValueOnce({ id: "c2", state: "waiting" });
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} pollMs={20} />, { api });
    await user.click(screen.getByRole("button", { name: "Создать код" }));
    expect(await screen.findByRole("button", { name: "Открыть сеанс" })).toBeDisabled();
    status.mockResolvedValue({ id: "c2", state: "redeemed", engineId: "555", hostname: "PC", sessionId: "s2" });
    vi.spyOn(api, "connectQuickCode").mockRejectedValue(new ApiError(409, "Сервер соединения не знает этот ПК"));
    const open = await screen.findByRole("button", { name: "Открыть сеанс" }, { timeout: 2000 });
    await vi.waitFor(() => expect(open).toBeEnabled());
    await user.click(open);
    expect(await screen.findByText("Сервер соединения не знает этот ПК")).toBeInTheDocument();
  });

  it("program: warns when the ID is already registered and disables the button once the session is closed", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "createQuickCode").mockResolvedValue({ id: "c3", value: "333444", expiresAt: FIXED_NOW + 10 * 60_000 });
    const status = vi.spyOn(api, "getQuickCode").mockResolvedValue({
      id: "c3",
      state: "redeemed",
      engineId: "100200300",
      hostname: "BUH-01",
      sessionId: "s3",
      registeredAs: { name: "Касса-1", organizationName: "Ромашка" },
    });
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} pollMs={20} />, { api });
    await user.click(screen.getByRole("button", { name: "Создать код" }));
    expect(await screen.findByText(/В системе этот ID записан как «Касса-1» \(Ромашка\)/)).toBeInTheDocument();
    status.mockResolvedValue({ id: "c3", state: "closed", engineId: "100200300", sessionId: "s3" });
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Открыть сеанс" })).toBeDisabled(), { timeout: 2000 });
    expect(screen.getByText(/Сеанс по коду закрыт/)).toBeInTheDocument();
  });

  it("switches the connection method", async () => {
    const user = userEvent.setup();
    renderWithApi(<QuickConnectPage clock={() => FIXED_NOW} />);
    const viewOnly = screen.getByRole("button", { name: /Только показ/ });
    await user.click(viewOnly);
    expect(viewOnly).toHaveAttribute("aria-pressed", "true");
  });
});

describe("sessions", () => {
  it("narrows the journal with quick pills and the attention tile", async () => {
    const user = userEvent.setup();
    renderWithApi(<SessionsPage now={FIXED_NOW} />);
    const table = await screen.findByRole("region", { name: "Сеансы" });
    const all = within(table).getAllByRole("row").length;
    await user.click(within(table).getByRole("button", { name: /Без заявки/ }));
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(all - 1);
    rows.forEach((row) => expect(row).toHaveTextContent(/без заявки/));
    await user.click(within(table).getByRole("button", { name: /^Все/ }));
    expect(within(table).getAllByRole("row")).toHaveLength(all);
    await user.click(screen.getByRole("button", { name: /Требуют внимания: \d+ — показать/ }));
    expect(within(table).getByRole("button", { name: /Требуют внимания/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("highlights sessions without a ticket and unattended night access", async () => {
    renderWithApi(<SessionsPage now={FIXED_NOW} />);
    expect(await screen.findByText("Журнал сеансов")).toBeInTheDocument();
    expect(screen.getAllByText(/без заявки/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/ночью без присмотра/).length).toBeGreaterThan(0);
  });

  it("plays a recording and jumps to an event", async () => {
    const user = userEvent.setup();
    renderWithApi(<SessionsPage now={FIXED_NOW} />);
    const panel = await screen.findByRole("complementary", { name: "Просмотр записи" });
    const events = await within(panel).findAllByRole("button", { name: /\d\d:\d\d/ });
    await user.click(events[events.length - 1]);
    expect(within(panel).getByRole("progressbar")).not.toHaveAttribute("aria-valuenow", "0");
    await user.click(within(panel).getByRole("button", { name: "Скорость ×1" }));
    expect(within(panel).getByRole("button", { name: "Скорость ×2" })).toBeInTheDocument();
  });
});
