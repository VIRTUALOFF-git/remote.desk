import type { ChatMessage } from "../api/types";

/** Сколько сообщений клиента пришло после того, как инженер последний раз открывал чат. seen — сколько сообщений уже видел. */
export function unreadCount(messages: readonly ChatMessage[], seen: number): number {
  return messages.slice(Math.max(0, seen)).filter((message) => message.from === "client").length;
}
