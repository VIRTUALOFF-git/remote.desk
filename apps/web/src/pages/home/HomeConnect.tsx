import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { parseConnectTarget } from "../../domain/connect";
import { deviceAction, filterDevices, type Device } from "../../domain/devices";
import { Button } from "../../ui/Button";
import { CONNECT_HINT, openInNewTab, useIdConnect, type OpenViewer } from "../ConnectCard";
import { NEEDS_SERVICE, sessionPath } from "../common";

type Mode = "pc" | "id" | "code";

const MODES: readonly { readonly id: Mode; readonly label: string; readonly placeholder: string }[] = [
  { id: "pc", label: "ПК из списка", placeholder: "Имя ПК, клиент или ID из списка" },
  { id: "id", label: "По ID и паролю", placeholder: "ID с экрана клиента — 9 цифр" },
  { id: "code", label: "Код для клиента", placeholder: "Номер заявки (можно пусто)" },
];

const FIELD = "h-10 min-w-0 rounded-xl border border-line bg-white px-3 text-sm placeholder:text-gray-400 focus:border-brand/60 focus:outline-none focus:ring-2 focus:ring-brand/20";
const MAX_MATCHES = 5;

const dotClass = (device: Device) => (!device.online ? "bg-gray-300" : device.busy ? "bg-amber-500" : "bg-emerald-500");

interface HomeConnectProps {
  readonly devices: readonly Device[];
  readonly recent: readonly Device[];
  readonly openViewer?: OpenViewer;
}

/** Карточка «Подключиться» на Главной: три способа, как в макете, и недавние компьютеры одной кнопкой. */
export function HomeConnect({ devices, recent, openViewer = openInNewTab }: HomeConnectProps) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("pc");
  const [value, setValue] = useState("");
  const id = useIdConnect(openViewer);
  const look = MODES.find((m) => m.id === mode) ?? MODES[0];
  const matches = mode === "pc" && value.trim() ? filterDevices(devices, { query: value }).slice(0, MAX_MATCHES) : [];
  const showPassword = mode === "id" || id.askPassword;

  const openDevice = (device: Device) => navigate(sessionPath(device.id));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === "code") {
      const ticket = value.replace(/\D/g, "");
      return navigate(ticket ? `/quick?ticket=${ticket}` : "/quick");
    }
    const target = parseConnectTarget(value);
    if (target.kind === "device") return id.connect(target.id, { requirePassword: mode === "id" });
    if (mode === "pc" && target.kind === "name") {
      const ready = matches.filter((device) => deviceAction(device) !== "wake");
      if (ready.length === 1) return openDevice(ready[0]);
      return id.setHint(matches.length === 0 ? "Такого компьютера нет в списке. Проверьте имя или введите ID с экрана клиента." : "Подходит несколько компьютеров — выберите нужный ниже.");
    }
    id.setHint(CONNECT_HINT[target.kind]);
  };

  return (
    <section className="col-span-full flex flex-col gap-3 rounded-card border border-line bg-white p-4 shadow-card">
      <div className="flex flex-wrap items-center gap-2.5">
        <label htmlFor="connect-id" className="text-sm font-semibold">
          Подключиться
        </label>
        <div role="group" aria-label="Способ подключения" className="inline-flex rounded-[10px] border border-line bg-page p-0.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => {
                setMode(m.id);
                id.reset();
                id.clearPassword();
              }}
              className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium ${mode === m.id ? "bg-white text-brand-darker shadow-sm" : "text-ink-muted hover:text-ink"}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={submit}>
        <input
          id="connect-id"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            id.reset();
          }}
          autoComplete="off"
          aria-describedby={id.hint ? "connect-hint" : undefined}
          placeholder={look.placeholder}
          className={`${FIELD} flex-[1_1_320px]`}
        />
        {showPassword && (
          <input
            id="connect-password"
            type="password"
            aria-label="Пароль"
            value={id.password}
            onChange={(event) => id.setPassword(event.target.value)}
            maxLength={6}
            autoComplete="off"
            aria-describedby={id.hint ? "connect-hint" : undefined}
            placeholder="Пароль с экрана клиента"
            className={`${FIELD} flex-[0_1_220px] tracking-wider placeholder:tracking-normal`}
          />
        )}
        <Button type="submit" variant="primary" className="min-h-10 px-[18px]" disabled={id.busy}>
          {mode === "code" ? "Перейти к коду" : id.busy ? "Подключаемся…" : "Подключиться"}
        </Button>
      </form>
      {id.hint && (
        <p id="connect-hint" role="status" className="text-[13px] leading-snug text-ink-muted">
          {id.hint}
        </p>
      )}
      {id.ticketModal}
      {matches.length > 0 && (
        <ul aria-label="Подходящие компьютеры" className="flex flex-col divide-y divide-line-soft rounded-xl border border-line">
          {matches.map((device) => {
            const offline = deviceAction(device) === "wake";
            return (
              <li key={device.id}>
                <button
                  type="button"
                  disabled={offline}
                  title={offline ? NEEDS_SERVICE : undefined}
                  onClick={() => openDevice(device)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-page disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className={`h-2 w-2 flex-none rounded-full ${dotClass(device)}`} aria-hidden="true" />
                  <b className="font-semibold">{device.name}</b>
                  <span className="truncate text-xs text-ink-muted">
                    {device.org} · {device.user} · ID {device.id}
                  </span>
                  {offline && <span className="ml-auto flex-none text-xs text-ink-muted">не в сети</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {mode === "code" ? (
        <div className="flex flex-wrap gap-2 text-[12.5px] text-ink-muted">
          Код из 6 цифр живёт 15 минут и подходит один раз.
          <button type="button" className="font-semibold text-brand-dark hover:text-brand-darker" onClick={() => navigate("/quick?method=view-only")}>
            Только показ экрана
          </button>
        </div>
      ) : (
        recent.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] text-ink-muted">Недавние:</span>
            {recent.map((device) => (
              <button
                key={device.id}
                type="button"
                onClick={() => openDevice(device)}
                disabled={deviceAction(device) === "wake"}
                title={deviceAction(device) === "wake" ? NEEDS_SERVICE : `Подключиться к ${device.name}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12.5px] font-medium hover:border-brand/40 hover:bg-brand-soft/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className={`h-[7px] w-[7px] rounded-full ${dotClass(device)}`} aria-hidden="true" />
                {device.name} · {device.org}
              </button>
            ))}
          </div>
        )
      )}
    </section>
  );
}
