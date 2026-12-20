import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { createMockApi } from "../../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../../test/render";

describe("правка и удаление устройств", () => {
  async function openDevice() {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    renderWithApi(<App />, { api, route: "/devices" });
    const list = await screen.findByRole("region", { name: "Список устройств" });
    await user.click(await within(list).findByRole("button", { name: /^SRV-1C ID/ }));
    const card = await screen.findByRole("complementary", { name: "Карточка устройства" });
    await within(card).findByRole("heading", { name: "SRV-1C" });
    return { user, api, list, card };
  }

  it("меняет имя компьютера и показывает новое", async () => {
    const { user, api, card } = await openDevice();
    const update = vi.spyOn(api, "updateDevice");
    await user.click(within(card).getByRole("button", { name: "Изменить" }));
    const dialog = await screen.findByRole("dialog", { name: "Изменить компьютер" });
    const field = within(dialog).getByLabelText("Имя компьютера");
    await user.clear(field);
    await user.type(field, "SRV-1C-NEW");
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    expect(update).toHaveBeenCalledWith("730 118 442", { name: "SRV-1C-NEW", organizationId: "org-1", kind: "server" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const fresh = await screen.findByRole("complementary", { name: "Карточка устройства" });
    expect(await within(fresh).findByRole("heading", { name: "SRV-1C-NEW" })).toBeInTheDocument();
  });

  it("пустое имя не отправляет", async () => {
    const { user, api, card } = await openDevice();
    const update = vi.spyOn(api, "updateDevice");
    await user.click(within(card).getByRole("button", { name: "Изменить" }));
    const dialog = await screen.findByRole("dialog", { name: "Изменить компьютер" });
    await user.clear(within(dialog).getByLabelText("Имя компьютера"));
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    expect(await within(dialog).findByText("Введите имя компьютера")).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });

  it("удаляет компьютер после подтверждения; отмена ничего не делает", async () => {
    const { user, api, card } = await openDevice();
    const remove = vi.spyOn(api, "deleteDevice");
    await user.click(within(card).getByRole("button", { name: "Удалить" }));
    let dialog = await screen.findByRole("dialog", { name: "Удалить «SRV-1C»?" });
    expect(dialog).toHaveTextContent("История сеансов");
    await user.click(within(dialog).getByRole("button", { name: "Отмена" }));
    expect(remove).not.toHaveBeenCalled();

    await user.click(within(card).getByRole("button", { name: "Удалить" }));
    dialog = await screen.findByRole("dialog", { name: "Удалить «SRV-1C»?" });
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(remove).toHaveBeenCalledWith("730 118 442");
    const list = await screen.findByRole("region", { name: "Список устройств" });
    await within(list).findByRole("button", { name: /^ACC-PC01 ID/ });
    expect(within(list).queryByRole("button", { name: /^SRV-1C ID/ })).not.toBeInTheDocument();
  });

  it("ошибка удаления видна в окне", async () => {
    const { user, api, card } = await openDevice();
    vi.spyOn(api, "deleteDevice").mockRejectedValue(new Error("Нет связи"));
    await user.click(within(card).getByRole("button", { name: "Удалить" }));
    const dialog = await screen.findByRole("dialog", { name: "Удалить «SRV-1C»?" });
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(await within(dialog).findByText("Нет связи")).toBeInTheDocument();
  });
});

describe("кнопки в строках списков", () => {
  it("«Изменить» в строке «Устройств» открывает окно с данными ПК", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const update = vi.spyOn(api, "updateDevice");
    renderWithApi(<App />, { api, route: "/devices" });
    const list = await screen.findByRole("region", { name: "Список устройств" });
    await user.click(await within(list).findByRole("button", { name: "Изменить: SRV-1C" }));
    const dialog = await screen.findByRole("dialog", { name: "Изменить компьютер" });
    expect(await within(dialog).findByLabelText("Имя компьютера")).toHaveValue("SRV-1C");
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    expect(update).toHaveBeenCalledWith("730 118 442", { name: "SRV-1C", organizationId: "org-1", kind: "server" });
  });

  it("«Удалить» в строке «Устройств» убирает ПК из списка", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { route: "/devices" });
    const list = await screen.findByRole("region", { name: "Список устройств" });
    await user.click(await within(list).findByRole("button", { name: "Удалить: SRV-1C" }));
    const dialog = await screen.findByRole("dialog", { name: "Удалить «SRV-1C»?" });
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    const fresh = await screen.findByRole("region", { name: "Список устройств" });
    await within(fresh).findByRole("button", { name: /^ACC-PC01 ID/ });
    expect(within(fresh).queryByRole("button", { name: /^SRV-1C ID/ })).not.toBeInTheDocument();
  });

  it("«Удалить» в «Неразобранных»", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { route: "/unassigned" });
    const list = await screen.findByRole("region", { name: "Компьютеры без организации" });
    await user.click(await within(list).findByRole("button", { name: "Удалить: DESKTOP-7K2M" }));
    const dialog = await screen.findByRole("dialog", { name: "Удалить «DESKTOP-7K2M»?" });
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(await screen.findByRole("status")).toHaveTextContent("DESKTOP-7K2M удалён");
    expect(within(list).queryByText("DESKTOP-7K2M")).not.toBeInTheDocument();
  });
});

