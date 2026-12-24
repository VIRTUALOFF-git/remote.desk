import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useApi } from "../../api/ApiContext";
import { useOptionalAuth } from "../../auth/AuthContext";
import { ApiError } from "../../api/http";
import type { ChatMessage, SessionWindow } from "../../api/types";
import { deviceIdFrom, hasHandoffFor, ticketFromSearch, writeHandoff } from "../../domain/connect";
import { isTicketRequired, takeDirectPass } from "../../domain/directConnect";
import { describeTools, FILES_NOT_ENFORCED } from "../../domain/viewerBridge";
import { billableMinutes } from "../../domain/liveSession";
import { Modal } from "../../ui/Modal";
import { Button } from "../../ui/Button";
import { useNow } from "../../ui/useNow";
import { ConnectionLine, RemoteScreen, plainDeviceId, useViewer } from "./RemoteScreen";
import { unreadCount } from "../../domain/chat";
import { SessionToolbar } from "./SessionToolbar";
import { SidePanel, type SideTab } from "./SidePanel";
import { BindTicketModal } from "../BindTicketModal";
import { TicketNumberModal } from "../TicketNumberModal";

/** Та же заметка, что ставит сервис прерванным сеансам. */
const INTERRUPTED_NOTE = "Прервано клиентом";

interface EndDialogProps {
  readonly data: SessionWindow;
  readonly adHoc: boolean;
  readonly minutes: number;
  readonly note: string;
  readonly onClose: () => void;
  /** Разорвать соединение во встроенном просмотрщике перед уходом со страницы. */
  readonly onLeave: () => void;
  /** Сеанс закончен без заявки: предложить привязать (id сеанса в сервисе). */
  readonly onUnbound: (sessionId: string) => void;
}

function endLines({ data, adHoc, minutes, note, source }: Pick<EndDialogProps, "data" | "adHoc" | "minutes" | "note"> & { source: "own" | "service-desk" }): string[] {
  if (adHoc) return ["Компьютера нет в системе — сеанс не попадёт в журнал"];
  if (source !== "service-desk") return ["Время не будет списано: учётка не из Service Desk"];
  if (!data.ticket) return ["Сеанс без заявки — после завершения предложим привязать его к заявке"];
  const lines = [`Спишем ${minutes} мин в заявку №${data.ticket.id} и оставим комментарий, его увидит клиент`, note.trim() && "Заметка войдёт в комментарий"];
  return lines.filter((line): line is string => Boolean(line));
}

