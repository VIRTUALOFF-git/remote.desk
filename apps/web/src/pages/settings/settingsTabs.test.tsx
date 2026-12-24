import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { createMockApi } from "../../api/mockApi";
import type { ServerStatus } from "../../api/types";
import { FIXED_NOW, failingApi, renderWithApi } from "../../test/render";

const withStatus = (status: Partial<ServerStatus>) => ({
  ...createMockApi(() => FIXED_NOW),
  getServerStatus: vi.fn(async (): Promise<ServerStatus> => ({ engine: "ok", devicesOnline: 41, devicesTotal: 107, checkedAt: Date.now(), ...status })),
});

describe("настройки: права и безопасность", () => {
  it("таблица прав — от сервиса, защита — списком, без переключателей", async () => {
    renderWithApi(<App />, { route: "/settings/roles" });
    const table = await screen.findByRole("table", { name: "Права сотрудников" });
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Право", "Админ", "Старший", "Инженер"]);
    const row = within(table).getByRole("row", { name: /без присмотра/ });
    expect(within(row).getAllByRole("cell").map((td) => td.textContent)).toEqual(["да", "да", "нет"]);
    expect(within(screen.getByRole("list", { name: "Действующая защита" })).getAllByRole("listitem").length).toBeGreaterThan(3);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("таблица не загрузилась — ошибка на экране", async () => {
    renderWithApi(<App />, { route: "/settings/roles", api: failingApi("getPermissions", "сервис молчит") });
    expect(await screen.findByText(/сервис молчит/)).toBeInTheDocument();
  });
});

describe("настройки: установщики", () => {
  it("настоящие ссылки на скачивание, без выдуманных команд", async () => {
    renderWithApi(<App />, { route: "/settings/installers" });
    const all = await screen.findByRole("region", { name: "Все версии" });
    expect(within(all).getAllByRole("link").map((a) => a.getAttribute("href"))).toContain("/download/virtualoff-remote-windows.exe");
    expect(screen.getByRole("link", { name: /Страница для клиента/ })).toHaveAttribute("href", "/download");
    expect(screen.queryByText(/msiexec/)).not.toBeInTheDocument();
  });
});

describe("настройки: серверы", () => {
  it.each([
    ["ok", "Работает"],
    ["down", "Не отвечает"],
    ["not-configured", "Не настроен"],
  ] as const)("%s → %s", async (engine, text) => {
    renderWithApi(<App />, { route: "/settings/servers", api: withStatus({ engine }) });
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.getByText("ПК в сети: 41 из 107")).toBeInTheDocument();
  });

  it("«Проверить ещё раз» перечитывает состояние", async () => {
    const user = userEvent.setup();
    const api = withStatus({});
    renderWithApi(<App />, { route: "/settings/servers", api });
    await user.click(await screen.findByRole("button", { name: "Проверить ещё раз" }));
    expect(await screen.findByText("Работает")).toBeInTheDocument();
    expect(api.getServerStatus).toHaveBeenCalledTimes(2);
  });
});

it("стена экранов — раздел «скоро», без примерных компьютеров", async () => {
  renderWithApi(<App />, { route: "/wall" });
  expect(await screen.findByText(/в разработке/)).toBeInTheDocument();
  expect(screen.queryByText("REG-01")).not.toBeInTheDocument();
  const nav = screen.getByRole("navigation", { name: "Разделы" });
  expect(within(nav).getByRole("link", { name: /Стена экранов/ })).toHaveTextContent("скоро");
});
