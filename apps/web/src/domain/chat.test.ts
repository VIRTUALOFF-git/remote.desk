import type { ChatMessage } from "../api/types";
import { unreadCount } from "./chat";

const client = (text: string): ChatMessage => ({ from: "client", text });
const engineer = (text: string): ChatMessage => ({ from: "engineer", text });

describe("unreadCount", () => {
  it("counts client messages the engineer has not seen yet", () => {
    const messages = [client("Здравствуйте"), engineer("Добрый день"), client("Принтер не печатает"), client("Ещё 1С висит")];
    expect(unreadCount(messages, 0)).toBe(3);
    expect(unreadCount(messages, 2)).toBe(2);
    expect(unreadCount(messages, 4)).toBe(0);
  });

  it("ignores the engineer's own messages and odd seen values", () => {
    expect(unreadCount([engineer("Подключился")], 0)).toBe(0);
    expect(unreadCount([client("Спасибо")], 10)).toBe(0);
    expect(unreadCount([client("Спасибо")], -3)).toBe(1);
  });
});
