import type { ViewerChannel } from "./viewerBridge";

export type QualityTone = "good" | "fair" | "bad" | "unknown";

export interface Quality {
  readonly label: string;
  readonly tone: QualityTone;
}

/** Задержка и плавность, с которых работать уже неудобно. */
const GOOD_RTT_MS = 60;
const FAIR_RTT_MS = 150;
const GOOD_FPS = 20;
const FAIR_FPS = 10;

/** Оценка связи одним словом для значка на панели окна сеанса. */
export function connectionQuality(channel: ViewerChannel | null): Quality {
  if (!channel) return { label: "Нет связи", tone: "unknown" };
  if (channel.rttMs <= 0 && channel.fps <= 0) return { label: "Замеряем", tone: "unknown" };
  if (channel.rttMs > FAIR_RTT_MS || channel.fps < FAIR_FPS) return { label: "Слабо", tone: "bad" };
  if (channel.rttMs > GOOD_RTT_MS || channel.fps < GOOD_FPS) return { label: "Хорошо", tone: "fair" };
  return { label: "Отлично", tone: "good" };
}

/** Сколько замеров задержки хранить: просмотрщик шлёт сводку раз в секунду — это последняя минута. */
export const LATENCY_SAMPLES = 60;

/** Добавить замер задержки; пустые (0) не считаем, старые выбрасываем. */
export function appendSample(samples: readonly number[], rttMs: number, limit = LATENCY_SAMPLES): number[] {
  if (!(rttMs > 0)) return [...samples];
  return [...samples, rttMs].slice(-limit);
}

/** Высоты столбиков графика в процентах от худшего замера. */
export function barHeights(samples: readonly number[]): number[] {
  const worst = Math.max(...samples, 1);
  return samples.map((value) => Math.round((value / worst) * 100));
}
