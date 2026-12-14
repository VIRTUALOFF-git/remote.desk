import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Button } from "../ui/Button";
import { useAuth } from "./AuthContext";

/** Экран на всю страницу для «проверяем вход» и «сервис недоступен». */
export function AuthScreen({ children }: { children: ReactNode }) {
  return <div className="grid min-h-screen place-items-center bg-page p-4 text-ink">{children}</div>;
}

export function AuthPending() {
  const { state, retry } = useAuth();
  if (state.status === "unavailable")
    return (
      <AuthScreen>
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
            {state.message}
          </p>
          <Button variant="primary" onClick={retry}>
            Повторить
          </Button>
        </div>
      </AuthScreen>
    );
  return (
    <AuthScreen>
      <p className="text-sm text-ink-muted">Проверяем вход…</p>
    </AuthScreen>
  );
}

/** Без входа любой экран ведёт на /login, а после входа — обратно. */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === "anonymous") return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  if (state.status !== "signed-in") return <AuthPending />;
  return <Outlet />;
}
