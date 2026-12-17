import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function Card({
  title,
  action,
  children,
  className = "",
  label,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Имя области для экранного диктора (section становится region). */
  label?: string;
}) {
  return (
    <section aria-label={label} className={`flex flex-col gap-3 rounded-card border border-line bg-white p-[14px] shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${className}`}>
      {(title || action) && (
        <div className="flex items-center gap-3">
          {title && <h2 className="flex-1 text-[14px] font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** Цветной квадрат со значком в карточке-цифре — как в Service Desk. */
const STAT_TONES = {
  brand: "bg-brand-soft text-brand",
  blue: "bg-blue-50 text-blue-600",
  orange: "bg-orange-50 text-orange-600",
  red: "bg-red-50 text-red-600",
  violet: "bg-violet-50 text-violet-600",
} as const;

export type StatTone = keyof typeof STAT_TONES;

export function Stat({
  label,
  value,
  suffix,
  hint,
  icon: Icon,
  tone = "brand",
}: {
  label: string;
  value: ReactNode;
  suffix?: string;
  hint?: string;
  icon?: LucideIcon;
  tone?: StatTone;
}) {
  return (
    <Card>
      {Icon && (
        <span className={`grid h-8 w-8 place-items-center rounded-[10px] ${STAT_TONES[tone]}`} aria-hidden="true">
          <Icon size={17} strokeWidth={1.75} />
        </span>
      )}
      <div className="text-[22px] font-semibold leading-none">
        {value} {suffix && <span className="text-[13px] font-medium text-ink-muted">{suffix}</span>}
      </div>
      <div>
        <div className="text-[13px] text-ink">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-ink-muted">{hint}</div>}
      </div>
    </Card>
  );
}
