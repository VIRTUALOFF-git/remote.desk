import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useLocation } from "react-router-dom";
import { ApiError } from "../api/http";
import { createMockApi } from "../api/mockApi";
import type { RemoteApi } from "../api/types";
import { FIXED_NOW, renderWithApi } from "../test/render";
import { ConnectCard } from "./ConnectCard";
import { HomeConnect } from "./home/HomeConnect";
import { SessionWindowPage } from "./session/SessionWindowPage";

const REFUSAL = new ApiError(409, "К серверам этого клиента подключаются только с номером заявки", "ticket-required");

/** Сервис, который к серверу пускает только с номером заявки. */
function strictApi(): RemoteApi {
  const api = createMockApi(() => FIXED_NOW);
  return {
    ...api,
    getSessionWindow: vi.fn<RemoteApi["getSessionWindow"]>((id, options) => (options?.ticket ? api.getSessionWindow(id, options) : Promise.reject(REFUSAL))),
    connectDirect: vi.fn<RemoteApi["connectDirect"]>((id, options) => (options?.ticket ? api.connectDirect(id, options) : Promise.reject(REFUSAL))),
  };
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

const askWindow = () => screen.findByRole("dialog", { name: "Номер заявки" });

describe("окно сеанса: сервер пускает только с заявкой", () => {
  const open = (api: RemoteApi, route = "/session/730%20118%20442") =>
    renderWithApi(
      <>
        <Routes>
          <Route path="/session/:deviceId" element={<SessionWindowPage clock={() => FIXED_NOW} />} />
          <Route path="/devices" element={<p>Список устройств</p>} />
        </Routes>
        <LocationProbe />
      </>,
      { api, route },
    );
  afterEach(() => window.sessionStorage.clear());

  it("спрашивает номер и повторяет подключение с ним; номер остаётся в адресе", async () => {
    const user = userEvent.setup();
    const api = strictApi();
    open(api, "/session/730%20118%20442?mode=view");
    const dialog = await askWindow();
    expect(dialog).toHaveTextContent("только с номером заявки");
    await user.type(within(dialog).getByRole("textbox", { name: "Номер заявки" }), "№ 1024{Enter}");
    expect(await screen.findByRole("heading", { name: /SRV-1C/ })).toBeInTheDocument();
    expect(api.getSessionWindow).toHaveBeenLastCalledWith("730 118 442", { requestPass: true, ticket: 1024 });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?mode=view&ticket=1024");
  });

  it("не номер — ошибка, запрос не уходит; «Отмена» возвращает к устройствам", async () => {
    const user = userEvent.setup();
    const api = strictApi();
    open(api);
    const dialog = await askWindow();
    await user.type(within(dialog).getByRole("textbox"), "SD-7");
    await user.click(within(dialog).getByRole("button", { name: "Подключиться" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(/только цифры/);
    expect(api.getSessionWindow).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole("button", { name: "Отмена" }));
    expect(await screen.findByText("Список устройств")).toBeInTheDocument();
  });
});

describe.each([
  ["карточка «Быстрое подключение»", (openViewer: () => void) => <ConnectCard openViewer={openViewer} />],
  ["карточка на Главной", (openViewer: () => void) => <HomeConnect devices={[]} recent={[]} openViewer={openViewer} />],
])("%s: сервер пускает только с заявкой", (_name, card) => {
  const start = async (user: ReturnType<typeof userEvent.setup>, api: RemoteApi) => {
    const openViewer = vi.fn();
    renderWithApi(card(openViewer), { api });
    await user.type(document.querySelector("#connect-id") as HTMLInputElement, "730118442");
    await user.click(screen.getByRole("button", { name: "Подключиться" }));
    return openViewer;
  };

  it("спрашивает номер и подключается с ним", async () => {
    const user = userEvent.setup();
    const api = strictApi();
    const openViewer = await start(user, api);
    const dialog = await askWindow();
    await user.type(within(dialog).getByRole("textbox"), "1024");
    await user.click(within(dialog).getByRole("button", { name: "Подключиться" }));
    await waitFor(() => expect(openViewer).toHaveBeenCalledWith({ id: "730118442", password: expect.stringMatching(/^invite:/) }));
    expect(api.connectDirect).toHaveBeenLastCalledWith("730 118 442", { ticket: "1024" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("«Отмена» — ничего не открывается, пароль не просим", async () => {
    const user = userEvent.setup();
    const openViewer = await start(user, strictApi());
    await user.click(within(await askWindow()).getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(openViewer).not.toHaveBeenCalled();
    expect(screen.queryByText(/Введите пароль/)).not.toBeInTheDocument();
  });
});
