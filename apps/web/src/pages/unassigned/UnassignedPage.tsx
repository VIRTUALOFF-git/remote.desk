import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import type { GroupRef, OrgRef, UnassignedDevice } from "../../api/types";
import { lastSeenLabel } from "../../domain/devices";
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

interface RowProps {
  readonly device: UnassignedDevice;
  readonly orgs: readonly OrgRef[];
  readonly now: number;
  readonly onAssigned: (text: string) => void;
}

/** Строка: выбрать организацию, группу и привязать. */
function DeviceRow({ device, orgs, now, onAssigned }: RowProps) {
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

  const assign = async () => {
    setBusy(true);
    setError("");
    try {
      await api.assignDevice(device.id, { organizationId, groupId: groupId || undefined });
      const org = orgs.find((o) => o.id === organizationId)?.name ?? "";
      onAssigned(`${device.name} привязан к «${org}»`);
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  };

  return (
    <tr className="border-t border-gray-100 align-top">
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
          <Button variant="primary" onClick={assign} disabled={!organizationId || busy}>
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

function DeviceTable({ devices, orgs, onAssigned }: { devices: readonly UnassignedDevice[]; orgs: readonly OrgRef[]; onAssigned: (text: string) => void }) {
  const now = Date.now();
  if (devices.length === 0) return <p className="text-sm text-ink-muted">Всё разобрано — новых компьютеров без организации нет.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-ink-muted">
          <tr>
            <th className="pb-2 font-medium">Компьютер</th>
            <th className="pb-2 font-medium">Пользователь</th>
            <th className="pb-2 font-medium">На связи</th>
            <th className="pb-2 font-medium">Куда положить</th>
            <th className="pb-2" />
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <DeviceRow key={device.id} device={device} orgs={orgs} now={now} onAssigned={onAssigned} />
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
  const orgState = useLoad((api) => api.listOrganizations(), [orgVersion]);
  const orgs = orgState.status === "ready" ? orgState.data : [];

  const changed = (text: string) => {
    setNotice(text);
    setDialog(null);
    announceDevicesChanged();
  };

  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1">
          <h1 className="text-[26px] font-bold">Неразобранные</h1>
          <p className="mt-1 text-sm text-ink-muted">Компьютеры, у которых организация не определилась. Выберите организацию и группу и нажмите «Привязать».</p>
        </div>
        <Button onClick={() => setDialog("org")}>Новая организация</Button>
        <Button variant="primary" onClick={() => setDialog("add")}>
          Добавить ПК по ID
        </Button>
      </div>
      <p role="status" className="min-h-5 text-sm font-semibold text-brand-darker">
        {notice}
      </p>
      <section aria-label="Компьютеры без организации">
        <Card>
          <StateView state={devices}>{(list) => <DeviceTable devices={list} orgs={orgs} onAssigned={changed} />}</StateView>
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
