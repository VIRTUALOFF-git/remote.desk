import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { Modal } from "./Modal";
import { Select } from "./Select";
import { tabKeyHandler } from "./tabs";

const OPTIONS = [
  { value: "a", label: "Первый" },
  { value: "b", label: "Второй" },
  { value: "c", label: "Третий" },
];

function SelectDemo({ onChange = () => undefined }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState("a");
  return (
    <Select
      label="Выбор"
      value={value}
      options={OPTIONS}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

describe("Select", () => {
  it("is driven by the keyboard and tells screen readers the active option", async () => {
    const user = userEvent.setup();
    render(<SelectDemo />);
    const button = screen.getByRole("button", { name: "Выбор: Первый" });
    button.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{End}");
    expect(button.getAttribute("aria-activedescendant")).toBe(screen.getByRole("option", { name: "Третий" }).id);
    await user.keyboard("{Home}{ArrowDown}{Enter}");
    expect(screen.getByRole("button", { name: "Выбор: Второй" })).toBeInTheDocument();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes on Escape and when focus leaves", async () => {
    const user = userEvent.setup();
    render(
      <>
        <SelectDemo />
        <button type="button">Дальше</button>
      </>,
    );
    await user.click(screen.getByRole("button", { name: /Выбор/ }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Выбор/ }));
    await user.tab();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("Modal", () => {
  it("keeps focus inside and closes on Escape, but not on Escape from a dropdown", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <>
        <button type="button">За окном</button>
        <Modal title="Окно" onClose={onClose} footer={<button type="button">Готово</button>}>
          <SelectDemo />
        </Modal>
      </>,
    );
    expect(screen.getByRole("button", { name: /Выбор/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Готово" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: /Выбор/ })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Готово" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: /Выбор/ }));
    await user.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function TabsDemo() {
  const ids = ["one", "two", "three"] as const;
  const [tab, setTab] = useState<(typeof ids)[number]>("one");
  return (
    <div role="tablist" onKeyDown={tabKeyHandler(ids, tab, setTab)}>
      {ids.map((id) => (
        <button key={id} type="button" role="tab" aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}>
          {id}
        </button>
      ))}
    </div>
  );
}

describe("tabs keyboard", () => {
  it("moves with arrows, wraps around and supports Home/End", async () => {
    const user = userEvent.setup();
    render(<TabsDemo />);
    screen.getByRole("tab", { name: "one" }).focus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "three" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "three" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "one" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "three" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}a");
    expect(screen.getByRole("tab", { name: "one" })).toHaveAttribute("aria-selected", "true");
  });
});
