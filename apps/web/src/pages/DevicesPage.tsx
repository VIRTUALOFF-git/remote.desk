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
import { Select, withAll } from "../ui/Select";
import { StateView } from "../ui/StateView";
import { useNow } from "../ui/useNow";
import { ConnectCard } from "./ConnectCard";
import { DeviceConsentBlock } from "./DeviceConsentBlock";
import { DeleteDeviceModal, EditDeviceById, EditDeviceModal } from "./devices/DeviceEditModals";
import { NEEDS_SERVICE, sessionPath } from "./common";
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

type CardDialog = "edit" | "delete" | null;

function DeviceCardBody({ device }: { device: DeviceDetails }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<CardDialog>(null);
  const changed = () => {
    setDialog(null);
    announceDevicesChanged();
  };
  const offline = device.online ? undefined : "Компьютер не в сети";
  return (
    <>
      <div className="flex items-start gap-3">
        <div className="grid h-11 w-11 flex-none place-items-center rounded-xl bg-brand-soft text-brand-dark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="2" y="4" width="20" height="13" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold">{device.name}</h2>
          <div className="text-[13px] text-ink-muted">
            {device.org} · {device.user}
          </div>
        </div>
        <AccessBadge access={device.access} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="primary" disabled={!device.online || device.access === "view-only"} title={offline} onClick={() => navigate(sessionPath(device.id))}>
          Управлять
        </Button>
        <Button disabled={!device.online} title={offline} onClick={() => navigate(sessionPath(device.id, "view"))}>
          Только смотреть
        </Button>
        <Button disabled title={offline ?? NEEDS_SERVICE}>Файлы</Button>
        <Button disabled title={offline ?? NEEDS_SERVICE}>Командная строка</Button>
      </div>
      <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13px]">
        <dt className="text-ink-muted">ID устройства</dt>
        <dd className="font-semibold tabular-nums">{device.id}</dd>
        <dt className="text-ink-muted">Система</dt>
        <dd>{device.os}</dd>
        <dt className="text-ink-muted">IP в сети</dt>
        <dd>{device.ip ?? "—"}</dd>
        <dt className="text-ink-muted">Канал</dt>
        <dd>{routeText(device)}</dd>
        <dt className="text-ink-muted">В CMDB</dt>
        <dd>{device.cmdb ?? "не связан"}</dd>
        <dt className="text-ink-muted">Агент</dt>
        <dd>{device.agent}</dd>
      </dl>
      {device.consent && <DeviceConsentBlock deviceId={device.id} initial={device.consent} />}
      <div className="pt-3.5">
        <div className="mb-2 text-[13px] font-semibold">Открытая заявка по компьютеру</div>
        {device.ticket ? (
          <div className="rounded-control border border-line px-2.5 py-2 text-[13px]">
            <span className="text-ink-muted">#{device.ticket.id}</span> {device.ticket.title}
          </div>
        ) : (
          <p className="text-[13px] text-ink-muted">Открытых заявок нет</p>
        )}
      </div>
      <div className="pt-3.5">
        <div className="mb-2 text-[13px] font-semibold">Последние сеансы</div>
        {device.recent.length === 0 && <p className="text-[13px] text-ink-muted">Сеансов ещё не было</p>}
        {device.recent.map((s) => (
          <div key={`${s.when}-${s.engineer}`} className="flex justify-between text-[13px] text-ink-muted">
            <span>
              {s.when}, {s.engineer}
            </span>
            <span>
              {s.durationMin} мин{s.recorded ? " · запись" : ""}
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-9" disabled title={NEEDS_SERVICE}>Разбудить (Wake-on-LAN)</Button>
        <Button className="min-h-9" disabled title={NEEDS_SERVICE}>Перезагрузить</Button>
      </div>
      <div className="flex flex-wrap gap-2 pt-3.5">
        <Button className="min-h-9" onClick={() => setDialog("edit")}>
          Изменить
        </Button>
        <Button className="min-h-9 text-red-700" onClick={() => setDialog("delete")}>
          Удалить
        </Button>
      </div>
      {dialog === "edit" && <EditDeviceModal device={device} onClose={() => setDialog(null)} onSaved={changed} />}
      {dialog === "delete" && <DeleteDeviceModal device={device} onClose={() => setDialog(null)} onDeleted={changed} />}
    </>
  );
}

function DeviceCard({ id }: { id: string }) {
  const version = useDevicesVersion();
  const state = useLoad((api) => api.getDevice(id), [id, version]);
  return (
    <aside aria-label="Карточка устройства" className="flex max-w-[420px] flex-[1_1_340px] flex-col gap-4 self-start rounded-card border border-line bg-white p-5 lg:sticky lg:top-6">
      <StateView state={state}>{(device) => <DeviceCardBody device={device} />}</StateView>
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
          title="Удалить"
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
  readonly onSelect: (id: string) => void;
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
  // Выбранный ПК удалили или скрыли фильтром — показываем первый из списка.
  const selected = shown.some((d) => d.id === selectedId) ? selectedId : (shown[0]?.id ?? null);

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
      {selected ? (
        <DeviceCard id={selected} />
      ) : (
        <aside className="max-w-[420px] flex-[1_1_340px]">
          <Card>
            <p className="text-sm text-ink-muted">Выберите компьютер в списке, чтобы увидеть подробности.</p>
          </Card>
        </aside>
      )}
    </div>
  );
}

function SummaryTiles({ overview }: { overview: Overview }) {
  const navigate = useNavigate();
  const percent = onlinePercent(overview.devicesOnline, overview.devicesTotal);
  const live = overview.live.length;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
      <ConnectCard compact />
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
      <section className="flex flex-col gap-3 rounded-card border border-orange-200 bg-orange-50 p-[18px] text-orange-800">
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
            <DeviceTable devices={devices} now={now ?? tick} selectedId={selectedId} onSelect={setSelectedId} />
          </>
        )}
      </StateView>
    </>
  );
}
