import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { QuickPanel } from "./QuickPanel";

function Demo({ onClose = () => undefined }: { onClose?: () => void }) {
  const [tab, setTab] = useState<"details" | "history">("details");
  return (
    <QuickPanel
      label="Карточка"
      code="ID 730 118 442"
      title="SRV-1C"
      subtitle="ООО «Пример» · сервер"
      badges={<span>в сети</span>}
      onClose={onClose}
      tabs={{ items: [{ id: "details", label: "Детали" }, { id: "history", label: "Сеансы (3)" }], value: tab, onChange: setTab, idPrefix: "demo" }}
      stats={[
        { value: "3", label: "сеанса" },
        { value: "45", label: "минут" },
        { value: "1", label: "заявка" },
      ]}
      footer={<button type="button">Подключиться</button>}
    >
      {tab === "details" ? <p>Подробности</p> : <p>История</p>}
    </QuickPanel>
  );
}

describe("QuickPanel", () => {
  it("shows the head, three numbers and the pinned footer like the desk card", () => {
    render(<Demo />);
    const card = screen.getByRole("complementary", { name: "Карточка" });
    expect(card).toHaveTextContent("ID 730 118 442");
    expect(screen.getByRole("heading", { name: "SRV-1C" })).toBeInTheDocument();
    expect(card).toHaveTextContent("ООО «Пример» · сервер");
    expect(within(card).getByText("45").previousElementSibling).toHaveTextContent("минут");
    expect(screen.getByRole("button", { name: "Подключиться" })).toBeInTheDocument();
  });

  it("switches tabs and closes", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Demo onClose={onClose} />);
    expect(screen.getByRole("tab", { name: "Детали" })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: "Сеансы (3)" }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("История");
    await user.click(screen.getByRole("button", { name: "Закрыть карточку" }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("works without tabs, numbers and close button", () => {
    render(
      <QuickPanel label="Простая" title="Без лишнего">
        <p>Текст</p>
      </QuickPanel>,
    );
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Закрыть карточку" })).not.toBeInTheDocument();
    expect(screen.getByText("Текст")).toBeInTheDocument();
  });
});
