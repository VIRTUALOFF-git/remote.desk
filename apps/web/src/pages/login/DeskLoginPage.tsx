import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { AuthScreen } from "../../auth/RequireAuth";
import { BAD_DESK_TICKET_TEXT, deskLoginErrorText, readDeskTicket } from "../../domain/auth";
import { buttonClass } from "../../ui/Button";
import { LOGIN_CARD, LoginBrand, useDeskLoginUrl } from "./loginParts";

/**
 * Вход по ссылке из Service Desk: /login/desk#ticket=…
 * Пропуск одноразовый: стираем его из адреса сразу и отправляем ровно один раз
 * (в StrictMode эффект запускается дважды — защищает флаг в ref).
 */
export function DeskLoginPage() {
  const { state, loginWithDesk } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [ticket] = useState(() => readDeskTicket(location.hash));
  const [error, setError] = useState(ticket ? "" : BAD_DESK_TICKET_TEXT);
  const stripped = useRef(false);
  const sent = useRef(false);
  const deskLoginUrl = useDeskLoginUrl();

  // Стираем пропуск из адреса и истории браузера, не дожидаясь ответа.
  useEffect(() => {
    if (stripped.current || !location.hash) return;
    stripped.current = true;
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);

  // Отправляем, когда проверка прежней сессии закончилась: иначе её ответ «не вошёл» перекрыл бы вход.
  const checking = state.status === "checking";
  useEffect(() => {
    if (checking || !ticket || sent.current) return;
    sent.current = true;
    loginWithDesk(ticket).then(
      (next) => navigate(next, { replace: true }),
      (failure: unknown) => setError(deskLoginErrorText(failure)),
    );
  }, [checking, ticket, loginWithDesk, navigate]);

  return (
    <AuthScreen>
      <div className={LOGIN_CARD}>
        <LoginBrand />
        <h1 className="text-xl font-bold">Вход через Service Desk</h1>
        {error ? (
          <>
            <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
              {error}
            </p>
            {deskLoginUrl && (
              <a href={deskLoginUrl} className={buttonClass("primary", "w-full min-h-10")}>
                Войти через Service Desk ещё раз
              </a>
            )}
            <Link to="/login" className="text-center text-sm font-medium text-brand-darker hover:underline">
              Войти по логину и паролю
            </Link>
          </>
        ) : (
          <p role="status" className="text-sm text-ink-muted">
            Входим…
          </p>
        )}
      </div>
    </AuthScreen>
  );
}
