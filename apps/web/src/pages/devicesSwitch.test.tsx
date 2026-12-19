import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createHttpApi } from "../api/httpApi";
import { NOW, ORG, PC, SERVER } from "../test/serverFixtures";
import { renderWithApi } from "../test/render";
import { DevicesPage } from "./DevicesPage";

function serverApi() {
  const routes: Record<string, unknown> = {
    "GET /devices": [PC, SERVER],
    "GET /organizations": [ORG],
    "GET /sessions": [],
    "GET /quick-codes/active": [],
    "GET /auth/me": { id: "e1", login: "ivan", name: "Иван", role: "admin" },
  };
  const fetchMock = async (url: string, init: RequestInit) => {
    const key = `${init.method ?? "GET"} ${url.split("?")[0].replace(/^\/api/, "")}`;
    return new Response(JSON.stringify({ success: true, data: routes[key] ?? null, error: null }), { status: 200 });
  };
  return createHttpApi({ fetch: fetchMock as unknown as typeof fetch, clock: () => NOW });
}

it("переключает карточку по щелчку на строку (данные как у сервиса)", async () => {
  const user = userEvent.setup();
  renderWithApi(<DevicesPage now={NOW} />, { api: serverApi() });
  const list = await screen.findByRole("region", { name: "Список устройств" });
  const card = () => screen.getByRole("complementary", { name: "Карточка устройства" });
  await user.click(within(list).getByRole("button", { name: /^ACC-PC01 ID/ }));
  await within(card()).findByRole("heading", { name: "ACC-PC01" });
  await user.click(within(list).getByRole("button", { name: /^SRV-1C ID/ }));
  expect(await within(card()).findByRole("heading", { name: "SRV-1C" })).toBeInTheDocument();
});

it("выбирает ПК щелчком по любой ячейке строки, а не только по имени", async () => {
  const user = userEvent.setup();
  renderWithApi(<DevicesPage now={NOW} />, { api: serverApi() });
  const list = await screen.findByRole("region", { name: "Список устройств" });
  const card = () => screen.getByRole("complementary", { name: "Карточка устройства" });
  await user.click(within(list).getByRole("button", { name: /^ACC-PC01 ID/ }));
  await within(card()).findByRole("heading", { name: "ACC-PC01" });
  const row = within(list).getByRole("button", { name: /^SRV-1C ID/ }).closest("tr") as HTMLElement;
  await user.click(within(row).getAllByRole("cell")[2]);
  expect(await within(card()).findByRole("heading", { name: "SRV-1C" })).toBeInTheDocument();
});

it("не открывает карточку сама: только по щелчку, и закрывает её крестиком", async () => {
  const user = userEvent.setup();
  renderWithApi(<DevicesPage now={NOW} />, { api: serverApi() });
  const list = await screen.findByRole("region", { name: "Список устройств" });
  await within(list).findByRole("button", { name: /^SRV-1C ID/ });
  expect(screen.queryByRole("complementary", { name: "Карточка устройства" })).not.toBeInTheDocument();
  await user.click(within(list).getByRole("button", { name: /^SRV-1C ID/ }));
  const card = await screen.findByRole("complementary", { name: "Карточка устройства" });
  await within(card).findByRole("heading", { name: "SRV-1C" });
  await user.click(within(card).getByRole("button", { name: "Закрыть карточку" }));
  expect(screen.queryByRole("complementary", { name: "Карточка устройства" })).not.toBeInTheDocument();
  expect(within(list).getByRole("button", { name: /^SRV-1C ID/ })).toHaveAttribute("aria-pressed", "false");
});
