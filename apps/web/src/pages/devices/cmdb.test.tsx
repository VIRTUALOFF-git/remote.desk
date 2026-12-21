import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { createMockApi } from "../../api/mockApi";
import type { RemoteApi } from "../../api/types";
import { FIXED_NOW, renderWithApi } from "../../test/render";

async function openCard(name: RegExp, api: RemoteApi = createMockApi(() => FIXED_NOW)) {
  renderWithApi(<App />, { api, route: "/devices" });
  const list = await screen.findByRole("region", { name: "Список устройств" });
  await userEvent.click(await within(list).findByRole("button", { name }));
  const card = await screen.findByRole("complementary", { name: "Карточка устройства" });
  return within(card).findByRole("group", { name: "Оборудование в деске" });
}

describe("оборудование в деске в карточке ПК", () => {
  it("привязанный ПК: номер, имя и серийный номер; кнопки «Изменить» (оборудование) и «Отвязать»", async () => {
    const block = await openCard(/^ACC-PC01 ID/);
    expect(block).toHaveTextContent("№512 · БУХ-03 · PF2XK9L1");
    expect(within(block).getByRole("button", { name: "Изменить оборудование" })).toHaveTextContent("Изменить");
    expect(within(block).getByRole("button", { name: "Изменить оборудование" })).toBeEnabled();
    expect(within(block).getByRole("button", { name: "Отвязать" })).toBeEnabled();
  });

  it("непривязанный: «не привязано» → окно выбора с поиском и отметкой чужой привязки → выбор", async () => {
    const user = userEvent.setup();
    const block = await openCard(/^ACC-PC02 ID/);
    expect(block).toHaveTextContent("не привязано");
    await user.click(within(block).getByRole("button", { name: "Привязать" }));
    const dialog = await screen.findByRole("dialog", { name: "Оборудование для ACC-PC02" });
    expect(await within(dialog).findByText("привязана к ACC-PC01")).toBeInTheDocument();
    await user.type(within(dialog).getByRole("searchbox"), "PF2XK9L2");
    expect(within(dialog).queryByRole("button", { name: "Выбрать: №512 · БУХ-03" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Выбрать: №513 · БУХ-04" }));
    const updated = await screen.findByRole("group", { name: "Оборудование в деске" });
    expect(await within(updated).findByText("№513 · БУХ-04 · PF2XK9L2")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("последнее побеждает: карточку другого ПК можно забрать", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const block = await openCard(/^ACC-PC02 ID/, api);
    await user.click(within(block).getByRole("button", { name: "Привязать" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Выбрать: №512 · БУХ-03" }));
    await screen.findByText("№512 · БУХ-03 · PF2XK9L1");
    expect((await api.getDevice("184 220 517")).cmdb).toBeUndefined();
  });

  it("«Отвязать» — снова «не привязано»", async () => {
    const user = userEvent.setup();
    const block = await openCard(/^ACC-PC01 ID/);
    await user.click(within(block).getByRole("button", { name: "Отвязать" }));
    const updated = await screen.findByRole("group", { name: "Оборудование в деске" });
    expect(await within(updated).findByText("не привязано")).toBeInTheDocument();
  });

  it("ПК не у клиента из деска — «Привязать» недоступна, с подсказкой", async () => {
    const base = createMockApi(() => FIXED_NOW);
    const api: RemoteApi = { ...base, getDevice: async (id) => ({ ...(await base.getDevice(id)), cmdbLinkable: false, cmdb: undefined }) };
    const block = await openCard(/^ACC-PC02 ID/, api);
    const button = within(block).getByRole("button", { name: "Привязать" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Сначала отнесите ПК к клиенту из Service Desk");
    expect(block).toHaveTextContent("Сначала отнесите ПК к клиенту из Service Desk");
  });

  it("ошибка сервиса при привязке — текст в блоке, окно остаётся", async () => {
    const user = userEvent.setup();
    const base = createMockApi(() => FIXED_NOW);
    const api: RemoteApi = { ...base, setDeviceCmdb: () => Promise.reject(new Error("сервис недоступен")) };
    const block = await openCard(/^ACC-PC02 ID/, api);
    await user.click(within(block).getByRole("button", { name: "Привязать" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Выбрать: №513 · БУХ-04" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Не удалось сохранить: сервис недоступен");
  });
});

describe("карточка оборудования в списке ПК", () => {
  it("у привязанного ПК под именем — номер и имя карточки, у непривязанного — нет", async () => {
    renderWithApi(<App />, { route: "/devices" });
    const list = await screen.findByRole("region", { name: "Список устройств" });
    expect(await within(list).findByRole("button", { name: /^ACC-PC01 ID 184 220 517 №512 · БУХ-03$/ })).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: /^ACC-PC02 ID 184 220 902$/ })).toBeInTheDocument();
  });
});
