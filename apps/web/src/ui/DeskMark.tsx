/** Пометка «из Service Desk» у записей, которые пришли из деска. */
export function DeskBadge({ className = "" }: { className?: string }) {
  return <span className={`whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-ink-muted ${className}`}>из Service Desk</span>;
}

/** Вместо кнопок изменения у записей из деска: меняются только там. */
export function DeskManaged({ className = "" }: { className?: string }) {
  return <span className={`whitespace-nowrap text-[12px] text-ink-muted ${className}`}>Изменяется в Service Desk</span>;
}
