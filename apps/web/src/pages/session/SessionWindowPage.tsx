import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useApi } from "../../api/ApiContext";
import { ApiError } from "../../api/http";
import type { ChatMessage, SessionWindow } from "../../api/types";
import { deviceIdFrom, hasHandoffFor, writeHandoff } from "../../domain/connect";
import { takeDirectPass } from "../../domain/directConnect";
import { NEEDS_CONTROL, describeTools } from "../../domain/viewerBridge";
import { billableMinutes, formatClock } from "../../domain/liveSession";
import { Modal } from "../../ui/Modal";
import { Button } from "../../ui/Button";
import { useNow } from "../../ui/useNow";
import { NEEDS_ENGINE } from "../common";
import { ConnectionLine, RemoteScreen, plainDeviceId, useViewer, type Viewer } from "./RemoteScreen";
import { unreadCount } from "../../domain/chat";
import { FloatingChat } from "./FloatingChat";
import { SidePanel, type EndChoices, type SideTab } from "./SidePanel";

const ICONS: Record<string, ReactNode> = {
  control: <path d="M4 4l7 17 2.5-7.5L21 11z" />,
  clipboard: <path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 3h8v4H8z" />,
  files: <path d="M3 7h6l2 2h10v10H3z" />,
  keys: <path d="M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />,
  draw: <path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18z" />,
  privacy: <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM4 4l16 16" />,
  snapshot: <path d="M4 7h4l2-3h4l2 3h4v12H4zM12 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />,
  reboot: <path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" />,
  scripts: <path d="M4 17l6-6-6-6M12 19h8" />,
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12z" />,
};

interface ToolButtonProps {
  readonly icon: string;
  readonly label: string;
  readonly pressed?: boolean;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  readonly hint?: string;
  /** Красный счётчик в углу кнопки (непрочитанные сообщения). */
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
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        {ICONS[icon]}
      </svg>
      {label}
      {badge > 0 && (
        <span className="absolute right-1.5 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#FF6B35] px-1 text-[10px] font-semibold text-white" aria-hidden="true">
          {badge}
        </span>
      )}
    </button>
  );
}

interface EndDialogProps {
  readonly data: SessionWindow;
  readonly adHoc: boolean;
  readonly minutes: number;
  readonly choices: EndChoices;
  readonly note: string;
  readonly onClose: () => void;
  /** Разорвать соединение во встроенном просмотрщике перед уходом со страницы. */
  readonly onLeave: () => void;
}

function endLines({ data, adHoc, minutes, choices, note }: Omit<EndDialogProps, "onClose" | "onLeave">): string[] {
  if (adHoc) return ["Компьютера нет в системе — сеанс не попадёт в журнал"];
  if (!data.ticket) return ["Сеанс без заявки — его нужно будет привязать в журнале"];
  const lines = [
    choices.bill && `Списать ${minutes} мин в заявку #${data.ticket.id}`,
    choices.summary && "Приложить ИИ-итог комментарием",
    choices.resolve && "Перевести заявку в «Решена»",
    note.trim() && "Заметка уйдёт комментарием",
  ];
  return lines.filter((line): line is string => Boolean(line));
}

function EndDialog(props: EndDialogProps) {
  const { data, adHoc, minutes, choices, note, onClose, onLeave } = props;
  const api = useApi();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      if (!adHoc) {
        await api.endSession(data.deviceId, {
          billMinutes: data.ticket && choices.bill ? minutes : undefined,
          attachSummary: choices.summary,
          resolveTicket: choices.resolve,
          note,
        });
      }
      onLeave();
      navigate(adHoc ? "/" : "/sessions");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
  return (
    <Modal
      title={`Завершить сеанс с ${data.name}?`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Продолжить сеанс
          </Button>
          <Button variant="danger" onClick={finish} disabled={busy}>
            {busy ? "Завершаем…" : "Завершить"}
          </Button>
        </>
      }
    >
      <ul className="list-disc pl-5 text-sm text-ink-muted">
        {endLines(props).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
          Не удалось завершить: {error}
        </p>
      )}
    </Modal>
  );
}

