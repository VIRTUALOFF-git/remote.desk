import { useEffect, useState } from "react";
import { useApi } from "../../api/ApiContext";

/** Знак и название сервиса над формами входа. */
export function LoginBrand() {
  return (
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
  );
}

export const LOGIN_CARD = "flex w-full max-w-[380px] flex-col gap-4 rounded-card border border-line bg-white p-7 shadow-sm";

/**
 * Адрес входа через Service Desk или null — пока не загрузилось, связка не настроена
 * или сервис не ответил: тогда кнопки просто нет, вход по паролю работает как раньше.
 */
export function useDeskLoginUrl(): string | null {
  const api = useApi();
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api.getAuthOptions().then(
      (options) => active && setUrl(options.deskLoginUrl),
      () => active && setUrl(null),
    );
    return () => {
      active = false;
    };
  }, [api]);
  return url;
}
