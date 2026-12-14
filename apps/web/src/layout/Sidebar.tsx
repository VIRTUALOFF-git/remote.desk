import { NavLink } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { useAuth } from "../auth/AuthContext";
import { isAdmin } from "../domain/auth";
import { agoLabel } from "../domain/time";
import { useNow } from "../ui/useNow";
import { useDevicesVersion } from "./devicesChanged";
import { ADMIN_NAV, MAIN_NAV, type NavItem } from "./navigation";

function Logo() {
  return (
    <div className="flex items-center gap-2.5 px-3 pb-5 pt-1">
      <div className="grid h-[34px] w-[34px] place-items-center rounded-control bg-brand">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
          <rect x="2" y="4" width="20" height="13" rx="2" />
          <path d="M8 21h8M12 17v4M7 10.5h4M13 10.5h4M15 8.5l2 2-2 2" />
        </svg>
      </div>
      <div>
        <div className="text-[15px] font-bold">VIRTUALOFF</div>
        <div className="text-xs text-ink-muted">Remote</div>
      </div>
    </div>
  );
}

/** Сколько компьютеров ждут разбора; перечитывается, когда их разложили. */
function UnassignedCount() {
  const version = useDevicesVersion();
  const state = useLoad((api) => api.listUnassigned().then((list) => list.length), [version]);
  if (state.status !== "ready" || state.data === 0) return null;
  return <span className="rounded-full bg-brand px-1.5 text-[11px] font-semibold leading-[18px] text-white">{state.data}</span>;
}

function NavEntry({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.path}
      end={item.path === "/"}
      className={({ isActive }) =>
        `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${
          isActive ? "bg-brand-soft font-semibold text-brand-darker" : "text-ink-muted hover:bg-gray-100 hover:text-ink"
        }`
      }
    >
      <span className="flex-1">{item.label}</span>
      {item.showsUnassigned && <UnassignedCount />}
      {item.soon && <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">скоро</span>}
    </NavLink>
  );
}

/** Нижняя строка меню: связан ли сервис с Service Desk и когда была синхронизация. */
function IntegrationStatus() {
  const now = useNow(60_000);
  const state = useLoad((api) => api.getIntegration());
  const integration = state.status === "ready" ? state.data : undefined;
  const connected = integration?.connected ?? false;
  return (
    <div className="mt-auto flex flex-col gap-1.5 rounded-xl border border-line p-3" aria-live="polite">
      <div className="flex items-center gap-2 text-[13px]">
        <span className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-gray-300"}`} aria-hidden="true" />
        {connected ? "Связан с Service Desk" : "Service Desk не подключён"}
      </div>
      <div className="text-xs text-ink-muted">
        {state.status === "loading" && "Проверяем связь…"}
        {state.status === "error" && "Не удалось узнать состояние связи"}
        {integration && (connected && integration.lastSyncAt ? `Синхронизация ${agoLabel(integration.lastSyncAt, now)}` : "Сервис работает сам по себе")}
      </div>
    </div>
  );
}

export function Sidebar() {
  const admin = isAdmin(useAuth().profile);
  return (
    <nav aria-label="Разделы" className="flex w-[232px] flex-none flex-col gap-0.5 border-r border-line bg-white px-3 py-5">
      <Logo />
      {MAIN_NAV.map((item) => (
        <NavEntry key={item.path} item={item} />
      ))}
      <div className="mx-2 my-3 h-px bg-line" />
      {ADMIN_NAV.filter((item) => admin || !item.adminOnly).map((item) => (
        <NavEntry key={item.path} item={item} />
      ))}
      <IntegrationStatus />
    </nav>
  );
}
