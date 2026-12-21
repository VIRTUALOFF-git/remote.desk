import { screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { App } from "../App";
import { MOCK_SERVICE_DEVICE } from "../api/mock/cmdb";
import { renderWithApi } from "../test/render";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

const open = (path: string) =>
  renderWithApi(
    <>
      <App />
      <LocationProbe />
    </>,
    { route: path },
  );

describe("«Подключиться» из Service Desk", () => {
  it("с номером заявки — сразу окно сеанса этого ПК, привязанное к заявке", async () => {
    open(`/connect/${MOCK_SERVICE_DEVICE}?ticket=1024`);
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=1024"));
  });

  it("без заявки — окно сеанса без номера", async () => {
    open(`/connect/${MOCK_SERVICE_DEVICE}`);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/session\/730%20118%20442$/);
  });

  it("ПК нет в Remote — понятный текст и ссылка на список", async () => {
    open("/connect/00000000-0000-4000-8000-000000000999?ticket=1024");
    expect(await screen.findByText("Компьютер не найден в Remote")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Все компьютеры" })).toHaveAttribute("href", "/devices");
  });

  it("в адресе не uuid — тот же текст, сервис не спрашиваем", async () => {
    open("/connect/184220517");
    expect(await screen.findByText("Компьютер не найден в Remote")).toBeInTheDocument();
  });
});
