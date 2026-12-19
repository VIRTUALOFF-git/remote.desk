import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApi, useLoad } from "../api/ApiContext";
import { clientLink, connectionSteps, formatCode, fromIssued, isExpired, remainingLabel, type QuickCode, type QuickMethod } from "../domain/quickCode";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { ErrorText, errorMessage } from "../ui/Field";
import { Select, withAll } from "../ui/Select";
import { useNow } from "../ui/useNow";
import { NEEDS_SERVICE } from "./common";
import { openInNewTab, type OpenViewer } from "./ConnectCard";
import { QuickProgramSteps } from "./QuickProgramSteps";
import { PageTitle } from "../layout/PageTitle";

const METHODS: Record<QuickMethod, { title: string; text: string }> = {
  "view-only": { title: "Только показ", text: "Через браузер, ничего не скачивать. Видно экран, без управления" },
  program: { title: "Управление", text: "Разовая программа без установки. Мышь, клавиатура, файлы" },
  keep: { title: "Сделать постоянным", text: "Установить агент — компьютер попадёт в список устройств" },
};

const CLIENT_TEXT: Record<QuickMethod, { text: string; button: string; hint: string }> = {
  "view-only": {
    text: "Инженер увидит ваш экран и сможет показывать, куда нажать. Управлять компьютером он не сможет. Ничего скачивать не нужно.",
    button: "Показать экран",
    hint: "Браузер спросит, что показать: весь экран или одно окно.",
  },
  program: {
    text: "Скачайте программу помощи. Устанавливать её не нужно: она закроется после сеанса, и на компьютере ничего не останется.",
    button: "Скачать для Windows",
    hint: "Есть версия для Mac.",
  },
  keep: {
    text: "Инженер предлагает установить постоянную помощь: в следующий раз не нужны коды. Каждое подключение — только с вашего разрешения.",
    button: "Установить помощь VIRTUALOFF",
    hint: "Доступ можно отключить в любой момент.",
  },
};

type CopyState = "idle" | "copied" | "failed";

