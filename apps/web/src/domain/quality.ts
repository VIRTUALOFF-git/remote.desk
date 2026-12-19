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
