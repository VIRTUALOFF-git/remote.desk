import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { UNAUTHORIZED_EVENT, useApi } from "../api/ApiContext";
import { ApiError } from "../api/http";
import type { Profile } from "../api/types";
import { deskNextPath } from "../domain/auth";

export type AuthState =
  | { readonly status: "checking" }
  | { readonly status: "anonymous" }
  | { readonly status: "signed-in"; readonly profile: Profile }
  | { readonly status: "unavailable"; readonly message: string };

interface Auth {
  readonly state: AuthState;
  readonly profile?: Profile;
  readonly login: (login: string, password: string) => Promise<void>;
  /** Вход по одноразовому пропуску из Service Desk. */
  /** Вход по одноразовому пропуску из Service Desk. Возвращает, куда перейти (страница заявки или «/»). */
  readonly loginWithDesk: (ticket: string) => Promise<string>;
  readonly logout: () => Promise<void>;
  readonly retry: () => void;
}

const AuthContext = createContext<Auth | null>(null);

/** Кто вошёл в консоль. 401 от сервиса на любом запросе — снова экран входа. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const [state, setState] = useState<AuthState>({ status: "checking" });

  const check = useCallback(() => {
    let active = true;
    setState({ status: "checking" });
    api.getProfile().then(
      (profile) => active && setState({ status: "signed-in", profile }),
      (error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) setState({ status: "anonymous" });
        else setState({ status: "unavailable", message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(check, [check]);

  useEffect(() => {
    const signOut = () => setState({ status: "anonymous" });
    window.addEventListener(UNAUTHORIZED_EVENT, signOut);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, signOut);
  }, []);

  const value = useMemo<Auth>(
    () => ({
      state,
      profile: state.status === "signed-in" ? state.profile : undefined,
      login: async (login, password) => setState({ status: "signed-in", profile: await api.login(login, password) }),
      loginWithDesk: async (ticket) => {
        const { next, ...profile } = await api.loginWithDesk(ticket);
        setState({ status: "signed-in", profile });
        return deskNextPath(next);
      },
      logout: async () => {
        try {
          await api.logout();
        } finally {
          setState({ status: "anonymous" });
        }
      },
      retry: () => {
        check();
      },
    }),
    [api, check, state],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/** То же, но без исключения вне AuthProvider (экран, показанный отдельно, — как без входа). */
export function useOptionalAuth(): Auth | null {
  return useContext(AuthContext);
}

export function useAuth(): Auth {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("useAuth: нет AuthProvider выше по дереву");
  return auth;
}