/** Копирование в буфер: браузер может отказать — тогда честно говорим об этом. */
function useCopy(): [CopyState, (text: string) => Promise<void>] {
  const [state, setState] = useState<CopyState>("idle");
  const copy = async (text: string) => {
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

function CodeView({ code, link, now, onCancel, onRenew }: { code: QuickCode; link: string; now: number; onCancel: () => void; onRenew: () => void }) {
  const expired = isExpired(code, now);
  const [copyState, copy] = useCopy();
  return (
    <section aria-label="Код для клиента" className="flex flex-col gap-3.5 rounded-card bg-ink p-5 text-white">
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-[220px] flex-1">
          <div className="text-[13px] text-gray-300">3. Код для клиента · одноразовый{code.ticket ? ` · заявка #${code.ticket}` : " · без заявки"}</div>
          <div className={`mt-1 text-[44px] font-bold tracking-[0.14em] tabular-nums ${expired ? "text-gray-500 line-through" : ""}`}>{formatCode(code.value)}</div>
          <div className="break-all text-[13px] text-emerald-300">{link}</div>
        </div>
        {!expired && (
          <div className="text-right">
            <div className="text-[13px] text-gray-300">Действует ещё</div>
            <div className="text-[22px] font-bold tabular-nums">{remainingLabel(code, now)}</div>
          </div>
        )}
      </div>
      {expired ? (
        <>
          <p role="status" className="text-sm text-red-300">Код истёк. Создайте новый.</p>
          <Button variant="primary" className="self-start" onClick={onRenew}>Создать новый код</Button>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="dark" onClick={() => copy(code.value)}>Скопировать код</Button>
          <Button variant="dark" onClick={() => copy(link)}>Скопировать ссылку</Button>
          <Button variant="dark" disabled title={NEEDS_SERVICE}>Telegram</Button>
          <Button variant="dark" disabled title={NEEDS_SERVICE}>SMS</Button>
          <Button variant="dark" disabled title={NEEDS_SERVICE}>Почта</Button>
          <Button variant="dark" className="ml-auto bg-transparent" onClick={onCancel}>Отменить код</Button>
        </div>
      )}
      <p role="status" className="min-h-5 text-sm text-gray-300">{expired ? "" : COPY_STATUS[copyState]}</p>
    </section>
  );
}

function Steps({ method }: { method: QuickMethod }) {
  const STYLE = { done: "bg-brand text-white", current: "bg-amber-500 text-white", pending: "bg-gray-100 text-ink-muted" };
  return (
    <Card title="4. Ход подключения">
      <ol className="flex flex-col gap-2.5">
        {connectionSteps(method, 1).map((step, index) => (
          <li key={step.label} className={`flex items-center gap-3 text-sm ${step.state === "current" ? "font-semibold" : step.state === "pending" ? "text-ink-muted" : ""}`}>
            <span className={`grid h-[22px] w-[22px] flex-none place-items-center rounded-full text-xs font-bold ${STYLE[step.state]}`} aria-hidden="true">
              {step.state === "done" ? "✓" : index + 1}
            </span>
            <span className="flex-1">{step.label}</span>
            <span className="text-xs font-normal text-ink-muted">{step.state === "done" ? "готово" : step.state === "current" ? "ждём" : ""}</span>
          </li>
        ))}
      </ol>
      <Button variant="primary" className="self-start" disabled title={NEEDS_SERVICE}>Открыть сеанс, когда клиент разрешит</Button>
    </Card>
  );
}

/** Правая колонка: что увидит клиент. Это картинка-пример, а не настоящие кнопки. */
function ClientPreview({ method, link, code, engineer }: { method: QuickMethod; link: string; code?: string; engineer: string }) {
  const text = CLIENT_TEXT[method];
  return (
    <section aria-label="Что увидит клиент" className="flex min-w-0 flex-[1_1_440px] flex-col gap-4">
      <div className="text-xs font-bold uppercase tracking-wide text-ink-muted">Клиент · открыл ссылку</div>
      <div className="overflow-hidden rounded-card border border-line bg-white" aria-hidden="true">
        <div className="flex h-9 items-center gap-2 bg-gray-100 px-3">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
          <span className="h-2.5 w-2.5 rounded-full bg-gray-300" />
          <span className="ml-2 flex-1 truncate rounded-md bg-white px-2.5 py-1 text-xs text-ink-muted">{link}</span>
        </div>
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-full bg-violet-500 font-bold text-white">{engineer.slice(0, 1)}</div>
            <div>
              <div className="font-bold">Вам помогает {engineer}</div>
              <div className="text-[13px] text-ink-muted">VIRTUALOFF</div>
            </div>
          </div>
          <p className="text-sm leading-relaxed">{text.text}</p>
          <div className="grid min-h-12 place-items-center rounded-control bg-brand text-[15px] font-semibold text-white">{text.button}</div>
          <p className="text-xs text-ink-muted">{text.hint}</p>
        </div>
      </div>
      {method !== "view-only" && (
        <>
          <p className="text-[13px] text-ink-muted">
            Пока клиентская страница по коду не готова, программу можно дать прямой ссылкой:{" "}
            <a href="/download" target="_blank" rel="noopener" className="font-medium text-brand-darker underline underline-offset-2">
              {`${window.location.host}/download`}
            </a>
          </p>
          <div className="text-xs font-bold uppercase tracking-wide text-ink-muted">Программа помощи на компьютере клиента</div>
          <div className="max-w-[460px] overflow-hidden rounded-card bg-white shadow-xl" aria-hidden="true">
            <div className="flex items-center gap-2 bg-ink px-3.5 py-2.5 text-[13px] font-semibold text-white">
              Помощь VIRTUALOFF <span className="ml-auto font-normal text-gray-400">подписано</span>
            </div>
            <div className="flex flex-col gap-3 p-[14px]">
              <div className="text-[13px] font-semibold">Код от инженера</div>
              <div className="rounded-control border-2 border-brand px-3 py-1.5 text-2xl font-bold tracking-[0.14em]">{code ? formatCode(code) : "— — —"}</div>
              <p className="text-[13px] text-ink-muted">Подключение только к серверу VIRTUALOFF. Ввести чужой адрес здесь нельзя.</p>
              <p className="rounded-lg bg-orange-50 px-2.5 py-2 text-xs leading-snug text-orange-800">
                Запущено без прав администратора: окна с запросом пароля инженер не сможет нажимать. Есть кнопка «Перезапустить с правами».
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function isMethod(value: string | null): value is QuickMethod {
  return value !== null && value in METHODS;
}

export function QuickConnectPage({
  engineer = "current-engineer",
  clock = Date.now,
  openViewer = openInNewTab,
  pollMs,
}: {
  engineer?: string;
  clock?: () => number;
  openViewer?: OpenViewer;
  pollMs?: number;
}) {
  const [params] = useSearchParams();
  const initial = params.get("method");
  const [method, setMethod] = useState<QuickMethod>(isMethod(initial) ? initial : "program");
  // С Главной можно прийти с номером заявки: /quick?ticket=10495.
  const [ticket, setTicket] = useState(() => (params.get("ticket") ?? "").replace(/\D/g, ""));
  const [org, setOrg] = useState("");
  const [code, setCode] = useState<QuickCode | null>(null);
  const [issuing, setIssuing] = useState(false);
  const [error, setError] = useState("");
  const api = useApi();
  const now = useNow(1000, { active: code !== null, clock });
  const lookups = useLoad(async (api) => {
    const [overview, profile] = await Promise.all([api.getOverview(), api.getProfile()]);
    return { orgs: overview.organizations.map((o) => o.name), name: profile.name };
  });
  const orgs = lookups.status === "ready" ? lookups.data.orgs : [];
  const name = lookups.status === "ready" ? lookups.data.name : "инженер";
  const link = clientLink(window.location.origin, code?.value ?? "••••••");

  /** Код выдаёт сервис и показывает его один раз: значение живёт только на этом экране. */
  const create = async () => {
    setIssuing(true);
    setError("");
    try {
      setCode(fromIssued(await api.createQuickCode(ticket.trim() || undefined), engineer));
    } catch (failure) {
      setError(`Не удалось создать код: ${errorMessage(failure)}`);
    } finally {
      setIssuing(false);
    }
  };

  return (
    <>
      <PageTitle title="Быстрое подключение" subtitle="К компьютеру, которого нет в системе: по коду, без установки агента. Выберите способ — справа видно, что увидит клиент." />
      <div className="flex flex-wrap items-start gap-6">
        <section aria-label="Сторона инженера" className="flex min-w-0 flex-[1_1_540px] flex-col gap-4">
          <div className="text-xs font-bold uppercase tracking-wide text-ink-muted">Инженер · в сервисе или из заявки</div>
          <Card title="1. Способ">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
              {(Object.keys(METHODS) as QuickMethod[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={method === key}
                  onClick={() => setMethod(key)}
                  className={`flex min-h-11 flex-col gap-1 rounded-xl p-3 text-left ${method === key ? "border-2 border-brand bg-brand-soft/50" : "border border-line bg-white hover:border-gray-300"}`}
                >
                  <b className="text-sm">{METHODS[key].title}</b>
                  <span className={`text-xs leading-snug ${method === key ? "text-brand-darker" : "text-ink-muted"}`}>{METHODS[key].text}</span>
                </button>
              ))}
            </div>
            <div className="text-sm font-semibold">2. К чему привязать</div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs text-ink-muted">
                Заявка
                <input
                  inputMode="numeric"
                  placeholder="Номер заявки"
                  value={ticket}
                  onChange={(event) => setTicket(event.target.value.replace(/\D/g, ""))}
                  className="h-10 rounded-control border border-line px-3 text-sm text-ink"
                />
              </label>
              <Select label="Клиент" value={org} options={withAll(orgs, "Не выбран")} onChange={setOrg} className="min-w-[200px] flex-1 [&>button]:min-h-10" />
            </div>
            <p className="text-xs text-ink-muted">Можно без заявки — в конце сеанса сервис попросит выбрать или создать её.</p>
            <Button variant="primary" className="self-start" onClick={create} disabled={issuing || (code !== null && !isExpired(code, now))}>
              Создать код
            </Button>
            <ErrorText>{error}</ErrorText>
          </Card>
          {code ? (
            <>
              <CodeView code={code} link={link} now={now} onCancel={() => setCode(null)} onRenew={create} />
              {method === "program" && code.id ? (
                <QuickProgramSteps key={code.id} codeId={code.id} openViewer={openViewer} pollMs={pollMs} />
              ) : (
                <Steps method={method} />
              )}
            </>
          ) : (
            <Card>
              <p className="text-sm text-ink-muted">Код появится здесь. Его можно продиктовать клиенту по телефону или отправить ссылкой.</p>
            </Card>
          )}
        </section>
        <ClientPreview method={method} link={link} code={code?.value} engineer={name} />
      </div>
    </>
  );
}
