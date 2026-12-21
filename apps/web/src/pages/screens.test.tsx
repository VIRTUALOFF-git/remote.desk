import { App } from "../App";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { FIXED_NOW, failingApi, renderWithApi } from "../test/render";
import { createMockApi } from "../api/mockApi";
import { AuthProvider } from "../auth/AuthContext";
import { SessionWindowPage } from "./session/SessionWindowPage";
import { WallPage } from "./WallPage";

function renderSession(route: string, api = createMockApi(() => FIXED_NOW)) {
  return renderWithApi(
    <AuthProvider>
      <Routes>
        <Route path="/session/:deviceId" element={<SessionWindowPage clock={() => FIXED_NOW} />} />
        <Route path="/sessions" element={<p>Журнал открыт</p>} />
      </Routes>
    </AuthProvider>,
    { route, api },
  );
}

/** Встроенный просмотрщик ядра сообщает окну сеанса своё состояние. */
function viewerReports(state: Record<string, unknown>) {
  const frame = screen.getByTitle(/Экран удалённого компьютера/) as HTMLIFrameElement;
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: window.location.origin,
        data: { source: "vo-viewer", type: "state", state: { phase: "connected", message: "", tone: "info", channel: null, displays: [], display: 0, viewOnly: false, ...state } },
      }),
    );
  });
  return frame;
}

