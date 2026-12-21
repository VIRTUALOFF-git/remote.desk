import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { ApiError, errorText } from "../../api/http";
import { createMockApi } from "../../api/mockApi";
import type { Integration, Profile } from "../../api/types";
import { FIXED_NOW, renderWithApi } from "../../test/render";

const ENGINEER: Profile = { name: "Олег П.", firstName: "Олег", initials: "ОП", login: "oleg", role: "engineer", source: "own" };
const IDLE: Integration = { connected: true, enabled: false, lastSyncAt: Date.now() - 5 * 60_000, pendingOutbox: 3 };

function setup(state: Integration, profile?: Profile) {
  const api = createMockApi(() => FIXED_NOW);
  vi.spyOn(api, "getIntegration").mockResolvedValue(state);
  if (profile) vi.spyOn(api, "getProfile").mockResolvedValue(profile);
  renderWithApi(<App />, { api, route: "/settings/integrations" });
  return { api, user: userEvent.setup() };
}

const card = () => screen.findByRole("region", { name: "Service Desk" });
const enableButton = { name: "Включить связку с Service Desk" };

describe("Настройки → Интеграции", () => {
  it("показывает состояние связки", async () => {
    setup(IDLE);
    const box = await card();
    expect(await within(box).findByText("Связка: не включена")).toBeInTheDocument();
    expect(within(box).getByText("Последний обмен: 5 мин назад")).toBeInTheDocument();
    expect(within(box).getByText("Ждут отправки в деск: 3")).toBeInTheDocument();
  });

  it("администратор включает связку после предупреждения", async () => {
    const { api, user } = setup(IDLE);
    const enable = vi.spyOn(api, "enableIntegration").mockResolvedValue({ removedOrganizations: 2, movedDevices: 4 });
    const box = await card();
    await user.click(await within(box).findByRole("button", enableButton));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Организации, заведённые вручную, будут удалены");
    expect(dialog).toHaveTextContent("Выключить связку можно только на сервере");
    expect(enable).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Включить" }));
    expect(enable).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("status")).toHaveTextContent("Удалено организаций: 2");
    expect(screen.getByRole("status")).toHaveTextContent("компьютеров в «Неразобранных»: 4");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("отмена ничего не включает", async () => {
    const { api, user } = setup(IDLE);
    const enable = vi.spyOn(api, "enableIntegration");
    const box = await card();
    await user.click(await within(box).findByRole("button", enableButton));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Отмена" }));
    expect(enable).not.toHaveBeenCalled();
  });

  it("инженер кнопки не видит", async () => {
    setup(IDLE, ENGINEER);
    const box = await card();
    await within(box).findByText("Связка: не включена");
    expect(within(box).queryByRole("button", enableButton)).not.toBeInTheDocument();
  });

  it("пока переходник не выходил на связь, кнопки нет", async () => {
    setup({ connected: false, enabled: false, pendingOutbox: 0 });
    const box = await card();
    expect(await within(box).findByText("Переходник деска ещё не выходил на связь")).toBeInTheDocument();
    expect(within(box).queryByRole("button", enableButton)).not.toBeInTheDocument();
  });

  it("у включённой связки кнопки нет", async () => {
    setup({ ...IDLE, enabled: true });
    const box = await card();
    expect(await within(box).findByText("Связка: включена")).toBeInTheDocument();
    expect(within(box).queryByRole("button", enableButton)).not.toBeInTheDocument();
  });

  it("показывает ошибку переходника", async () => {
    setup({ ...IDLE, lastError: "сеть недоступна" });
    const box = await card();
    expect(await within(box).findByText("Ошибка переходника: сеть недоступна")).toBeInTheDocument();
  });

  it("пока переходник не на связи, администратор видит, когда появится кнопка", async () => {
    setup({ connected: false, enabled: false, pendingOutbox: 0 });
    const box = await card();
    expect(await within(box).findByText("Кнопка включения появится, когда переходник Service Desk выйдет на связь")).toBeInTheDocument();
  });

  it("у включённой связки подсказки про кнопку нет", async () => {
    setup({ connected: false, enabled: true, pendingOutbox: 0 });
    const box = await card();
    await within(box).findByText("Связка: включена");
    expect(within(box).queryByText(/Кнопка включения появится/)).not.toBeInTheDocument();
  });
});

describe("Настройки → Интеграции: включение связки", () => {
  /** getIntegration отвечает «не включена», пока enableIntegration не прошёл. */
  function setupLive() {
    const api = createMockApi(() => FIXED_NOW);
    let on = false;
    const load = vi.spyOn(api, "getIntegration").mockImplementation(async () => ({ ...IDLE, lastSyncAt: Date.now() - 60_000, enabled: on }));
    const turnOn = () => {
      on = true;
    };
    renderWithApi(<App />, { api, route: "/settings/integrations" });
    return { api, load, turnOn, user: userEvent.setup() };
  }

  async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    const box = await card();
    await user.click(await within(box).findByRole("button", enableButton));
    return screen.findByRole("dialog");
  }

  it("после включения перечитывает состояние, и меню сразу показывает «Связан»", async () => {
    const { api, load, turnOn, user } = setupLive();
    vi.spyOn(api, "enableIntegration").mockImplementation(async () => {
      turnOn();
      return { removedOrganizations: 0, movedDevices: 0 };
    });
    expect(await screen.findByText("Service Desk не подключён")).toBeInTheDocument();
    const dialog = await openDialog(user);
    const before = load.mock.calls.length;
    await user.click(within(dialog).getByRole("button", { name: "Включить" }));
    const box = await card();
    expect(await within(box).findByText("Связка: включена")).toBeInTheDocument();
    expect(await screen.findByText("Связан с Service Desk")).toBeInTheDocument();
    expect(load.mock.calls.length).toBeGreaterThan(before);
  });

  it("двойной щелчок по «Включить» отправляет один запрос", async () => {
    const { api, user } = setupLive();
    let finish: (value: { removedOrganizations: number; movedDevices: number }) => void = () => undefined;
    const enable = vi.spyOn(api, "enableIntegration").mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const dialog = await openDialog(user);
    const confirm = within(dialog).getByRole("button", { name: "Включить" });
    await user.dblClick(confirm);
    await user.click(confirm);
    expect(enable).toHaveBeenCalledTimes(1);
    finish({ removedOrganizations: 0, movedDevices: 0 });
    expect(await screen.findByRole("status")).toHaveTextContent("Связка включена");
  });

  it.each([
    ["нет прав", new ApiError(403, errorText(403)), "Недостаточно прав для этого действия"],
    ["обрыв сети", new ApiError(0, errorText(0)), "Сервис недоступен — проверьте связь и попробуйте ещё раз"],
  ])("%s — текст ошибки в окне, «Включить» снова доступна", async (_case, failure, text) => {
    const { api, user } = setupLive();
    const enable = vi.spyOn(api, "enableIntegration").mockRejectedValue(failure);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByRole("button", { name: "Включить" }));
    expect(await within(dialog).findByText(text)).toBeInTheDocument();
    const confirm = within(dialog).getByRole("button", { name: "Включить" });
    expect(confirm).toBeEnabled();
    await user.click(confirm);
    expect(enable).toHaveBeenCalledTimes(2);
  });

  it("если связку уже включили, закрывает окно, сообщает об этом и перечитывает состояние", async () => {
    const { api, load, turnOn, user } = setupLive();
    vi.spyOn(api, "enableIntegration").mockImplementation(async () => {
      turnOn();
      throw new ApiError(409, errorText(409));
    });
    const dialog = await openDialog(user);
    const before = load.mock.calls.length;
    await user.click(within(dialog).getByRole("button", { name: "Включить" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Связка с Service Desk уже включена");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const box = await card();
    expect(await within(box).findByText("Связка: включена")).toBeInTheDocument();
    expect(load.mock.calls.length).toBeGreaterThan(before);
  });
});
