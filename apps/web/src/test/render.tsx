import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { ApiProvider } from "../api/ApiContext";
import { createMockApi } from "../api/mockApi";
import type { RemoteApi } from "../api/types";
import { OrgProvider } from "../layout/OrgContext";

export const FIXED_NOW = new Date(2026, 11, 14, 12, 0).getTime();

export function renderWithApi(ui: ReactElement, { api = createMockApi(() => FIXED_NOW), route = "/" }: { api?: RemoteApi; route?: string } = {}) {
  return render(
    <ApiProvider api={api}>
      <OrgProvider>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </OrgProvider>
    </ApiProvider>,
  );
}

/** Mock-API, у которого один метод падает с ошибкой. */
export function failingApi<K extends keyof RemoteApi>(method: K, message = "сервис недоступен"): RemoteApi {
  const api = createMockApi(() => FIXED_NOW);
  return { ...api, [method]: () => Promise.reject(new Error(message)) };
}