/** Пункт меню панели окна сеанса («Клавиши», «Ещё»…): меню открывается, если закрыто. */
function menuItem(menu: string, item: RegExp) {
  if (!screen.queryByRole("group", { name: menu })) fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${menu}(:|$)`) }));
  return within(screen.getByRole("group", { name: menu })).getByRole("button", { name: item });
}

const LIVE_CHANNEL = { route: "relay", rttMs: 38, fps: 30, resolution: "1920×1080", mbps: 4.3 };

describe("session toolbar as in the mockup", () => {
  it("показывает номер и имя карточки оборудования рядом с клиентом", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C — / });
    expect(screen.getByTitle("Оборудование в Service Desk")).toHaveTextContent("№398 · Сервер 1С");
  });

  it("keeps the right panel folded until the engineer opens it", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(screen.queryByRole("complementary", { name: "Заявка и инструменты" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Показать панель справа" }));
    expect(screen.getByRole("complementary", { name: "Заявка и инструменты" })).toBeVisible();
  });

  it("names the PC and its user, links the ticket and counts minutes for it", async () => {
    renderSession("/session/730%20118%20442");
    expect(await screen.findByRole("heading", { name: /SRV-1C — / })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /заявка #/ })).toBeInTheDocument();
    expect(screen.getByText(/в заявку: \d+ мин/)).toBeInTheDocument();
  });

  it("switches control and view-only from the mode menu", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    const frame = viewerReports({ channel: LIVE_CHANNEL });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    expect(screen.getByRole("button", { name: "Режим: Управление" })).toHaveAttribute("aria-haspopup", "true");
    expect(menuItem("Режим", /Управление мышью и клавиатурой/)).toHaveAttribute("aria-pressed", "true");
    await user.click(menuItem("Режим", /Только просмотр/));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "viewOnly", value: true }, window.location.origin);
    expect(screen.getByRole("button", { name: "Вернуть управление" })).toBeInTheDocument();
    expect(menuItem("Режим", /Заблокировать ввод у клиента/)).toBeDisabled();
  });

  it("changes scale and picture quality from the View menu", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    viewerReports({ channel: LIVE_CHANNEL });
    expect(menuItem("Вид", /Чёткость текста/)).toBeDisabled();
    const frame = viewerReports({ channel: LIVE_CHANNEL, scale: "fit", video: { supported: true, preset: "auto", status: "applied" } });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    expect(menuItem("Вид", /Вписать в окно/)).toHaveAttribute("aria-pressed", "true");
    expect(menuItem("Вид", /^Авто/)).toHaveAttribute("aria-pressed", "true");
    await user.click(menuItem("Вид", /Растянуть на всё окно/));
    await user.click(menuItem("Вид", /Чёткость текста/));
    const sent = post.mock.calls.map(([message]) => message);
    expect(sent).toContainEqual({ source: "vo-console", command: "scale", value: "stretch" });
    expect(sent).toContainEqual({ source: "vo-console", command: "quality", value: "text" });
  });

  it("sends key combos only while controlling a connected PC", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(menuItem("Клавиши", /Диспетчер задач/)).toBeDisabled();
    const frame = viewerReports({ channel: LIVE_CHANNEL });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    await user.click(menuItem("Клавиши", /Окно «Выполнить»/));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "keys", value: "run" }, window.location.origin);
  });

  it("shows frames, screen size and the latency graph in the quality popup", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    viewerReports({ channel: LIVE_CHANNEL });
    await user.click(screen.getByRole("button", { name: /Качество связи/ }));
    expect(screen.getByText("Кадров в секунду")).toBeInTheDocument();
    expect(screen.getByText("Экран клиента")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /задержка за последнюю минуту/i })).toBeInTheDocument();
  });
});

describe("session window", () => {
  it("сеанс без заявки: после завершения — окно привязки, потом журнал", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "endSession").mockResolvedValue({ sessionId: "s-77", deskState: "none" });
    const bind = vi.spyOn(api, "bindSessionTicket").mockResolvedValue(undefined);
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    const dialog = await screen.findByRole("dialog", { name: "Привязать к заявке" });
    await user.type(within(dialog).getByLabelText("Номер заявки"), "1024");
    await user.click(within(dialog).getByRole("button", { name: "Привязать" }));
    expect(bind).toHaveBeenCalledWith("s-77", { ticket: 1024 });
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
  });

  it("окно привязки можно закрыть «Позже» — сеанс останется красным в журнале", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "endSession").mockResolvedValue({ sessionId: "s-78", deskState: "none" });
    const bind = vi.spyOn(api, "bindSessionTicket");
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Привязать к заявке" })).getByRole("button", { name: "Позже" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
    expect(bind).not.toHaveBeenCalled();
  });

  it("своя учётка Remote — окна привязки нет, сразу журнал", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "endSession").mockResolvedValue({ sessionId: "s-79", deskState: "own_account" });
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Привязать к заявке" })).not.toBeInTheDocument();
  });

  it("передаёт номер заявки из адреса при открытии сеанса", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const open = vi.spyOn(api, "getSessionWindow");
    renderSession("/session/730%20118%20442?ticket=1024", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(open).toHaveBeenCalledWith("730 118 442", expect.objectContaining({ ticket: 1024 }));
  });

  it("кривой номер заявки в адресе не передаётся", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const open = vi.spyOn(api, "getSessionWindow");
    renderSession("/session/730%20118%20442?ticket=abc", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(open.mock.calls[0][1]).not.toHaveProperty("ticket");
  });

  it("shows the toolbar, the embedded screen and the ticket panel", async () => {
    renderSession("/session/730%20118%20442");
    expect(await screen.findByRole("heading", { name: /SRV-1C/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Показать панель справа" }));
    const frame = screen.getByTitle(/Экран удалённого компьютера/);
    expect(frame).toHaveAttribute("src", "/control/?id=730118442&embed=1");
    expect(screen.getByLabelText("Состояние соединения")).toHaveTextContent("Подключаемся");
    expect(screen.getByRole("tab", { name: "Заявка" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /Файлы/ })).toBeDisabled();
  });

  it("shows live channel numbers and drives the viewer from the toolbar", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    const frame = viewerReports({ channel: LIVE_CHANNEL, displays: [0, 1] });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    expect(screen.getByLabelText("Состояние соединения")).toHaveTextContent("Через ретранслятор · 38 мс");
    expect(screen.getByLabelText("Состояние соединения")).toHaveTextContent("1920×1080 · 30 к/с");
    await user.click(screen.getByRole("button", { name: /Файлы/ }));
    await user.click(screen.getByRole("button", { name: /Буфер/ }));
    await user.click(menuItem("Клавиши", /Ctrl\+Alt\+Del/));
    await user.click(screen.getByRole("button", { name: "Экран 2" }));
    const sent = post.mock.calls.map(([message]) => message);
    expect(sent).toContainEqual({ source: "vo-console", command: "page", value: "files" });
    expect(sent).toContainEqual({ source: "vo-console", command: "page", value: "clipboard" });
    expect(sent).toContainEqual({ source: "vo-console", command: "ctrlAltDel" });
    expect(sent).toContainEqual({ source: "vo-console", command: "display", value: 1 });
    expect(post.mock.calls.every(([, origin]) => origin === window.location.origin)).toBe(true);
  });

  it("asks for the device password while the viewer waits for it", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    viewerReports({ phase: "form", message: "Неверный пароль", tone: "error" });
    expect(screen.getByLabelText("Состояние соединения")).toHaveTextContent("Неверный пароль");
  });

  it("ignores messages that do not come from its own viewer", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: { source: "vo-viewer", type: "state", state: { phase: "connected", message: "", tone: "info", channel: LIVE_CHANNEL, displays: [], display: 0, viewOnly: false } },
        }),
      );
    });
    expect(screen.getByLabelText("Состояние соединения")).not.toHaveTextContent("38 мс");
  });

  it("opens in view-only mode and switches to control", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442?mode=view");
    expect(await screen.findByRole("button", { name: "Вернуть управление" })).toBeInTheDocument();
    const frame = viewerReports({ viewOnly: true });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    await user.click(screen.getByRole("button", { name: "Вернуть управление" }));
    expect(screen.queryByRole("button", { name: "Вернуть управление" })).not.toBeInTheDocument();
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "viewOnly", value: false }, window.location.origin);
  });

  it("keeps drawing and the black screen off until the PC is connected", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(screen.getByRole("button", { name: /Рисовать/ })).toBeDisabled();
    expect(menuItem("Ещё", /Чёрный экран/)).toBeDisabled();
  });

  it("turns the black screen on through the viewer and shows what the PC reports", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    const frame = viewerReports({ privacy: { supported: true, state: "off" } });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    await user.click(menuItem("Ещё", /Чёрный экран/));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "privacy", value: true }, window.location.origin);
    expect(screen.queryByText(/экран затемнён/)).not.toBeInTheDocument();
    viewerReports({ privacy: { supported: true, state: "on" } });
    expect(screen.getByText(/экран затемнён/)).toBeInTheDocument();
    expect(menuItem("Ещё", /Чёрный экран/)).toHaveAttribute("aria-pressed", "true");
  });

  it("explains why the black screen is unavailable on an old PC program", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    viewerReports({});
    expect(menuItem("Ещё", /Чёрный экран/)).toBeDisabled();
    expect(menuItem("Ещё", /Чёрный экран/)).toHaveAttribute("title", expect.stringMatching(/недоступен/));
  });

  it("starts drawing through the viewer and shows the drawing banner", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    const frame = viewerReports({});
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    await user.click(screen.getByRole("button", { name: /Рисовать/ }));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "draw", value: true }, window.location.origin);
    viewerReports({ drawing: { active: true, supported: true } });
    expect(screen.getByText(/Режим рисования/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Рисовать/ }));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "draw", value: false }, window.location.origin);
  });

  it("turns Ctrl+Alt+Del off when the PC has no Windows service", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    viewerReports({ service: false });
    expect(menuItem("Клавиши", /Ctrl\+Alt\+Del/)).toBeDisabled();
    viewerReports({ service: true });
    expect(menuItem("Клавиши", /Ctrl\+Alt\+Del/)).toBeEnabled();
  });

  it("opens the embedded viewer already in view-only mode", async () => {
    renderSession("/session/730%20118%20442?mode=view");
    await screen.findByRole("button", { name: "Вернуть управление" });
    expect(screen.getByTitle(/Экран удалённого компьютера/)).toHaveAttribute("src", "/control/?id=730118442&embed=1&view=1");
  });

  it("keeps Ctrl+Alt+Del off while the viewer itself is still view-only", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    viewerReports({ viewOnly: true });
    expect(menuItem("Клавиши", /Ctrl\+Alt\+Del/)).toBeDisabled();
  });

  it("puts the viewer into view-only mode as soon as it connects", async () => {
    renderSession("/session/730%20118%20442?mode=view");
    await screen.findByRole("button", { name: "Вернуть управление" });
    const frame = screen.getByTitle(/Экран удалённого компьютера/) as HTMLIFrameElement;
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    viewerReports({ viewOnly: false });
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "viewOnly", value: true }, window.location.origin);
  });

  it("keeps the chat in the side panel, counts unread and folds the panel", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(screen.getByRole("button", { name: "Чат, непрочитанных: 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Клиент пишет/ })).toHaveTextContent("могу отойти?");
    await user.click(screen.getByRole("button", { name: /Клиент пишет/ }));
    expect(screen.getByRole("tab", { name: "Чат" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Чат" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /Клиент пишет/ })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Сообщение клиенту"), "Проверяю принтер{Enter}");
    expect(screen.getByText("Проверяю принтер")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Система" }));
    await user.click(screen.getByRole("tab", { name: "Чат" }));
    expect(screen.getByText("Проверяю принтер")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Скрыть панель справа" }));
    expect(screen.queryByRole("tab", { name: "Чат" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Открыть: Заявка" }));
    expect(screen.getByRole("tab", { name: "Заявка" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("button", { name: "Чат" }));
    expect(screen.getByText("Проверяю принтер")).toBeInTheDocument();
  });

  it("opens scripts from the More menu and pages of the viewer from the View menu", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(menuItem("Ещё", /Скрипты/));
    expect(screen.getByRole("tab", { name: "Скрипты" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("group", { name: "Ещё" })).not.toBeInTheDocument();
    expect(menuItem("Вид", /Разрешение экрана клиента/)).toBeDisabled();
    const frame = viewerReports({ channel: { ...LIVE_CHANNEL, rttMs: 24 } });
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    await user.click(menuItem("Вид", /Разрешение экрана клиента/));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "page", value: "display" }, window.location.origin);
    await user.click(screen.getByRole("button", { name: /Качество связи: Отлично, 24 мс/ }));
    expect(screen.getByText("Через ретранслятор")).toBeInTheDocument();
  });

  it("завершает сеанс через окно подтверждения: время спишется в заявку само", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Показать панель справа" }));
    await user.type(screen.getByLabelText(/Заметка/), "Готово");
    expect(screen.queryByRole("checkbox", { name: /Решена/ })).not.toBeInTheDocument();
    expect(screen.getByText(/спишем 15 мин в заявку/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Спишем 15 мин в заявку №10477");
    expect(dialog).toHaveTextContent("Заметка войдёт в комментарий");
    await user.click(within(dialog).getByRole("button", { name: "Продолжить сеанс" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
  });

  it("своя учётка Remote — честно пишем, что время не будет списано", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const own = { ...(await api.getProfile()), source: "own" as const };
    vi.spyOn(api, "getProfile").mockResolvedValue(own);
    vi.spyOn(api, "login").mockResolvedValue(own);
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Показать панель справа" }));
    expect(screen.getByText(/время не будет списано: учётка не из Service Desk/)).toBeInTheDocument();
    expect(screen.queryByText(/спишем \d+ мин в заявку/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Время не будет списано: учётка не из Service Desk");
  });

  it("shows the error when ending fails", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442", failingApi("endSession", "нет связи"));
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("нет связи");
  });

  it("does not open a session without the journal when the service fails", async () => {
    renderSession("/session/730%20118%20442", failingApi("getSessionWindow", "сервис недоступен"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Не удалось открыть сеанс: сервис недоступен");
    expect(screen.queryByTitle(/Экран удалённого компьютера/)).not.toBeInTheDocument();
  });

  it("rejects an address that is not a device ID", async () => {
    renderSession("/session/abc");
    expect(await screen.findByRole("alert")).toHaveTextContent("ID устройства");
    expect(screen.queryByTitle(/Экран удалённого компьютера/)).not.toBeInTheDocument();
  });

  it("still connects to a computer that is not in the system, without the journal", async () => {
    const user = userEvent.setup();
    renderWithApi(
      <Routes>
        <Route path="/session/:deviceId" element={<SessionWindowPage clock={() => FIXED_NOW} />} />
        <Route path="/" element={<p>Главная открыта</p>} />
      </Routes>,
      { route: "/session/000000000" },
    );
    expect(await screen.findByRole("heading", { name: /000000000/ })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("не попадёт в журнал");
    expect(screen.getByTitle(/Экран удалённого компьютера/)).toHaveAttribute("src", "/control/?id=000000000&embed=1");
    expect(screen.queryByRole("tab", { name: "Заявка" })).not.toBeInTheDocument();
    const frame = viewerReports({});
    const post = vi.spyOn(frame.contentWindow as Window, "postMessage");
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(post).toHaveBeenCalledWith({ source: "vo-console", command: "disconnect" }, window.location.origin);
    expect(await screen.findByText("Главная открыта")).toBeInTheDocument();
  });
});

describe("session window: прямое подключение", () => {
  const PASS = "invite:AB23CD45";
  const withWindow = (extra: Record<string, string>) => {
    const api = createMockApi(() => FIXED_NOW);
    return { ...api, getSessionWindow: async (id: string) => ({ ...(await api.getSessionWindow(id)), ...extra }) };
  };

  afterEach(() => window.sessionStorage.clear());

  it("передаёт пропуск просмотрщику через хранилище вкладки и нигде его не показывает", async () => {
    const { container } = renderSession("/session/730%20118%20442", withWindow({ directPass: PASS }));
    expect(await screen.findByRole("heading", { name: /SRV-1C/ })).toBeInTheDocument();
    expect(JSON.parse(window.sessionStorage.getItem("vo.connect.handoff") ?? "")).toMatchObject({ id: "730118442", pwd: PASS });
    expect(container.innerHTML).not.toContain("invite:");
    expect(screen.getByTitle(/Экран удалённого компьютера/).getAttribute("src")).not.toContain("invite");
  });

  it("пропуск уже передан из карточки — окно второй не просит; иначе просит", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const spy = vi.spyOn(api, "getSessionWindow");
    window.sessionStorage.setItem("vo.connect.handoff", JSON.stringify({ id: "730118442", pwd: PASS, at: Date.now() }));
    const first = renderSession("/session/730%20118%20442", api);
    expect(await screen.findByRole("heading", { name: /SRV-1C/ })).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith("730 118 442", { requestPass: false });
    first.unmount();
    window.sessionStorage.clear();
    renderSession("/session/730%20118%20442", api);
    expect(await screen.findByRole("heading", { name: /SRV-1C/ })).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith("730 118 442", { requestPass: true });
  });

  it("если сервис отказал в пропуске — объясняет, что нужен пароль", async () => {
    renderSession("/session/730%20118%20442", withWindow({ notice: "Компьютер не привязан. Введите пароль — он показан в программе на компьютере клиента." }));
    expect(await screen.findByRole("status")).toHaveTextContent("Компьютер не привязан. Введите пароль");
    expect(window.sessionStorage.getItem("vo.connect.handoff")).toBeNull();
  });
});

describe("wall", () => {
  it("changes the tile size", async () => {
    const user = userEvent.setup();
    renderWithApi(<WallPage />);
    const sizes = await screen.findByRole("group", { name: "Размер плиток" });
    expect(within(sizes).getByRole("button", { name: "Средне" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(sizes).getByRole("button", { name: "Крупно" }));
    expect(within(sizes).getByRole("button", { name: "Крупно" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("tabpanel").firstElementChild).toHaveStyle({ gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))" });
  });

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
  it("shows policies, roles, installers and servers on their tabs", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { route: "/settings/servers" });
    expect(await screen.findByRole("tab", { name: "Серверы" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/% напрямую/)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Правила по клиентам" }));
    expect(screen.getByRole("heading", { name: "Правила по клиентам" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Права и безопасность" }));
    expect(screen.getByText("Права сотрудников")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Установщики" }));
    expect(screen.getByText(/msiexec/)).toBeInTheDocument();
  });

  it("saves a security switch", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { route: "/settings/roles" });
    const switches = await screen.findAllByRole("switch");
    const before = switches[0].getAttribute("aria-checked");
    await user.click(switches[0]);
    expect(await screen.findAllByRole("switch")).not.toHaveLength(0);
    expect(screen.getAllByRole("switch")[0].getAttribute("aria-checked")).not.toBe(before);
  });

  it("keeps the switch and explains when saving fails", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { route: "/settings/roles", api: failingApi("setSecurityOption", "нет прав") });
    const switches = await screen.findAllByRole("switch");
    const before = switches[0].getAttribute("aria-checked");
    await user.click(switches[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("нет прав");
    expect(screen.getAllByRole("switch")[0].getAttribute("aria-checked")).toBe(before);
  });
});
