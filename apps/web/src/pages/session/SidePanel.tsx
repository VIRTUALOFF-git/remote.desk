import { useState, type FormEvent } from "react";
import type { ChatMessage, SessionWindow } from "../../api/types";
import { billableMinutes, formatClock, toggleAt } from "../../domain/liveSession";
import { tabKeyHandler } from "../../ui/tabs";
import { NEEDS_DESK, NEEDS_ENGINE, NEEDS_SERVICE } from "../common";

export type SideTab = "ticket" | "chat" | "system" | "scripts";

export const TABS: readonly { id: SideTab; label: string }[] = [
  { id: "ticket", label: "Заявка" },
  { id: "chat", label: "Чат" },
  { id: "system", label: "Система" },
  { id: "scripts", label: "Скрипты" },
];

/** Что сделать при завершении сеанса. */
export interface EndChoices {
  readonly bill: boolean;
  readonly summary: boolean;
  readonly resolve: boolean;
}

const BUTTON =
  "inline-flex min-h-[38px] items-center justify-center gap-2 rounded-control border border-line bg-white px-3.5 text-[13px] font-semibold text-ink hover:bg-page disabled:cursor-not-allowed disabled:opacity-60";
const CHECK = "h-4 w-4 accent-[#00A35E]";

interface TicketProps {
  readonly data: SessionWindow;
  readonly elapsedMs: number;
  readonly note: string;
  readonly onNote: (note: string) => void;
  readonly choices: EndChoices;
  readonly onChoices: (choices: EndChoices) => void;
}

