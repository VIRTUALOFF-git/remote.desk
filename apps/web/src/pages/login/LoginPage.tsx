import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { AuthPending, AuthScreen } from "../../auth/RequireAuth";
import { loginErrorText, returnPath } from "../../domain/auth";
import { Button, buttonClass } from "../../ui/Button";
import { ErrorText, TextField } from "../../ui/Field";
import { LOGIN_CARD, LoginBrand, useDeskLoginUrl } from "./loginParts";

/** Экран входа: через Service Desk (если связка настроена) или по логину и паролю инженера. */
export function LoginPage() {
  const { state, login } = useAuth();
  const location = useLocation();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const deskLoginUrl = useDeskLoginUrl();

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
      <form onSubmit={submit} noValidate aria-labelledby="login-title" className={LOGIN_CARD}>
        <LoginBrand />
        <h1 id="login-title" className="text-xl font-bold">
          Вход в консоль
        </h1>
        {deskLoginUrl && (
          <>
            <a href={deskLoginUrl} className={buttonClass("primary", "w-full min-h-10")}>
              Войти через Service Desk
            </a>
            <div className="flex items-center gap-3 text-xs text-ink-muted" role="separator" aria-label="или">
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
              <span aria-hidden="true">или</span>
              <span className="h-px flex-1 bg-line" aria-hidden="true" />
            </div>
          </>
        )}
        <TextField label="Логин" value={name} onChange={(event) => setName(event.target.value)} autoComplete="username" autoFocus />
        <TextField label="Пароль" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
        <ErrorText>{error}</ErrorText>
        <Button type="submit" variant={deskLoginUrl ? "secondary" : "primary"} disabled={busy}>
          {busy ? "Входим…" : "Войти"}
        </Button>
      </form>
    </AuthScreen>
  );
}
