import { useRef, useState, type ReactNode } from "react";
import { Button } from "./Button";
import { ErrorText, errorMessage } from "./Field";
import { Modal } from "./Modal";

interface ConfirmModalProps {
  readonly title: string;
  readonly children: ReactNode;
  /** Текст кнопки подтверждения и её текст, пока идёт запрос. */
  readonly confirmLabel: string;
  readonly busyLabel: string;
  readonly onConfirm: () => Promise<void>;
  readonly onClose: () => void;
}

/** Подтверждение опасного действия (удаление): красная кнопка, ошибка — внутри окна. */
export function ConfirmModal({ title, children, confirmLabel, busyLabel, onConfirm, onClose }: ConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Ref, а не состояние: двойной щелчок приходит раньше, чем React перерисует кнопку.
  const sending = useRef(false);

  const confirm = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (failure) {
      setError(errorMessage(failure));
      sending.current = false;
      setBusy(false);
    }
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
          <Button variant="danger" onClick={confirm} disabled={busy}>
            {busy ? busyLabel : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2 text-sm text-ink-muted">{children}</div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  );
}