function EndDialog(props: EndDialogProps) {
  const { data, adHoc, note, onClose, onLeave, onUnbound } = props;
  // Вне AuthProvider (отдельный показ окна) профиля нет — считаем учётку своей.
  const source = useOptionalAuth()?.profile?.source ?? "own";
  const api = useApi();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      if (adHoc) {
        onLeave();
        navigate("/");
        return;
      }
      const ended = await api.endSession(data.deviceId, { note });
      onLeave();
      if (ended.deskState === "none") onUnbound(ended.sessionId);
      else navigate("/sessions");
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
        {endLines({ ...props, source }).map((line) => (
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

type Closing = "busy" | "closed" | "failed";

/**
 * Клиент нажал «Прервать»: закрываем сеанс сразу, вместе с заметкой инженера. Сервис делает то же сам по данным
 * сервера соединения; 409 — он успел первым. Закрыть надо до повторного подключения, иначе оно попадёт в старый сеанс.
 */
function useInterruptedClose(active: boolean, deviceId: string, note: string, onUnbound: (sessionId: string) => void): Closing {
  const api = useApi();
  const [state, setState] = useState<Closing>("busy");
  const latest = useRef({ note, onUnbound });
  latest.current = { note, onUnbound };
  useEffect(() => {
    if (!active) return undefined;
    let alive = true;
    setState("busy");
    const text = [INTERRUPTED_NOTE, latest.current.note.trim()].filter(Boolean).join(". ");
    api.endSession(deviceId, { note: text }).then(
      (ended) => {
        if (!alive) return;
        setState("closed");
        if (ended.deskState === "none") latest.current.onUnbound(ended.sessionId);
      },
      (failure: unknown) => alive && setState(failure instanceof ApiError && failure.status === 409 ? "closed" : "failed"),
    );
    return () => {
      alive = false;
    };
  }, [active, api, deviceId]);
  return state;
}

const CLOSING_TEXT: Record<Closing, string> = {
  busy: "Закрываем сеанс…",
  closed: "Сеанс закрыт, время посчитано до этого момента.",
  failed: "Сеанс закрыть не удалось — завершите его кнопкой «Завершить».",
};

function InterruptedBanner({ adHoc, closing }: { adHoc: boolean; closing: Closing }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-red-900 bg-red-950 px-4 py-2.5 text-[13px] text-red-100">
      <span>
        <b>Клиент прервал подключение.</b>
        {!adHoc && ` ${CLOSING_TEXT[closing]}`}
      </span>
      <button type="button" disabled={!adHoc && closing === "busy"} onClick={() => window.location.reload()} className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
        Подключиться снова
      </button>
      <Link to={adHoc ? "/" : "/sessions"} className="font-semibold text-red-100 underline">
        {adHoc ? "На главную" : "К сеансам"}
      </Link>
    </div>
  );
}

/** Что видит клиент на своём экране: плашка есть только у новой программы. */
function clientNotice(plaque: boolean | null | undefined): string {
  if (plaque === true) return "Если на ПК кто-то вошёл, он видит плашку «Идёт подключение» и может прервать сеанс";
  if (plaque === false) return "Программа на ПК старая: плашки «Идёт подключение» у клиента нет";
  return "";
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
  // Правая панель по умолчанию свёрнута — экран клиента на всю ширину; раскрывается кнопкой.
  const [panelOpen, setPanelOpen] = useState(false);
  const [seen, setSeen] = useState(0);
  const chatVisible = !adHoc && panelOpen && tab === "chat";
  const unread = chatVisible ? 0 : unreadCount(messages, seen);
  const lastClient = [...messages].reverse().find((m) => m.from === "client");
  // Пока вкладка «Чат» на виду, всё пришедшее считается прочитанным.
  useEffect(() => {
    if (chatVisible) setSeen(messages.length);
  }, [chatVisible, messages.length]);
  const openPanel = (next: SideTab) => {
    setTab(next);
    setPanelOpen(true);
  };
  const toggleChat = () => {
    if (chatVisible) setPanelOpen(false);
    else openPanel("chat");
  };
  const [ending, setEnding] = useState(false);
  const [note, setNote] = useState("");
  const navigate = useNavigate();
  /** id сеанса, закрытого без заявки: показываем окно привязки. */
  const [unbound, setUnbound] = useState<string | null>(null);
  const elapsedMs = now - data.startedAt;
  const closing = useInterruptedClose(viewer.state?.interrupted === true && !adHoc, data.deviceId, note, setUnbound);
  const connected = viewer.state?.phase === "connected";
  const viewerViewOnly = viewer.state?.viewOnly;
  const interrupted = viewer.state?.interrupted === true;
  // Кнопки управления — только когда и консоль, и сам просмотрщик в режиме управления.
  const canControl = connected && control && viewerViewOnly === false;
  const tools = describeTools(viewer.state, canControl);

  // Режим просмотра/управления задаёт консоль; просмотрщик догоняет его после каждого подключения.
  useEffect(() => {
    if (connected && viewerViewOnly !== !control) send({ command: "viewOnly", value: !control });
  }, [connected, viewerViewOnly, control, send]);

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0F17] font-sans">
      <SessionToolbar
        data={data}
        viewer={viewer}
        adHoc={Boolean(adHoc)}
        control={control}
        onControl={setControl}
        canControl={canControl}
        tools={tools}
        elapsedMs={elapsedMs}
        chat={{ unread, visible: chatVisible, onToggle: toggleChat }}
        onScripts={() => openPanel("scripts")}
        onTicket={() => openPanel("ticket")}
        panelOpen={panelOpen}
        onPanel={() => setPanelOpen((open) => !open)}
        // Прерванный клиентом и уже закрытый сеанс завершать не нужно.
        onEnd={() => (interrupted && (adHoc || closing === "closed") ? navigate(adHoc ? "/" : "/sessions") : setEnding(true))}
      />
      {adHoc && (
        <p role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-[13px] text-amber-200">
          Сеанс не попадёт в журнал: {adHoc.notice}
        </p>
      )}
      {interrupted && <InterruptedBanner adHoc={Boolean(adHoc)} closing={closing} />}
      {connected && viewer.state?.files === "not-enforced" && (
        <p role="status" className="border-b border-amber-900 bg-amber-950 px-4 py-2 text-[13px] text-amber-200">
          {FILES_NOT_ENFORCED}
        </p>
      )}
      {!control && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-gray-800 bg-gray-800/60 px-4 py-1.5 text-[13px] text-gray-200">
          Только просмотр — ваши мышь и клавиатура не передаются на ПК
          <button type="button" onClick={() => setControl(true)} className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700">
            Вернуть управление
          </button>
        </div>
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
              {tools.draw.pressed && <span className="rounded-lg bg-amber-500 px-3 py-2 font-semibold text-gray-900">Режим рисования: клиент видит ваши пометки, мышь и клавиатура не передаются (Esc — выйти)</span>}
              {tools.privacy.pressed && <span className="rounded-lg bg-gray-900/90 px-3 py-2 text-white">У клиента экран затемнён — он не видит, что вы делаете</span>}
            </div>
            {!adHoc && unread > 0 && lastClient && (
              <button
                type="button"
                onClick={() => openPanel("chat")}
                aria-label={`Клиент пишет: ${lastClient.text}`}
                className="absolute bottom-4 right-4 z-10 flex max-w-[300px] flex-col gap-0.5 rounded-card border border-line bg-white px-3.5 py-2.5 text-left text-ink shadow-2xl hover:border-brand/50"
              >
                <span className="text-[11.5px] font-semibold text-brand-dark">Клиент пишет</span>
                <span className="line-clamp-2 text-[13px]">{lastClient.text}</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-gray-400" aria-label="Состояние соединения">
            <ConnectionLine state={viewer.state} />
            <span className="ml-auto">{connected && clientNotice(viewer.state?.plaque)}</span>
          </div>
        </section>
        {!adHoc && <SidePanel tab={tab} onTab={setTab} open={panelOpen} onOpen={openPanel} chat={{ messages, onSend: (text) => setMessages((list) => [...list, { from: "engineer", text }]), unread }} data={data} elapsedMs={elapsedMs} note={note} onNote={setNote} />}
      </div>
      {ending && (
        <EndDialog
          data={data}
          adHoc={Boolean(adHoc)}
          minutes={billableMinutes(elapsedMs)}
          note={note}
          onClose={() => setEnding(false)}
          onLeave={() => send({ command: "disconnect" })}
          onUnbound={(sessionId) => {
            setEnding(false);
            setUnbound(sessionId);
          }}
        />
      )}
      {unbound && <BindTicketModal sessionId={unbound} device={data.name} onDone={() => navigate("/sessions")} onLater={() => navigate("/sessions")} />}
    </div>
  );
}

type WindowLoad =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly data: SessionWindow }
  /** ПК нет в системе — подключаемся по ID и паролю, без журнала. */
  | { readonly status: "unknown"; readonly message: string }
  /** К серверу этого клиента пускают только с номером заявки — спрашиваем его. */
  | { readonly status: "ticket-required" }
  | { readonly status: "error"; readonly message: string };

const errorText = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

function failedLoad(failure: unknown): WindowLoad {
  if (isTicketRequired(failure)) return { status: "ticket-required" };
  return { status: failure instanceof ApiError && failure.status === 404 ? "unknown" : "error", message: errorText(failure) };
}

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
function useSessionWindow(deviceId: string, isValid: boolean, ticket: number | null): WindowLoad {
  const api = useApi();
  const [state, setState] = useState<WindowLoad>({ status: "loading" });
  useEffect(() => {
    if (!isValid) return undefined;
    let active = true;
    setState({ status: "loading" });
    api.getSessionWindow(deviceId, { requestPass: !viewerHasHandoff(deviceId), ...(ticket ? { ticket } : {}) }).then(
      (data) => active && setState({ status: "ready", data: takeDirectPass(data, handOverToViewer) }),
      (failure: unknown) => active && setState(failedLoad(failure)),
    );
    return () => {
      active = false;
    };
  }, [api, deviceId, isValid, ticket]);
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
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const deviceId = deviceIdFrom(raw);
  const ticket = ticketFromSearch(params.get("ticket"));
  const state = useSessionWindow(raw, deviceId !== null, ticket);
  const [openedAt] = useState(clock);
  const viewOnly = params.get("mode") === "view";
  if (state.status === "ready") return <SessionView key={raw} data={state.data} viewOnly={viewOnly} clock={clock} />;
  if (state.status === "unknown" && deviceId) {
    return <SessionView key={raw} data={adHocWindow(deviceId, openedAt)} viewOnly={viewOnly} clock={clock} adHoc={{ notice: state.message }} />;
  }
  if (state.status === "error") return <SessionProblem message={state.message} />;
  return (
    <div className="grid min-h-screen place-items-center bg-[#0B0F17] p-6 font-sans text-gray-200">
      <p>{state.status === "ticket-required" ? "Нужен номер заявки" : "Открываем сеанс…"}</p>
      {state.status === "ticket-required" && (
        <TicketNumberModal
          onCancel={() => navigate("/devices")}
          // Номер — в адрес: подключение повторится с ним, и обновление страницы его не потеряет.
          onSubmit={(value) => setParams((current) => new URLSearchParams([...[...current].filter(([key]) => key !== "ticket"), ["ticket", String(value)]]), { replace: true })}
        />
      )}
    </div>
  );
}
