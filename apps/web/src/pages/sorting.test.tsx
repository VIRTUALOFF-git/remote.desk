import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FIXED_NOW, renderWithApi } from "../test/render";
import { DevicesPage } from "./DevicesPage";

const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

function deviceNames(): string[] {
  const table = screen.getByRole("table");
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0].querySelector("b")?.textContent ?? "");
}

describe("sorting by column", () => {
  it("sorts devices by name on a header click and reverses on the next one", async () => {
    const user = userEvent.setup();
    renderWithApi(<DevicesPage now={FIXED_NOW} />);
    await screen.findByText("KASSA-02");
    const header = screen.getByRole("columnheader", { name: /Компьютер/ });
    expect(header).toHaveAttribute("aria-sort", "none");

    await user.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "ascending");
    const ascending = deviceNames();
    expect(ascending).toEqual([...ascending].sort(collator.compare));

    await user.click(within(header).getByRole("button"));
    expect(header).toHaveAttribute("aria-sort", "descending");
    expect(deviceNames()).toEqual([...ascending].reverse());
  });
});
