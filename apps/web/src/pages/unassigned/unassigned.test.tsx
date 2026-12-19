import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { createMockApi } from "../../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../../test/render";

async function openPage(api = createMockApi(() => FIXED_NOW)) {
  const user = userEvent.setup();
  renderWithApi(<App />, { api, route: "/unassigned" });
  const list = await screen.findByRole("region", { name: "Компьютеры без организации" });
  await within(list).findByText("DESKTOP-7K2M");
  return { user, list, api };
}

async function choose(user: ReturnType<typeof userEvent.setup>, scope: HTMLElement, label: RegExp, option: string) {
  await user.click(within(scope).getByRole("button", { name: label }));
  await user.click(await within(scope).findByRole("option", { name: option }));
}

describe("unassigned devices", () => {
  it("shows the counter in the menu", async () => {
    await openPage();
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(await within(nav).findByRole("link", { name: "Неразобранные 2" })).toBeInTheDocument();
  });

  it("assigns a device to an organization and a group", async () => {
    const { user, list, api } = await openPage();
    const assign = vi.spyOn(api, "assignDevice");
    const row = within(list).getByText("DESKTOP-7K2M").closest("tr") as HTMLElement;
    expect(within(row).getByRole("button", { name: "Привязать" })).toBeDisabled();
    await choose(user, row, /^Организация/, "Клиника «Демо»");
    await choose(user, row, /^Группа/, "Серверная");
    await user.click(within(row).getByRole("button", { name: "Привязать" }));
    expect(assign).toHaveBeenCalledWith("u-1", { organizationId: "org-3", groupId: "org-3-g2" });
    expect(await screen.findByRole("status")).toHaveTextContent("DESKTOP-7K2M привязан к «Клиника «Демо»»");
    expect(within(list).queryByText("DESKTOP-7K2M")).not.toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(await within(nav).findByRole("link", { name: "Неразобранные 1" })).toBeInTheDocument();
  });

  it("assigns without a group and shows a service error", async () => {
    const { user, list, api } = await openPage();
    vi.spyOn(api, "assignDevice").mockRejectedValueOnce(new Error("Нет прав"));
    const row = within(list).getByText("LAPTOP-QW3").closest("tr") as HTMLElement;
    await choose(user, row, /^Организация/, "Тест-Маркет");
    await user.click(within(row).getByRole("button", { name: "Привязать" }));
    expect(await within(row).findByRole("alert")).toHaveTextContent("Нет прав");
  });

  it("says when everything is sorted out", async () => {
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "listUnassigned").mockResolvedValue([]);
    renderWithApi(<App />, { api, route: "/unassigned" });
    expect(await screen.findByText(/Всё разобрано/)).toBeInTheDocument();
  });

  it("adds a PC by ID, checking the form first", async () => {
    const { user, api } = await openPage();
    const add = vi.spyOn(api, "addDevice");
    await user.click(screen.getByRole("button", { name: "Добавить ПК по ID" }));
    const dialog = await screen.findByRole("dialog", { name: "Добавить ПК по ID" });
    await user.type(within(dialog).getByLabelText("ID компьютера"), "12");
    await user.click(within(dialog).getByRole("button", { name: "Добавить" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("от 8 до 12 цифр");
    expect(add).not.toHaveBeenCalled();

    await user.clear(within(dialog).getByLabelText("ID компьютера"));
    await user.type(within(dialog).getByLabelText("ID компьютера"), "111 222 333");
    await user.type(within(dialog).getByLabelText("Имя компьютера"), "NEW-PC");
    await choose(user, dialog, /^Организация/, "ООО «Пример»");
    await choose(user, dialog, /^Тип/, "Сервер");
    await user.click(within(dialog).getByRole("button", { name: "Добавить" }));
    expect(add).toHaveBeenCalledWith({ engineId: "111 222 333", name: "NEW-PC", organizationId: "org-1", kind: "server" });
    expect(await screen.findByRole("status")).toHaveTextContent("NEW-PC добавлен");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("explains that the ID is already taken", async () => {
    const { user } = await openPage();
    await user.click(screen.getByRole("button", { name: "Добавить ПК по ID" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("ID компьютера"), "184 220 517");
    await user.type(within(dialog).getByLabelText("Имя компьютера"), "DUP");
    await choose(user, dialog, /^Организация/, "ООО «Пример»");
    await user.click(within(dialog).getByRole("button", { name: "Добавить" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Компьютер с таким ID уже есть");
  });

  it("creates an organization and offers it right away", async () => {
    const { user, list } = await openPage();
    await user.click(screen.getByRole("button", { name: "Новая организация" }));
    const dialog = await screen.findByRole("dialog", { name: "Новая организация" });
    await user.click(within(dialog).getByRole("button", { name: "Создать" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Введите название");
    await user.type(within(dialog).getByLabelText("Название"), "ООО «Новая»");
    await user.click(within(dialog).getByRole("button", { name: "Создать" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Организация «ООО «Новая»» создана");
    const row = within(list).getByText("DESKTOP-7K2M").closest("tr") as HTMLElement;
    await user.click(within(row).getByRole("button", { name: /^Организация/ }));
    expect(await within(row).findByRole("option", { name: "ООО «Новая»" })).toBeInTheDocument();
  });

  it("creates one organization even if the form is sent twice at once (double Enter)", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const create = vi.spyOn(api, "createOrganization");
    const { user } = await openPage(api);
    await user.click(screen.getByRole("button", { name: "Новая организация" }));
    const dialog = await screen.findByRole("dialog", { name: "Новая организация" });
    await user.type(within(dialog).getByLabelText("Название"), "ООО «Дубль»");
    const form = within(dialog).getByLabelText("Название").closest("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(await screen.findByRole("status")).toHaveTextContent("ООО «Дубль»");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("adds one PC even if the form is sent twice at once", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const add = vi.spyOn(api, "addDevice").mockImplementation(() => new Promise(() => undefined));
    const { user } = await openPage(api);
    await user.click(screen.getByRole("button", { name: "Добавить ПК по ID" }));
    const dialog = await screen.findByRole("dialog");
    const form = dialog.querySelector("form") as HTMLFormElement;
    await user.type(within(dialog).getByLabelText("ID компьютера"), "123 456 789");
    await user.type(within(dialog).getByLabelText("Имя компьютера"), "ПК-1");
    await choose(user, dialog, /^Организация/, "ООО «Пример»");
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe("подсказка организации", () => {
  it("предлагает клиента по похожему имени и привязывает одной кнопкой", async () => {
    const base = createMockApi(() => FIXED_NOW);
    const extra = { id: "u-9", engineId: "620 499 001", name: "ACC-PC03", user: "Бухгалтер", os: "Windows 11 Pro", online: true, lastSeen: FIXED_NOW };
    const api = { ...base, listUnassigned: async () => [...(await base.listUnassigned()), extra] };
    const assign = vi.spyOn(api, "assignDevice");
    const { user, list } = await openPage(api);
    const row = (await within(list).findByText("ACC-PC03")).closest("tr") as HTMLElement;
    expect(row).toHaveTextContent("имя похоже на ACC-PC01, ACC-PC02");
    await user.click(within(row).getByRole("button", { name: "Привязать к ООО «Пример»" }));
    expect(assign).toHaveBeenCalledWith("u-9", { organizationId: "org-1", groupId: undefined });
    const plain = within(list).getByText("DESKTOP-7K2M").closest("tr") as HTMLElement;
    expect(within(plain).queryByText(/Подсказка/)).not.toBeInTheDocument();
  });
});
