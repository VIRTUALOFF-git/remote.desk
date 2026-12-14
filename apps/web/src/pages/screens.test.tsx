import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { FIXED_NOW, failingApi, renderWithApi } from "../test/render";
import { createMockApi } from "../api/mockApi";
import { SessionWindowPage } from "./session/SessionWindowPage";
import { WallPage } from "./WallPage";
import { SettingsPage } from "./settings/SettingsPage";

function renderSession(route: string, api = createMockApi(() => FIXED_NOW)) {
  return renderWithApi(
    <Routes>
      <Route path="/session/:deviceId" element={<SessionWindowPage clock={() => FIXED_NOW} />} />
      <Route path="/sessions" element={<p>Журнал открыт</p>} />
    </Routes>,
    { route, api },
  );
}

describe("session window", () => {
  it("shows the toolbar, status bar and ticket panel", async () => {
    renderSession("/session/730%20118%20442");
    expect(await screen.findByRole("heading", { name: /SRV-1C/ })).toBeInTheDocument();
    expect(screen.getByText(/Здесь будет экран SRV-1C/)).toBeInTheDocument();
    expect(screen.getByLabelText("Состояние соединения")).toHaveTextContent("мс");
    expect(screen.getByRole("tab", { name: "Заявка" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /Файлы/ })).toBeDisabled();
  });

  it("opens in view-only mode and toggles drawing and the black screen", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442?mode=view");
    expect(await screen.findByText(/Только просмотр/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Рисовать/ }));
    expect(screen.getByText(/Режим рисования/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Чёрный экран/ }));
    expect(screen.getByText(/Идут технические работы/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Просмотр/ }));
    expect(screen.queryByText(/Только просмотр/)).not.toBeInTheDocument();
  });

  it("keeps the chat when switching tabs and opens scripts from the toolbar", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("tab", { name: "Чат" }));
    await user.type(screen.getByLabelText("Сообщение клиенту"), "Проверяю принтер{Enter}");
    expect(screen.getByText("Проверяю принтер")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Система" }));
    await user.click(screen.getByRole("tab", { name: "Чат" }));
    expect(screen.getByText("Проверяю принтер")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Скрипты/ }));
    expect(screen.getByRole("tab", { name: "Скрипты" })).toHaveAttribute("aria-selected", "true");
  });

  it("ends the session through the confirmation dialog", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.type(screen.getByLabelText(/Заметка/), "Готово");
    await user.click(screen.getByRole("checkbox", { name: /Решена/ }));
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Перевести заявку");
    await user.click(within(dialog).getByRole("button", { name: "Продолжить сеанс" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
  });

  it("shows the error when ending fails", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442", failingApi("endSession", "нет связи"));
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("нет связи");
  });

  it("explains when the computer is unknown", async () => {
    renderSession("/session/000000000");
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось открыть сеанс");
  });
});

describe("wall", () => {
  it("shows tiles, selects them and switches to the problem group", async () => {
    const user = userEvent.setup();
    renderWithApi(<WallPage />);
    expect(await screen.findByRole("heading", { name: /Стена экранов/ })).toBeInTheDocument();
    const boxes = screen.getAllByRole("checkbox");
    await user.click(boxes[0]);
    expect(screen.getByText("Выбрано: 1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Снять отметки" }));
    expect(screen.getByText("Выбрано: 0")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Отметить все" }));
    expect(screen.getByText(`Выбрано: ${boxes.length}`)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Проблемные" }));
    expect(screen.getByText("Выбрано: 0")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox").length).toBeLessThan(boxes.length);
  });

  it("switches the organization", async () => {
    const user = userEvent.setup();
    renderWithApi(<WallPage />);
    await screen.findByRole("heading", { name: /Стена экранов/ });
    await user.click(screen.getByRole("button", { name: /^Организация:/ }));
    await user.click(screen.getByRole("option", { name: "Тест-Маркет" }));
    expect(await screen.findByRole("heading", { name: "Стена экранов · Тест-Маркет" })).toBeInTheDocument();
  });
});

describe("settings", () => {
  it("shows policies, roles, installers and servers", async () => {
    renderWithApi(<SettingsPage section="servers" />);
    expect(await screen.findByText("Правила по клиентам")).toBeInTheDocument();
    expect(screen.getByText("Права сотрудников")).toBeInTheDocument();
    expect(screen.getByText(/msiexec/)).toBeInTheDocument();
    expect(screen.getByText(/% напрямую/)).toBeInTheDocument();
  });

  it("saves a security switch", async () => {
    const user = userEvent.setup();
    renderWithApi(<SettingsPage />);
    const switches = await screen.findAllByRole("switch");
    const before = switches[0].getAttribute("aria-checked");
    await user.click(switches[0]);
    expect(await screen.findAllByRole("switch")).not.toHaveLength(0);
    expect(screen.getAllByRole("switch")[0].getAttribute("aria-checked")).not.toBe(before);
  });

  it("keeps the switch and explains when saving fails", async () => {
    const user = userEvent.setup();
    renderWithApi(<SettingsPage />, { api: failingApi("setSecurityOption", "нет прав") });
    const switches = await screen.findAllByRole("switch");
    const before = switches[0].getAttribute("aria-checked");
    await user.click(switches[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("нет прав");
    expect(screen.getAllByRole("switch")[0].getAttribute("aria-checked")).toBe(before);
  });
});
