import { useId, useState, type FormEvent } from "react";
import { useApi } from "../api/ApiContext";
import { parseTicketInput, type TicketTarget } from "../domain/sessions";
import { Button } from "../ui/Button";
import { ErrorText, TextField, errorMessage } from "../ui/Field";
import { Modal } from "../ui/Modal";

interface BindTicketModalProps {
  readonly sessionId: string;
  /** Имя ПК — чтобы инженер понял, о каком сеансе речь. */
  readonly device: string;
  /** Сервис принял привязку: итог ушёл в очередь для Service Desk. */
  readonly onDone: (target: TicketTarget) => void;
  /** «Позже» или закрытие: сеанс останется красным в журнале, привязать можно оттуда. */
  readonly onLater: () => void;
}

const BAD_NUMBER = "Введите номер заявки — только цифры, например 1024";

/** Окно «Привязать к заявке»: номер существующей заявки или «Создать заявку» в Service Desk. */
export function BindTicketModal({ sessionId, device, onDone, onLater }: BindTicketModalProps) {
  const api = useApi();
  const formId = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (target: TicketTarget) => {
    setBusy(true);
    setError("");
    try {
      await api.bindSessionTicket(sessionId, target);
      onDone(target);
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const ticket = parseTicketInput(value);
    if (ticket === null) return setError(BAD_NUMBER);
    void send({ ticket });
  };

  return (
    <Modal
      title="Привязать к заявке"
      onClose={busy ? () => undefined : onLater}
      footer={
        <>
          <Button onClick={onLater} disabled={busy}>
            Позже
          </Button>
          <Button onClick={() => void send({ create: true })} disabled={busy}>
            Создать заявку
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={busy}>
            {busy ? "Отправляем…" : "Привязать"}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">
        Сеанс с {device} прошёл без заявки. Укажите её номер — время спишется в неё, а в заявке появится комментарий, видимый клиенту. Или создайте новую заявку в Service Desk.
      </p>
      <form id={formId} onSubmit={submit}>
        <TextField
          label="Номер заявки"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Например, 1024"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError("");
          }}
        />
      </form>
      <ErrorText>{error}</ErrorText>
    </Modal>
  );
}
