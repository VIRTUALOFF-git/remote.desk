import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { ApiError } from "../../api/http";
import { createMockApi } from "../../api/mockApi";
import type { RemoteApi } from "../../api/types";
import { FIXED_NOW, failingApi, renderWithApi } from "../../test/render";

const newApi = () => createMockApi(() => FIXED_NOW);
const asEngineer = () => {
  const api = newApi();
  vi.spyOn(api, "getProfile").mockResolvedValue({ name: "Олег П.", firstName: "Олег", initials: "ОП", login: "oleg", role: "engineer", source: "own" });
  return api;
};

async function openRules(api: RemoteApi = newApi()) {
  const user = userEvent.setup();
  renderWithApi(<App />, { api, route: "/settings/policies" });
  const list = await screen.findByRole("list", { name: "Клиенты" });
  const pick = (name: string | RegExp) => user.click(within(list).getByRole("button", { name }));
  const form = () => screen.getByRole("region", { name: /^Правила: / });
  const toggle = (name: string | RegExp) => within(form()).getByRole("switch", { name });
  const save = () => user.click(within(form()).getByRole("button", { name: "Сохранить" }));
  return { user, api, list, pick, form, toggle, save };
}

const ASK = "Спрашивать разрешение у пользователя ПК";
const SERVERS = /подключаются к серверам/;
const TICKET = "К серверу — только с номером заявки";
const HOURS = "Помечать сеансы вне рабочих часов";
/** Версии, которые видит тот, кто читает правила прямо сейчас. */
const seen = async (api: RemoteApi, version: string | null = null) => ({ version, defaultsVersion: (await api.getRules()).defaultsVersion });
const orgOf = async (api: RemoteApi, name: string) => (await api.getRules()).organizations.find((o) => o.name === name);

