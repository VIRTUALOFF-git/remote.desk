import { useEffect, useState } from "react";
import { useApi } from "../api/ApiContext";
import { ApiError } from "../api/http";
import type { QuickCodeStatus } from "../api/types";
import { formatEngineId } from "../domain/engineId";
import { connectionSteps, programStep } from "../domain/quickCode";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { errorMessage } from "../ui/Field";
import type { OpenViewer } from "./ConnectCard";

/** Как часто спрашивать сервис, ввёл ли клиент код. */
export const QUICK_CODE_POLL_MS = 3000;

const STYLE = { done: "bg-brand text-white", current: "bg-amber-500 text-white", pending: "bg-gray-100 text-ink-muted" };

/** Спрашиваем сервис, пока код ждёт клиента или сеанс по нему открыт; истёк, закрыт, не найден или нет входа — перестаём. */
function useQuickCodeStatus(codeId: string, pollMs: number): { status: QuickCodeStatus | null; error: string } {
  const api = useApi();
  const [status, setStatus] = useState<QuickCodeStatus | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await api.getQuickCode(codeId);
        if (!alive) return;
        setStatus(next);
        setError("");
        if (next.state === "waiting" || next.state === "redeemed") timer = setTimeout(poll, pollMs);
      } catch (failure) {
        if (!alive) return;
        setError(`Не удалось узнать, ввёл ли клиент код: ${errorMessage(failure)}`);
        const final = failure instanceof ApiError && (failure.status === 401 || failure.status === 404);
        if (!final) timer = setTimeout(poll, pollMs);
      }
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, codeId, pollMs]);
  return { status, error };
}

function stepNote(status: QuickCodeStatus | null, index: number): string {
  if (index !== 1 || status?.state !== "redeemed") return "";
  if (!status.engineId) return "код введён не в программе";
  return `ПК ${status.hostname || "без имени"} · ID ${formatEngineId(status.engineId)}`;
}

/**
 * Ход подключения разовой программы: шаги — по состоянию кода в сервисе;
 * «Открыть сеанс» — когда клиент ввёл код. У клиента всегда появится окно «Разрешить».
 */
export function QuickProgramSteps({ codeId, openViewer, pollMs = QUICK_CODE_POLL_MS }: { codeId: string; openViewer: OpenViewer; pollMs?: number }) {
  const api = useApi();
  const { status, error } = useQuickCodeStatus(codeId, pollMs);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [openError, setOpenError] = useState("");
  const current = programStep(status?.state ?? "waiting", opened);
  const canOpen = status?.state === "redeemed" && Boolean(status.engineId) && !busy;

  const open = async () => {
    setBusy(true);
    setOpenError("");
    try {
      const pass = await api.connectQuickCode(codeId);
      openViewer({ id: pass.engineId, password: pass.pass });
      setOpened(true);
    } catch (failure) {
      setOpenError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="4. Ход подключения">
      <ol className="flex flex-col gap-2.5">
        {connectionSteps("program", current).map((step, index) => (
          <li key={step.label} className={`flex items-center gap-3 text-sm ${step.state === "current" ? "font-semibold" : step.state === "pending" ? "text-ink-muted" : ""}`}>
            <span className={`grid h-[22px] w-[22px] flex-none place-items-center rounded-full text-xs font-bold ${STYLE[step.state]}`} aria-hidden="true">
              {step.state === "done" ? "✓" : index + 1}
            </span>
            <span className="flex-1">
              {step.label}
              {stepNote(status, index) && <span className="block text-xs font-normal text-ink-muted">{stepNote(status, index)}</span>}
            </span>
            <span className="text-xs font-normal text-ink-muted">{step.state === "done" ? "готово" : step.state === "current" ? "ждём" : ""}</span>
          </li>
        ))}
      </ol>
      {status?.state === "redeemed" && status.registeredAs && (
        <p className="rounded-lg bg-orange-50 px-2.5 py-2 text-xs leading-snug text-orange-800">
          В системе этот ID записан как «{status.registeredAs.name}»
          {status.registeredAs.organizationName ? ` (${status.registeredAs.organizationName})` : " (без клиента)"}. Убедитесь, что это нужный компьютер.
        </p>
      )}
      {status?.state === "closed" && <p className="text-xs text-ink-muted">Сеанс по коду закрыт. Для нового подключения создайте новый код.</p>}
      {status?.state === "redeemed" && status.engineId && (
        <p className="text-xs text-ink-muted">Сверьте имя ПК с клиентом по телефону. После «Открыть сеанс» клиенту нужно нажать «Разрешить» в окне на экране.</p>
      )}
      <Button variant="primary" className="self-start" disabled={!canOpen} onClick={open}>
        Открыть сеанс
      </Button>
      <p role="status" className="min-h-5 text-sm text-red-700">
        {openError || error}
      </p>
    </Card>
  );
}
