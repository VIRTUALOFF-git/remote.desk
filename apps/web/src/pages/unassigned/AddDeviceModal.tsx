import { useRef, useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiContext";
import type { DeviceKind, OrgRef } from "../../api/types";
import { newDeviceProblem } from "../../domain/forms";
import { Button } from "../../ui/Button";
import { ErrorText, TextField, errorMessage } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { Select } from "../../ui/Select";

const KINDS = [
  { value: "workstation", label: "Рабочая станция" },
  { value: "server", label: "Сервер" },
];

export const orgOptions = (orgs: readonly OrgRef[]) => [{ value: "", label: "Не выбрана" }, ...orgs.map((o) => ({ value: o.id, label: o.name }))];

/** Ручное добавление ПК: ID из движка соединения, имя, организация и тип. */
export function AddDeviceModal({ orgs, onClose, onAdded }: { orgs: readonly OrgRef[]; onClose: () => void; onAdded: (name: string) => void }) {
  const api = useApi();
  const [engineId, setEngineId] = useState("");
  const [name, setName] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [kind, setKind] = useState<DeviceKind>("workstation");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Ref, а не состояние: два Enter подряд приходят раньше, чем React перерисует форму.
  const sending = useRef(false);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const problem = newDeviceProblem({ engineId, name, organizationId });
    if (sending.current) return;
    if (problem) return setError(problem);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api.addDevice({ engineId, name: name.trim(), organizationId, kind });
      onAdded(name.trim());
    } catch (failure) {
      setError(errorMessage(failure));
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Добавить ПК по ID"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button variant="primary" onClick={() => submit()} disabled={busy}>
            {busy ? "Добавляем…" : "Добавить"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <TextField label="ID компьютера" inputMode="numeric" placeholder="123 456 789" value={engineId} onChange={(e) => setEngineId(e.target.value)} />
        <TextField label="Имя компьютера" value={name} onChange={(e) => setName(e.target.value)} />
        <Select label="Организация" value={organizationId} options={orgOptions(orgs)} onChange={setOrganizationId} className="[&>button]:min-h-10" />
        <Select label="Тип" value={kind} options={KINDS} onChange={(value) => setKind(value as DeviceKind)} className="[&>button]:min-h-10" />
        <ErrorText>{error}</ErrorText>
        {/* Enter в поле отправляет форму. */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
