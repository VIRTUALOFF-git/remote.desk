import { useEffect, useState } from "react";
import { useLoad } from "../api/ApiContext";
import type { Recording, RecordingEventKind } from "../api/types";
import type { SessionRecord } from "../domain/sessions";
import { pad2 } from "../domain/time";
import { StateView } from "../ui/StateView";

const EVENT_COLOR: Record<RecordingEventKind, string> = {
  consent: "bg-emerald-500",
  action: "bg-blue-500",
  script: "bg-violet-500",
  snapshot: "bg-amber-500",
  file: "bg-sky-500",
  end: "bg-gray-500",
};

const mmss = (seconds: number): string => `${pad2(Math.floor(seconds / 60))}:${pad2(seconds % 60)}`;

/** Просмотр записи: позиция, скорость ×1/×2 и события, щелчок по событию переносит запись. */
function Player({ recording }: { recording: Recording }) {
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const duration = recording.durationSec;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setPosition((p) => Math.min(duration, p + speed)), 1000);
    return () => clearInterval(timer);
  }, [playing, speed, duration]);

  useEffect(() => {
    if (position >= duration) setPlaying(false);
  }, [position, duration]);

  const togglePlay = () => {
    if (position >= duration) setPosition(0);
    setPlaying((p) => !p || position >= duration);
  };

  const percent = duration ? Math.round((position / duration) * 100) : 0;

  return (
    <>
      <div className="relative aspect-video overflow-hidden rounded-control bg-slate-700">
        <p className="absolute inset-x-6 top-1/3 text-center text-[13px] text-slate-200">Видео записи появится, когда подключим хранилище записей</p>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-2.5 bg-gray-900/85 px-2.5 py-2 text-xs text-white">
          <button type="button" className="grid h-7 w-7 place-items-center rounded-md hover:bg-white/10" aria-label={playing ? "Пауза" : "Смотреть"} onClick={togglePlay}>
            {playing ? (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="1" y="1" width="3.5" height="10" />
                <rect x="7.5" y="1" width="3.5" height="10" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M2 1l9 5-9 5z" />
              </svg>
            )}
          </button>
          <div className="h-1 flex-1 rounded bg-gray-600" role="progressbar" aria-label="Позиция записи" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-1 rounded bg-emerald-500" style={{ width: `${percent}%` }} />
          </div>
          <span className="tabular-nums">
            {mmss(position)} / {mmss(duration)}
          </span>
          <button type="button" className="rounded-md px-1.5 py-1 font-semibold hover:bg-white/10" aria-label={`Скорость ×${speed}`} onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}>
            ×{speed}
          </button>
        </div>
      </div>
      <div className="text-[13px] font-semibold">События — щелчок переносит запись</div>
      <ol className="flex flex-col gap-1 text-[13px]">
        {recording.events.map((event, index) => (
          <li key={`${index}-${event.atSec}`}>
            <button type="button" className="flex w-full gap-2.5 rounded-lg px-1.5 py-1 text-left hover:bg-page" onClick={() => setPosition(event.atSec)}>
              <span className="w-11 tabular-nums text-ink-muted">{mmss(event.atSec)}</span>
              <span className={`mt-1.5 h-2 w-2 flex-none rounded-full ${EVENT_COLOR[event.kind]}`} aria-hidden="true" />
              <span>{event.text}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

export function RecordingPanel({ session }: { session: SessionRecord }) {
  const state = useLoad((api) => api.getRecording(session.id), [session.id]);
  return (
    <aside aria-label="Просмотр записи" className="flex max-w-[460px] flex-[1_1_360px] flex-col gap-3.5 self-start rounded-card border border-line bg-white p-[14px]">
      <h2 className="font-bold">
        Запись · {session.device} · {new Date(session.startedAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
      </h2>
      <StateView state={state}>{(recording) => <Player key={recording.sessionId} recording={recording} />}</StateView>
      <label className="flex flex-col gap-1.5 border-t border-gray-100 pt-3 text-xs text-ink-muted">
        Поиск по тексту на экране записи: когда появлялось слово «ошибка» или номер документа
        <input disabled placeholder="Скоро: распознавание текста в записи" className="h-9 rounded-control border border-line bg-gray-50 px-3 text-sm" />
      </label>
    </aside>
  );
}