/** Окно для ПК, которого нет в системе: подключаемся по ID и паролю, без заявки и журнала. */
function adHocWindow(deviceId: string, now: number): SessionWindow {
  const id = plainDeviceId(deviceId);
  return {
    deviceId: id,
    name: `Компьютер ${id}`,
    user: "не в системе",
    org: "Подключение по ID",
    engineer: "инженер",
    startedAt: now,
    monitors: 1,
    recording: false,
    channel: { route: "none", latencyMs: 0, codec: "", resolution: "", fps: 0, mbps: 0, encryption: "" },
    system: [],
    chat: [],
    scripts: [],
  };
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

interface SessionViewProps {
  readonly data: SessionWindow;
  readonly viewOnly: boolean;
  readonly clock: () => number;
  /** ПК не в системе: без заявки, чата и журнала; notice — почему. */
  readonly adHoc?: { readonly notice: string };
}

function SessionView({ data, viewOnly, clock, adHoc }: SessionViewProps) {
  const now = useNow(1000, { clock });
  const viewer = useViewer();
  const { send } = viewer;
  const [control, setControl] = useState(!viewOnly);
  const [tab, setTab] = useState<SideTab>("ticket");
  const [messages, setMessages] = useState<readonly ChatMessage[]>(data.chat);
  const [chatOpen, setChatOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const unread = chatOpen ? 0 : unreadCount(messages, seen);
  const lastClient = [...messages].reverse().find((m) => m.from === "client");
  // Пока чат открыт, всё пришедшее считается прочитанным.
  useEffect(() => {
    if (chatOpen) setSeen(messages.length);
  }, [chatOpen, messages.length]);
  const [ending, setEnding] = useState(false);
  const [note, setNote] = useState("");
  const [choices, setChoices] = useState<EndChoices>({ bill: true, summary: true, resolve: false });
  const elapsedMs = now - data.startedAt;
  const connected = viewer.state?.phase === "connected";
  const viewerViewOnly = viewer.state?.viewOnly;
  // Кнопки управления — только когда и консоль, и сам просмотрщик в режиме управления.
  const canControl = connected && control && viewerViewOnly === false;
  const tools = describeTools(viewer.state, canControl);

  // Режим просмотра/управления задаёт консоль; просмотрщик догоняет его после каждого подключения.
  useEffect(() => {
    if (connected && viewerViewOnly !== !control) send({ command: "viewOnly", value: !control });
  }, [connected, viewerViewOnly, control, send]);

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0F17] font-sans">
      <div className="flex flex-wrap items-center gap-1 border-b border-gray-800 bg-gray-900 px-3 py-1.5">
        <div className="flex min-w-[220px] items-center gap-2.5 pr-3">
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
        <MonitorSwitch viewer={viewer} />
        <span className="mx-1 h-8 w-px bg-gray-700" aria-hidden="true" />
        <ToolButton icon="control" label={control ? "Управление" : "Просмотр"} pressed={control} onClick={() => setControl((c) => !c)} />
        <ToolButton icon="clipboard" label="Буфер" disabled={!canControl} hint={NEEDS_CONTROL} onClick={() => send({ command: "page", value: "clipboard" })} />
        <ToolButton icon="files" label="Файлы" disabled={!canControl} hint={NEEDS_CONTROL} onClick={() => send({ command: "page", value: "files" })} />
        <ToolButton icon="keys" label="Ctrl+Alt+Del" disabled={tools.sas.disabled} hint={tools.sas.hint} onClick={() => send({ command: "ctrlAltDel" })} />
        <ToolButton icon="draw" label="Рисовать" pressed={tools.draw.pressed} disabled={tools.draw.disabled} hint={tools.draw.hint} onClick={() => send({ command: "draw", value: tools.draw.enable })} />
        <ToolButton icon="privacy" label="Чёрный экран" pressed={tools.privacy.pressed} disabled={tools.privacy.disabled} hint={tools.privacy.hint} onClick={() => send({ command: "privacy", value: tools.privacy.enable })} />
        {!adHoc && <ToolButton icon="snapshot" label="Снимок в заявку" disabled />}
        <ToolButton icon="reboot" label="Перезагрузка с возвратом" disabled />
        {!adHoc && <ToolButton icon="chat" label="Чат" pressed={chatOpen} badge={unread} onClick={() => setChatOpen((open) => !open)} />}
        {!adHoc && <ToolButton icon="scripts" label="Скрипты" pressed={tab === "scripts"} onClick={() => setTab("scripts")} />}
        <div className="ml-auto flex items-center gap-2">
          {data.recording && (
            <span className="inline-flex flex-col items-center px-2 text-xs font-medium text-red-300" aria-label={`Идёт запись, ${formatClock(elapsedMs)}`}>
              <span className="h-3 w-3 rounded-full bg-red-500" aria-hidden="true" />
              Запись {formatClock(elapsedMs).slice(3)}
            </span>
          )}
          <button type="button" onClick={() => setEnding(true)} className="min-h-10 rounded-control bg-red-600 px-4 text-[13px] font-semibold text-white hover:bg-red-700">
            Завершить сеанс
          </button>
        </div>
      </div>
      {adHoc && (
        <p role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-[13px] text-amber-200">
          Сеанс не попадёт в журнал: {adHoc.notice}
        </p>
      )}
      {!adHoc && data.notice && (
        <p role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-[13px] text-amber-200">
          {data.notice}
        </p>
      )}

      <div className="flex min-h-0 flex-1 flex-wrap">
        <section aria-label="Экран удалённого компьютера" className="flex min-w-0 flex-[999_1_720px] flex-col gap-2.5 p-5">
          <div className="relative min-h-[560px] flex-1 overflow-hidden rounded-control border border-gray-800 bg-[#0B0F17]">
            <RemoteScreen viewer={viewer} deviceId={data.deviceId} name={data.name} viewOnly={!control} />
            <div className="pointer-events-none absolute right-4 top-4 flex flex-col items-end gap-2 text-xs">
              {!control && <span className="rounded-lg bg-gray-900/90 px-3 py-2 text-white">Только просмотр — мышь и клавиатура не передаются</span>}
              {tools.draw.pressed && <span className="rounded-lg bg-amber-500 px-3 py-2 font-semibold text-gray-900">Режим рисования: клиент видит ваши пометки, мышь и клавиатура не передаются (Esc — выйти)</span>}
              {tools.privacy.pressed && <span className="rounded-lg bg-gray-900/90 px-3 py-2 text-white">У клиента экран затемнён — он не видит, что вы делаете</span>}
            </div>
            {!adHoc && !chatOpen && unread > 0 && lastClient && (
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                aria-label={`Клиент пишет: ${lastClient.text}`}
                className="absolute bottom-4 right-4 z-10 flex max-w-[300px] flex-col gap-0.5 rounded-card border border-line bg-white px-3.5 py-2.5 text-left text-ink shadow-2xl hover:border-brand/50"
              >
                <span className="text-[11.5px] font-semibold text-brand-dark">Клиент пишет</span>
                <span className="line-clamp-2 text-[13px]">{lastClient.text}</span>
              </button>
            )}
            {!adHoc && chatOpen && <FloatingChat messages={messages} clientName={data.user} onSend={(text) => setMessages((list) => [...list, { from: "engineer", text }])} onClose={() => setChatOpen(false)} />}
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-gray-400" aria-label="Состояние соединения">
            <ConnectionLine state={viewer.state} />
            <span className="ml-auto">Клиент видит рамку «Идёт удалённая помощь — {data.engineer}»</span>
          </div>
        </section>
        {!adHoc && <SidePanel tab={tab} onTab={setTab} data={data} elapsedMs={elapsedMs} note={note} onNote={setNote} choices={choices} onChoices={setChoices} />}
      </div>
      {ending && (
        <EndDialog
          data={data}
          adHoc={Boolean(adHoc)}
          minutes={billableMinutes(elapsedMs)}
          choices={choices}
          note={note}
          onClose={() => setEnding(false)}
          onLeave={() => send({ command: "disconnect" })}
        />
      )}
    </div>
  );
}

