/** Знак (тот же, что у Service Desk) и название сервиса: в меню консоли и на открытых страницах для клиентов. */
export function Logo({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <img
        src="/logo.png"
        alt=""
        draggable={false}
        className="h-[30px] w-auto shrink-0 select-none object-contain"
      />
      <div className={compact ? "sr-only" : "min-w-0 leading-tight"}>
        <div className="truncate text-[12.5px] font-bold">VIRTUAL OFFICE</div>
        <div className="truncate text-[11px] text-ink-muted">Remote</div>
      </div>
    </div>
  );
}
