interface ToggleProps {
  readonly checked: boolean;
  readonly label: string;
  readonly onChange: (checked: boolean) => void;
  readonly disabled?: boolean;
}

/** Переключатель «вкл/выкл» в стиле Service Desk. */
export function Toggle({ checked, label, onChange, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex min-h-9 items-center gap-3 text-left text-sm disabled:opacity-60"
    >
      <span className={`relative h-5 w-9 flex-none rounded-full transition-colors ${checked ? "bg-brand" : "bg-gray-300"}`} aria-hidden="true">
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </span>
      <span>{label}</span>
    </button>
  );
}
