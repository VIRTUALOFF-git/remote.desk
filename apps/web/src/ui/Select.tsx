import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export interface Option {
  readonly value: string;
  readonly label: string;
}

interface SelectProps {
  /** Подпись перед значением: «Клиент: все». */
  readonly label: string;
  readonly value: string;
  readonly options: readonly Option[];
  readonly onChange: (value: string) => void;
  readonly className?: string;
  readonly tone?: "light" | "dark";
  /** Свой текст на кнопке вместо «подпись: значение». */
  readonly buttonText?: string;
  readonly disabled?: boolean;
}

const TONES = {
  light: { button: "border-line bg-white text-ink hover:border-gray-300", menu: "border-line bg-white text-ink", hover: "bg-page", active: "bg-brand-soft text-brand-darker" },
  dark: { button: "border-gray-700 bg-gray-800 text-gray-100 hover:bg-gray-700", menu: "border-gray-700 bg-gray-800 text-gray-100", hover: "bg-gray-700", active: "bg-emerald-900 text-emerald-200" },
};

/** Единая выпадашка консоли (не системный select): кнопка + список, Esc и стрелки работают. */
export function Select({ label, value, options, onChange, className = "", tone = "light", buttonText, disabled }: SelectProps) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value) ?? options[0];
  const styles = TONES[tone];

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Длинный список (время): выбранный стрелками пункт остаётся на виду.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${cursor}`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, cursor, listId]);

  const choose = (option: Option) => {
    onChange(option.value);
    setOpen(false);
  };

  const openList = () => {
    setCursor(Math.max(0, options.indexOf(current)));
    setOpen(true);
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (!open) return;
      event.preventDefault();
      return setOpen(false);
    }
    if (event.key === "Tab") return setOpen(false);
    if (!open && (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      return openList();
    }
    if (!open) return;
    if (event.key === "ArrowDown") setCursor((c) => Math.min(options.length - 1, c + 1));
    else if (event.key === "ArrowUp") setCursor((c) => Math.max(0, c - 1));
    else if (event.key === "Home") setCursor(0);
    else if (event.key === "End") setCursor(options.length - 1);
    else if (event.key === "Enter" || event.key === " ") choose(options[cursor]);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={root} className={`relative ${className}`} onKeyDown={onKey}>
      <button
        type="button"
        disabled={disabled}
        aria-label={buttonText === undefined ? undefined : `${label}: ${buttonText}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${cursor}` : undefined}
        onBlur={(event) => {
          if (!root.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
        }}
        className={`inline-flex min-h-9 w-full items-center gap-2 rounded-control border px-3 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${styles.button}`}
        onClick={() => (open ? setOpen(false) : openList())}
      >
        <span className="truncate">
          {buttonText ?? `${label}: ${current?.value === "" ? current.label.toLowerCase() : current?.label}`}
        </span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className="ml-auto flex-none">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          className={`absolute left-0 top-full z-30 mt-1 max-h-72 min-w-full overflow-auto rounded-control border p-1 shadow-lg ${styles.menu}`}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-[13px] ${
                option.value === value ? `font-semibold ${styles.active}` : index === cursor ? styles.hover : ""
              }`}
              onMouseEnter={() => setCursor(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
            >
              {option.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Варианты «Все» + список значений. Пустая строка означает «все». */
export function withAll(values: readonly string[], allLabel = "Все"): Option[] {
  return [{ value: "", label: allLabel }, ...values.map((v) => ({ value: v, label: v }))];
}
