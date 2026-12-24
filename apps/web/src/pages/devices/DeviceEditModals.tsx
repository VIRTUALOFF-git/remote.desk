import { useRef, useState, type FormEvent } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import type { DeviceDetails, DeviceKind, OrgRef } from "../../api/types";
import { useOptionalAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import { Button } from "../../ui/Button";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { ErrorText, TextField, errorMessage } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { Select } from "../../ui/Select";
import { DEVICE_LOCKED } from "../common";

const KINDS = [
  { value: "workstation", label: "Рабочая станция" },
  { value: "server", label: "Сервер" },
];

const NO_ORG = "";

const clientOptions = (orgs: readonly OrgRef[]) => [
  { value: NO_ORG, label: "Без клиента (в «Неразобранные»)" },
  ...orgs.map((o) => ({ value: o.id, label: o.name })),
];

interface EditProps {
  readonly device: DeviceDetails;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

/** Правка ПК: имя, клиент и тип. Смена клиента сбрасывает группу (команду). */
export function EditDeviceModal({ device, onClose, onSaved }: EditProps) {
  const api = useApi();
  const orgs = useLoad((a) => a.listOrganizations());
  const admin = isAdmin(useOptionalAuth()?.profile);
  const placeLocked = !admin && device.protected === true;
  const kindLocked = !admin && device.kind === "server";
  const [name, setName] = useState(device.name);
  const [organizationId, setOrganizationId] = useState(device.organizationId ?? NO_ORG);
  const [kind, setKind] = useState<DeviceKind>(device.kind ?? "workstation");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (sending.current) return;
    if (!name.trim()) return setError("Введите имя компьютера");
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api.updateDevice(device.id, { name: name.trim(), organizationId: organizationId || null, kind });
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
      sending.current = false;
      setBusy(false);
    }
  };

  const options = clientOptions(orgs.status === "ready" ? orgs.data : []);
  const moved = (device.organizationId ?? NO_ORG) !== organizationId;

  return (
    <Modal
      title="Изменить компьютер"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button variant="primary" onClick={() => submit()} disabled={busy || orgs.status !== "ready"}>
            {busy ? "Сохраняем…" : "Сохранить"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <TextField label="Имя компьютера" value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Клиент" value={organizationId} options={options} onChange={setOrganizationId} disabled={placeLocked} className="[&>button]:min-h-10" />
        <Select label="Тип" value={kind} options={KINDS} onChange={(value) => setKind(value as DeviceKind)} disabled={kindLocked} className="[&>button]:min-h-10" />
        {placeLocked && <p className="text-[13px] text-ink-muted">{DEVICE_LOCKED}.</p>}
        {kindLocked && <p className="text-[13px] text-ink-muted">Сделать сервер рабочей станцией может только администратор.</p>}
        {!admin && !kindLocked && kind === "server" && (
          <p className="text-[13px] text-ink-muted">На серверы действуют особые правила доступа. Вернуть тип «Рабочая станция» сможет только администратор.</p>
        )}
        {moved && <p className="text-[13px] text-ink-muted">При смене клиента компьютер выйдет из своей команды.</p>}
        {orgs.status === "error" && <ErrorText>{orgs.message}</ErrorText>}
        <ErrorText>{error}</ErrorText>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** «Изменить» из строки списка: в строке нет клиента и типа — сначала читаем карточку. */
export function EditDeviceById({ deviceId, onClose, onSaved }: { deviceId: string; onClose: () => void; onSaved: () => void }) {
  const state = useLoad((a) => a.getDevice(deviceId), [deviceId]);
  if (state.status === "ready") return <EditDeviceModal device={state.data} onClose={onClose} onSaved={onSaved} />;
  return (
    <Modal title="Изменить компьютер" onClose={onClose} footer={<Button onClick={onClose}>Закрыть</Button>}>
      {state.status === "loading" ? <p className="text-sm text-ink-muted">Загружаем…</p> : <ErrorText>{state.message}</ErrorText>}
    </Modal>
  );
}

interface DeleteProps {
  readonly device: Pick<DeviceDetails, "id" | "name">;
  readonly onClose: () => void;
  readonly onDeleted: () => void;
}

export function DeleteDeviceModal({ device, onClose, onDeleted }: DeleteProps) {
  const api = useApi();
  return (
    <ConfirmModal
      title={`Удалить «${device.name}»?`}
      confirmLabel="Удалить"
      busyLabel="Удаляем…"
      onClose={onClose}
      onConfirm={async () => {
        await api.deleteDevice(device.id);
        onDeleted();
      }}
    >
      <p>Компьютер пропадёт из всех списков. История сеансов и журнал о нём сохранятся.</p>
      <p>Вернуть его можно в «Неразобранных»: «Добавить ПК по ID» с тем же ID ({device.id}). Тип «Сервер» и настройка согласия сохранятся.</p>
    </ConfirmModal>
  );
}
