import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "./App";
import { FIXED_NOW, renderWithApi } from "./test/render";
import { DevicesPage } from "./pages/DevicesPage";
import { HomePage } from "./pages/HomePage";
import { QuickConnectPage } from "./pages/QuickConnectPage";
import { SessionsPage } from "./pages/SessionsPage";
import type { RemoteApi } from "./api/types";

describe("console shell", () => {
  it("shows the menu and the home page", async () => {
    renderWithApi(<App />);
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(within(nav).getByRole("link", { name: "Главная" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByText("Идут сейчас")).toBeInTheDocument();
  });

  it("opens a section that is not ready yet as a placeholder", () => {
    renderWithApi(<App />, { route: "/policies" });
    expect(screen.getByRole("heading", { name: "Политики доступа" })).toBeInTheDocument();
    expect(screen.getByText(/в разработке/)).toBeInTheDocument();
  });
});

describe("home", () => {
  it("lists live sessions with their source", async () => {
    renderWithApi(<HomePage now={FIXED_NOW} />);
    expect(await screen.findByText("Гость · по коду")).toBeInTheDocument();
    expect(screen.getAllByText("разовый").length).toBeGreaterThan(0);
    expect(screen.getByText("00:14")).toBeInTheDocument();
  });

  it("opens the viewer with the device ID typed in the connect field", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    await user.type(await screen.findByLabelText("Подключиться"), "184 220 517");
    await user.type(screen.getByLabelText("Пароль"), "ab12cd");
    await user.click(screen.getByRole("button", { name: "Подключиться" }));
    expect(openViewer).toHaveBeenCalledWith({ id: "184220517", password: "ab12cd" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("asks for the six-character password before connecting by ID", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    await user.type(await screen.findByLabelText("Подключиться"), "184220517{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/пароль/i);
    await user.type(screen.getByLabelText("Пароль"), "ab1{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/6 символов/);
    expect(openViewer).not.toHaveBeenCalled();
  });

  it("explains why a PC name or client code cannot be used yet", async () => {
    const user = userEvent.setup();
    const openViewer = vi.fn();
    renderWithApi(<HomePage now={FIXED_NOW} openViewer={openViewer} />);
    const field = await screen.findByLabelText("Подключиться");

    await user.type(field, "ACC-PC01{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/по имени/);

    await user.clear(field);
    await user.type(field, "482913{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/код клиента/i);

    await user.clear(field);
    await user.type(field, "{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(/Введите ID/);

    expect(openViewer).not.toHaveBeenCalled();
  });

  it("shows an error instead of an empty page when loading fails", async () => {
    const broken: RemoteApi = {
      getOverview: () => Promise.reject(new Error("сервис недоступен")),
      listDevices: async () => [],
      listSessions: async () => [],
    };
    renderWithApi(<HomePage now={FIXED_NOW} />, { api: broken });
    expect(await screen.findByRole("alert")).toHaveTextContent("сервис недоступен");
  });
});

describe("devices", () => {
  it("filters online devices and opens a device card", async () => {
    const user = userEvent.setup();
    renderWithApi(<DevicesPage now={FIXED_NOW} />);
    expect(await screen.findByText("KASSA-02")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Только в сети"));
    expect(screen.queryByText("KASSA-02")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /REG-01 412/ }));
    expect(screen.getByRole("heading", { name: "REG-01" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /REG-01 412/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("с согласия клиента")).toBeInTheDocument();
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
    expect(screen.getByText(/^\d{3} \d{3}$/)).toBeInTheDocument();
    expect(screen.getByText("15:00")).toBeInTheDocument();
    expect(screen.getByText(/заявка #10495/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Создать код" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Скопировать" }));
    expect(await screen.findByText(/Скопировано|Не удалось скопировать/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Отменить код" }));
    expect(screen.queryByText(/^\d{3} \d{3}$/)).not.toBeInTheDocument();
  });
});

describe("sessions", () => {
  it("highlights sessions without a ticket and unattended night access", async () => {
    renderWithApi(<SessionsPage />);
    expect(await screen.findAllByText("без заявки")).toHaveLength(2);
    expect(screen.getByText("ночью без присмотра")).toBeInTheDocument();
  });
});
