import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ChatMessage } from "../../api/types";

const QUICK_REPLIES = ["Сейчас посмотрю", "Не трогайте мышь, пожалуйста", "Готово, проверьте"];

interface SessionChatProps {
  readonly messages: readonly ChatMessage[];
  readonly onSend: (text: string) => void;
}

/** Переписка с клиентом — вкладка «Чат» правой панели окна сеанса. Текст клиента выводится только как текст. */
export function SessionChat({ messages, onSend }: SessionChatProps) {
  const [text, setText] = useState("");
  const list = useRef<HTMLOListElement>(null);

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
    <>
      <ol ref={list} className="flex min-h-[240px] flex-col gap-2 rounded-control bg-page p-3 text-[13px]" aria-label="Переписка">
        {messages.length === 0 && <li className="m-auto text-xs text-ink-muted">Сообщений пока нет</li>}
        {messages.map((message, index) => (
          <li key={index} className={`max-w-[85%] rounded-xl px-3 py-2 ${message.from === "client" ? "self-start bg-white text-ink shadow-card" : "self-end bg-brand-soft text-brand-darker"}`}>
            {message.text}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-1.5">
        {QUICK_REPLIES.map((reply) => (
          <button key={reply} type="button" onClick={() => send(reply)} className="rounded-full border border-line px-2.5 py-1 text-[12px] text-ink-muted hover:border-brand/50 hover:text-ink">
            {reply}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2">
        <input aria-label="Сообщение клиенту" placeholder="Сообщение клиенту…" value={text} onChange={(event) => setText(event.target.value)} className="h-10 min-w-0 flex-1 rounded-control border border-line px-3 text-[13px]" />
        <button type="submit" className="h-10 rounded-control bg-brand px-3.5 text-[13px] font-semibold text-white hover:bg-brand-dark">
          Отправить
        </button>
      </form>
    </>
  );
}
