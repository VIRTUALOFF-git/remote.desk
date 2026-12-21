import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";

const row = (device: RegExp) => screen.getAllByRole("row").find((r) => device.test(r.textContent ?? "")) as HTMLElement;

describe("журнал сеансов: заявка и итог для Service Desk", () => {
  it("колонка заявки показывает, что с итогом", async () => {
    renderWithApi(<App />, { route: "/sessions" });
    await screen.findByRole("region", { name: "Сеансы" });
    expect(row(/10:28.*ACC-PC01/)).toHaveTextContent("№10482 · 15 мин");
    expect(row(/REG-01/)).toHaveTextContent("№10490 · ждёт отправки");
    expect(row(/NAS-01/)).toHaveTextContent("не удалось: Заявка №10466 уже закрыта");
    expect(row(/SRV-LAB/)).toHaveTextContent("время не списано: учётка не из Service Desk");
  });

  it("урезанный до 240 минут сеанс помечен «проверьте время»", async () => {
    renderWithApi(<App />, { route: "/sessions" });
    await screen.findByRole("region", { name: "Сеансы" });
    expect(screen.getByText(/проверьте время/)).toBeInTheDocument();
  });

  it("красный сеанс привязывается к заявке из журнала", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const bind = vi.spyOn(api, "bindSessionTicket");
    renderWithApi(<App />, { route: "/sessions", api });
    await screen.findByRole("region", { name: "Сеансы" });
    await user.click(within(row(/SRV-1C/)).getByRole("button", { name: /Привязать к заявке/ }));
    const dialog = screen.getByRole("dialog", { name: "Привязать к заявке" });
    await user.type(within(dialog).getByLabelText("Номер заявки"), "1024");
    await user.click(within(dialog).getByRole("button", { name: "Привязать" }));
    expect(bind).toHaveBeenCalledWith("s-103", { ticket: 1024 });
    expect(await within(row(/SRV-1C/)).findByText("№1024 · ждёт отправки")).toBeInTheDocument();
    expect(within(row(/SRV-1C/)).queryByRole("button", { name: /Привязать к заявке/ })).not.toBeInTheDocument();
  });

  it("у сеанса с отказом деска тоже есть кнопка «Привязать к заявке»", async () => {
    renderWithApi(<App />, { route: "/sessions" });
    await screen.findByRole("region", { name: "Сеансы" });
    expect(within(row(/NAS-01/)).getByRole("button", { name: /Привязать к заявке/ })).toBeInTheDocument();
    expect(within(row(/REG-01/)).queryByRole("button", { name: /Привязать к заявке/ })).not.toBeInTheDocument();
  });
});
