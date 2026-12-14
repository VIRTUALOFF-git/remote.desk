/** Знак и название сервиса: в меню консоли и на открытых страницах для клиентов. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <div className="grid h-[34px] w-[34px] place-items-center rounded-control bg-brand">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
          <rect x="2" y="4" width="20" height="13" rx="2" />
          <path d="M8 21h8M12 17v4M7 10.5h4M13 10.5h4M15 8.5l2 2-2 2" />
        </svg>
      </div>
      <div>
        <div className="text-[15px] font-bold">VIRTUALOFF</div>
        <div className="text-xs text-ink-muted">Remote</div>
      </div>
    </div>
  );
}
