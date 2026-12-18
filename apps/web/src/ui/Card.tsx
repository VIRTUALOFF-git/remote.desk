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
  // Как «Panel» в Service Desk: заголовок отдельной полосой с линией снизу, содержимое — p-4.
  if (!title && !action) {
    return (
      <section aria-label={label} className={`flex flex-col gap-3 rounded-card border border-line bg-white p-4 shadow-card ${className}`}>
        {children}
      </section>
    );
  }
  return (
    <section aria-label={label} className={`flex flex-col rounded-card border border-line bg-white shadow-card ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        {title && <h2 className="flex-1 text-sm font-semibold">{title}</h2>}
        {action}
      </div>
      <div className="flex flex-col gap-3 p-4">{children}</div>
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
  // Как карточка-цифра «Обзора» Service Desk: значок 36px, крупная цифра, подпись и пояснение.
  return (
    <section className="rounded-card border border-line bg-gradient-to-br from-white to-brand-soft/20 p-4 shadow-card">
      {Icon && (
        <span className={`inline-flex h-9 w-9 items-center justify-center rounded-item ${STAT_TONES[tone]}`} aria-hidden="true">
          <Icon size={18} />
        </span>
      )}
      <div className={`${Icon ? "mt-3 " : ""}text-2xl font-semibold leading-none`}>
        {value} {suffix && <span className="text-[13px] font-medium text-ink-muted">{suffix}</span>}
      </div>
      <div className="mt-1 text-[13px] text-ink-muted">{label}</div>
      {hint && <div className="mt-0.5 text-[11.5px] text-ink-muted/80">{hint}</div>}
    </section>
  );
}
