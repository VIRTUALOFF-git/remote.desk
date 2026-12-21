import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../api/http";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";
import { BindTicketModal } from "./BindTicketModal";

function setup() {
  const api = createMockApi(() => FIXED_NOW);
  const bind = vi.spyOn(api, "bindSessionTicket").mockResolvedValue(undefined);
  const onDone = vi.fn();
  const onLater = vi.fn();
  renderWithApi(<BindTicketModal sessionId="s-77" device="БУХ-03" onDone={onDone} onLater={onLater} />, { api });
  return { bind, onDone, onLater, user: userEvent.setup() };
}

describe("окно «Привязать к заявке»", () => {
  it("номер заявки — привязка и закрытие", async () => {
    const { bind, onDone, user } = setup();
    expect(screen.getByRole("dialog", { name: "Привязать к заявке" })).toHaveTextContent("БУХ-03");
    await user.type(screen.getByLabelText("Номер заявки"), "№1024");
    await user.click(screen.getByRole("button", { name: "Привязать" }));
    expect(bind).toHaveBeenCalledWith("s-77", { ticket: 1024 });
    expect(onDone).toHaveBeenCalledWith({ ticket: 1024 });
  });

  it("не номер — подсказка, запроса нет", async () => {
    const { bind, user } = setup();
    await user.type(screen.getByLabelText("Номер заявки"), "SD-7");
    await user.click(screen.getByRole("button", { name: "Привязать" }));
    expect(screen.getByRole("alert")).toHaveTextContent("только цифры");
    expect(bind).not.toHaveBeenCalled();
  });

  it("«Создать заявку» — в деске появится новая заявка", async () => {
    const { bind, onDone, user } = setup();
    await user.click(screen.getByRole("button", { name: "Создать заявку" }));
    expect(bind).toHaveBeenCalledWith("s-77", { create: true });
    expect(onDone).toHaveBeenCalledWith({ create: true });
  });

  it("отказ сервиса показывается, окно остаётся", async () => {
    const { bind, onDone, user } = setup();
    bind.mockRejectedValue(new ApiError(409, "Учётка инженера не из Service Desk — время в заявку не списать"));
    await user.click(screen.getByRole("button", { name: "Создать заявку" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("не из Service Desk");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("«Позже» — без запроса", async () => {
    const { bind, onLater, user } = setup();
    await user.click(screen.getByRole("button", { name: "Позже" }));
    expect(onLater).toHaveBeenCalled();
    expect(bind).not.toHaveBeenCalled();
  });
});
