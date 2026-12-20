import { act, screen } from "@testing-library/react";
import { App } from "../App";
import { createMockApi } from "../api/mockApi";
import type { Integration } from "../api/types";
import { FIXED_NOW, renderWithApi } from "../test/render";
import { IntegrationStatus } from "./Sidebar";

const MIN = 60_000;

function open(state: Integration) {
  const api = createMockApi(() => FIXED_NOW);
  vi.spyOn(api, "getIntegration").mockResolvedValue(state);
  return renderWithApi(<App />, { api });
}

describe("строка связи с Service Desk в меню", () => {
  it("предупреждает, если связка включена, а обмена нет больше 15 минут", async () => {
    open({ connected: true, enabled: true, lastSyncAt: Date.now() - 20 * MIN, pendingOutbox: 0 });
    expect(await screen.findByText("Нет связи с Service Desk")).toBeInTheDocument();
    expect(screen.queryByText("Связан с Service Desk")).not.toBeInTheDocument();
  });

  it("предупреждает, если связка включена, а обмена ещё не было", async () => {
    open({ connected: false, enabled: true, pendingOutbox: 0 });
    expect(await screen.findByText("Нет связи с Service Desk")).toBeInTheDocument();
  });

  it("при свежем обмене показывает время синхронизации", async () => {
    open({ connected: true, enabled: true, lastSyncAt: Date.now() - 2 * MIN, pendingOutbox: 0 });
    expect(await screen.findByText("Связан с Service Desk")).toBeInTheDocument();
    expect(await screen.findByText("Синхронизация 2 мин назад")).toBeInTheDocument();
    expect(screen.queryByText("Нет связи с Service Desk")).not.toBeInTheDocument();
  });

  it("без связки говорит, что сервис работает сам по себе", async () => {
    open({ connected: true, enabled: false, lastSyncAt: Date.now() - 2 * MIN, pendingOutbox: 0 });
    expect(await screen.findByText("Service Desk не подключён")).toBeInTheDocument();
    expect(await screen.findByText("Сервис работает сам по себе")).toBeInTheDocument();
  });

  it("в свёрнутом меню состояние видно в подсказке", async () => {
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "getIntegration").mockResolvedValue({ connected: true, enabled: true, lastSyncAt: Date.now() - 20 * MIN, pendingOutbox: 0 });
    renderWithApi(<IntegrationStatus collapsed />, { api });
    expect(await screen.findByTitle("Нет связи с Service Desk")).toBeInTheDocument();
  });

  describe("меню открыто долго", () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => vi.useRealTimers());

    it("перечитывает состояние и не пугает ложным «Нет связи»", async () => {
      const api = createMockApi(() => FIXED_NOW);
      // Переходник обменивается каждую минуту: каждый ответ — со свежим временем.
      const load = vi.spyOn(api, "getIntegration").mockImplementation(async () => ({ connected: true, enabled: true, lastSyncAt: Date.now() - MIN, pendingOutbox: 0 }));
      renderWithApi(<IntegrationStatus collapsed={false} />, { api });
      expect(await screen.findByText("Связан с Service Desk")).toBeInTheDocument();
      for (let minute = 0; minute < 20; minute += 1) {
        await act(() => vi.advanceTimersByTimeAsync(MIN));
        // Пока идёт повторный запрос, прошлые данные остаются на экране.
        expect(screen.queryByText("Проверяем связь…")).not.toBeInTheDocument();
      }
      expect(load.mock.calls.length).toBeGreaterThanOrEqual(20);
      expect(screen.getByText("Связан с Service Desk")).toBeInTheDocument();
      expect(screen.queryByText("Нет связи с Service Desk")).not.toBeInTheDocument();
    });
  });
});
