import { Activity, History, Monitor } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { DeviceDetails, Overview, Route } from "../api/types";
import { ACCESS_LABELS, ACTION_LABELS, countByStatus, deviceAction, filterDevices, lastSeenLabel, onlinePercent, type AccessMode, type Device, type DeviceStatus } from "../domain/devices";
import { FilterPills } from "../ui/FilterPills";
import { plural } from "../domain/plural";
import { announceDevicesChanged, useDevicesVersion } from "../layout/devicesChanged";
import { useOrg } from "../layout/OrgContext";
import { Badge } from "../ui/Badge";
import { Button, ChipToggle } from "../ui/Button";
import { Card } from "../ui/Card";
import { PANEL_SLOT, PanelRow, PanelSection, QuickPanel } from "../ui/QuickPanel";
import { Select, withAll } from "../ui/Select";
import { StateView } from "../ui/StateView";
import { useNow } from "../ui/useNow";
import { ConnectCard } from "./ConnectCard";
import { cmdbShortLabel } from "../domain/cmdb";
import { DeviceConsentBlock } from "./DeviceConsentBlock";
import { DeviceCmdbBlock } from "./devices/DeviceCmdbBlock";
import { DeleteDeviceModal, EditDeviceById, EditDeviceModal } from "./devices/DeviceEditModals";
import { useOptionalAuth } from "../auth/AuthContext";
import { isAdmin } from "../domain/auth";
import { DEVICE_LOCKED, NEEDS_SERVICE, sessionPath } from "./common";
import { PageTitle } from "../layout/PageTitle";
import { sortRows, type SortAccessors } from "../domain/sort";
import { SortHeader, useSort } from "../ui/SortHeader";

const ACCESS_TONE = { unattended: "green", consent: "blue", "view-only": "gray" } as const satisfies Record<AccessMode, string>;

const ROUTE_LABEL: Record<Route, string> = { p2p: "Напрямую (P2P)", turn: "Через ретранслятор", none: "Не в сети" };

function AccessBadge({ access }: { access: AccessMode }) {
  return <Badge tone={ACCESS_TONE[access]}>{ACCESS_LABELS[access]}</Badge>;
}

function routeText(device: DeviceDetails): string {
  if (!device.online) return "Не в сети — можно разбудить";
  return device.latencyMs ? `${ROUTE_LABEL[device.route]}, ${device.latencyMs} мс` : ROUTE_LABEL[device.route];
}

/** Подсказка, почему ПК нельзя удалить; undefined — можно. Решает сервис, здесь — только показать. */
function useRemovalLock(device: Device): string | undefined {
  const admin = isAdmin(useOptionalAuth()?.profile);
  return device.protected && !admin ? DEVICE_LOCKED : undefined;
}

type CardDialog = "edit" | "delete" | null;

type CardTab = "details" | "sessions";

const MonitorIcon = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="2" y="4" width="20" height="13" rx="2" />
    <path d="M8 21h8M12 17v4" />
  </svg>
);

function DeviceDetailsTab({ device }: { device: DeviceDetails }) {
  return (
    <>
      <PanelSection title="Связь">
        <dl>
          <PanelRow label="ID устройства">
            <span className="tabular-nums">{device.id}</span>
          </PanelRow>
          <PanelRow label="Канал">{routeText(device)}</PanelRow>
          <PanelRow label="IP в сети">{device.ip ?? "—"}</PanelRow>
        </dl>
      </PanelSection>
      <PanelSection title="Система">
        <dl>
          <PanelRow label="ОС">{device.os}</PanelRow>
          <PanelRow label="Агент">{device.agent}</PanelRow>
        </dl>
      </PanelSection>
      <DeviceCmdbBlock device={device} />
      {device.consent && <DeviceConsentBlock deviceId={device.id} initial={device.consent} />}
      {device.fileBan === "denied" && <p className="text-[13px] text-ink-muted">Передача файлов запрещена правилами клиента</p>}
      {device.fileBan === "unconfirmed" && (
        <p role="status" className="rounded-control bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          Передача файлов запрещена правилами, но сервер соединения этого ещё не подтвердил
        </p>
      )}
      {device.fileBan === "update-program" && (
        <p role="status" className="rounded-control bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          Запрет файлов не действует: обновите программу на этом компьютере
        </p>
      )}
      <PanelSection title="Открытая заявка">
        {device.ticket ? (
          <div className="rounded-control border border-line px-2.5 py-2 text-[12.5px]">
            <span className="text-ink-muted">#{device.ticket.id}</span> {device.ticket.title}
          </div>
        ) : (
          <p className="text-[12.5px] text-ink-muted">Открытых заявок нет</p>
        )}
      </PanelSection>
    </>
  );
}

