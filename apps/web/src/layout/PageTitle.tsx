import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Места в шапке (как в Service Desk): слева название страницы, справа её главные кнопки. */
export interface PageTitleSlots {
  readonly title: HTMLElement | null;
  readonly actions: HTMLElement | null;
}

/** null — шапки нет вовсе (тесты, открытые страницы). */
const SlotsContext = createContext<PageTitleSlots | null>(null);

export const PageTitleSlotsProvider = SlotsContext.Provider;

/**
 * Название страницы и пояснение под ним. Внутри консоли встают в шапку,
 * без шапки (тесты, открытые страницы) — показываются прямо на месте.
 */
export function PageTitle({ title, subtitle, actions }: { title: ReactNode; subtitle?: string; actions?: ReactNode }) {
  const slots = useContext(SlotsContext);
  const heading = (
    <div className="min-w-0">
      <h1 className="truncate text-[19px] font-semibold leading-tight">{title}</h1>
      {subtitle && (
        <p className="mt-0.5 truncate text-[13px] text-ink-muted" title={subtitle}>
          {subtitle}
        </p>
      )}
    </div>
  );
  const buttons = actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null;
  if (!slots) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3">
        {heading}
        {buttons}
      </div>
    );
  }
  // Шапка есть, но её места ещё не появились (первая отрисовка) — ждём, чтобы заголовок не мигал.
  if (!slots.title) return null;
  return (
    <>
      {createPortal(heading, slots.title)}
      {buttons && slots.actions && createPortal(buttons, slots.actions)}
    </>
  );
}
