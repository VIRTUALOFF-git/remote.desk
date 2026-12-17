import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppearanceCard } from "./AppearanceCard";

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-accent");
});

describe("AppearanceCard", () => {
  it("shows green as chosen by default", () => {
    render(<AppearanceCard />);
    expect(screen.getByRole("radio", { name: "Зелёный" })).toBeChecked();
    expect(screen.getAllByRole("radio")).toHaveLength(10);
  });

  it("repaints the console and remembers the choice", async () => {
    const user = userEvent.setup();
    render(<AppearanceCard />);
    await user.click(screen.getByRole("radio", { name: "Синий" }));
    expect(screen.getByRole("radio", { name: "Синий" })).toBeChecked();
    expect(document.documentElement.dataset.accent).toBe("blue");
    expect(localStorage.getItem("remote.accent")).toBe("blue");
  });
});
