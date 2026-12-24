import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { createMockApi } from "../../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../../test/render";

async function openPage(api = createMockApi(() => FIXED_NOW)) {
  const user = userEvent.setup();
  renderWithApi(<App />, { api, route: "/engineers" });
  const list = await screen.findByRole("region", { name: "Список инженеров" });
  await within(list).findByText("Мария Т.");
  return { user, list, api };
}

const rowOf = (list: HTMLElement, name: string) => within(list).getByText(name).closest("tr") as HTMLElement;

function asEngineer() {
  const api = createMockApi(() => FIXED_NOW);
  vi.spyOn(api, "getProfile").mockResolvedValue({ name: "Олег П.", firstName: "Олег", initials: "ОП", login: "oleg", role: "engineer", source: "own" });
  return api;
}

describe("engineers", () => {
  it("shows the menu item only to an admin", async () => {
    renderWithApi(<App />);
    const nav = await screen.findByRole("navigation", { name: "Разделы" });
    expect(within(nav).getByRole("link", { name: "Инженеры" })).toBeInTheDocument();
  });

  it("hides the menu item and the page from other roles", async () => {
    renderWithApi(<App />, { api: asEngineer(), route: "/engineers" });
    const nav = await screen.findByRole("navigation", { name: "Разделы" });
    expect(within(nav).queryByRole("link", { name: "Инженеры" })).not.toBeInTheDocument();
    expect(screen.getByText("Этот раздел доступен только администратору")).toBeInTheDocument();
  });

  it("lists engineers with role and state", async () => {
    const { list } = await openPage();
    const old = rowOf(list, "Пётр С.");
    expect(within(old).getByText("выключен")).toBeInTheDocument();
    expect(within(old).getByRole("button", { name: "Включить" })).toBeInTheDocument();
    expect(within(rowOf(list, "Мария Т.")).getByRole("button", { name: "Роль: Старший" })).toBeInTheDocument();
  });

  it("adds an engineer after checking the form", async () => {
    const { user, list, api } = await openPage();
    const create = vi.spyOn(api, "createEngineer");
    await user.click(screen.getByRole("button", { name: "Добавить инженера" }));
    const dialog = await screen.findByRole("dialog", { name: "Новый инженер" });
    await user.type(within(dialog).getByLabelText("Логин"), "anna");
    await user.type(within(dialog).getByLabelText("Имя"), "Анна К.");
    await user.type(within(dialog).getByLabelText("Пароль"), "short");
    await user.click(within(dialog).getByRole("button", { name: "Добавить" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("не короче 10");
    expect(create).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText("Пароль"), "-and-longer");
    await user.click(within(dialog).getByRole("button", { name: /^Роль/ }));
    await user.click(within(dialog).getByRole("option", { name: "Старший" }));
    await user.click(within(dialog).getByRole("button", { name: "Добавить" }));
    expect(create).toHaveBeenCalledWith({ login: "anna", name: "Анна К.", role: "senior", password: "short-and-longer" });
    expect(await within(list).findByText("Анна К.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Анна К. добавлен");
  });

  it("shows a taken login", async () => {
    const { user } = await openPage();
    await user.click(screen.getByRole("button", { name: "Добавить инженера" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Логин"), "maria");
    await user.type(within(dialog).getByLabelText("Имя"), "Ещё Мария");
    await user.type(within(dialog).getByLabelText("Пароль"), "long-enough");
    await user.click(within(dialog).getByRole("button", { name: "Добавить" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Такой логин уже есть");
  });

  it("changes the role and switches an engineer off and on", async () => {
    const { user, list } = await openPage();
    const oleg = rowOf(list, "Олег П.");
    await user.click(within(oleg).getByRole("button", { name: /^Роль/ }));
    await user.click(within(oleg).getByRole("option", { name: "Старший" }));
    expect(await within(oleg).findByRole("button", { name: "Роль: Старший" })).toBeInTheDocument();
    await user.click(within(oleg).getByRole("button", { name: "Выключить" }));
    expect(await within(oleg).findByText("выключен")).toBeInTheDocument();
    await user.click(within(oleg).getByRole("button", { name: "Включить" }));
    expect(await within(oleg).findByText("работает")).toBeInTheDocument();
  });

  it("does not let the admin switch themselves off", async () => {
    const { list } = await openPage();
    expect(within(rowOf(list, "Иван Демо")).getByRole("button", { name: "Выключить" })).toBeDisabled();
  });

  it("shows a service error in the row", async () => {
    const { user, list, api } = await openPage();
    vi.spyOn(api, "updateEngineer").mockRejectedValueOnce(new Error("Нет связи"));
    const oleg = rowOf(list, "Олег П.");
    await user.click(within(oleg).getByRole("button", { name: "Выключить" }));
    expect(await within(oleg).findByRole("alert")).toHaveTextContent("Нет связи");
  });

  it("sets a new password", async () => {
    const { user, list, api } = await openPage();
    const setPassword = vi.spyOn(api, "setEngineerPassword");
    await user.click(within(rowOf(list, "Олег П.")).getByRole("button", { name: "Сменить пароль" }));
    const dialog = await screen.findByRole("dialog", { name: "Новый пароль: Олег П." });
    await user.type(within(dialog).getByLabelText("Новый пароль"), "123");
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("не короче 10");
    await user.type(within(dialog).getByLabelText("Новый пароль"), "4567890");
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    expect(setPassword).toHaveBeenCalledWith("e-3", "1234567890");
    expect(await screen.findByRole("status")).toHaveTextContent("Пароль для Олег П. изменён");
  });

  it("adds one engineer even if the form is sent twice at once", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const create = vi.spyOn(api, "createEngineer").mockImplementation(() => new Promise(() => undefined));
    const { user } = await openPage(api);
    await user.click(screen.getByRole("button", { name: /Добавить инженера/ }));
    const dialog = await screen.findByRole("dialog", { name: "Новый инженер" });
    await user.type(within(dialog).getByLabelText("Логин"), "novikov");
    await user.type(within(dialog).getByLabelText("Имя"), "Новиков Н.");
    await user.type(within(dialog).getByLabelText("Пароль"), "пароль-новикова-1");
    const form = dialog.querySelector("form") as HTMLFormElement;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    expect(create).toHaveBeenCalledTimes(1);
  });
});

describe("карточка инженера", () => {
  it("открывается по щелчку и показывает права роли, как в сервисе", async () => {
    const { user, list, api } = await openPage();
    expect(screen.queryByRole("complementary", { name: "Карточка инженера" })).not.toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: /^Мария Т\./ }));
    const card = await screen.findByRole("complementary", { name: "Карточка инженера" });
    const rights = await within(card).findByRole("list", { name: "Права роли" });
    const item = (text: string) => within(rights).getByText(text).closest("li") as HTMLElement;
    expect(within(item("Подключаться к серверам без присмотра")).getByLabelText("можно")).toBeInTheDocument();
    expect(within(item("Заводить инженеров и менять роли")).getByLabelText("нельзя")).toBeInTheDocument();
    const update = vi.spyOn(api, "updateEngineer");
    await user.click(within(card).getByRole("button", { name: /^Роль/ }));
    await user.click(await within(card).findByRole("option", { name: "Инженер" }));
    expect(update).toHaveBeenCalledWith("e-2", { role: "engineer" });
    await user.click(within(card).getByRole("button", { name: "Закрыть карточку" }));
    expect(screen.queryByRole("complementary", { name: "Карточка инженера" })).not.toBeInTheDocument();
  });

  it("фильтрует выключенных", async () => {
    const { user, list } = await openPage();
    await user.click(screen.getByRole("button", { name: /^Выключены/ }));
    expect(within(list).queryByText("Мария Т.")).not.toBeInTheDocument();
  });

  it("учётка из Service Desk — только для просмотра", async () => {
    const { list } = await openPage();
    const row = rowOf(list, "Светлана В.");
    expect(row).toHaveTextContent("из Service Desk");
    expect(row).toHaveTextContent("Изменяется в Service Desk");
    expect(within(row).queryByRole("button", { name: /Роль/ })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Сменить пароль" })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Выключить" })).not.toBeInTheDocument();
    const own = rowOf(list, "Мария Т.");
    expect(own).not.toHaveTextContent("из Service Desk");
    expect(within(own).getByRole("button", { name: "Сменить пароль" })).toBeInTheDocument();
  });

  it("в карточке учётки из Service Desk нет смены роли, пароля и выключения", async () => {
    const { user, list } = await openPage();
    await user.click(within(list).getByText("Светлана В."));
    const card = await screen.findByRole("complementary", { name: "Карточка инженера" });
    expect(card).toHaveTextContent("из Service Desk");
    expect(card).toHaveTextContent("Изменяется в Service Desk");
    expect(within(card).queryByRole("button", { name: /Роль/ })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Сменить пароль" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Выключить" })).not.toBeInTheDocument();
  });
});
