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
    <section aria-label={label} className={`flex flex-col gap-3 rounded-card border border-line bg-white p-[18px] ${className}`}>
      {(title || action) && (
        <div className="flex items-center gap-3">
          {title && <h2 className="flex-1 text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, suffix, hint }: { label: string; value: ReactNode; suffix?: string; hint?: string }) {
  return (
    <Card>
      <div className="text-[13px] text-ink-muted">{label}</div>
      <div className="text-[28px] font-bold leading-none">
        {value} {suffix && <span className="text-[15px] font-medium text-ink-muted">{suffix}</span>}
      </div>
      {hint && <div className="text-xs text-ink-muted">{hint}</div>}
    </Card>
  );
}