function TicketTab({ data, elapsedMs, note, onNote, choices, onChoices }: TicketProps) {
  const ticket = data.ticket;
  const [checks, setChecks] = useState(() => ticket?.checklist.map((item) => item.done) ?? []);
  if (!ticket) {
    return <p className="rounded-control bg-orange-50 px-3 py-2.5 text-[13px] text-orange-800">Сеанс без заявки — при завершении сервис попросит выбрать или создать её.</p>;
  }
  return (
    <>
      <div>
        <div className="text-xs text-ink-muted">
          Заявка #{ticket.id} · {data.org}
        </div>
        <div className="mt-0.5 text-base font-bold">{ticket.title}</div>
      </div>
      <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-[#F0FBF6] px-3.5 py-3 text-brand-darker">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2 2M9 2h6" />
        </svg>
        <div>
          <div className="text-xl font-bold tabular-nums">{formatClock(elapsedMs)}</div>
          <div className="text-xs">Время сеанса пойдёт в списание по заявке</div>
        </div>
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-[13px] font-semibold">Чек-лист</legend>
        {ticket.checklist.map((item, index) => (
          <label key={item.text} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" className={CHECK} checked={checks[index]} onChange={() => setChecks((c) => toggleAt(c, index))} />
            {item.text}
          </label>
        ))}
      </fieldset>
      <label className="flex flex-col gap-1.5 text-[13px] font-semibold">
        Заметка (уйдёт комментарием)
        <textarea value={note} onChange={(event) => onNote(event.target.value)} className="min-h-[72px] resize-y rounded-control border border-line p-2.5 text-[13px] font-normal" />
      </label>
      {ticket.hint && (
        <div className="rounded-xl border border-dashed border-gray-300 p-3 text-xs leading-relaxed text-ink-muted">
          <b className="text-ink">Подсказка ИИ:</b> {ticket.hint}
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={BUTTON} disabled title={NEEDS_ENGINE}>
          Снимок экрана
        </button>
        <button type="button" className={BUTTON} disabled title={NEEDS_SERVICE}>
          Позвать коллегу
        </button>
      </div>
      <fieldset className="flex flex-col gap-2 border-t border-gray-100 pt-3">
        <legend className="mb-1 text-xs text-ink-muted">При завершении:</legend>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" className={CHECK} checked={choices.bill} onChange={() => onChoices({ ...choices, bill: !choices.bill })} />
          Списать {billableMinutes(elapsedMs)} мин в заявку
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" className={CHECK} checked={choices.summary} onChange={() => onChoices({ ...choices, summary: !choices.summary })} />
          Приложить ИИ-итог сеанса комментарием
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" className={CHECK} checked={choices.resolve} onChange={() => onChoices({ ...choices, resolve: !choices.resolve })} />
          Перевести заявку в «Решена»
        </label>
      </fieldset>
    </>
  );
}

function ChatTab({ initial }: { initial: readonly ChatMessage[] }) {
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setMessages((list) => [...list, { from: "engineer", text: text.trim() }]);
    setText("");
  };
  return (
    <>
      <ol className="flex flex-col gap-2.5 text-[13px]" aria-label="Переписка">
        {messages.map((message, index) => (
          <li key={index} className={`max-w-[80%] rounded-xl px-3 py-2 ${message.from === "client" ? "self-start bg-gray-100 text-ink" : "self-end bg-brand-soft text-brand-darker"}`}>
            {message.text}
          </li>
        ))}
      </ol>
      <p className="text-center text-xs text-ink-muted">Переписка сохранится в заявке</p>
      <form onSubmit={send} className="flex gap-2">
        <input aria-label="Сообщение клиенту" placeholder="Сообщение клиенту…" value={text} onChange={(event) => setText(event.target.value)} className="h-10 flex-1 rounded-control border border-line px-3 text-[13px]" />
        <button type="submit" className={BUTTON}>
          Отправить
        </button>
      </form>
    </>
  );
}

function SystemTab({ data }: { data: SessionWindow }) {
  return (
    <>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-[13px]">
        {data.system.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-ink-muted">{row.label}</dt>
            <dd className={row.warn ? "text-amber-700" : ""}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className={`${BUTTON} self-start`} disabled title={NEEDS_DESK}>
        Обновить карточку в CMDB
      </button>
    </>
  );
}

function ScriptsTab({ data }: { data: SessionWindow }) {
  return (
    <>
      <p className="text-[13px] text-ink-muted">Готовые действия из библиотеки команды</p>
      {data.scripts.map((script) => (
        <button key={script.name} type="button" className={`${BUTTON} justify-between`} disabled title={NEEDS_ENGINE}>
          {script.name} <span className="font-medium text-ink-muted">{script.shell}</span>
        </button>
      ))}
    </>
  );
}

interface SidePanelProps extends TicketProps {
  readonly tab: SideTab;
  readonly onTab: (tab: SideTab) => void;
}

/** Боковая панель окна сеанса. Все вкладки остаются в памяти: чек-лист и чат не сбрасываются. */
export function SidePanel({ tab, onTab, ...ticketProps }: SidePanelProps) {
  const { data } = ticketProps;
  const panels: Record<SideTab, JSX.Element> = {
    ticket: <TicketTab {...ticketProps} />,
    chat: <ChatTab initial={data.chat} />,
    system: <SystemTab data={data} />,
    scripts: <ScriptsTab data={data} />,
  };
  return (
    <aside aria-label="Заявка и инструменты" className="flex max-w-[440px] flex-[1_1_380px] flex-col bg-white text-ink">
      <div role="tablist" aria-label="Боковая панель" className="flex border-b border-line px-2" onKeyDown={tabKeyHandler(TABS.map((t) => t.id), tab, onTab)}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => onTab(item.id)}
            className={`min-h-11 border-b-2 px-3 text-[13px] font-semibold ${tab === item.id ? "border-brand text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {TABS.map((item) => (
        <div key={item.id} id={`panel-${item.id}`} role="tabpanel" aria-labelledby={`tab-${item.id}`} hidden={tab !== item.id} className="flex flex-col gap-3.5 p-[18px] [&[hidden]]:hidden">
          {panels[item.id]}
        </div>
      ))}
    </aside>
  );
}
