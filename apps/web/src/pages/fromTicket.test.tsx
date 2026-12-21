import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { App } from "../App";
import { MOCK_DESK_COMPANY } from "../api/mockApi";
import { renderWithApi } from "../test/render";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

const open = (search: string) =>
  renderWithApi(
    <>
      <App />
      <LocationProbe />
    </>,
    { route: `/from-ticket?${search}` },
  );

describe("страница «Подключение по заявке»", () => {
  it("показывает заявку, клиента и его компьютеры; подключение несёт номер заявки", async () => {
    const user = userEvent.setup();
    open(`ticket=1024&company=${MOCK_DESK_COMPANY}`);
    const card = await screen.findByRole("region", { name: "Заявка №1024 · ООО «Пример»" });
    await user.click(within(card).getByRole("button", { name: "Подключиться: SRV-1C" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=1024");
  });

  it("клиента ещё нет в Remote — объяснение и все компьютеры по кнопке, номер заявки сохраняется", async () => {
    const user = userEvent.setup();
    open("ticket=2048&company=99999999-2222-4333-8444-555555555555");
    expect(await screen.findByText("Клиент заявки ещё не появился в Remote")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Показать все компьютеры" }));
    await user.click(await screen.findByRole("button", { name: "Подключиться: SRV-1C" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=2048");
  });

  it("заявка без клиента — номер заявки и сразу все компьютеры, подключение привязано к заявке", async () => {
    const user = userEvent.setup();
    open("ticket=77");
    expect(await screen.findByRole("region", { name: "Заявка №77" })).toHaveTextContent("У заявки нет клиента");
    expect(screen.queryByRole("button", { name: "Показать все компьютеры" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Подключиться: SRV-1C" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=77");
  });

  it("повреждённая ссылка — понятная ошибка", async () => {
    open("ticket=abc");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ссылка из заявки повреждена");
  });
});
