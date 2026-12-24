import { PanelRightClose, PanelRightOpen } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { SessionWindow } from "../../api/types";
import { billableMinutes, formatClock } from "../../domain/liveSession";
import { FILES_DENIED, NEEDS_CONTROL, type SessionTools, type ViewerPage } from "../../domain/viewerBridge";
import { NEEDS_ENGINE } from "../common";
import { QualityChip } from "./QualityChip";
import type { Viewer } from "./RemoteScreen";
import { KeysMenu, ModeMenu, MoreMenu, ViewMenu } from "./ToolbarMenus";

const ICONS: Record<string, ReactNode> = {
  clipboard: <path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 3h8v4H8z" />,
  files: <path d="M3 7h6l2 2h10v10H3z" />,
  draw: <path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18z" />,
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z" />,
};

function Icon({ name }: { name: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

interface ToolButtonProps {
  readonly icon: string;
  readonly label: string;
  /** Только значок; подпись — во всплывающей подсказке и для экранного диктора. */
  readonly iconOnly?: boolean;
  readonly pressed?: boolean;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly hint?: string;
  /** Оранжевый счётчик в углу кнопки (непрочитанные сообщения). */
  readonly badge?: number;
}

function ToolButton({ icon, label, iconOnly = false, pressed, onClick, disabled, hint = NEEDS_ENGINE, badge = 0 }: ToolButtonProps) {
  const name = badge > 0 ? `${label}, непрочитанных: ${badge}` : label;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={iconOnly || badge > 0 ? name : undefined}
      disabled={disabled}
      title={disabled ? hint : iconOnly ? label : undefined}
      onClick={onClick}
      className={`relative inline-flex h-9 items-center gap-1.5 rounded-lg text-[13px] font-medium ${iconOnly ? "w-9 justify-center" : "px-2.5"} ${
        pressed ? "bg-emerald-900 text-emerald-300" : "text-gray-300 hover:bg-gray-800 hover:text-white"
      } disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent`}
    >
      <Icon name={icon} />
      {!iconOnly && label}
      {badge > 0 && (
        <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[#FF6B35] px-1 text-[10px] font-semibold text-white" aria-hidden="true">
          {badge}
        </span>
      )}
    </button>
  );
}

/** «1 · 2 · Все»: какой монитор клиента показывать. «Все сразу» ядро пока не умеет. */
function MonitorSwitch({ viewer }: { viewer: Viewer }) {
  const displays = viewer.state?.phase === "connected" ? viewer.state.displays : [];
  if (displays.length < 2) return null;
  return (
    <div role="group" aria-label="Мониторы" className="flex gap-0.5 rounded-lg bg-[#0B0F17] p-[3px]">
      {displays.map((index) => {
        const active = viewer.state?.display === index;
        return (
          <button
            key={index}
            type="button"
            aria-pressed={active}
            aria-label={`Экран ${index + 1}`}
            onClick={() => viewer.send({ command: "display", value: index })}
            className={`min-w-8 rounded-md px-2 py-1 text-xs ${active ? "bg-gray-700 text-white" : "text-gray-400 hover:text-white"}`}
          >
            {index + 1}
          </button>
        );
      })}
      <button type="button" disabled title={NEEDS_ENGINE} className="rounded-md px-2 py-1 text-xs text-gray-500 disabled:cursor-not-allowed">
        Все
      </button>
    </div>
  );
}

const Divider = () => <span className="mx-1 h-6 w-px bg-gray-700" aria-hidden="true" />;

/** Слева: назад, точка связи, «ИМЯ — ПОЛЬЗОВАТЕЛЬ» и «клиент · заявка #N · система». */
function SessionTitle({ data, adHoc, connected, onTicket }: { data: SessionWindow; adHoc: boolean; connected: boolean; onTicket: () => void }) {
  const os = data.system.find((row) => row.label === "Система")?.value;
  return (
    <div className="flex min-w-[220px] items-center gap-2.5 pr-2">
      <Link to={adHoc ? "/" : "/devices"} className="grid h-9 w-9 place-items-center rounded-lg text-gray-400 hover:bg-gray-800 hover:text-white" aria-label={adHoc ? "Назад на главную" : "Назад к устройствам"}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M15 18l-6-6 6-6" />
        </svg>
      </Link>
      <span className={`h-2.5 w-2.5 flex-none rounded-full ${connected ? "bg-emerald-500" : "bg-amber-400"}`} aria-hidden="true" />
      <div className="min-w-0">
        <h1 className="truncate text-sm font-semibold text-white">
          {data.name} — {data.user}
        </h1>
        <div className="flex flex-wrap items-center gap-x-1 text-xs text-gray-400">
          <span>{data.org}</span>
          {data.cmdb && (
            <>
              <span aria-hidden="true">·</span>
              <span title="Оборудование в Service Desk">{data.cmdb}</span>
            </>
          )}
          {!adHoc && data.ticket && (
            <>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={onTicket} className="text-emerald-300 hover:underline">
                заявка #{data.ticket.id}
              </button>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{os ?? `ID ${data.deviceId}`}</span>
        </div>
      </div>
    </div>
  );
}

/** «00:14:32» и под ним — сколько минут уйдёт в заявку (округление до 5 минут). */
function SessionClock({ data, adHoc, elapsedMs }: { data: SessionWindow; adHoc: boolean; elapsedMs: number }) {
  const clock = formatClock(elapsedMs);
  const billed = !adHoc && data.ticket;
  return (
    <div className="flex h-9 items-center gap-1.5 px-1.5" aria-label={data.recording ? `Идёт запись, ${clock}` : `Длительность ${clock}`}>
      {data.recording && <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden="true" />}
      <div className="flex flex-col leading-tight">
        <span className="text-[13px] font-semibold tabular-nums text-gray-100">{clock}</span>
        <span className="text-[10.5px] text-gray-400">{billed ? `в заявку: ${billableMinutes(elapsedMs)} мин` : "без заявки"}</span>
      </div>
    </div>
  );
}

export interface SessionToolbarProps {
  readonly data: SessionWindow;
  readonly viewer: Viewer;
  readonly adHoc: boolean;
  readonly control: boolean;
  readonly onControl: (value: boolean) => void;
  readonly canControl: boolean;
  readonly tools: SessionTools;
  readonly elapsedMs: number;
  readonly chat: { readonly unread: number; readonly visible: boolean; readonly onToggle: () => void };
  readonly onScripts: () => void;
  readonly onTicket: () => void;
  readonly panelOpen: boolean;
  readonly onPanel: () => void;
  readonly onEnd: () => void;
}

/** Верхняя панель окна сеанса, как в макете: режим, мониторы, «Вид», «Клавиши», чат и инструменты, справа — связь и время. */
export function SessionToolbar(props: SessionToolbarProps) {
  const { data, viewer, adHoc, control, onControl, canControl, tools, elapsedMs, chat, onScripts, onTicket, panelOpen, onPanel, onEnd } = props;
  const { send } = viewer;
  const connected = viewer.state?.phase === "connected";
  const filesDenied = viewer.state?.files === "denied";
  const openPage = (page: ViewerPage) => send({ command: "page", value: page });
  const panelLabel = panelOpen ? "Скрыть панель справа" : "Показать панель справа";
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-gray-800 bg-gray-900 px-3 py-1.5">
      <SessionTitle data={data} adHoc={adHoc} connected={connected} onTicket={onTicket} />
      <Divider />
      <ModeMenu control={control} onControl={onControl} />
      <MonitorSwitch viewer={viewer} />
      <ViewMenu viewer={viewer} />
      <KeysMenu viewer={viewer} tools={tools} canControl={canControl} />
      <Divider />
      {!adHoc && <ToolButton icon="chat" label="Чат" pressed={chat.visible} badge={chat.unread} onClick={chat.onToggle} />}
      <ToolButton icon="files" label="Файлы" iconOnly disabled={!canControl || filesDenied} hint={filesDenied ? FILES_DENIED : NEEDS_CONTROL} onClick={() => openPage("files")} />
      <ToolButton icon="clipboard" label="Буфер обмена" iconOnly disabled={!canControl} hint={NEEDS_CONTROL} onClick={() => openPage("clipboard")} />
      <ToolButton icon="draw" label="Рисовать на экране" iconOnly pressed={tools.draw.pressed} disabled={tools.draw.disabled} hint={tools.draw.hint} onClick={() => send({ command: "draw", value: tools.draw.enable })} />
      <MoreMenu viewer={viewer} tools={tools} adHoc={adHoc} onScripts={onScripts} />
      <div className="ml-auto flex items-center gap-1">
        <QualityChip viewer={viewer} />
        <SessionClock data={data} adHoc={adHoc} elapsedMs={elapsedMs} />
        {!adHoc && (
          <button type="button" onClick={onPanel} aria-pressed={panelOpen} aria-label={panelLabel} title={panelLabel} className="grid h-9 w-9 place-items-center rounded-lg text-gray-300 hover:bg-gray-800 hover:text-white">
            {panelOpen ? <PanelRightClose size={18} aria-hidden="true" /> : <PanelRightOpen size={18} aria-hidden="true" />}
          </button>
        )}
        <button type="button" onClick={onEnd} aria-label="Завершить сеанс" className="h-9 rounded-control bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700">
          Завершить
        </button>
      </div>
    </div>
  );
}
