import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { AuthPending, AuthScreen } from "../auth/RequireAuth";
import { loginErrorText, returnPath } from "../domain/auth";
import { Button } from "../ui/Button";

const FIELD = "h-10 rounded-control border border-line px-3 text-sm text-ink focus:border-brand focus:outline-none";

/** Экран входа: логин и пароль инженера в сервисе. */
export function LoginPage() {
  const { state, login } = useAuth();
  const location = useLocation();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (state.status === "signed-in") return <Navigate to={returnPath((location.state as { from?: unknown } | null)?.from)} replace />;
  if (state.status !== "anonymous") return <AuthPending />;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !password) return setError("Введите логин и пароль");
    setBusy(true);
    setError("");
    try {
      await login(name.trim(), password);
    } catch (failure) {
      setError(loginErrorText(failure));
      setPassword("");
      setBusy(false);
    }
  };

  return (
    <AuthScreen>
      <form onSubmit={submit} noValidate className="flex w-full max-w-[380px] flex-col gap-4 rounded-card border border-line bg-white p-7 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="grid h-[34px] w-[34px] place-items-center rounded-control bg-brand" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2">
              <rect x="2" y="4" width="20" height="13" rx="2" />
              <path d="M8 21h8M12 17v4" />
            </svg>
          </div>
          <div>
            <div className="text-[15px] font-bold">VIRTUALOFF</div>
            <div className="text-xs text-ink-muted">Remote</div>
          </div>
        </div>
        <h1 className="text-xl font-bold">Вход в консоль</h1>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Логин
          <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="username" autoFocus className={FIELD} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Пароль
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className={FIELD} />
        </label>
        {error && (
          <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Входим…" : "Войти"}
        </Button>
      </form>
    </AuthScreen>
  );
}