type WindowLoad =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly data: SessionWindow }
  /** ПК нет в системе — подключаемся по ID и паролю, без журнала. */
  | { readonly status: "unknown"; readonly message: string }
  | { readonly status: "error"; readonly message: string };

const errorText = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

/** Пропуск прямого подключения — встроенному просмотрщику этой вкладки (engine/web/prefill.js). */
function handOverToViewer(target: { id: string; password: string }): void {
  try {
    writeHandoff(window.sessionStorage, target, Date.now());
  } catch {
    // Хранилище вкладки недоступно — просмотрщик попросит пароль.
  }
}

/** Пароль или пропуск уже ждёт просмотрщика (передан из карточки «Подключиться»). */
function viewerHasHandoff(deviceId: string): boolean {
  try {
    return hasHandoffFor(window.sessionStorage, deviceId, Date.now());
  } catch {
    return false;
  }
}

/**
 * Открывает сеанс в сервисе. Без журнала пускаем только к ПК, которого в системе нет (404):
 * при любой другой ошибке (нет входа, сервис недоступен) окно не открываем — иначе сеанс прошёл бы мимо журнала.
 */
function useSessionWindow(deviceId: string, isValid: boolean): WindowLoad {
  const api = useApi();
  const [state, setState] = useState<WindowLoad>({ status: "loading" });
  useEffect(() => {
    if (!isValid) return undefined;
    let active = true;
    setState({ status: "loading" });
    api.getSessionWindow(deviceId, { requestPass: !viewerHasHandoff(deviceId) }).then(
      (data) => active && setState({ status: "ready", data: takeDirectPass(data, handOverToViewer) }),
      (failure: unknown) =>
        active && setState({ status: failure instanceof ApiError && failure.status === 404 ? "unknown" : "error", message: errorText(failure) }),
    );
    return () => {
      active = false;
    };
  }, [api, deviceId, isValid]);
  return isValid ? state : { status: "error", message: "в адресе нет ID устройства — это 7–12 цифр" };
}

