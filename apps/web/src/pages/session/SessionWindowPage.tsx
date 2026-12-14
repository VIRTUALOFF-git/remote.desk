import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useApi, useLoad } from "../../api/ApiContext";
import type { SessionWindow } from "../../api/types";
import { billableMinutes, formatClock } from "../../domain/liveSession";
import { Modal } from "../../ui/Modal";
import { Button } from "../../ui/Button";
import { useNow } from "../../ui/useNow";
import { NEEDS_ENGINE } from "../common";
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
};

function ToolButton({ icon, label, pressed, onClick, disabled }: { icon: string; label: string; pressed?: boolean; onClick?: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      title={disabled ? NEEDS_ENGINE : undefined}
      onClick={onClick}
      className={`inline-flex min-h-12 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-xs font-medium ${
        pressed ? "bg-emerald-900 text-emerald-300" : "text-gray-300 hover:bg-gray-800 hover:text-white"
      } disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent`}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        {ICONS[icon]}
      </svg>
      {label}
    </button>
  );
}

const ROUTE_TEXT = { p2p: "Напрямую (P2P)", turn: "Через ретранслятор", none: "Нет связи" } as const;

interface EndDialogProps {
  readonly data: SessionWindow;
  readonly minutes: number;
  readonly choices: EndChoices;
  readonly note: string;
  readonly onClose: () => void;
}

