import { useId, useState, type FormEvent } from "react";
import { BAD_TICKET_NUMBER, parseTicketInput } from "../domain/sessions";
import { Button } from "../ui/Button";
import { ErrorText, TextField } from "../ui/Field";
import { Modal } from "../ui/Modal";

interface TicketNumberModalProps {
  readonly onSubmit: (ticket: number) => void;
  readonly onCancel: () => void;
}

/** Окно «Номер заявки»: сервис пускает к серверу клиента только с ним; после ввода подключение повторяется. */
export function TicketNumberModal({ onSubmit, onCancel }: TicketNumberModalProps) {
  const formId = useId();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const ticket = parseTicketInput(value);
    if (ticket === null) return setError(BAD_TICKET_NUMBER);
    onSubmit(ticket);
  };

  return (
    <Modal
      title="Номер заявки"
      onClose={onCancel}
      footer={
        <>
          <Button onClick={onCancel}>Отмена</Button>
          <Button variant="primary" type="submit" form={formId}>
            Подключиться
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">К серверам этого клиента подключаются только с номером заявки. Сеанс сразу будет привязан к ней.</p>
      <form id={formId} onSubmit={submit}>
        <TextField
          label="Номер заявки"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Например, 1024"
          value={value}
          aria-invalid={error !== ""}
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
