import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** Кнопка панели с выпадающим списком действий («Вид», «Клавиши», «Ещё»). Esc и щелчок мимо закрывают. */
export function ToolMenu({ label, icon, children }: { label: string; icon: ReactNode; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex min-h-12 min-w-14 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-xs font-medium ${open ? "bg-gray-800 text-white" : "text-gray-300 hover:bg-gray-800 hover:text-white"}`}
      >
        {icon}
        <span className="inline-flex items-center gap-0.5">
          {label}
          <ChevronDown size={12} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div id={listId} role="group" aria-label={label} className="absolute left-0 top-full z-30 mt-1 flex min-w-[240px] flex-col rounded-control border border-gray-700 bg-gray-900 p-1 shadow-2xl">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

interface MenuItemProps {
  readonly label: string;
  /** Пояснение мелким шрифтом под названием. */
  readonly note?: string;
  readonly onClick?: () => void;
  readonly disabled?: boolean;
  /** Почему недоступно — во всплывающей подсказке. */
  readonly hint?: string;
  readonly pressed?: boolean;
  readonly shortcut?: string;
}

export function MenuItem({ label, note, onClick, disabled, hint, pressed, shortcut }: MenuItemProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      title={disabled ? hint : undefined}
      onClick={onClick}
      className="flex items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] text-gray-200 hover:bg-gray-800 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent aria-pressed:text-emerald-300"
    >
      <span className="flex flex-1 flex-col">
        {label}
        {note && <span className="text-[11.5px] text-gray-400">{note}</span>}
      </span>
      {pressed && <span className="text-[11px] text-emerald-300">вкл.</span>}
      {shortcut && <kbd className="rounded border border-gray-700 px-1.5 text-[11px] text-gray-400">{shortcut}</kbd>}
    </button>
  );
}
