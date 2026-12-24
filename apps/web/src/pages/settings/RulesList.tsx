import { useState } from "react";
import { type RulesOverview, orderOrgs, rulesSummary } from "../../domain/rules";
import { Badge } from "../../ui/Badge";

interface RulesListProps {
  readonly overview: RulesOverview;
  /** id клиента; null — «По умолчанию». */
  readonly selected: string | null;
  readonly onSelect: (organizationId: string | null) => void;
}

function Row({ title, summary, own = false, active, onClick }: { title: string; summary: string; own?: boolean; active: boolean; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={`flex w-full items-center gap-2 rounded-item border px-3 py-2 text-left ${active ? "border-brand/50 bg-brand-soft/50" : "border-line bg-white hover:bg-page"}`}
      >
        <span className="min-w-0 flex-1">
          <b className="block truncate text-[13px]">{title}</b>
          <span className="block truncate text-xs text-ink-muted">{summary}</span>
        </span>
        {own && <Badge tone="green">свои правила</Badge>}
      </button>
    </li>
  );
}

/** Поиск и список: «По умолчанию», ниже клиенты — со своими правилами выше. Рассчитан на сотни клиентов. */
export function RulesList({ overview, selected, onSelect }: RulesListProps) {
  const [query, setQuery] = useState("");
  const orgs = orderOrgs(overview.organizations, query);
  return (
    <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-2">
      <input
        type="search"
        aria-label="Найти клиента"
        placeholder="Найти клиента"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="h-10 rounded-control border border-line px-3 text-sm focus:border-brand focus:outline-none"
      />
      <ul aria-label="Клиенты" className="flex max-h-[560px] flex-col gap-1 overflow-y-auto p-0.5">
        <Row title="По умолчанию" summary={rulesSummary(overview.defaults)} active={selected === null} onClick={() => onSelect(null)} />
        {orgs.map((org) => (
          <Row key={org.id} title={org.name} summary={rulesSummary(org.rules)} own={org.own} active={org.id === selected} onClick={() => onSelect(org.id)} />
        ))}
      </ul>
      {orgs.length === 0 && <p className="px-1 text-[13px] text-ink-muted">{query.trim() ? "Такого клиента нет" : "Клиентов пока нет"}</p>}
    </div>
  );
}
