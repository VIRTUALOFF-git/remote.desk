import type { ReactNode } from "react";
import type { Source } from "../api/types";

type Tone = "green" | "blue" | "gray" | "red" | "orange";

const TONES: Record<Tone, string> = {
  green: "bg-brand-soft text-brand-darker",
  blue: "bg-blue-50 text-blue-700",
  gray: "bg-gray-100 text-gray-700",
  red: "bg-red-50 text-red-800",
  orange: "bg-orange-50 text-orange-800",
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${TONES[tone]}`}>{children}</span>;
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
