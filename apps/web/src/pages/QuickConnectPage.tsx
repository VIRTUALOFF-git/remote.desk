import { useState } from "react";
import { createQuickCode, formatCode, isExpired, remainingLabel, type QuickCode } from "../domain/quickCode";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { useNow } from "../ui/useNow";

type Method = "program" | "view-only";

const METHODS: Record<Method, { title: string; text: string }> = {
  program: {
    title: "Разовая программа",
    text: "Клиент скачивает программу, запускает без установки и вводит код. Полное управление, файлы, буфер.",
  },
  "view-only": {
    title: "Только показ в браузере",
    text: "Клиент открывает ссылку и показывает экран. Управлять нельзя — только смотреть и подсказывать.",
  },
};

type CopyState = "idle" | "copied" | "failed";

/** Копирование в буфер: браузер может отказать — тогда честно говорим об этом. */
function useCopy(text: string): [CopyState, () => Promise<void>] {
  const [state, setState] = useState<CopyState>("idle");
  const copy = async () => {
    try {
      if (!navigator.clipboard) throw new Error("Буфер обмена недоступен");
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return [state, copy];
}

const COPY_STATUS: Record<CopyState, string> = { idle: "", copied: "Скопировано", failed: "Не удалось скопировать — продиктуйте код" };

function CodeView({ code, now, onCancel, onRenew }: { code: QuickCode; now: number; onCancel: () => void; onRenew: () => void }) {
  const expired = isExpired(code, now);
  const [copyState, copy] = useCopy(code.value);
  return (
    <Card title="Код для клиента">
      <div className={`text-5xl font-bold tracking-[0.12em] tabular-nums ${expired ? "text-gray-300 line-through" : ""}`}>
        {formatCode(code.value)}
      </div>
      {expired ? (
        <p role="status" className="text-sm text-red-800">Код истёк. Создайте новый.</p>
      ) : (
        <p className="text-sm text-ink-muted">
          Действует ещё <b className="tabular-nums text-ink">{remainingLabel(code, now)}</b> · одноразовый
          {code.ticket ? ` · заявка #${code.ticket}` : " · без заявки"}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {expired ? (
          <Button variant="primary" onClick={onRenew}>Создать новый код</Button>
        ) : (
          <>
            <Button variant="primary" onClick={copy}>Скопировать</Button>
            <Button onClick={onCancel}>Отменить код</Button>
          </>
        )}
      </div>
      <p role="status" className="min-h-5 text-sm text-ink-muted">{expired ? "" : COPY_STATUS[copyState]}</p>
    </Card>
  );
}

export function QuickConnectPage({ engineer = "current-engineer", clock = Date.now }: { engineer?: string; clock?: () => number }) {
  const [method, setMethod] = useState<Method>("program");
  const [ticket, setTicket] = useState("");
  const [code, setCode] = useState<QuickCode | null>(null);
  const now = useNow(1000, { active: code !== null, clock });

  const create = () => setCode(createQuickCode({ engineer, ticket: ticket.trim() || undefined, now: clock() }));

  return (
    <>
      <div>
        <h1 className="text-[26px] font-bold">Быстрое подключение</h1>
        <p className="mt-1 text-sm text-ink-muted">Для компьютера, которого нет в системе: код из 6 цифр, действует 15 минут, одноразовый.</p>
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <Card title="1. Способ" className="flex-[1_1_420px]">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Способ подключения</legend>
            {(Object.keys(METHODS) as Method[]).map((key) => (
              <label
                key={key}
                className={`flex cursor-pointer gap-3 rounded-control border p-3 ${method === key ? "border-brand bg-brand-soft/50" : "border-line"}`}
              >
                <input type="radio" name="method" className="mt-1" checked={method === key} onChange={() => setMethod(key)} />
                <span>
                  <b className="text-sm">{METHODS[key].title}</b>
                  <span className="block text-[13px] text-ink-muted">{METHODS[key].text}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">2. Заявка (необязательно)</span>
            <input
              inputMode="numeric"
              placeholder="Номер заявки"
              value={ticket}
              onChange={(event) => setTicket(event.target.value.replace(/\D/g, ""))}
              className="h-10 rounded-control border border-line px-3"
            />
            <span className="text-xs text-ink-muted">Без заявки сеанс попросит выбрать или создать её в конце.</span>
          </label>
          <Button variant="primary" onClick={create} disabled={code !== null && !isExpired(code, now)}>
            Создать код
          </Button>
        </Card>
        <div className="flex-[1_1_360px]">
          {code ? (
            <CodeView code={code} now={now} onCancel={() => setCode(null)} onRenew={create} />
          ) : (
            <Card>
              <p className="text-sm text-ink-muted">Код появится здесь. Его можно продиктовать клиенту по телефону или отправить ссылкой.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
