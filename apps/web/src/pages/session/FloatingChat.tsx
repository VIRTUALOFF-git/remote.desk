import { Minus } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ChatMessage } from "../../api/types";

const QUICK_REPLIES = ["Сейчас посмотрю", "Не трогайте мышь, пожалуйста", "Готово, проверьте"];

interface FloatingChatProps {
  readonly messages: readonly ChatMessage[];
  readonly clientName: string;
  readonly onSend: (text: string) => void;
  readonly onClose: () => void;
}

/** Чат поверх экрана клиента: открывается кнопкой «Чат», не закрывает сам экран. */
export function FloatingChat({ messages, clientName, onSend, onClose }: FloatingChatProps) {
  const titleId = useId();
  const [text, setText] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Фокус — в поле ввода; после закрытия — обратно туда, откуда открыли (кнопка «Чат»).
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => previous?.focus?.();
  }, []);
  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView?.({ block: "end" });
  }, [messages.length]);

  const send = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText("");
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(text);
  };

  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      className="absolute bottom-4 right-4 z-10 flex h-[440px] max-h-[calc(100%-2rem)] w-[340px] max-w-[calc(100%-2rem)] flex-col overflow-hidden rounded-card border border-line bg-white text-ink shadow-2xl"
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
        <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="text-[13px] font-semibold">
            Чат с клиентом
          </h2>
          <div className="truncate text-[11.5px] text-ink-muted">{clientName}</div>
        </div>
        <button type="button" onClick={onClose} aria-label="Свернуть чат" className="grid h-7 w-7 place-items-center rounded-lg text-ink-muted hover:bg-page hover:text-ink">
          <Minus size={16} aria-hidden="true" />
        </button>
      </div>
      <ol ref={list} className="flex flex-1 flex-col gap-2 overflow-y-auto bg-page px-3.5 py-3 text-[13px]" aria-label="Переписка">
        {messages.length === 0 && <li className="m-auto text-xs text-ink-muted">Сообщений пока нет</li>}
        {messages.map((message, index) => (
          <li key={index} className={`max-w-[82%] rounded-xl px-3 py-2 ${message.from === "client" ? "self-start bg-white text-ink shadow-card" : "self-end bg-brand-soft text-brand-darker"}`}>
            {message.text}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-1.5 border-t border-line-soft px-3 pt-2">
        {QUICK_REPLIES.map((reply) => (
          <button key={reply} type="button" onClick={() => send(reply)} className="rounded-full border border-line px-2.5 py-1 text-[11.5px] text-ink-muted hover:border-brand/50 hover:text-ink">
            {reply}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2 p-3">
        <input ref={input} aria-label="Сообщение клиенту" placeholder="Сообщение клиенту…" value={text} onChange={(event) => setText(event.target.value)} className="h-9 min-w-0 flex-1 rounded-control border border-line px-3 text-[13px]" />
        <button type="submit" className="h-9 rounded-control bg-brand px-3 text-[13px] font-semibold text-white hover:bg-brand-dark">
          Отправить
        </button>
      </form>
    </div>
  );
}
