import { useRef, useState, type FormEvent } from "react";
import { useApi } from "../../api/ApiContext";
import type { OrgRef } from "../../api/types";
import { Button } from "../../ui/Button";
import { ErrorText, TextField, errorMessage } from "../../ui/Field";
import { Modal } from "../../ui/Modal";

/** Своя организация (не из Service Desk) — чтобы было куда разложить компьютеры. */
export function NewOrgModal({ onClose, onCreated }: { onClose: () => void; onCreated: (org: OrgRef) => void }) {
  const api = useApi();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Ref, а не состояние: два Enter подряд приходят раньше, чем React перерисует форму.
  const sending = useRef(false);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (sending.current) return;
    if (!name.trim()) return setError("Введите название организации");
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      onCreated(await api.createOrganization(name.trim()));
    } catch (failure) {
      setError(errorMessage(failure));
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Новая организация"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button variant="primary" onClick={() => submit()} disabled={busy}>
            {busy ? "Создаём…" : "Создать"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <TextField label="Название" value={name} onChange={(e) => setName(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