function SessionProblem({ message }: { message: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#0B0F17] p-6 font-sans text-gray-200">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
          Не удалось открыть сеанс: {message}
        </p>
        <Link to="/devices" className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">
          Вернуться к устройствам
        </Link>
      </div>
    </div>
  );
}

/** Экран 2: окно сеанса — живой экран ПК (встроенный просмотрщик ядра), панель, заявка и чат. */
export function SessionWindowPage({ clock = Date.now }: { clock?: () => number }) {
  const { deviceId: raw = "" } = useParams();
  const [params] = useSearchParams();
  const deviceId = deviceIdFrom(raw);
  const state = useSessionWindow(raw, deviceId !== null);
  const [openedAt] = useState(clock);
  const viewOnly = params.get("mode") === "view";
  if (state.status === "ready") return <SessionView key={raw} data={state.data} viewOnly={viewOnly} clock={clock} />;
  if (state.status === "unknown" && deviceId) {
    return <SessionView key={raw} data={adHocWindow(deviceId, openedAt)} viewOnly={viewOnly} clock={clock} adHoc={{ notice: state.message }} />;
  }
  if (state.status === "error") return <SessionProblem message={state.message} />;
  return (
    <div className="grid min-h-screen place-items-center bg-[#0B0F17] p-6 font-sans text-gray-200">
      <p>Открываем сеанс…</p>
    </div>
  );
}
