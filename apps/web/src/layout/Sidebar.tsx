import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState } from "react";
import { NavLink } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { ROLE_LABELS } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { isAdmin } from "../domain/auth";
import { agoLabel } from "../domain/time";
import { Logo } from "../ui/Logo";
import { useNow } from "../ui/useNow";
import { useDevicesVersion } from "./devicesChanged";
import { ADMIN_NAV, MAIN_NAV, type NavItem } from "./navigation";

const COLLAPSED_KEY = "remote.sidebar.collapsed";

function readCollapsed(): boolean {
  try {
    return globalThis.localStorage?.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

function saveCollapsed(collapsed: boolean): void {
  try {
    globalThis.localStorage?.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Хранилище закрыто — меню просто развернётся после перезагрузки.
  }
}

/** Сколько компьютеров ждут разбора; перечитывается, когда их разложили. */
function UnassignedCount({ collapsed }: { collapsed: boolean }) {
  const version = useDevicesVersion();
  const state = useLoad((api) => api.listUnassigned().then((list) => list.length), [version]);
  if (state.status !== "ready" || state.data === 0) return null;
  const place = collapsed ? "absolute right-1 top-0.5 min-w-[16px] text-[10px] leading-4" : "min-w-[20px] text-[11px] leading-5";
  return <span className={`rounded-full bg-orange-500 px-1.5 text-center font-semibold text-white ${place}`}>{state.data}</span>;
}

function NavEntry({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.path}
      end={item.path === "/"}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        `relative flex items-center gap-2.5 rounded-[8px] py-[6px] text-[12.5px] transition-colors ${collapsed ? "justify-center px-0" : "px-3"} ${
          isActive ? "bg-brand-soft font-semibold text-brand-darker" : "text-ink hover:bg-page"
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={16} strokeWidth={1.75} className={`flex-none ${isActive ? "text-brand" : "text-ink-muted"}`} aria-hidden="true" />
          <span className={collapsed ? "sr-only" : "flex-1 truncate"}>{item.label}</span>
          {item.showsUnassigned && <UnassignedCount collapsed={collapsed} />}
          {item.soon && !collapsed && <span className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">скоро</span>}
        </>
      )}
    </NavLink>
  );
}

/** Связан ли сервис с Service Desk и когда была синхронизация. */
function IntegrationStatus({ collapsed }: { collapsed: boolean }) {
  const now = useNow(60_000);
  const state = useLoad((api) => api.getIntegration());
  const integration = state.status === "ready" ? state.data : undefined;
  const connected = integration?.connected ?? false;
  const title = connected ? "Связан с Service Desk" : "Service Desk не подключён";
  const dot = <span className={`h-2 w-2 flex-none rounded-full ${connected ? "bg-emerald-500" : "bg-gray-300"}`} aria-hidden="true" />;
  if (collapsed) {
    return (
      <div className="flex justify-center py-2" title={title} aria-live="polite">
        {dot}
        <span className="sr-only">{title}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 px-3 py-2" aria-live="polite">
      <div className="flex items-center gap-2 text-[13px]">
        {dot}
        {title}
      </div>
      <div className="pl-4 text-xs text-ink-muted">
        {state.status === "loading" && "Проверяем связь…"}
        {state.status === "error" && "Не удалось узнать состояние связи"}
        {integration && (connected && integration.lastSyncAt ? `Синхронизация ${agoLabel(integration.lastSyncAt, now)}` : "Сервис работает сам по себе")}
      </div>
    </div>
  );
}

/** Внизу меню — кто вошёл и кнопка выхода, как в Service Desk. */
function Profile({ collapsed }: { collapsed: boolean }) {
  const { profile, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const signOut = () => {
    setBusy(true);
    // Ошибку выхода не показываем: консоль всё равно забывает вход и ведёт на экран входа.
    logout()
      .catch(() => undefined)
      .finally(() => setBusy(false));
  };
  return (
    <div className={`flex items-center gap-2.5 border-t border-line pt-3 ${collapsed ? "flex-col" : ""}`}>
      <div
        role="img"
        aria-label={profile ? `Профиль: ${profile.name}` : "Профиль"}
        className="grid h-8 w-8 flex-none place-items-center rounded-full bg-brand text-[13px] font-semibold text-white"
      >
        {profile?.initials ?? ""}
      </div>
      {!collapsed && profile && (
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[13px] font-semibold">{profile.name}</div>
          <div className="truncate text-xs text-ink-muted">{ROLE_LABELS[profile.role]}</div>
        </div>
      )}
      <button
        type="button"
        onClick={signOut}
        disabled={busy}
        aria-label="Выйти"
        title="Выйти"
        className="grid h-9 w-9 flex-none place-items-center rounded-control text-ink-muted hover:bg-page hover:text-ink disabled:opacity-50"
      >
        <LogOut size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Sidebar() {
  const admin = isAdmin(useAuth().profile);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    saveCollapsed(next);
  };
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <nav
      aria-label="Разделы"
      className={`sticky top-0 flex h-screen flex-none flex-col gap-0.5 overflow-y-auto [scrollbar-width:thin] border-r border-line bg-white px-2.5 py-3 transition-[width] ${collapsed ? "w-[60px]" : "w-[224px]"}`}
    >
      <Logo compact={collapsed} className={`pb-3 pt-0.5 ${collapsed ? "justify-center" : "px-2"}`} />
      {MAIN_NAV.map((item) => (
        <NavEntry key={item.path} item={item} collapsed={collapsed} />
      ))}
      <div className="mx-2 my-3 h-px bg-line" />
      {ADMIN_NAV.filter((item) => admin || !item.adminOnly).map((item) => (
        <NavEntry key={item.path} item={item} collapsed={collapsed} />
      ))}
      <div className="mt-auto flex flex-col gap-1 pt-4">
        <IntegrationStatus collapsed={collapsed} />
        <button
          type="button"
          onClick={toggle}
          title={collapsed ? "Развернуть меню" : undefined}
          className={`flex items-center gap-2.5 rounded-[8px] py-[6px] text-[12.5px] text-ink hover:bg-page ${collapsed ? "justify-center" : "px-3"}`}
        >
          <Toggle size={16} strokeWidth={1.75} className="text-ink-muted" aria-hidden="true" />
          <span className={collapsed ? "sr-only" : ""}>{collapsed ? "Развернуть меню" : "Свернуть"}</span>
        </button>
        <Profile collapsed={collapsed} />
      </div>
    </nav>
  );
}
