import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { appendSample, barHeights, connectionQuality, type QualityTone } from "../../domain/quality";
import { describeChannel } from "../../domain/viewerBridge";
import type { Viewer } from "./RemoteScreen";

const QUALITY_DOT: Record<QualityTone, string> = { good: "bg-emerald-400", fair: "bg-amber-400", bad: "bg-red-500", unknown: "bg-gray-500" };
const QUALITY_BARS: Record<QualityTone, number> = { good: 4, fair: 3, bad: 1, unknown: 0 };

/** Четыре столбика уровня связи, как на телефоне. */
function SignalBars({ tone }: { tone: QualityTone }) {
  const lit = QUALITY_BARS[tone];
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={i * 4} y={10 - i * 3} width="3" height={4 + i * 3} rx="1" className={i < lit ? "fill-emerald-400" : "fill-gray-600"} />
      ))}
    </svg>
  );
}

/** Задержка за последнюю минуту столбиками; пока замеров нет — подсказка. */
function LatencyGraph({ samples }: { samples: readonly number[] }) {
  if (samples.length === 0) return <p className="text-gray-400">График задержки появится через пару секунд.</p>;
  const heights = barHeights(samples);
  const label = `Задержка за последнюю минуту: от ${Math.min(...samples)} до ${Math.max(...samples)} мс`;
  return (
    <div role="img" aria-label={label} className="flex h-10 items-end gap-px rounded-md bg-[#0B0F17] p-1">
      {heights.map((height, index) => (
        <span key={index} className="w-1 flex-1 rounded-sm bg-emerald-500/80" style={{ height: `${Math.max(height, 6)}%` }} />
      ))}
    </div>
  );
}

const SAMPLE_EVERY_MS = 1000;

/** Замер задержки раз в секунду, пока ПК подключён: последняя минута. Просмотрщик шлёт сводку только при изменениях, поэтому берём последнее значение по таймеру. */
function useLatencySamples(viewer: Viewer): number[] {
  const [samples, setSamples] = useState<number[]>([]);
  const state = viewer.state;
  const connected = state?.phase === "connected";
  const latest = useRef(0);
  latest.current = connected ? (state?.channel?.rttMs ?? 0) : 0;
  useEffect(() => {
    if (!connected) return;
    const take = () => setSamples((list) => (latest.current > 0 ? appendSample(list, latest.current) : list));
    take();
    const timer = window.setInterval(take, SAMPLE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [connected]);
  return samples;
}

/** Закрыть всплывашку по Esc или щелчку мимо. */
function useDismiss(open: boolean, box: RefObject<HTMLDivElement>, close: () => void, closeByKey: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onEvent = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key === "Escape") closeByKey();
      } else if (!box.current?.contains(event.target as Node)) close();
    };
    // Щелчок по экрану клиента (он во фрейме) до страницы не доходит — ловим уход фокуса из окна.
    window.addEventListener("blur", close);
    document.addEventListener("mousedown", onEvent);
    document.addEventListener("keydown", onEvent);
    return () => {
      window.removeEventListener("blur", close);
      document.removeEventListener("mousedown", onEvent);
      document.removeEventListener("keydown", onEvent);
    };
  }, [open, box, close, closeByKey]);
}

/** «Отлично · 24 мс»: щелчок показывает маршрут, кадры, экран клиента, скорость и график задержки. */
export function QualityChip({ viewer }: { viewer: Viewer }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const detailsId = useId();
  const samples = useLatencySamples(viewer);
  const live = viewer.state?.phase === "connected" ? viewer.state : null;
  const channel = live?.channel ?? null;
  const quality = live ? connectionQuality(channel) : { label: "Подключаемся", tone: "unknown" as const };
  const line = channel ? describeChannel(channel) : null;
  const button = useRef<HTMLButtonElement>(null);
  const close = useRef(() => setOpen(false)).current;
  const closeByKey = useRef(() => {
    setOpen(false);
    button.current?.focus();
  }).current;
  useDismiss(open, box, close, closeByKey);

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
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
        <SignalBars tone={quality.tone} />
      </button>
      {open && (
        <div id={detailsId} className="absolute right-0 top-full z-30 mt-1 flex w-[280px] flex-col gap-2.5 rounded-control border border-gray-700 bg-gray-900 p-3 text-xs text-gray-200 shadow-2xl">
          {line && channel ? (
            <>
              <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5">
                <dt className="text-gray-400">Маршрут</dt>
                <dd>{line.route}</dd>
                <dt className="text-gray-400">Задержка</dt>
                <dd>{line.latency}</dd>
                <dt className="text-gray-400">Кадров в секунду</dt>
                <dd>{channel.fps > 0 ? channel.fps : "—"}</dd>
                <dt className="text-gray-400">Экран клиента</dt>
                <dd>{channel.resolution || "—"}</dd>
                <dt className="text-gray-400">Скорость</dt>
                <dd>{line.speed}</dd>
              </dl>
              <LatencyGraph samples={samples} />
            </>
          ) : (
            <p className="text-gray-400">Цифры появятся, когда компьютер подключится.</p>
          )}
        </div>
      )}
    </div>
  );
}
