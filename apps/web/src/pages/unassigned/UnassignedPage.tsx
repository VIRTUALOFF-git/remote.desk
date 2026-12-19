import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import type { GroupRef, OrgRef, UnassignedDevice } from "../../api/types";
import { lastSeenLabel, type Device } from "../../domain/devices";
import { guessOrg, type OrgGuess } from "../../domain/orgGuess";
import { announceDevicesChanged, useDevicesVersion } from "../../layout/devicesChanged";
import { OnlineDot } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { ErrorText, errorMessage } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { StateView } from "../../ui/StateView";
import { AddDeviceModal, orgOptions } from "./AddDeviceModal";
import { DeleteDeviceModal } from "../devices/DeviceEditModals";
import { NewOrgModal } from "./NewOrgModal";
import { PageTitle } from "../../layout/PageTitle";
import { sortRows } from "../../domain/sort";
import { SortHeader, useSort } from "../../ui/SortHeader";

interface RowProps {
  readonly device: UnassignedDevice;
  readonly orgs: readonly OrgRef[];
  readonly now: number;
  readonly guess: OrgGuess | null;
  readonly onAssigned: (text: string) => void;
}

/** Подсказка сервиса «куда положить»: инженер подтверждает одной кнопкой или выбирает сам. */
function GuessBox({ guess, busy, onAssign }: { guess: OrgGuess; busy: boolean; onAssign: () => void }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-[10px] border border-orange-200 bg-orange-50 px-3 py-2 text-[12.5px] text-orange-900">
      <div>
        <span className="font-semibold">Подсказка:</span> {guess.org} <span className="rounded-full bg-white/70 px-1.5 text-[11px]">возможно</span>
      </div>
      <div className="text-orange-800">имя похоже на {guess.like.slice(0, 3).join(", ")}</div>
      <Button variant="primary" className="min-h-[32px] self-start px-3 text-[12.5px]" onClick={onAssign} disabled={busy}>
        Привязать к {guess.org}
      </Button>
    </div>
  );
}

/** Строка: выбрать организацию, группу и привязать. */
function DeviceRow({ device, orgs, now, guess, onAssigned }: RowProps) {
  const api = useApi();
  const [organizationId, setOrganizationId] = useState("");
  const [groupId, setGroupId] = useState("");
  const [groups, setGroups] = useState<readonly GroupRef[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    setGroupId("");
    setGroups([]);
    if (organizationId)
      api.listGroups(organizationId).then(
        (list) => active && setGroups(list),
        (failure: unknown) => active && setError(errorMessage(failure)),
      );
    return () => {
      active = false;
    };
  }, [api, organizationId]);

  // Подсказка знает только название: если таких организаций несколько — не угадываем, пусть выберет инженер.
  const sameName = guess ? orgs.filter((o) => o.name === guess.org) : [];
  const guessed = sameName.length === 1 ? sameName[0] : undefined;

  const assign = async (target: string = organizationId, group: string = groupId) => {
    setBusy(true);
    setError("");
    try {
      await api.assignDevice(device.id, { organizationId: target, groupId: group || undefined });
      const org = orgs.find((o) => o.id === target)?.name ?? "";
      onAssigned(`${device.name} привязан к «${org}»`);
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  };

  return (
    <tr className="align-top">
      <td className="py-2.5 pr-3">
        <div className="flex items-center gap-2 font-semibold">
          <OnlineDot online={device.online} />
          {device.name}
        </div>
        <div className="text-xs tabular-nums text-ink-muted">ID {device.engineId}</div>
      </td>
      <td className="py-2.5 pr-3 text-[13px]">
        <div>{device.user || "—"}</div>
        <div className="text-xs text-ink-muted">{device.os || "система неизвестна"}</div>
      </td>
      <td className="py-2.5 pr-3 text-[13px] text-ink-muted">{device.lastSeen ? lastSeenLabel(device, now) : device.online ? "в сети" : "ещё не выходил на связь"}</td>
      <td className="py-2.5 pr-3">
        <div className="flex min-w-[200px] flex-col gap-2">
          {guess && guessed && !organizationId && <GuessBox guess={guess} busy={busy} onAssign={() => assign(guessed.id, "")} />}
          <Select label="Организация" value={organizationId} options={orgOptions(orgs)} onChange={setOrganizationId} />
          <Select
            label="Группа"
            value={groupId}
            options={[{ value: "", label: "Без группы" }, ...groups.map((g) => ({ value: g.id, label: g.name }))]}
            onChange={setGroupId}
          />
          <ErrorText>{error}</ErrorText>
        </div>
      </td>
      <td className="py-2.5 text-right">
        <div className="flex flex-col items-end gap-2">
          <Button variant="primary" onClick={() => assign()} disabled={!organizationId || busy}>
            {busy ? "Привязываем…" : "Привязать"}
          </Button>
          <Button className="min-h-[34px] text-red-700" aria-label={`Удалить: ${device.name}`} onClick={() => setDeleting(true)} disabled={busy}>
            Удалить
          </Button>
        </div>
        {deleting && (
          <DeleteDeviceModal
            device={{ id: device.engineId, name: device.name }}
            onClose={() => setDeleting(false)}
            onDeleted={() => onAssigned(`${device.name} удалён`)}
          />
        )}
      </td>
    </tr>
  );
}

