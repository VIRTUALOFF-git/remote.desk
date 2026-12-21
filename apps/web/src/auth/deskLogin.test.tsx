import { StrictMode } from "react";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { App } from "../App";
import { UNAUTHORIZED_EVENT } from "../api/ApiContext";
import { ApiError } from "../api/http";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";

const DESK_URL = "https://desk.example.test/remote-login";

const signedOut = () => createMockApi(() => FIXED_NOW, { signedIn: false });

/** Пропуск принимается: вход как у demo. */
function acceptingDesk() {
  const api = signedOut();
  const loginWithDesk = vi.spyOn(api, "loginWithDesk").mockImplementation(() => api.login("demo", "any-long-password"));
  return { api, loginWithDesk };
}

function withDeskButton(api = signedOut()) {
  vi.spyOn(api, "getAuthOptions").mockResolvedValue({ deskLoginUrl: DESK_URL });
  return api;
}

/** Показывает текущий адрес — чтобы проверить, что пропуск стёрт из него. */
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.hash}`}</output>;
}

describe("вход через Service Desk (/login/desk)", () => {
  it("входит по пропуску из адреса, стирает его и открывает консоль", async () => {
    const { api, loginWithDesk } = acceptingDesk();
    renderWithApi(
      <>
        <App />
        <LocationProbe />
      </>,
      { api, route: "/login/desk#ticket=one-time.ticket" },
    );
    expect(await screen.findByText("Идут сейчас")).toBeInTheDocument();
    expect(loginWithDesk).toHaveBeenCalledTimes(1);
    expect(loginWithDesk).toHaveBeenCalledWith("one-time.ticket");
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);
  });

  it("одноразовый пропуск отправляется один раз и в строгом режиме", async () => {
    const { api, loginWithDesk } = acceptingDesk();
    renderWithApi(
      <StrictMode>
        <App />
      </StrictMode>,
      { api, route: "/login/desk#ticket=one-time.ticket" },
    );
    expect(await screen.findByText("Идут сейчас")).toBeInTheDocument();
    expect(loginWithDesk).toHaveBeenCalledTimes(1);
  });

  it("без пропуска объясняет ошибку и предлагает обычный вход", async () => {
    const api = signedOut();
    const loginWithDesk = vi.spyOn(api, "loginWithDesk");
    renderWithApi(<App />, { api, route: "/login/desk" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Пропуск недействителен, войдите заново из Service Desk");
    expect(screen.getByRole("link", { name: "Войти по логину и паролю" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("link", { name: "Войти через Service Desk ещё раз" })).not.toBeInTheDocument();
    expect(loginWithDesk).not.toHaveBeenCalled();
  });

  it("отклонённый пропуск: объясняет, стирает из адреса и предлагает войти через Service Desk ещё раз", async () => {
    const api = withDeskButton();
    // Как настоящий http-клиент: 401 сообщает консоли «не вошёл».
    const loginWithDesk = vi.spyOn(api, "loginWithDesk").mockImplementation(async () => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
      throw new ApiError(401, "x");
    });
    renderWithApi(
      <StrictMode>
        <App />
        <LocationProbe />
      </StrictMode>,
      { api, route: "/login/desk#ticket=used-ticket" },
    );
    expect(await screen.findByRole("alert")).toHaveTextContent("Пропуск недействителен, войдите заново из Service Desk");
    expect(await screen.findByRole("link", { name: "Войти через Service Desk ещё раз" })).toHaveAttribute("href", DESK_URL);
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/login\/desk$/);
    // Ответ 401 переводит консоль в «не вошёл» — повторной отправки одноразового пропуска быть не должно.
    expect(loginWithDesk).toHaveBeenCalledTimes(1);
  });

  it("сообщает, что вход через Service Desk не настроен", async () => {
    renderWithApi(<App />, { api: signedOut(), route: "/login/desk#ticket=t" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Вход через Service Desk не настроен");
  });

  it("ссылка ведёт на обычную страницу входа", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />, { api: signedOut(), route: "/login/desk" });
    await user.click(await screen.findByRole("link", { name: "Войти по логину и паролю" }));
    expect(await screen.findByRole("heading", { name: "Вход в консоль" })).toBeInTheDocument();
  });

  it("после входа из заявки открывает страницу «Подключение по заявке»", async () => {
    const api = signedOut();
    const next = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
    vi.spyOn(api, "loginWithDesk").mockImplementation(async () => ({ ...(await api.login("demo", "any-long-password")), next }));
    function SearchProbe() {
      const location = useLocation();
      return <output data-testid="search">{`${location.pathname}${location.search}`}</output>;
    }
    renderWithApi(
      <>
        <App />
        <SearchProbe />
      </>,
      { api, route: "/login/desk#ticket=one-time.ticket" },
    );
    expect(await screen.findByTestId("search")).toHaveTextContent(next);
  });
});

describe("кнопка Service Desk на странице входа", () => {
  it("предлагает войти через Service Desk над формой пароля", async () => {
    renderWithApi(<App />, { api: withDeskButton(), route: "/login" });
    const form = await screen.findByRole("form", { name: "Вход в консоль" });
    const link = await within(form).findByRole("link", { name: "Войти через Service Desk" });
    expect(link).toHaveAttribute("href", DESK_URL);
    expect(within(form).getByText("или")).toBeInTheDocument();
    expect(link.compareDocumentPosition(within(form).getByLabelText("Логин")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("без настроенной связки кнопки нет", async () => {
    renderWithApi(<App />, { api: signedOut(), route: "/login" });
    await screen.findByRole("heading", { name: "Вход в консоль" });
    await screen.findByLabelText("Логин");
    expect(screen.queryByRole("link", { name: "Войти через Service Desk" })).not.toBeInTheDocument();
    expect(screen.queryByText("или")).not.toBeInTheDocument();
  });

  it("если настройки не загрузились, вход по паролю всё равно работает", async () => {
    const api = signedOut();
    vi.spyOn(api, "getAuthOptions").mockRejectedValue(new ApiError(0, "Сервис недоступен"));
    const user = userEvent.setup();
    renderWithApi(<App />, { api, route: "/login" });
    await user.type(await screen.findByLabelText("Логин"), "demo");
    await user.type(screen.getByLabelText("Пароль"), "any-long-password");
    await user.click(screen.getByRole("button", { name: "Войти" }));
    expect(await screen.findByText("Идут сейчас")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Войти через Service Desk" })).not.toBeInTheDocument();
  });
});
