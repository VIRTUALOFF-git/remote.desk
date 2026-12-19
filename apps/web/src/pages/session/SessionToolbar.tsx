import { PanelRightClose, PanelRightOpen } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { SessionWindow } from "../../api/types";
import { formatClock } from "../../domain/liveSession";
import { connectionQuality, type QualityTone } from "../../domain/quality";
import { NEEDS_CONNECTION, NEEDS_CONTROL, describeChannel, type SessionTools, type ViewerPage } from "../../domain/viewerBridge";
import { NEEDS_ENGINE } from "../common";
import type { Viewer } from "./RemoteScreen";
import { MenuItem, ToolMenu } from "./ToolMenu";

const ICONS: Record<string, ReactNode> = {
  control: <path d="M4 4l7 17 2.5-7.5L21 11z" />,
  clipboard: <path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 3h8v4H8z" />,
  files: <path d="M3 7h6l2 2h10v10H3z" />,
  keys: <path d="M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />,
  draw: <path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18z" />,
  view: <path d="M3 4h18v12H3zM8 20h8M12 16v4" />,
  more: <path d="M5 12h.01M12 12h.01M19 12h.01" />,
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z" />,
};

function Icon({ name }: { name: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

interface ToolButtonProps {
  readonly icon: string;
  readonly label: string;
  readonly pressed?: boolean;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly hint?: string;
  /** Оранжевый счётчик в углу кнопки (непрочитанные сообщения). */
  readonly badge?: number;
}

function ToolButton({ icon, label, pressed, onClick, disabled, hint = NEEDS_ENGINE, badge = 0 }: ToolButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={badge > 0 ? `${label}, непрочитанных: ${badge}` : undefined}
      disabled={disabled}
      title={disabled ? hint : undefined}
      onClick={onClick}
      className={`relative inline-flex min-h-12 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-xs font-medium ${
        pressed ? "bg-emerald-900 text-emerald-300" : "text-gray-300 hover:bg-gray-800 hover:text-white"
      } disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent`}
    >
      <Icon name={icon} />
      {label}
      {badge > 0 && (
        <span className="absolute right-1.5 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#FF6B35] px-1 text-[10px] font-semibold text-white" aria-hidden="true">
          {badge}
        </span>
      )}
    </button>
  );
}

function MonitorSwitch({ viewer }: { viewer: Viewer }) {
  const displays = viewer.state?.phase === "connected" ? viewer.state.displays : [];
  if (displays.length < 2) return null;
  return (
    <div role="group" aria-label="Мониторы" className="flex gap-0.5 rounded-lg bg-[#0B0F17] p-[3px]">
      {displays.map((index) => (
        <button
          key={index}
          type="button"
          aria-pressed={viewer.state?.display === index}
          onClick={() => viewer.send({ command: "display", value: index })}
          className={`rounded-md px-2.5 py-1.5 text-xs ${viewer.state?.display === index ? "bg-gray-700 text-white" : "text-gray-400 hover:text-white"}`}
        >
          Экран {index + 1}
        </button>
      ))}
    </div>
  );
}

const QUALITY_DOT: Record<QualityTone, string> = { good: "bg-emerald-400", fair: "bg-amber-400", bad: "bg-red-500", unknown: "bg-gray-500" };

/** «Отлично · 24 мс»: щелчок показывает маршрут, картинку и скорость. */
function QualityChip({ viewer }: { viewer: Viewer }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  const live = viewer.state?.phase === "connected" ? viewer.state : null;
  const channel = live?.channel ?? null;
  const quality = live ? connectionQuality(channel) : { label: "Подключаемся", tone: "unknown" as const };
  const line = channel ? describeChannel(channel) : null;

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? detailsId : undefined}
        aria-label={`Качество связи: ${quality.label}${line ? `, ${line.latency}` : ""}`}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-xs text-gray-200 hover:bg-gray-800"
      >
        <span className={`h-2 w-2 rounded-full ${QUALITY_DOT[quality.tone]}`} aria-hidden="true" />
        {quality.label}
        {line && <span className="text-gray-400">· {line.latency}</span>}
      </button>
      {open && (
        <dl id={detailsId} className="absolute right-0 top-full z-30 mt-1 grid w-[260px] grid-cols-[100px_1fr] gap-x-3 gap-y-1.5 rounded-control border border-gray-700 bg-gray-900 p-3 text-xs text-gray-200 shadow-2xl">
          {line ? (
            <>
              <dt className="text-gray-400">Маршрут</dt>
              <dd>{line.route}</dd>
              <dt className="text-gray-400">Задержка</dt>
              <dd>{line.latency}</dd>
              <dt className="text-gray-400">Картинка</dt>
              <dd>{line.video}</dd>
              <dt className="text-gray-400">Скорость</dt>
              <dd>{line.speed}</dd>
            </>
          ) : (
            <dd className="col-span-2 text-gray-400">Цифры появятся, когда компьютер подключится.</dd>
          )}
        </dl>
      )}
    </div>
  );
}

/** Во весь экран — средствами браузера (как F11, но только для окна сеанса). */
function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen?.();
  else void document.documentElement.requestFullscreen?.();
}

export interface SessionToolbarProps {
  readonly data: SessionWindow;
  readonly viewer: Viewer;
  readonly adHoc: boolean;
  readonly control: boolean;
  readonly onControl: () => void;
  readonly canControl: boolean;
  readonly tools: SessionTools;
  readonly elapsedMs: number;
  readonly chat: { readonly unread: number; readonly visible: boolean; readonly onToggle: () => void };
  readonly onScripts: () => void;
  readonly panelOpen: boolean;
  readonly onPanel: () => void;
  readonly onEnd: () => void;
}

