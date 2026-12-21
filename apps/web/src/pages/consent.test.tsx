import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, failingApi, renderWithApi } from "../test/render";

const asEngineer = () => {
  const api = createMockApi(() => FIXED_NOW);
  vi.spyOn(api, "getProfile").mockResolvedValue({ name: "Олег П.", firstName: "Олег", initials: "ОП", login: "oleg", role: "engineer", source: "own" });
  return api;
};

async function consentCard() {
  return screen.findByRole("region", { name: "Разрешение пользователя ПК" });
}

describe("consent settings for clients", () => {
  it("lets an admin switch «ask the PC user» for a client", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    renderWithApi(<App />, { api, route: "/policies" });
    const card = await consentCard();
    expect(await within(card).findByRole("list", { name: "Клиенты" })).toBeInTheDocument();
    await user.click(await within(card).findByRole("button", { name: /^Тест-Маркет/ }));
    const client = await within(card).findByRole("group", { name: "Тест-Маркет" });
    const toggle = within(client).getByRole("switch", { name: "Спрашивать разрешение у пользователя ПК" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(await within(client).findByRole("switch", { checked: true })).toBeInTheDocument();
    expect((await api.listOrganizationConsent()).find((o) => o.name === "Тест-Маркет")?.askConsent).toBe(true);
  });

  it("shows the rule read-only to other roles", async () => {
    renderWithApi(<App />, { api: asEngineer(), route: "/policies" });
    const card = await consentCard();
    const [toggle] = await within(card).findAllByRole("switch");
    expect(toggle).toBeDisabled();
    expect(within(card).getByText("Менять может только администратор")).toBeInTheDocument();
  });

  it("keeps the switch and explains when saving fails", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { api: { ...createMockApi(() => FIXED_NOW), setOrganizationConsent: () => Promise.reject(new Error("нет связи")) }, route: "/policies" });
    const card = await consentCard();
    const [toggle] = await within(card).findAllByRole("switch");
    await user.click(toggle);
    expect(await within(card).findByRole("alert")).toHaveTextContent("нет связи");
    expect(toggle).toHaveAttribute("aria-checked", "false");
  });

  it("says when the list could not be loaded", async () => {
    renderWithApi(<App />, { api: failingApi("listOrganizationConsent", "сервис молчит"), route: "/policies" });
    const card = await consentCard();
    expect(await within(card).findByText(/сервис молчит/)).toBeInTheDocument();
  });
});

describe("consent rule of a device", () => {
  async function openCard(api = createMockApi(() => FIXED_NOW)) {
    renderWithApi(<App />, { api, route: "/devices" });
    const list = await screen.findByRole("region", { name: "Список устройств" });
    await userEvent.click(await within(list).findByRole("button", { name: /^SRV-1C ID/ }));
    const card = await screen.findByRole("complementary", { name: "Карточка устройства" });
    return within(card).findByRole("group", { name: "Разрешение пользователя ПК" });
  }

  it("lets an admin pick one of three choices and shows the result", async () => {
    const user = userEvent.setup();
    const block = await openCard();
    expect(within(block).getByText(/без вопроса пользователю/)).toBeInTheDocument();
    await user.click(within(block).getByRole("button", { name: /Спрашивать разрешение/ }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Как у клиента", "Всегда спрашивать", "Не спрашивать"]);
    await user.click(screen.getByRole("option", { name: "Всегда спрашивать" }));
    expect(await within(block).findByText(/«Разрешить \/ Отклонить»/)).toBeInTheDocument();
  });

  it("shows the choice as text to other roles", async () => {
    const block = await openCard(asEngineer());
    expect(within(block).queryByRole("button")).not.toBeInTheDocument();
    expect(within(block).getByText("Как у клиента")).toBeInTheDocument();
  });

  it("explains when saving fails", async () => {
    const user = userEvent.setup();
    const block = await openCard({ ...createMockApi(() => FIXED_NOW), setDeviceConsent: () => Promise.reject(new Error("Недостаточно прав")) });
    await user.click(within(block).getByRole("button", { name: /Спрашивать разрешение/ }));
    await user.click(screen.getByRole("option", { name: "Не спрашивать" }));
    expect(await within(block).findByRole("alert")).toHaveTextContent("Недостаточно прав");
  });
});
