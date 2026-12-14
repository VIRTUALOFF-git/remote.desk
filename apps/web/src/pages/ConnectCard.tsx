import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { isDevicePassword, launchViewer, parseConnectTarget, type ConnectTarget } from "../domain/connect";
import { Button } from "../ui/Button";
import { NEEDS_SERVICE } from "./common";

/** Открывает удалённый рабочий стол в новой вкладке, чтобы консоль оставалась под рукой. */
export type OpenViewer = (target: { id: string; password: string }) => void;

const openInNewTab: OpenViewer = (target) => {
  launchViewer(target, {
    storage: window.sessionStorage,
    open: (url) => window.open(url, "_blank"),
    assign: (url) => window.location.assign(url),
    now: Date.now(),
  });
};

const PASSWORD_HINT = {
  missing: "Введите пароль — он показан в программе на компьютере клиента.",
  invalid: "Пароль — 6 символов без пробелов, как в программе у клиента.",
};

const CONNECT_HINT: Record<Exclude<ConnectTarget["kind"], "device">, string> = {
  empty: "Введите ID устройства — он показан в программе на компьютере клиента.",
  code: "Это код клиента. Подключение по коду заработает вместе с сервером пропусков — пока введите ID устройства.",
  name: "Поиск по имени ПК появится вместе с сервисом. Пока введите ID устройства — он показан в программе у клиента.",
};

const FIELD =
  "h-[46px] rounded-control border border-gray-700 bg-gray-800 px-3 text-[15px] text-white placeholder:text-gray-400";

/**
 * Тёмная карточка «Подключиться»: по ID устройства и паролю открывает удалённый рабочий стол.
 * compact — вариант для экрана «Устройства» (ссылки вместо кнопок).
 */
export function ConnectCard({ compact = false, openViewer = openInNewTab }: { compact?: boolean; openViewer?: OpenViewer }) {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const [hint, setHint] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const target = parseConnectTarget(value);
    if (target.kind !== "device") return setHint(CONNECT_HINT[target.kind]);
    if (!isDevicePassword(password)) return setHint(password.trim() ? PASSWORD_HINT.invalid : PASSWORD_HINT.missing);
    setHint(null);
    openViewer({ id: target.id, password: password.trim() });
    setPassword("");
  };

  return (
    <section className="col-span-full flex flex-col gap-3 rounded-card border border-ink bg-ink p-[18px] text-white sm:col-span-2">
      <label htmlFor="connect-id" className="text-[13px] font-semibold text-gray-300">
        {compact ? "Быстрое подключение" : "Подключиться"}
      </label>
      <form className="flex flex-wrap gap-2" onSubmit={submit}>
        <input
          id="connect-id"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setHint(null);
          }}
          autoComplete="off"
          aria-describedby={hint ? "connect-hint" : undefined}
          placeholder={compact ? "ID устройства" : "ID устройства, имя ПК или код клиента"}
          className={`${FIELD} min-w-[180px] flex-[2_1_200px]`}
        />
        <input
          id="connect-password"
          type="password"
          aria-label="Пароль"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setHint(null);
          }}
          maxLength={6}
          autoComplete="off"
          aria-describedby={hint ? "connect-hint" : undefined}
          placeholder="Пароль"
          className={`${FIELD} min-w-[110px] flex-[1_1_110px] tracking-wider placeholder:tracking-normal`}
        />
        <Button type="submit" variant="primary" className="min-h-[46px]">
          Подключиться
        </Button>
      </form>
      {hint && (
        <p id="connect-hint" role="status" className="text-[13px] leading-snug text-gray-300">
          {hint}
        </p>
      )}
      {compact ? (
        <div className="flex flex-wrap gap-4 text-[13px]">
          <button type="button" className="text-emerald-300 hover:text-emerald-200" onClick={() => navigate("/quick")}>
            Пригласить клиента по ссылке
          </button>
          <span className="text-gray-400" title={NEEDS_SERVICE}>
            Прямой IP — скоро
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          <Button variant="dark" onClick={() => navigate("/quick")}>Создать код для клиента</Button>
          <Button variant="dark" onClick={() => navigate("/quick?method=view-only")}>Только показ экрана</Button>
          <Button variant="dark" disabled title={NEEDS_SERVICE}>Прямой IP</Button>
        </div>
      )}
    </section>
  );
}