describe("правила по клиентам", () => {
  it("открывает общие правила и говорит, на что они не действуют", async () => {
    const { list, form, save } = await openRules();
    expect(within(list).getAllByRole("button")[0]).toHaveAccessibleName(/^По умолчанию/);
    expect(form()).toHaveAccessibleName("Правила: По умолчанию");
    expect(screen.getByText(/Вход по ID и паролю идёт мимо сервиса/)).toBeInTheDocument();
    expect(within(form()).queryByRole("button", { name: "Вернуть по умолчанию" })).not.toBeInTheDocument();
    // Без изменений сохранять нечего.
    expect(within(form()).getByRole("button", { name: "Сохранить" })).toBeDisabled();
    await save();
  });

  it("администратор задаёт клиенту свои правила: он поднимается в списке с пометкой", async () => {
    const { api, user, list, pick, form, toggle, save } = await openRules();
    await pick(/^Тест-Маркет/);
    expect(within(form()).getByText(/действуют общие правила/i)).toBeInTheDocument();
    await user.click(toggle(ASK));
    await user.click(toggle(TICKET));
    await save();
    expect(await within(form()).findByRole("status")).toHaveTextContent("Сохранено");
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: true, rules: { askConsent: true, serversUnattended: true, serverTicketRequired: true } });
    expect(within(list).getAllByRole("button")[1]).toHaveAccessibleName(/^Тест-Маркет.*свои правила/);
  });

  it("запрет файлов сохраняется клиенту и виден в списке", async () => {
    const { api, user, list, pick, form, toggle, save } = await openRules();
    await pick(/^Тест-Маркет/);
    await user.click(toggle("Передача файлов"));
    expect(within(form()).getByText(/не передаются ни в одну сторону/)).toBeInTheDocument();
    await save();
    expect(await within(form()).findByRole("status")).toHaveTextContent("Сохранено");
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: true, rules: { filesAllowed: false } });
    expect(within(list).getAllByRole("button")[1]).toHaveAccessibleName(/без файлов/);
  });

  it("общие правила сразу видны у клиентов без своих", async () => {
    const { api, user, pick, toggle, save, form } = await openRules();
    const market = await orgOf(api, "Тест-Маркет");
    if (!market) throw new Error("нет клиента");
    await user.click(toggle(ASK));
    await save();
    await within(form()).findByRole("status");
    await pick(/^Тест-Маркет/);
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "true");
  });

  it("заявка доступна только при включённых серверах", async () => {
    const { user, toggle } = await openRules();
    await user.click(toggle(TICKET));
    await user.click(toggle(SERVERS));
    expect(toggle(TICKET)).toBeDisabled();
    expect(toggle(TICKET)).toHaveAttribute("aria-checked", "false");
    await user.click(toggle(SERVERS));
    expect(toggle(TICKET)).toBeEnabled();
  });

  it("рабочие часы: дни, время единым полем, проверка ошибок", async () => {
    const { api, user, form, toggle, save } = await openRules();
    const days = within(form()).getByRole("group", { name: "Рабочие дни" });
    expect(within(days).getByRole("button", { name: "Понедельник" })).toHaveAttribute("aria-pressed", "true");
    expect(within(days).getByRole("button", { name: "Суббота" })).toHaveAttribute("aria-pressed", "false");
    await user.click(within(days).getByRole("button", { name: "Суббота" }));
    await user.click(within(form()).getByRole("button", { name: /^Конец/ }));
    await user.click(screen.getByRole("option", { name: "07:30" }));
    expect(within(form()).getByRole("alert")).toHaveTextContent(/раньше конца/);
    expect(within(form()).getByRole("button", { name: "Сохранить" })).toBeDisabled();
    await user.click(within(form()).getByRole("button", { name: /^Конец/ }));
    await user.click(screen.getByRole("option", { name: "24:00" }));
    await save();
    await within(form()).findByRole("status");
    expect((await api.getRules()).defaults.workHours).toEqual({ days: [1, 2, 3, 4, 5, 6], from: "08:00", to: "24:00" });

    await user.click(toggle(HOURS));
    expect(within(form()).queryByRole("group", { name: "Рабочие дни" })).not.toBeInTheDocument();
    await save();
    await waitFor(async () => expect((await api.getRules()).defaults.workHours).toBeNull());
    await user.click(toggle(HOURS));
    expect(within(form()).getByRole("button", { name: /^Начало: 08:00/ })).toBeInTheDocument();
  });

  it("«Вернуть по умолчанию» — с подтверждением", async () => {
    const api = newApi();
    const market = await orgOf(api, "Тест-Маркет");
    if (!market) throw new Error("нет клиента");
    await api.setOrganizationRules(market.id, { ...market.rules, askConsent: true }, await seen(api));
    const { user, pick, form, toggle } = await openRules(api);
    await pick(/^Тест-Маркет/);
    await user.click(within(form()).getByRole("button", { name: "Вернуть по умолчанию" }));
    const dialog = screen.getByRole("dialog", { name: /Вернуть общие правила/ });
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: true });
    await user.click(within(dialog).getByRole("button", { name: "Вернуть" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: false });
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "false");
  });

  it("несохранённые изменения: переход к другому клиенту спрашивает", async () => {
    const { user, pick, form, toggle } = await openRules();
    await user.click(toggle(ASK));
    await pick(/^Тест-Маркет/);
    let dialog = screen.getByRole("dialog", { name: "Не сохранять изменения?" });
    await user.click(within(dialog).getByRole("button", { name: "Отмена" }));
    expect(form()).toHaveAccessibleName("Правила: По умолчанию");
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "true");
    await pick(/^Тест-Маркет/);
    dialog = screen.getByRole("dialog", { name: "Не сохранять изменения?" });
    await user.click(within(dialog).getByRole("button", { name: "Не сохранять" }));
    expect(form()).toHaveAccessibleName("Правила: Тест-Маркет");
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "false");
    // Без изменений — без вопроса.
    await pick(/^По умолчанию/);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("общие правила уже изменил другой администратор — перечитывает, говорит и чужое не затирает", async () => {
    const { api, user, form, toggle, save } = await openRules();
    const { defaults, defaultsVersion } = await api.getRules();
    await user.click(toggle(ASK));
    await api.setDefaultRules({ ...defaults, serverTicketRequired: true }, defaultsVersion);
    await save();
    expect(await within(form()).findByRole("alert")).toHaveTextContent(/уже изменил другой администратор.*показаны свежие/i);
    expect(toggle(TICKET)).toHaveAttribute("aria-checked", "true");
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "false");
    // Повтор поверх свежих — проходит, чужая правка цела.
    await user.click(toggle(ASK));
    await save();
    await within(form()).findByRole("status");
    expect((await api.getRules()).defaults).toMatchObject({ askConsent: true, serverTicketRequired: true });
  });

  it("другой уже создал клиенту свои правила — тоже не затирает; «Вернуть» со старой версией — тоже", async () => {
    const { api, user, pick, form, toggle, save } = await openRules();
    const market = await orgOf(api, "Тест-Маркет");
    if (!market) throw new Error("нет клиента");
    await pick(/^Тест-Маркет/);
    await user.click(toggle(ASK));
    const other = await api.setOrganizationRules(market.id, { ...market.rules, serverTicketRequired: true }, await seen(api));
    await save();
    expect(await within(form()).findByRole("alert")).toHaveTextContent(/другой администратор/);
    expect(within(form()).getByText(/Свои правила клиента/)).toBeInTheDocument();
    await api.setOrganizationRules(market.id, { ...market.rules, workHours: null }, await seen(api, other.version));
    await user.click(within(form()).getByRole("button", { name: "Вернуть по умолчанию" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Вернуть" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(within(form()).getByRole("alert")).toHaveTextContent(/другой администратор/);
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: true, rules: { workHours: null } });
  });

  it("общие ужесточили, пока правили клиента без своих, — форма не теряет ужесточение молча", async () => {
    const { api, user, pick, form, toggle, save } = await openRules();
    await pick(/^Тест-Маркет/);
    await user.click(toggle(HOURS));
    const { defaults, defaultsVersion } = await api.getRules();
    await api.setDefaultRules({ ...defaults, askConsent: true }, defaultsVersion);
    await save();
    expect(await within(form()).findByRole("alert")).toHaveTextContent(/другой администратор/);
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: false, rules: { askConsent: true } });
    expect(form()).toHaveAccessibleName("Правила: Тест-Маркет");
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "true");
    await user.click(toggle(HOURS));
    await save();
    await within(form()).findByRole("status");
    expect(await orgOf(api, "Тест-Маркет")).toMatchObject({ own: true, rules: { askConsent: true, workHours: null } });
  });

  it("клиента за это время удалили — правка не попадает в общие правила", async () => {
    const { api, user, pick, form, toggle, save } = await openRules();
    const before = await api.getRules();
    await pick(/^Тест-Маркет/);
    await user.click(toggle(ASK));
    vi.spyOn(api, "setOrganizationRules").mockRejectedValue(new ApiError(409, "Правила уже изменил другой администратор", "rules-changed"));
    vi.spyOn(api, "getRules").mockResolvedValue({ ...before, organizations: before.organizations.filter((o) => o.name !== "Тест-Маркет") });
    await save();
    await waitFor(() => expect(form()).toHaveAccessibleName("Правила: По умолчанию"));
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "false");
    expect(within(form()).getByRole("button", { name: "Сохранить" })).toBeDisabled();
  });

  it("говорит, что правила серверов — для ПК с типом «сервер»", async () => {
    await openRules();
    expect(screen.getByText(/действуют на компьютеры с типом «Сервер».*приходят как рабочие станции/)).toBeInTheDocument();
  });

  it("поиск по списку", async () => {
    const { user, list } = await openRules();
    const search = screen.getByRole("searchbox", { name: "Найти клиента" });
    await user.type(search, "маркет");
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual([expect.stringMatching(/По умолчанию/), expect.stringMatching(/Тест-Маркет/)]);
    await user.type(search, "ъъ");
    expect(screen.getByText("Такого клиента нет")).toBeInTheDocument();
  });

  it("не администратору — только просмотр", async () => {
    const { form } = await openRules(asEngineer());
    expect(await screen.findByText("Менять может только администратор")).toBeInTheDocument();
    for (const control of within(form()).getAllByRole("switch")) expect(control).toBeDisabled();
    for (const button of within(form()).getAllByRole("button")) expect(button).toBeDisabled();
    expect(within(form()).queryByRole("button", { name: "Сохранить" })).not.toBeInTheDocument();
  });

  it("не сохранилось — объясняет, правка остаётся", async () => {
    const { user, form, toggle, save } = await openRules({ ...newApi(), setDefaultRules: () => Promise.reject(new Error("нет связи")) });
    await user.click(toggle(ASK));
    await save();
    expect(await within(form()).findByRole("alert")).toHaveTextContent("нет связи");
    expect(toggle(ASK)).toHaveAttribute("aria-checked", "true");
    expect(within(form()).getByRole("button", { name: "Сохранить" })).toBeEnabled();
  });

  it("не загрузилось — говорит об этом", async () => {
    renderWithApi(<App />, { api: failingApi("getRules", "сервис молчит"), route: "/policies" });
    expect(await screen.findByText(/сервис молчит/)).toBeInTheDocument();
  });
});