function EndDialog({ data, minutes, choices, note, onClose }: EndDialogProps) {
  const api = useApi();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      await api.endSession(data.deviceId, {
        billMinutes: data.ticket && choices.bill ? minutes : undefined,
        attachSummary: choices.summary,
        resolveTicket: choices.resolve,
        note,
      });
      navigate("/sessions");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
  const lines = data.ticket
    ? [choices.bill && `Списать ${minutes} мин в заявку #${data.ticket.id}`, choices.summary && "Приложить ИИ-итог комментарием", choices.resolve && "Перевести заявку в «Решена»", note.trim() && "Заметка уйдёт комментарием"]
    : ["Сеанс без заявки — его нужно будет привязать в журнале"];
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
        {lines.filter(Boolean).map((line) => (
          <li key={String(line)}>{line}</li>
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

function SessionView({ data, viewOnly, clock }: { data: SessionWindow; viewOnly: boolean; clock: () => number }) {
  const now = useNow(1000, { clock });
  const [monitor, setMonitor] = useState(0);
  const [control, setControl] = useState(!viewOnly);
  const [drawing, setDrawing] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [tab, setTab] = useState<SideTab>("ticket");
  const [ending, setEnding] = useState(false);
  const [note, setNote] = useState("");
  const [choices, setChoices] = useState<EndChoices>({ bill: true, summary: true, resolve: false });
  const elapsedMs = now - data.startedAt;
  const monitors = Array.from({ length: data.monitors }, (_, i) => `Экран ${i + 1}`).concat(data.monitors > 1 ? ["Все"] : []);
  const channel = data.channel;

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0F17] font-sans">
      <div className="flex flex-wrap items-center gap-1 border-b border-gray-800 bg-gray-900 px-3 py-1.5">
        <div className="flex min-w-[220px] items-center gap-2.5 pr-3">
          <Link to="/devices" className="grid h-9 w-9 place-items-center rounded-lg text-gray-400 hover:bg-gray-800 hover:text-white" aria-label="Назад к устройствам">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </Link>
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
          <div>
            <h1 className="text-sm font-semibold text-white">
              {data.name} · {data.user}
            </h1>
            <div className="text-xs text-gray-400">
              {data.org} · ID {data.deviceId}
            </div>
          </div>
        </div>
        <div role="group" aria-label="Мониторы" className="flex gap-0.5 rounded-lg bg-[#0B0F17] p-[3px]">
          {monitors.map((label, index) => (
            <button key={label} type="button" aria-pressed={monitor === index} onClick={() => setMonitor(index)} className={`rounded-md px-2.5 py-1.5 text-xs ${monitor === index ? "bg-gray-700 text-white" : "text-gray-400 hover:text-white"}`}>
              {label}
            </button>
          ))}
        </div>
        <span className="mx-1 h-8 w-px bg-gray-700" aria-hidden="true" />
        <ToolButton icon="control" label={control ? "Управление" : "Просмотр"} pressed={control} onClick={() => setControl((c) => !c)} />
        <ToolButton icon="clipboard" label="Буфер" disabled />
        <ToolButton icon="files" label="Файлы" disabled />
        <ToolButton icon="keys" label="Ctrl+Alt+Del" disabled />
        <ToolButton icon="draw" label="Рисовать" pressed={drawing} onClick={() => setDrawing((d) => !d)} />
        <ToolButton icon="privacy" label="Чёрный экран" pressed={privacy} onClick={() => setPrivacy((p) => !p)} />
        <ToolButton icon="snapshot" label="Снимок в заявку" disabled />
        <ToolButton icon="reboot" label="Перезагрузка с возвратом" disabled />
        <ToolButton icon="scripts" label="Скрипты" pressed={tab === "scripts"} onClick={() => setTab("scripts")} />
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

      <div className="flex min-h-0 flex-1 flex-wrap">
        <section aria-label="Экран удалённого компьютера" className="flex min-w-0 flex-[999_1_720px] flex-col gap-2.5 p-5">
          <div className="relative grid min-h-[560px] flex-1 place-items-center overflow-hidden rounded-control border border-gray-800 bg-gradient-to-br from-slate-800 to-slate-900">
            <div className="flex max-w-md flex-col items-center gap-3 text-center">
              <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#64748B" strokeWidth="1.5" aria-hidden="true">
                <rect x="2" y="4" width="20" height="13" rx="2" />
                <path d="M8 21h8M12 17v4" />
              </svg>
              <p className="text-base font-semibold text-slate-200">
                Здесь будет экран {data.name} · {monitors[monitor]}
              </p>
              <p className="text-[13px] text-slate-400">Видео появится, когда окно сеанса подключим к движку соединения. Панель, заявка и чат уже работают.</p>
            </div>
            <div className="absolute right-4 top-4 flex flex-col items-end gap-2 text-xs">
              {!control && <span className="rounded-lg bg-gray-900/90 px-3 py-2 text-white">Только просмотр — мышь и клавиатура не передаются</span>}
              {drawing && <span className="rounded-lg bg-amber-500 px-3 py-2 font-semibold text-gray-900">Режим рисования: клиент видит ваши пометки</span>}
              {privacy && <span className="rounded-lg bg-gray-900/90 px-3 py-2 text-white">У клиента экран затемнён: «Идут технические работы»</span>}
            </div>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-gray-400" aria-label="Состояние соединения">
            <span className="text-emerald-300">
              ● {ROUTE_TEXT[channel.route]} · {channel.latencyMs} мс
            </span>
            <span>
              {channel.codec} · {channel.resolution} · {channel.fps} к/с
            </span>
            <span>{channel.mbps.toLocaleString("ru-RU")} Мбит/с</span>
            <span>Шифрование {channel.encryption}</span>
            <span className="ml-auto">Клиент видит рамку «Идёт удалённая помощь — {data.engineer}»</span>
          </div>
        </section>
        <SidePanel tab={tab} onTab={setTab} data={data} elapsedMs={elapsedMs} note={note} onNote={setNote} choices={choices} onChoices={setChoices} />
      </div>
      {ending && <EndDialog data={data} minutes={billableMinutes(elapsedMs)} choices={choices} note={note} onClose={() => setEnding(false)} />}
    </div>
  );
}

/** Экран 2: окно сеанса. Само видео — место-заглушка, остальное работает на данных RemoteApi. */
export function SessionWindowPage({ clock = Date.now }: { clock?: () => number }) {
  const { deviceId = "" } = useParams();
  const [params] = useSearchParams();
  const state = useLoad((api) => api.getSessionWindow(deviceId), [deviceId]);
  if (state.status === "ready") return <SessionView key={deviceId} data={state.data} viewOnly={params.get("mode") === "view"} clock={clock} />;
  return (
    <div className="grid min-h-screen place-items-center bg-[#0B0F17] p-6 font-sans text-gray-200">
      {state.status === "loading" ? (
        <p>Открываем сеанс…</p>
      ) : (
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
            Не удалось открыть сеанс: {state.message}
          </p>
          <Link to="/devices" className="text-sm font-semibold text-emerald-300 hover:text-emerald-200">
            Вернуться к устройствам
          </Link>
        </div>
      )}
    </div>
  );
}
