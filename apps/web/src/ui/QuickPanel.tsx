import { X } from "lucide-react";
import type { ReactNode } from "react";
import type { TabItem } from "./TabBar";
import { tabKeyHandler } from "./tabs";

export interface QuickPanelStat {
  readonly value: string;
  readonly label: string;
}

export interface QuickPanelTabs<T extends string> {
  readonly items: readonly TabItem<T>[];
  readonly value: T;
  readonly onChange: (id: T) => void;
  /** Префикс id вкладок: на странице может быть несколько карточек. */
  readonly idPrefix: string;
}

interface QuickPanelProps<T extends string> {
  /** Имя области для экранного диктора; нет — карточка вложена в чужую область (своя рамка снаружи). */
  readonly label?: string;
  readonly title: string;
  /** Номер или ID над заголовком, моноширинным шрифтом. */
  readonly code?: string;
  readonly subtitle?: string;
  readonly icon?: ReactNode;
  readonly badges?: ReactNode;
  readonly onClose?: () => void;
  readonly tabs?: QuickPanelTabs<T>;
  /** Полоса из трёх цифр под вкладками. */
  readonly stats?: readonly QuickPanelStat[];
  /** Закреплённый низ с главными кнопками. */
  readonly footer?: ReactNode;
  readonly className?: string;
  readonly children: ReactNode;
}

/** Внешняя рамка карточки справа от таблицы. */
export const PANEL_SLOT = "flex max-w-[400px] flex-[1_1_340px] flex-col self-start lg:sticky lg:top-20";

/** Быстрый просмотр справа от таблицы — как мини-карточка оборудования в Service Desk. */
export function QuickPanel<T extends string>({ label, title, code, subtitle, icon, badges, onClose, tabs, stats, footer, className = "", children }: QuickPanelProps<T>) {
  const panelId = tabs ? `${tabs.idPrefix}-panel` : undefined;
  const Root = label ? "aside" : "div";
  const frame = label ? `max-w-[400px] flex-[1_1_340px] self-start lg:sticky lg:top-20` : "";
  return (
    <Root aria-label={label} className={`flex flex-col overflow-hidden rounded-xl border border-line bg-white shadow-card ${frame} ${className}`}>
      <div className="flex flex-col gap-1.5 border-b border-line-soft bg-gradient-to-b from-brand-soft/60 to-white px-4 pb-3 pt-3.5">
        <div className="flex items-center gap-2.5">
          {icon && (
            <span className="grid h-[30px] w-[30px] flex-none place-items-center rounded-[9px] bg-brand-soft text-brand-dark" aria-hidden="true">
              {icon}
            </span>
          )}
          {code && <span className="truncate font-mono text-[11.5px] text-ink-muted">{code}</span>}
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Закрыть карточку" className="ml-auto grid h-7 w-7 flex-none place-items-center rounded-lg text-ink-muted hover:bg-page hover:text-ink">
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <h2 className="text-[15px] font-semibold leading-snug">{title}</h2>
        {subtitle && <p className="text-xs text-ink-muted">{subtitle}</p>}
        {badges && <div className="flex flex-wrap gap-1.5">{badges}</div>}
      </div>
      {tabs && (
        <div role="tablist" aria-label={`Разделы: ${title}`} className="flex border-b border-line" onKeyDown={tabKeyHandler(tabs.items.map((t) => t.id), tabs.value, tabs.onChange)}>
          {tabs.items.map((tab) => {
            const active = tab.id === tabs.value;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`${tabs.idPrefix}-tab-${tab.id}`}
                aria-selected={active}
                aria-controls={panelId}
                tabIndex={active ? 0 : -1}
                onClick={() => tabs.onChange(tab.id)}
                className={`-mb-px flex-1 whitespace-nowrap border-b-2 px-2 py-2 text-[12.5px] ${active ? "border-brand font-semibold text-brand-darker" : "border-transparent text-ink-muted hover:text-ink"}`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}
      {stats && stats.length > 0 && (
        <dl className="grid border-b border-line-soft" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
          {stats.map((stat, index) => (
            <div key={stat.label} className={`flex flex-col-reverse items-center py-2.5 ${index > 0 ? "border-l border-line-soft" : ""}`}>
              <dt className="text-[11px] text-ink-muted">{stat.label}</dt>
              <dd className="text-[17px] font-semibold tabular-nums">{stat.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div
        id={panelId}
        role={tabs ? "tabpanel" : undefined}
        aria-labelledby={tabs ? `${tabs.idPrefix}-tab-${tabs.value}` : undefined}
        className="flex flex-col gap-3.5 px-4 py-3.5"
      >
        {children}
      </div>
      {footer && <div className="flex flex-wrap gap-2 border-t border-line-soft px-4 py-3">{footer}</div>}
    </Root>
  );
}

/** Подпись секции внутри карточки: 10.5px заглавными, как в деске. */
export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-[10.5px] font-semibold uppercase tracking-[.07em] text-ink-muted">{title}</h3>
      {children}
    </section>
  );
}

/** Строка «название — значение». */
export function PanelRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5 text-[12.5px]">
      <dt className="flex-none text-ink-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
