import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useApi, useLoad } from "../api/ApiContext";
import { ROLE_LABELS, type Integration } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { isAdmin } from "../domain/auth";
import { agoLabel } from "../domain/time";
import { Logo } from "../ui/Logo";
import { useNow } from "../ui/useNow";
import { useDevicesVersion } from "./devicesChanged";
import { useIntegrationVersion } from "./integrationChanged";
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
  if (collapsed) return <span className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-[#ff6b35]" aria-label={`${state.data} ждут разбора`} />;
  return (
    <span className="inline-flex h-[17px] min-w-[17px] flex-none items-center justify-center rounded-full bg-[#ff6b35] px-[4px] text-[10px] font-semibold leading-none text-white">
      {state.data}
    </span>
  );
}

function NavEntry({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.path}
      end={item.path === "/"}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) =>
        `relative flex h-9 w-full items-center rounded-item text-[13px] transition-colors ${collapsed ? "justify-center px-0" : "gap-3 px-3"} ${
          isActive ? "bg-brand-soft font-semibold text-brand-darker" : "font-medium text-ink-muted hover:bg-page hover:text-ink"
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon size={18} strokeWidth={1.75} className={`flex-none ${isActive ? "text-brand" : "text-ink-muted"}`} aria-hidden="true" />
          <span className={collapsed ? "sr-only" : "flex-1 truncate text-left leading-none"}>{item.label}</span>
          {item.showsUnassigned && <UnassignedCount collapsed={collapsed} />}
          {item.soon && !collapsed && <span className="text-[9px] font-semibold uppercase tracking-wide text-gray-400">скоро</span>}
        </>
      )}
    </NavLink>
  );
}

/** Дольше этого без обмена связка считается потерянной. */
const STALE_MS = 15 * 60_000;

/** Как часто меню перечитывает состояние связки. */
const REFRESH_MS = 60_000;

type IntegrationState = { status: "loading" } | { status: "ready"; data: Integration } | { status: "error" };

/**
 * Состояние связки, перечитываемое раз в минуту и после включения в настройках.
 * Меню живёт всё время работы консоли, поэтому при повторных запросах прошлые данные остаются на экране.
 */
function useIntegrationState(now: number): IntegrationState {
  const api = useApi();
  const tick = Math.floor(now / REFRESH_MS);
  const version = useIntegrationVersion();
  const [state, setState] = useState<IntegrationState>({ status: "loading" });
  useEffect(() => {
    let active = true;
    api.getIntegration().then(
      (data) => active && setState({ status: "ready", data }),
      // Ошибка повторного запроса не стирает последние известные данные.
      () => active && setState((prev) => (prev.status === "ready" ? prev : { status: "error" })),
    );
    return () => {
      active = false;
    };
  }, [api, tick, version]);
  return state;
}

/** Связан ли сервис с Service Desk и когда была синхронизация. */
export function IntegrationStatus({ collapsed }: { collapsed: boolean }) {
  const now = useNow(REFRESH_MS);
  const state = useIntegrationState(now);
  const integration = state.status === "ready" ? state.data : undefined;
  const enabled = integration?.enabled ?? false;
  const stale = enabled && (integration?.lastSyncAt === undefined || now - integration.lastSyncAt > STALE_MS);
  const title = !enabled ? "Service Desk не подключён" : stale ? "Нет связи с Service Desk" : "Связан с Service Desk";
  const dotColor = !enabled ? "bg-gray-300" : stale ? "bg-amber-500" : "bg-emerald-500";
  const dot = <span className={`h-2 w-2 flex-none rounded-full ${dotColor}`} aria-hidden="true" />;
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
        {integration && (enabled && integration.lastSyncAt ? `Синхронизация ${agoLabel(integration.lastSyncAt, now)}` : "Сервис работает сам по себе")}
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
    <div className={`-mx-3 flex items-center gap-2.5 border-t border-line px-3 py-3 ${collapsed ? "flex-col" : ""}`}>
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
          <div className="truncate text-[11px] text-ink-muted">{ROLE_LABELS[profile.role]}</div>
        </div>
      )}
      <button
        type="button"
        onClick={signOut}
        disabled={busy}
        aria-label="Выйти"
        title="Выйти"
        className="grid h-8 w-8 flex-none place-items-center rounded-control text-ink-muted hover:bg-page hover:text-ink disabled:opacity-50"
      >
        <LogOut size={17} aria-hidden="true" />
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
      className={`sticky top-0 flex h-screen flex-none flex-col gap-0.5 overflow-y-auto overflow-x-hidden border-r border-line bg-white pb-0 pt-0 transition-[width] duration-200 ${collapsed ? "w-16" : "w-[244px]"}`}
    >
      <Logo compact={collapsed} className={`pb-3 pt-4 ${collapsed ? "justify-center px-2" : "px-4"}`} />
      <div className={`flex flex-col gap-0.5 pt-1.5 ${collapsed ? "px-2" : "px-3"}`}>
      {MAIN_NAV.map((item) => (
        <NavEntry key={item.path} item={item} collapsed={collapsed} />
      ))}
      <div className="mx-1 my-2 h-px bg-line" />
      {ADMIN_NAV.filter((item) => admin || !item.adminOnly).map((item) => (
        <NavEntry key={item.path} item={item} collapsed={collapsed} />
      ))}
      </div>
      <div className={`mt-auto flex flex-col gap-1 pt-3 ${collapsed ? "px-2" : "px-3"}`}>
        <IntegrationStatus collapsed={collapsed} />
        <button
          type="button"
          onClick={toggle}
          title={collapsed ? "Развернуть меню" : undefined}
          className={`flex h-8 w-full items-center rounded-item text-[12px] font-medium text-ink-muted transition-colors hover:bg-page hover:text-ink ${collapsed ? "justify-center" : "gap-3 px-3"}`}
        >
          <Toggle size={18} strokeWidth={1.75} className="text-ink-muted" aria-hidden="true" />
          <span className={collapsed ? "sr-only" : ""}>{collapsed ? "Развернуть меню" : "Свернуть"}</span>
        </button>
        <Profile collapsed={collapsed} />
      </div>
    </nav>
  );
}
