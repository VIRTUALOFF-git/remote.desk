import type { ReactNode } from "react";
import type { Source, Tone } from "../api/types";

export const TONES: Record<Tone, string> = {
  green: "bg-brand-soft text-brand-darker",
  blue: "bg-blue-50 text-blue-700",
  gray: "bg-gray-100 text-gray-700",
  red: "bg-red-50 text-red-800",
  orange: "bg-orange-50 text-orange-800",
};

const DOTS: Record<Tone, string> = {
  green: "bg-brand",
  blue: "bg-blue-500",
  gray: "bg-gray-400",
  red: "bg-red-500",
  orange: "bg-orange-500",
};

/** Овальная метка, как статусы в Service Desk; dot — цветная точка перед текстом («● Недоступно»). */
export function Badge({ tone, dot = false, children }: { tone: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${TONES[tone]}`}>
      {dot && <span className={`h-1.5 w-1.5 flex-none rounded-full ${DOTS[tone]}`} aria-hidden="true" />}
      {children}
    </span>
  );
}

const SOURCES: Record<Source, { tone: Tone; label: string }> = {
  "service-desk": { tone: "green", label: "из Service Desk" },
  own: { tone: "blue", label: "своя" },
  "one-time": { tone: "gray", label: "разовый" },
};

export function SourceBadge({ source }: { source: Source }) {
  const { tone, label } = SOURCES[source];
  return <Badge tone={tone}>{label}</Badge>;
}

export function OnlineDot({ online }: { online: boolean }) {
  return (
    <span
      role="img"
      aria-label={online ? "в сети" : "не в сети"}
      className={`inline-block h-2.5 w-2.5 flex-none rounded-full ${online ? "bg-emerald-500" : "bg-gray-300"}`}
    />
  );
}