/** Верхняя панель окна сеанса, как в макете: главное — кнопками, остальное — в меню «Вид», «Клавиши», «Ещё». */
export function SessionToolbar({ data, viewer, adHoc, control, onControl, canControl, tools, elapsedMs, chat, onScripts, panelOpen, onPanel, onEnd }: SessionToolbarProps) {
  const { send } = viewer;
  const connected = viewer.state?.phase === "connected";
  const openPage = (page: ViewerPage) => send({ command: "page", value: page });
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-gray-800 bg-gray-900 px-3 py-1.5">
      <div className="flex min-w-[200px] items-center gap-2.5 pr-3">
        <Link to={adHoc ? "/" : "/devices"} className="grid h-9 w-9 place-items-center rounded-lg text-gray-400 hover:bg-gray-800 hover:text-white" aria-label={adHoc ? "Назад на главную" : "Назад к устройствам"}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <span className={`h-2.5 w-2.5 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-400"}`} aria-hidden="true" />
        <div>
          <h1 className="text-sm font-semibold text-white">
            {data.name} · {data.user}
          </h1>
          <div className="text-xs text-gray-400">
            {data.org} · ID {data.deviceId}
          </div>
        </div>
      </div>
      <ToolButton icon="control" label={control ? "Управление" : "Просмотр"} pressed={control} onClick={onControl} />
      <MonitorSwitch viewer={viewer} />
      <ToolMenu label="Вид" icon={<Icon name="view" />}>
        {(close) => (
          <>
            <MenuItem label="Во весь экран" onClick={() => { toggleFullscreen(); close(); }} />
            <MenuItem label="Масштаб и экран" note="Подогнать под окно, оригинальный размер" disabled={!connected} hint={NEEDS_CONNECTION} onClick={() => { openPage("display"); close(); }} />
            <MenuItem label="Качество картинки" note="Чётче или быстрее" disabled={!connected} hint={NEEDS_CONNECTION} onClick={() => { openPage("video"); close(); }} />
            <MenuItem label="Сеть" note="Маршрут и скорость" disabled={!connected} hint={NEEDS_CONNECTION} onClick={() => { openPage("network"); close(); }} />
          </>
        )}
      </ToolMenu>
      <ToolMenu label="Клавиши" icon={<Icon name="keys" />}>
        {(close) => (
          <>
            <MenuItem label="Ctrl+Alt+Del" note="Экран входа и блокировки" disabled={tools.sas.disabled} hint={tools.sas.hint} onClick={() => { send({ command: "ctrlAltDel" }); close(); }} />
            <MenuItem label="Win, Alt+Tab, PrintScreen" disabled hint={NEEDS_ENGINE} />
          </>
        )}
      </ToolMenu>
      <span className="mx-1 h-8 w-px bg-gray-700" aria-hidden="true" />
      {!adHoc && <ToolButton icon="chat" label="Чат" pressed={chat.visible} badge={chat.unread} onClick={chat.onToggle} />}
      <ToolButton icon="files" label="Файлы" disabled={!canControl} hint={NEEDS_CONTROL} onClick={() => openPage("files")} />
      <ToolButton icon="clipboard" label="Буфер" disabled={!canControl} hint={NEEDS_CONTROL} onClick={() => openPage("clipboard")} />
      <ToolButton icon="draw" label="Рисовать" pressed={tools.draw.pressed} disabled={tools.draw.disabled} hint={tools.draw.hint} onClick={() => send({ command: "draw", value: tools.draw.enable })} />
      <ToolMenu label="Ещё" icon={<Icon name="more" />}>
        {(close) => (
          <>
            <MenuItem label="Чёрный экран" note="Клиент не видит, что вы делаете" pressed={tools.privacy.pressed} disabled={tools.privacy.disabled} hint={tools.privacy.hint} onClick={() => { send({ command: "privacy", value: tools.privacy.enable }); close(); }} />
            {!adHoc && <MenuItem label="Скрипты" note="Готовые действия команды" onClick={() => { onScripts(); close(); }} />}
            {!adHoc && <MenuItem label="Снимок в заявку" disabled hint={NEEDS_ENGINE} />}
            <MenuItem label="Перезагрузка с возвратом" disabled hint={NEEDS_ENGINE} />
          </>
        )}
      </ToolMenu>
      <div className="ml-auto flex items-center gap-1.5">
        <QualityChip viewer={viewer} />
        <span className="inline-flex h-9 items-center gap-1.5 px-2 text-xs tabular-nums text-gray-300" aria-label={data.recording ? `Идёт запись, ${formatClock(elapsedMs)}` : `Длительность ${formatClock(elapsedMs)}`}>
          {data.recording && <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden="true" />}
          {formatClock(elapsedMs)}
        </span>
        {!adHoc && (
          <button
            type="button"
            onClick={onPanel}
            aria-pressed={panelOpen}
            aria-label={panelOpen ? "Скрыть панель справа" : "Показать панель справа"}
            title={panelOpen ? "Скрыть панель справа" : "Показать панель справа"}
            className="grid h-9 w-9 place-items-center rounded-lg text-gray-300 hover:bg-gray-800 hover:text-white"
          >
            {panelOpen ? <PanelRightClose size={18} aria-hidden="true" /> : <PanelRightOpen size={18} aria-hidden="true" />}
          </button>
        )}
        <button type="button" onClick={onEnd} className="min-h-10 rounded-control bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700">
          Завершить сеанс
        </button>
      </div>
    </div>
  );
}