describe("экран «Организации»", () => {
  async function openPage({ bridgeEnabled = false, deskClient = false } = {}) {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const integration = await api.getIntegration();
    vi.spyOn(api, "getIntegration").mockResolvedValue({ ...integration, enabled: bridgeEnabled });
    // Демо-клиенты пришли из деска; здесь проверяем ручную работу, поэтому помечаем их своими (кроме первого при deskClient).
    const realSummaries = api.listOrgSummaries;
    vi.spyOn(api, "listOrgSummaries").mockImplementation(async () =>
      (await realSummaries()).map((o, i) => ({ ...o, source: deskClient && i === 0 ? ("service-desk" as const) : ("own" as const) })),
    );
    renderWithApi(<App />, { api, route: "/organizations" });
    const list = await screen.findByRole("region", { name: "Список организаций" });
    await within(list).findAllByRole("row");
    return { user, api, list };
  }

  it("показывает клиентов со счётчиками", async () => {
    const { list } = await openPage();
    const row = (await within(list).findByRole("button", { name: /Переименовать: ООО «Пример»/ })).closest("tr") as HTMLElement;
    expect(row).toHaveTextContent("3 компьютера · в сети 2");
  });

  it("открывает карточку клиента по щелчку: цифры, его компьютеры и переход к ним", async () => {
    const { user, list } = await openPage();
    expect(screen.queryByRole("complementary", { name: "Карточка организации" })).not.toBeInTheDocument();
    await user.click(within(list).getByRole("button", { name: "ООО «Пример»" }));
    const card = await screen.findByRole("complementary", { name: "Карточка организации" });
    expect(within(card).getByRole("heading", { name: "ООО «Пример»" })).toBeInTheDocument();
    expect(within(card).getByText("часов за месяц")).toBeInTheDocument();
    await user.click(within(card).getByRole("tab", { name: /Компьютеры \(3\)/ }));
    expect(within(card).getAllByRole("button", { name: /^Подключиться: / })).toHaveLength(3);
    await user.click(within(card).getByRole("button", { name: "Компьютеры" }));
    expect(await screen.findByRole("region", { name: "Список устройств" })).toBeInTheDocument();
  });

  it("закрывает карточку клиента крестиком", async () => {
    const { user, list } = await openPage();
    await user.click(within(list).getByRole("button", { name: "ООО «Пример»" }));
    const card = await screen.findByRole("complementary", { name: "Карточка организации" });
    await user.click(within(card).getByRole("button", { name: "Закрыть карточку" }));
    expect(screen.queryByRole("complementary", { name: "Карточка организации" })).not.toBeInTheDocument();
  });

  it("переименовывает клиента", async () => {
    const { user, api, list } = await openPage();
    const rename = vi.spyOn(api, "renameOrganization");
    await user.click(await within(list).findByRole("button", { name: "Переименовать: ООО «Пример»" }));
    const dialog = await screen.findByRole("dialog", { name: "Переименовать организацию" });
    const field = within(dialog).getByLabelText("Название");
    await user.clear(field);
    await user.type(field, "ООО «Новый пример»");
    await user.click(within(dialog).getByRole("button", { name: "Сохранить" }));
    expect(rename).toHaveBeenCalledWith("org-1", "ООО «Новый пример»");
    expect(await screen.findByRole("status")).toHaveTextContent("Название сохранено");
    expect(await within(list).findByText("ООО «Новый пример»")).toBeInTheDocument();
  });

  it("удаляет клиента, говорит, сколько ПК ушло в «Неразобранные»", async () => {
    const { user, api, list } = await openPage();
    const remove = vi.spyOn(api, "deleteOrganization");
    await user.click(await within(list).findByRole("button", { name: "Удалить: ООО «Пример»" }));
    const dialog = await screen.findByRole("dialog", { name: "Удалить «ООО «Пример»»?" });
    expect(dialog).toHaveTextContent("3 компьютера перейдут в «Неразобранные»");
    await user.click(within(dialog).getByRole("button", { name: "Удалить" }));
    expect(remove).toHaveBeenCalledWith("org-1");
    expect(await screen.findByRole("status")).toHaveTextContent("«ООО «Пример»» удалена, 3 компьютера — в «Неразобранных»");
    const fresh = await screen.findByRole("region", { name: "Список организаций" });
    expect(within(fresh).queryByText("ООО «Пример»")).not.toBeInTheDocument();
  });

  it("клиент из Service Desk — только для просмотра", async () => {
    const { list } = await openPage({ deskClient: true });
    const row = (await within(list).findByText("ООО «Пример»")).closest("tr") as HTMLElement;
    expect(row).toHaveTextContent("из Service Desk");
    expect(row).toHaveTextContent("Изменяется в Service Desk");
    expect(within(row).queryByRole("button", { name: /Переименовать/ })).not.toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /Удалить/ })).not.toBeInTheDocument();
    const own = within(list).getAllByRole("row")[2];
    expect(within(own).getByRole("button", { name: /^Переименовать: / })).toBeInTheDocument();
    expect(within(own).getByRole("button", { name: /^Удалить: / })).toBeInTheDocument();
  });

  it("в карточке клиента из Service Desk нет «Переименовать» и «Удалить»", async () => {
    const { user, list } = await openPage({ deskClient: true });
    await user.click(within(list).getByRole("button", { name: "ООО «Пример»" }));
    const card = await screen.findByRole("complementary", { name: "Карточка организации" });
    expect(card).toHaveTextContent("Изменяется в Service Desk");
    expect(within(card).queryByRole("button", { name: "Переименовать" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Удалить" })).not.toBeInTheDocument();
  });

  it("при включённой связке нет кнопки «Новая организация»", async () => {
    await openPage({ bridgeEnabled: true });
    expect(await screen.findByText("Клиенты из Service Desk. Новых клиентов заводят в деске.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Новая организация" })).not.toBeInTheDocument();
  });

  it("пока состояние связки неизвестно, кнопки «Новая организация» нет", async () => {
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "getIntegration").mockReturnValue(new Promise(() => undefined));
    renderWithApi(<App />, { api, route: "/organizations" });
    const list = await screen.findByRole("region", { name: "Список организаций" });
    await within(list).findAllByRole("row");
    expect(screen.queryByRole("button", { name: "Новая организация" })).not.toBeInTheDocument();
  });

  it("если состояние связки не узнать, подсказывает и даёт повторить", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const integration = await api.getIntegration();
    let broken = true;
    const load = vi
      .spyOn(api, "getIntegration")
      .mockImplementation(async () => (broken ? Promise.reject(new Error("сервис недоступен")) : { ...integration, enabled: false }));
    renderWithApi(<App />, { api, route: "/organizations" });
    const main = await screen.findByRole("main");
    expect(await within(main).findByText("Не удалось узнать состояние связки с Service Desk")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Новая организация" })).not.toBeInTheDocument();
    broken = false;
    await user.click(within(main).getByRole("button", { name: "Повторить" }));
    expect(await screen.findByRole("button", { name: "Новая организация" })).toBeInTheDocument();
    expect(within(main).queryByText("Не удалось узнать состояние связки с Service Desk")).not.toBeInTheDocument();
    expect(load.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("без связки кнопка «Новая организация» есть", async () => {
    await openPage();
    expect(await screen.findByRole("button", { name: "Новая организация" })).toBeInTheDocument();
  });

  it("создаёт новую организацию", async () => {
    const { user, list } = await openPage();
    await user.click(screen.getByRole("button", { name: "Новая организация" }));
    const dialog = await screen.findByRole("dialog", { name: "Новая организация" });
    await user.type(within(dialog).getByLabelText("Название"), "ИП Тестов");
    await user.click(within(dialog).getByRole("button", { name: "Создать" }));
    expect(await within(list).findByText("ИП Тестов")).toBeInTheDocument();
  });
});