function DeviceSessionsTab({ device }: { device: DeviceDetails }) {
  if (device.recent.length === 0) return <p className="text-[12.5px] text-ink-muted">Сеансов ещё не было</p>;
  return (
    <ul className="flex flex-col">
      {device.recent.map((s) => (
        <li key={`${s.when}-${s.engineer}`} className="flex justify-between gap-3 border-b border-line-soft py-2 text-[12.5px] last:border-0">
          <span>
            {s.when} · {s.engineer}
          </span>
          <span className="text-ink-muted">
            {s.durationMin} мин{s.recorded ? " · запись" : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DeviceCardBody({ device, onClose }: { device: DeviceDetails; onClose: () => void }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<CardDialog>(null);
  const [tab, setTab] = useState<CardTab>("details");
  const changed = () => {
    setDialog(null);
    announceDevicesChanged();
  };
  const locked = useRemovalLock(device);
  const offline = device.online ? undefined : "Компьютер не в сети";
  const minutes = device.recent.reduce((sum, s) => sum + s.durationMin, 0);
  return (
    <QuickPanel
      onClose={onClose}
      icon={MonitorIcon}
      code={`ID ${device.id}`}
      title={device.name}
      subtitle={`${device.org} · ${device.user}`}
      badges={
        <>
          <Badge tone={device.online ? "green" : "gray"} dot>
            {device.online ? (device.busy ? "в сеансе" : "в сети") : "не в сети"}
          </Badge>
          <AccessBadge access={device.access} />
        </>
      }
      tabs={{
        items: [
          { id: "details", label: "Детали" },
          { id: "sessions", label: `Сеансы (${device.recent.length})` },
        ],
        value: tab,
        onChange: setTab,
        idPrefix: "device-card",
      }}
      stats={[
        { value: String(device.recent.length), label: plural(device.recent.length, ["сеанс", "сеанса", "сеансов"]) },
        { value: String(minutes), label: "минут" },
        { value: device.online && device.latencyMs ? String(device.latencyMs) : "—", label: "мс задержка" },
      ]}
      footer={
        <>
          <Button variant="primary" className="min-h-9 flex-1" disabled={!device.online || device.access === "view-only"} title={offline} onClick={() => navigate(sessionPath(device.id))}>
            Управлять
          </Button>
          <Button className="min-h-9" disabled={!device.online} title={offline} onClick={() => navigate(sessionPath(device.id, "view"))}>
            Только смотреть
          </Button>
          <Button className="min-h-9" onClick={() => setDialog("edit")}>
            Изменить
          </Button>
          <Button className="min-h-9 text-red-700" disabled={locked !== undefined} title={locked} onClick={() => setDialog("delete")}>
            Удалить
          </Button>
        </>
      }
    >
      {tab === "details" ? <DeviceDetailsTab device={device} /> : <DeviceSessionsTab device={device} />}
      {dialog === "edit" && <EditDeviceModal device={device} onClose={() => setDialog(null)} onSaved={changed} />}
      {dialog === "delete" && <DeleteDeviceModal device={device} onClose={() => setDialog(null)} onDeleted={changed} />}
    </QuickPanel>
  );
}

function DeviceCard({ id, onClose }: { id: string; onClose: () => void }) {
  const version = useDevicesVersion();
  const state = useLoad((api) => api.getDevice(id), [id, version]);
  // Рамка карточки одна и та же, пока данные грузятся и после: меняется только содержимое.
  return (
    <aside aria-label="Карточка устройства" className={PANEL_SLOT}>
      {state.status === "ready" ? (
        <DeviceCardBody key={id} device={state.data} onClose={onClose} />
      ) : (
        <div className="rounded-xl border border-line bg-white p-4 shadow-card">
          <StateView state={state}>{() => null}</StateView>
        </div>
      )}
    </aside>
  );
}

function DeviceRow({ device, selected, now, onSelect }: { device: Device; selected: boolean; now: number; onSelect: () => void }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<CardDialog>(null);
  const changed = () => {
    setDialog(null);
    announceDevicesChanged();
  };
  const locked = useRemovalLock(device);
  const action = deviceAction(device);
  const dot = !device.online ? "bg-gray-300" : device.busy ? "bg-amber-500" : "bg-emerald-500";
  return (
    <tr
      className={`cursor-pointer ${selected ? "bg-brand-soft/60 shadow-[inset_3px_0_0_rgb(var(--brand))]" : "hover:bg-gray-50"}`}
      // Щелчок в любом месте строки выбирает ПК; щелчки внутри открытого окна строку не трогают.
      onClick={(event) => {
        if (!(event.target as Element).closest("[role=dialog]")) onSelect();
      }}
    >
      <td className="py-2.5 pl-4">
        <button type="button" aria-pressed={selected} className="flex items-center gap-2.5 text-left">
          <span className={`h-2.5 w-2.5 flex-none rounded-full ${dot}`} aria-hidden="true" />
          <span>
            <b>{device.name}</b>
            <span className="block text-xs tabular-nums text-ink-muted">ID {device.id}</span>
            {device.cmdb && <span className="block text-xs text-ink-muted">{cmdbShortLabel(device.cmdb)}</span>}
          </span>
        </button>
      </td>
      <td>
        {device.org}
        <span className="block text-xs text-ink-muted">{device.user}</span>
      </td>
      <td className="text-[13px] text-ink-muted">{device.os}</td>
      <td>
        <AccessBadge access={device.access} />
      </td>
      <td className="text-[13px] text-ink-muted">{device.busy ? "в сеансе" : lastSeenLabel(device, now)}</td>
      <td className="whitespace-nowrap pr-4 text-right">
        <Button
          className="mr-1.5 min-h-[34px] px-2.5"
          title="Изменить"
          aria-label={`Изменить: ${device.name}`}
          onClick={() => setDialog("edit")}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
          </svg>
        </Button>
        <Button
          className="mr-1.5 min-h-[34px] px-2.5 text-red-700"
          disabled={locked !== undefined}
          title={locked ?? "Удалить"}
          aria-label={`Удалить: ${device.name}`}
          onClick={() => setDialog("delete")}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
          </svg>
        </Button>
        {dialog === "edit" && <EditDeviceById deviceId={device.id} onClose={() => setDialog(null)} onSaved={changed} />}
        {dialog === "delete" && <DeleteDeviceModal device={device} onClose={() => setDialog(null)} onDeleted={changed} />}
        <Button
          variant="primary"
          className="min-h-[34px]"
          disabled={action === "wake"}
          title={action === "wake" ? NEEDS_SERVICE : undefined}
          aria-label={`${ACTION_LABELS[action]}: ${device.name}`}
          onClick={() => navigate(sessionPath(device.id))}
        >
          {ACTION_LABELS[action]}
        </Button>
      </td>
    </tr>
  );
}

type DeviceSortKey = "name" | "org" | "os" | "access" | "seen";

/** В сети — «свежее всех», остальные — по времени последней связи. */
const DEVICE_SORT: SortAccessors<Device, DeviceSortKey> = {
  name: (d) => d.name,
  org: (d) => d.org,
  os: (d) => d.os,
  access: (d) => ACCESS_LABELS[d.access],
  seen: (d) => (d.online ? Number.MAX_SAFE_INTEGER : d.lastSeen),
};

interface TableProps {
  readonly devices: Device[];
  readonly now: number;
  /** Выбор хранит страница: после правки список перечитывается, а карточка остаётся той же. */
  readonly selectedId: string | null;
  readonly onSelect: (id: string | null) => void;
}

function DeviceTable({ devices, now, selectedId, onSelect: setSelectedId }: TableProps) {
  const [params] = useSearchParams();
  const [org, setOrg] = useOrg();
  const [team, setTeam] = useState("");
  const [status, setStatus] = useState<DeviceStatus>("all");
  const [sort, onSort] = useSort<DeviceSortKey>();
  const [unattendedOnly, setUnattendedOnly] = useState(false);
  const [query, setQuery] = useState(params.get("q") ?? "");

  const orgs = useMemo(() => [...new Set(devices.map((d) => d.org))].sort(), [devices]);
  const teams = useMemo(() => [...new Set(devices.map((d) => d.team))].sort(), [devices]);
  const beforeStatus = filterDevices(devices, { org, team, unattendedOnly, query });
  const counts = countByStatus(beforeStatus);
  const shown = sortRows(filterDevices(beforeStatus, { status }), sort, DEVICE_SORT);
  // Карточка открывается только щелчком; выбранный ПК удалили или скрыли фильтром — карточку прячем.
  const selected = shown.some((d) => d.id === selectedId) ? selectedId : null;

  return (
    <div className="flex flex-wrap items-start gap-5">
      <section aria-label="Список устройств" className="min-w-0 flex-[999_1_640px] overflow-hidden rounded-card border border-line bg-white">
        <div className="flex flex-wrap items-center gap-2 p-4">
          <Select label="Клиент" value={org} options={withAll(orgs)} onChange={setOrg} className="w-48" />
          <Select label="Команда" value={team} options={withAll(teams)} onChange={setTeam} className="w-48" />
          <ChipToggle pressed={unattendedOnly} onToggle={() => setUnattendedOnly((v) => !v)}>Без присмотра</ChipToggle>
          <label className="ml-auto">
            <span className="sr-only">Поиск устройства</span>
            <input
              type="search"
              placeholder="Имя, пользователь или ID"
              className="h-9 w-56 rounded-control border border-line bg-white px-3 text-sm"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="flex w-full flex-wrap items-center gap-3">
            <FilterPills
              label="Состояние"
              value={status}
              onChange={setStatus}
              options={[
                { value: "all", label: "Все", count: counts.all },
                { value: "online", label: "В сети", count: counts.online, dot: "bg-emerald-500" },
                { value: "offline", label: "Не в сети", count: counts.offline, dot: "bg-gray-400" },
              ]}
            />
          <span className="ml-auto text-[13px] text-ink-muted">
            {shown.length} {plural(shown.length, ["устройство", "устройства", "устройств"])} · нажмите строку
          </span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table min-w-[900px]">
            <thead>
              <tr>
                <SortHeader label="Компьютер" column="name" sort={sort} onSort={onSort} />
                <SortHeader label="Клиент · пользователь" column="org" sort={sort} onSort={onSort} />
                <SortHeader label="Система" column="os" sort={sort} onSort={onSort} />
                <SortHeader label="Доступ" column="access" sort={sort} onSort={onSort} />
                <SortHeader label="Был в сети" column="seen" sort={sort} onSort={onSort} />
                <th>
                  <span className="sr-only">Действия</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((device) => (
                <DeviceRow key={device.id} device={device} selected={device.id === selected} now={now} onSelect={() => setSelectedId(device.id)} />
              ))}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">Ничего не найдено</p>}
      </section>
      {selected && <DeviceCard id={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function SummaryTiles({ overview }: { overview: Overview }) {
  const navigate = useNavigate();
  const percent = onlinePercent(overview.devicesOnline, overview.devicesTotal);
  const live = overview.live.length;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
      <ConnectCard />
      <Card>
        <div className="flex items-center gap-3">
          <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-brand-soft text-brand" aria-hidden="true">
            <Monitor size={17} strokeWidth={1.75} />
          </span>
          <div className="text-[13px] text-ink">Агенты в сети</div>
        </div>
        <div className="text-[22px] font-semibold leading-none">
          {overview.devicesOnline} <span className="text-base font-medium text-ink-muted">из {overview.devicesTotal}</span>
        </div>
        <div className="h-1.5 rounded-full bg-gray-100" role="progressbar" aria-label="Доля агентов в сети" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
        </div>
      </Card>
      <Card>
        <div className="flex items-center gap-3">
          <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-blue-50 text-blue-600" aria-hidden="true">
            <Activity size={17} strokeWidth={1.75} />
          </span>
          <div className="text-[13px] text-ink">Идут сейчас</div>
        </div>
        <div className="text-[22px] font-semibold leading-none">
          {live} {plural(live, ["сеанс", "сеанса", "сеансов"])}
        </div>
        <div className="truncate text-[13px] text-ink-muted">{overview.live.map((s) => s.engineer).join(", ") || "никого"}</div>
      </Card>
      <Card>
        <div className="flex items-center gap-3">
          <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-violet-50 text-violet-600" aria-hidden="true">
            <History size={17} strokeWidth={1.75} />
          </span>
          <div className="text-[13px] text-ink">Сегодня</div>
        </div>
        <div className="text-[22px] font-semibold leading-none">
          {overview.sessionsToday}{" "}
          <span className="text-base font-medium text-ink-muted">
            / {Math.floor(overview.minutesToday / 60)} ч {overview.minutesToday % 60} м
          </span>
        </div>
        <div className="text-[13px] text-ink-muted">время уходит в заявки</div>
      </Card>
      <section className="flex flex-col gap-3 rounded-card border border-orange-200 bg-orange-50 p-[14px] text-orange-800">
        <div className="text-[13px]">Без заявки</div>
        <div className="text-[22px] font-semibold leading-none">
          {overview.noTicketToday} {plural(overview.noTicketToday, ["сеанс", "сеанса", "сеансов"])}
        </div>
        <button type="button" className="self-start text-[13px] font-semibold underline" onClick={() => navigate("/sessions")}>
          Привязать к заявке
        </button>
      </section>
    </div>
  );
}

export function DevicesPage({ now }: { now?: number }) {
  const [params] = useSearchParams();
  const tick = useNow(30_000, { active: now === undefined });
  const version = useDevicesVersion();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const state = useLoad(
    async (api) => {
      const [devices, overview] = await Promise.all([api.listDevices(), api.getOverview()]);
      return { devices, overview };
    },
    [version],
  );
  return (
    <>
      <PageTitle title="Устройства" subtitle="Компьютеры клиентов с установленным агентом. Подключение пишется в заявку и в учёт времени." />
      <StateView state={state}>
        {({ devices, overview }) => (
          <>
            <SummaryTiles overview={overview} />
            <DeviceTable key={params.get("q") ?? ""} devices={devices} now={now ?? tick} selectedId={selectedId} onSelect={setSelectedId} />
          </>
        )}
      </StateView>
    </>
  );
}
