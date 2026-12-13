import type { ReactNode } from "react";
import type { Loadable } from "../api/ApiContext";

/** Единый вид «загрузка / ошибка» для всех экранов. */
export function StateView<T>({ state, children }: { state: Loadable<T>; children: (data: T) => ReactNode }) {
  if (state.status === "loading") return <p className="text-sm text-ink-muted">Загрузка…</p>;
  if (state.status === "error")
    return (
      <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
        Не удалось загрузить данные: {state.message}
      </p>
    );
  return <>{children(state.data)}</>;
}
