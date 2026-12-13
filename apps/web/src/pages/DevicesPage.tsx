import { useMemo, useState } from "react";
import { useLoad } from "../api/ApiContext";
import { filterDevices, lastSeenLabel, type Device, type DeviceFilters } from "../domain/devices";
import { Badge, OnlineDot } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { StateView } from "../ui/StateView";
import { useNow } from "../ui/useNow";
import { NEEDS_SERVICE } from "./HomePage";

function DeviceCard({ device, now }: { device: Device; now: number }) {
  const actions = ["Управлять", "Только смотреть", "Файлы", "Командная строка"];
  return (
    <Card title={device.name} className="sticky top-6">
      <div className="text-sm text-ink-muted">
        {device.org} · {device.user}
      </div>
      <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-sm">
        <dt className="text-ink-muted">ID</dt>
        <dd className="tabular-nums">{device.id}</dd>
        <dt className="text-ink-muted">Система</dt>
        <dd>{device.os}</dd>
        <dt className="text-ink-muted">Был в сети</dt>
        <dd>{lastSeenLabel(device, now)}</dd>
        <dt className="text-ink-muted">Доступ</dt>
        <dd>{device.unattended ? "без присмотра" : "с согласия клиента"}</dd>
      </dl>
      <div className="grid grid-cols-2 gap-2">
        {actions.map((label, index) => (
          <Button key={label} variant={index === 0 ? "primary" : "secondary"} disabled title={device.online ? NEEDS_SERVICE : "Компьютер не в сети"}>
            {label}
          </Button>
        ))}
      </div>
    </Card>
  );
}

function Filters({ orgs, filters, onChange }: { orgs: string[]; filters: DeviceFilters; onChange: (patch: DeviceFilters) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <label className="flex items-center gap-2">
        <span className="text-ink-muted">Клиент</span>
        <select
          className="h-10 rounded-control border border-line bg-white px-2"
          value={filters.org ?? ""}
          onChange={(event) => onChange({ org: event.target.value || undefined })}
        >
          <option value="">Все</option>
          {orgs.map((org) => (
            <option key={org} value={org}>{org}</option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={!!filters.onlineOnly} onChange={(event) => onChange({ onlineOnly: event.target.checked })} />
        Только в сети
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={!!filters.unattendedOnly} onChange={(event) => onChange({ unattendedOnly: event.target.checked })} />
        Без присмотра
      </label>
      <label className="ml-auto">
        <span className="sr-only">Поиск устройства</span>
        <input
          type="search"
          placeholder="Имя, пользователь или ID"
          className="h-10 w-64 rounded-control border border-line bg-white px-3"
          value={filters.query ?? ""}
          onChange={(event) => onChange({ query: event.target.value })}
        />
      </label>
    </div>
  );
}

function DeviceRow({ device, selected, now, onSelect }: { device: Device; selected: boolean; now: number; onSelect: () => void }) {
  return (
    <tr className={`border-t border-gray-100 ${selected ? "bg-brand-soft/60" : ""}`}>
      <td className="py-2.5">
        <button type="button" aria-pressed={selected} className="flex items-center gap-2 text-left" onClick={onSelect}>
          <OnlineDot online={device.online} />
          <span>
            <b>{device.name}</b>
            <span className="block text-xs tabular-nums text-ink-muted">{device.id}</span>
          </span>
        </button>
      </td>
      <td>
        {device.org} <span className="text-ink-muted">· {device.user}</span>
      </td>
      <td>{device.os}</td>
      <td>{device.unattended ? <Badge tone="orange">без присмотра</Badge> : <Badge tone="gray">с согласия</Badge>}</td>
      <td className="text-ink-muted">{lastSeenLabel(device, now)}</td>
      <td className="text-right">
        <Button
          variant={device.online ? "primary" : "secondary"}
          className="min-h-[34px]"
          disabled
          title={device.online ? NEEDS_SERVICE : "Компьютер не в сети"}
          aria-label={`Подключиться к ${device.name}`}
        >
          Подключиться
        </Button>
      </td>
    </tr>
  );
}

function DeviceTable({ devices, selectedId, now, onSelect }: { devices: Device[]; selectedId: string | null; now: number; onSelect: (id: string) => void }) {
  return (
    <Card>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-ink-muted">
            <th className="pb-2 font-semibold">Компьютер</th>
            <th className="pb-2 font-semibold">Клиент · пользователь</th>
            <th className="pb-2 font-semibold">Система</th>
            <th className="pb-2 font-semibold">Доступ</th>
            <th className="pb-2 font-semibold">Был в сети</th>
            <th className="pb-2">
              <span className="sr-only">Действия</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <DeviceRow key={device.id} device={device} selected={device.id === selectedId} now={now} onSelect={() => onSelect(device.id)} />
          ))}
        </tbody>
      </table>
      {devices.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">Ничего не найдено</p>}
    </Card>
  );
}

function DevicesView({ devices, now }: { devices: Device[]; now: number }) {
  const [filters, setFilters] = useState<DeviceFilters>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const orgs = useMemo(() => [...new Set(devices.map((d) => d.org))].sort(), [devices]);
  const selected = devices.find((d) => d.id === selectedId);
  return (
    <div className="flex flex-wrap items-start gap-5">
      <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-4">
        <Filters orgs={orgs} filters={filters} onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))} />
        <DeviceTable devices={filterDevices(devices, filters)} selectedId={selectedId} now={now} onSelect={setSelectedId} />
      </div>
      <aside className="max-w-[380px] flex-[1_1_300px]">
        {selected ? (
          <DeviceCard device={selected} now={now} />
        ) : (
          <Card>
            <p className="text-sm text-ink-muted">Выберите компьютер в списке, чтобы увидеть подробности.</p>
          </Card>
        )}
      </aside>
    </div>
  );
}

export function DevicesPage({ now }: { now?: number }) {
  const tick = useNow(30_000, { active: now === undefined });
  const state = useLoad((api) => api.listDevices());
  return (
    <>
      <h1 className="text-[26px] font-bold">Устройства</h1>
      <StateView state={state}>{(devices) => <DevicesView devices={devices} now={now ?? tick} />}</StateView>
    </>
  );
}
