import { Search, Zap } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { Button } from "../ui/Button";
import { Select, withAll } from "../ui/Select";
import { CommandPalette, useCommandShortcut } from "./CommandPalette";
import { useOrg } from "./OrgContext";

function OrgSwitcher() {
  const [org, setOrg] = useOrg();
  const state = useLoad((api) => api.getOverview().then((o) => o.organizations.map((x) => x.name)));
  const names = state.status === "ready" ? state.data : [];
  return (
    <Select
      label="Организация"
      value={org}
      options={withAll(names, "Все организации")}
      onChange={setOrg}
      buttonText={org || `Все организации · ${names.length}`}
      className="w-[220px] flex-none"
    />
  );
}

/** Шапка как в Service Desk: слева название страницы (его ставит PageTitle), справа поиск, организация и главные кнопки. */
export function Header({ titleRef, actionsRef }: { titleRef: (el: HTMLElement | null) => void; actionsRef: (el: HTMLElement | null) => void }) {
  const navigate = useNavigate();
  const [searching, setSearching] = useState(false);
  useCommandShortcut(() => setSearching((open) => !open));
  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center gap-4 border-b border-line bg-white px-5 py-2.5 backdrop-blur">
      <div ref={titleRef} className="min-w-[200px] flex-1" />
      <button
        type="button"
        onClick={() => setSearching(true)}
        aria-label="Найти компьютер, клиента или раздел (Ctrl K)"
        className="flex h-9 w-[260px] items-center gap-2 rounded-control border border-line bg-page px-3 text-left text-sm text-gray-400 hover:border-gray-300"
      >
        <Search size={16} className="flex-none text-ink-muted" aria-hidden="true" />
        <span className="flex-1 truncate">Компьютер, клиент, ID…</span>
        <kbd className="rounded-[5px] border border-line bg-white px-1.5 text-[11px] text-ink-muted">Ctrl K</kbd>
      </button>
      {searching && <CommandPalette onClose={() => setSearching(false)} />}
      <OrgSwitcher />
      <div ref={actionsRef} className="flex items-center gap-2 empty:hidden" />
      <Button variant="primary" onClick={() => navigate("/quick")}>
        <Zap size={16} aria-hidden="true" />
        Быстрое подключение
      </Button>
    </header>
  );
}
