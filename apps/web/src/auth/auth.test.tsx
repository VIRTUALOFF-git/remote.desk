import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { UNAUTHORIZED_EVENT } from "../api/ApiContext";
import { ApiError } from "../api/http";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";

const signedOut = () => createMockApi(() => FIXED_NOW, { signedIn: false });

async function signIn(password = "any-long-password") {
  const user = userEvent.setup();
  await user.type(await screen.findByLabelText("Логин"), "demo");
  await user.type(screen.getByLabelText("Пароль"), password);
  await user.click(screen.getByRole("button", { name: "Войти" }));
  return user;
}

describe("sign-in", () => {
  it("sends a signed-out engineer to the login page and back after signing in", async () => {
    renderWithApi(<App />, { api: signedOut(), route: "/devices?q=SRV" });
    expect(await screen.findByRole("heading", { name: "Вход в консоль" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Разделы" })).not.toBeInTheDocument();
    await signIn();
    const list = await screen.findByRole("region", { name: "Список устройств" });
    expect(await within(list).findByText("SRV-1C")).toBeInTheDocument();
    expect(within(list).queryByText("KASSA-03")).not.toBeInTheDocument();
  });

  it("says when the login or password is wrong", async () => {
    renderWithApi(<App />, { api: signedOut(), route: "/" });
    await signIn("short");
    expect(await screen.findByRole("alert")).toHaveTextContent("Неверный логин или пароль");
    expect(screen.getByLabelText("Пароль")).toHaveValue("");
  });

  it("says when there were too many attempts", async () => {
    const api = signedOut();
    for (let i = 0; i < 5; i += 1) await api.login("demo", "x").catch(() => undefined);
    renderWithApi(<App />, { api, route: "/" });
    await signIn();
    expect(await screen.findByRole("alert")).toHaveTextContent(/Слишком много попыток/);
  });

  it("does not send the form with empty fields", async () => {
    const api = signedOut();
    const login = vi.spyOn(api, "login");
    renderWithApi(<App />, { api, route: "/" });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Войти" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Введите логин и пароль");
    expect(login).not.toHaveBeenCalled();
  });

  it("goes straight to the console from the login page when already signed in", async () => {
    renderWithApi(<App />, { route: "/login" });
    expect(await screen.findByText("Идут сейчас")).toBeInTheDocument();
  });

  it("signs out from the header", async () => {
    const user = userEvent.setup();
    renderWithApi(<App />);
    await user.click(await screen.findByRole("button", { name: "Выйти" }));
    expect(await screen.findByRole("heading", { name: "Вход в консоль" })).toBeInTheDocument();
  });

  it("returns to the login page when the service says the sign-in expired", async () => {
    renderWithApi(<App />);
    await screen.findByRole("navigation", { name: "Разделы" });
    act(() => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(await screen.findByRole("heading", { name: "Вход в консоль" })).toBeInTheDocument();
  });

  it("says that the service is unavailable and retries", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const getProfile = vi.spyOn(api, "getProfile").mockRejectedValueOnce(new ApiError(0, "Сервис недоступен — проверьте связь"));
    renderWithApi(<App />, { api });
    expect(await screen.findByRole("alert")).toHaveTextContent("Сервис недоступен");
    await userEvent.setup().click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByRole("navigation", { name: "Разделы" })).toBeInTheDocument();
    expect(getProfile.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
