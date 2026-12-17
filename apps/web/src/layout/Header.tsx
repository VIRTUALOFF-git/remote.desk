import { Search, Zap } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { Button } from "../ui/Button";
import { Select, withAll } from "../ui/Select";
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
  const [query, setQuery] = useState("");
  const search = (event: FormEvent) => {
    event.preventDefault();
    navigate(`/devices?q=${encodeURIComponent(query.trim())}`);
  };
  return (
    <header className="sticky top-0 z-20 flex min-h-[68px] flex-wrap items-center gap-3 border-b border-line bg-white/95 px-6 py-2.5 backdrop-blur">
      <div ref={titleRef} className="min-w-[200px] flex-1" />
      <form role="search" onSubmit={search} className="w-[260px]">
        <label className="relative block">
          <span className="sr-only">Поиск компьютера</span>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Компьютер, ID, пользователь…"
            className="h-10 w-full rounded-control border border-line bg-page pl-9 pr-3 text-sm placeholder:text-gray-400 focus:bg-white"
          />
        </label>
      </form>
      <OrgSwitcher />
      <div ref={actionsRef} className="flex items-center gap-2 empty:hidden" />
      <Button variant="primary" onClick={() => navigate("/quick")}>
        <Zap size={16} aria-hidden="true" />
        Быстрое подключение
      </Button>
    </header>
  );
}
