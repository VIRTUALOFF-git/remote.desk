import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { RemoteApi } from "./types";

const ApiContext = createContext<RemoteApi | null>(null);

export function ApiProvider({ api, children }: { api: RemoteApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useApi(): RemoteApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("useApi: нет ApiProvider выше по дереву");
  return api;
}

export type Loadable<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; message: string };

/**
 * Загружает данные и перезагружает их, когда меняются deps (например, выбранный компьютер).
 * Ошибка не глотается, а показывается на экране.
 */
export function useLoad<T>(load: (api: RemoteApi) => Promise<T>, deps: readonly unknown[] = []): Loadable<T> {
  const api = useApi();
  const [state, setState] = useState<Loadable<T>>({ status: "loading" });
  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    load(api).then(
      (data) => active && setState({ status: "ready", data }),
      (error: unknown) => active && setState({ status: "error", message: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      active = false;
    };
    // load — функция экрана; данные перезагружаются при смене api или deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, ...deps]);
  return state;
}