interface TableProps {
  readonly devices: readonly UnassignedDevice[];
  readonly known: readonly Device[];
  readonly orgs: readonly OrgRef[];
  readonly onAssigned: (text: string) => void;
}

function DeviceTable({ devices, known, orgs, onAssigned }: TableProps) {
  const [sort, onSort] = useSort<"name" | "user" | "seen">();
  const now = Date.now();
  if (devices.length === 0) return <p className="text-sm text-ink-muted">Всё разобрано — новых компьютеров без организации нет.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table text-left">
        <thead>
          <tr>
            <SortHeader label="Компьютер" column="name" sort={sort} onSort={onSort} />
            <SortHeader label="Пользователь" column="user" sort={sort} onSort={onSort} />
            <SortHeader label="На связи" column="seen" sort={sort} onSort={onSort} />
            <th>Куда положить</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sortRows(devices, sort, { name: (d) => d.name, user: (d) => d.user, seen: (d) => (d.online ? Number.MAX_SAFE_INTEGER : d.lastSeen) }).map((device) => (
            <DeviceRow key={device.id} device={device} orgs={orgs} now={now} guess={guessOrg(device.name, known)} onAssigned={onAssigned} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Dialog = "add" | "org" | null;

/** Экран «Неразобранные»: компьютеры, у которых организация не определилась. */
export function UnassignedPage() {
  const version = useDevicesVersion();
  const [orgVersion, setOrgVersion] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState("");
  const devices = useLoad((api) => api.listUnassigned(), [version]);
  // Привязанные ПК — только для подсказки по похожим именам; не загрузились — подсказок просто нет.
  const knownState = useLoad((api) => api.listDevices().catch((): Device[] => []), [version]);
  const known = knownState.status === "ready" ? knownState.data : [];
  const orgState = useLoad((api) => api.listOrganizations(), [orgVersion]);
  const orgs = orgState.status === "ready" ? orgState.data : [];

  const changed = (text: string) => {
    setNotice(text);
    setDialog(null);
    announceDevicesChanged();
  };

  return (
    <>
      <PageTitle
        title="Неразобранные"
        subtitle="Компьютеры, у которых организация не определилась. Если имя похоже на уже привязанный ПК, консоль подскажет его организацию — проверьте и нажмите «Привязать», или выберите другую."
        actions={
          <>
            <Button onClick={() => setDialog("org")}>Новая организация</Button>
            <Button variant="primary" onClick={() => setDialog("add")}>
              Добавить ПК по ID
            </Button>
          </>
        }
      />
      <p role="status" className="min-h-5 text-sm font-semibold text-brand-darker">
        {notice}
      </p>
      <section aria-label="Компьютеры без организации">
        <Card>
          <StateView state={devices}>{(list) => <DeviceTable devices={list} known={known} orgs={orgs} onAssigned={changed} />}</StateView>
        </Card>
      </section>
      {dialog === "add" && <AddDeviceModal orgs={orgs} onClose={() => setDialog(null)} onAdded={(name) => changed(`${name} добавлен`)} />}
      {dialog === "org" && (
        <NewOrgModal
          onClose={() => setDialog(null)}
          onCreated={(org) => {
            setNotice(`Организация «${org.name}» создана`);
            setDialog(null);
            setOrgVersion((v) => v + 1);
          }}
        />
      )}
    </>
  );
}
