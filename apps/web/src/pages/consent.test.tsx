import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";

const asEngineer = () => {
  const api = createMockApi(() => FIXED_NOW);
  vi.spyOn(api, "getProfile").mockResolvedValue({ name: "Олег П.", firstName: "Олег", initials: "ОП", login: "oleg", role: "engineer", source: "own" });
  return api;
};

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

  it("показывает итог по действующим правилам клиента", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const { defaults, defaultsVersion } = await api.getRules();
    await api.setDefaultRules({ ...defaults, askConsent: true }, defaultsVersion);
    const block = await openCard(api);
    expect(within(block).getByText(/«Разрешить \/ Отклонить»/)).toBeInTheDocument();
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
