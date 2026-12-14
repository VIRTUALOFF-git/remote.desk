import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useApi } from "../../api/ApiContext";
import { ROLE_LABELS, type Engineer, type Role } from "../../api/types";
import { newEngineerProblem, passwordProblem } from "../../domain/forms";
import { Button } from "../../ui/Button";
import { ErrorText, TextField, errorMessage } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { Select } from "../../ui/Select";

export const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as Role[]).map((role) => ({ value: role, label: ROLE_LABELS[role] }));

interface FormModalProps {
  readonly title: string;
  readonly action: string;
  readonly busy: boolean;
  readonly error: string;
  readonly onClose: () => void;
  readonly onSubmit: () => void;
  readonly children: ReactNode;
}

/** Окно с формой: Enter и кнопка в подвале отправляют, пока идёт запрос — не закрывается. */
function FormModal({ title, action, busy, error, onClose, onSubmit, children }: FormModalProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <Modal
      title={title}
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button variant="primary" onClick={onSubmit} disabled={busy}>
            {action}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        {children}
        <ErrorText>{error}</ErrorText>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Отправка с проверкой: сначала своя подсказка, потом ошибка сервиса. */
function useSubmit(run: () => Promise<void>, check: () => string | null) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Ref, а не состояние: два Enter подряд приходят раньше, чем React перерисует форму.
  const sending = useRef(false);
  const submit = async () => {
    if (sending.current) return;
    const problem = check();
    if (problem) return setError(problem);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await run();
    } catch (failure) {
      setError(errorMessage(failure));
      sending.current = false;
      setBusy(false);
    }
  };
  return { error, busy, submit };
}

export function NewEngineerModal({ onClose, onCreated }: { onClose: () => void; onCreated: (engineer: Engineer) => void }) {
  const api = useApi();
  const [login, setLogin] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("engineer");
  const [password, setPassword] = useState("");
  const { error, busy, submit } = useSubmit(
    async () => onCreated(await api.createEngineer({ login: login.trim(), name: name.trim(), role, password })),
    () => newEngineerProblem({ login, name, password }),
  );
  return (
    <FormModal title="Новый инженер" action="Добавить" busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <TextField label="Логин" autoComplete="off" value={login} onChange={(e) => setLogin(e.target.value)} />
      <TextField label="Имя" value={name} onChange={(e) => setName(e.target.value)} />
      <Select label="Роль" value={role} options={ROLE_OPTIONS} onChange={(value) => setRole(value as Role)} className="[&>button]:min-h-10" />
      <TextField label="Пароль" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
    </FormModal>
  );
}

export function PasswordModal({ engineer, onClose, onSaved }: { engineer: Engineer; onClose: () => void; onSaved: () => void }) {
  const api = useApi();
  const [password, setPassword] = useState("");
  const { error, busy, submit } = useSubmit(
    async () => {
      await api.setEngineerPassword(engineer.id, password);
      onSaved();
    },
    () => passwordProblem(password),
  );
  return (
    <FormModal title={`Новый пароль: ${engineer.name}`} action="Сохранить" busy={busy} error={error} onClose={onClose} onSubmit={submit}>
      <TextField label="Новый пароль" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <p className="text-xs text-ink-muted">Сообщите пароль инженеру лично, не пересылайте его в чатах.</p>
    </FormModal>
  );
}
