export interface PillOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly count?: number;
  /** Класс цветной точки перед подписью, например «bg-emerald-500». */
  readonly dot?: string;
}

/** Строка фильтров-пилюль, как «Все 23 · ● Online 8» в Service Desk. Выбрана одна. */
export function FilterPills<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly PillOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors ${
              active ? "border-brand/50 bg-brand-soft text-brand-darker" : "border-line bg-white text-ink hover:bg-page"
            }`}
          >
            {option.dot && <span className={`h-2 w-2 flex-none rounded-full ${option.dot}`} aria-hidden="true" />}
            {option.label}
            {option.count !== undefined && <span className="tabular-nums text-ink-muted">{option.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
