import { tabKeyHandler } from "./tabs";

export interface TabItem<T extends string> {
  readonly id: T;
  readonly label: string;
}

/** Вкладки с подчёркиванием, как «Узлы · Архивы · Базы 1С» в Service Desk. Панель — элемент с id `${idPrefix}-panel`. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix,
}: {
  label: string;
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  idPrefix: string;
}) {
  const ids = tabs.map((tab) => tab.id);
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line" onKeyDown={tabKeyHandler(ids, value, onChange)}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.id}`}
            aria-selected={active}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`-mb-px whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[14px] font-medium transition-colors ${
              active ? "border-brand text-brand" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
