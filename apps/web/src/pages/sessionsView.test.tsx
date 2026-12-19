import { screen } from "@testing-library/react";
import { App } from "../App";
import { renderWithApi } from "../test/render";

it("журнал открывается сразу на нужном отборе по ссылке с Главной", async () => {
  renderWithApi(<App />, { route: "/sessions?view=no-ticket" });
  expect(await screen.findByRole("button", { name: /^Без заявки/ })).toHaveAttribute("aria-pressed", "true");
});

it("неизвестный отбор в адресе — показываем все", async () => {
  renderWithApi(<App />, { route: "/sessions?view=xxx" });
  expect(await screen.findByRole("button", { name: /^Все/ })).toHaveAttribute("aria-pressed", "true");
});
