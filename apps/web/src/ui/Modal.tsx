import { useEffect, useId, useRef, type ReactNode } from "react";

interface ModalProps {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Фокус по Tab ходит по кругу внутри окна и не уходит на страницу за ним. */
function trapFocus(box: HTMLElement | null, event: KeyboardEvent): void {
  const items = box ? [...box.querySelectorAll<HTMLElement>(FOCUSABLE)] : [];
  if (items.length === 0) return;
  const first = items[0];
  const last = items[items.length - 1];
  const inside = box?.contains(document.activeElement) ?? false;
  if (event.shiftKey && (document.activeElement === first || !inside)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
    event.preventDefault();
    first.focus();
  }
}

/** Единое модальное окно консоли: Esc и щелчок по фону закрывают, фокус — внутрь окна. */
export function Modal({ title, onClose, children, footer }: ModalProps) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const keepFocusInside = (event: KeyboardEvent) => trapFocus(box.current, event);
    box.current?.querySelector<HTMLElement>("input, textarea, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      // Esc, уже обработанный выпадашкой внутри окна, окно не закрывает.
      if (event.key === "Escape" && !event.defaultPrevented) closeRef.current();
      if (event.key === "Tab") keepFocusInside(event);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-gray-900/50 p-4" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex w-full max-w-[480px] flex-col gap-4 rounded-card bg-white p-6 text-ink shadow-2xl">
        <h2 id={titleId} className="text-lg font-bold">
          {title}
        </h2>
        {children}
        {footer && <div className="flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}
