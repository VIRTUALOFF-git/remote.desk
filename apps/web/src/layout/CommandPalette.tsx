import { Monitor, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { useAuth } from "../auth/AuthContext";
import { isAdmin } from "../domain/auth";
import { searchCommands, type Command } from "../domain/commands";
import { ALL_NAV } from "./navigation";

const compactId = (id: string): string => id.replace(/\s+/g, "");

function usePageCommands(): Command[] {
  const admin = isAdmin(useAuth().profile);
  return useMemo(
    () =>
      ALL_NAV.filter((item) => !item.soon && (admin || !item.adminOnly)).map((item) => ({
        id: `page:${item.path}`,
        group: "Страницы" as const,
        label: item.label,
        to: item.path,
      })),
    [admin],
  );
}

function useDeviceCommands(): Command[] {
  const state = useLoad((api) => api.listDevices());
  return useMemo(
    () =>
      state.status === "ready"
        ? state.data.map((device) => ({
            id: `pc:${device.id}`,
            group: "Компьютеры" as const,
            label: device.name,
            hint: `${device.org} · ${device.user} · ID ${device.id}`,
            to: `/devices?q=${encodeURIComponent(compactId(device.id))}`,
          }))
        : [],
    [state],
  );
}

/** Окно быстрого поиска (Ctrl K): страницы консоли и компьютеры, выбор стрелками и Enter. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const titleId = useId();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const pages = usePageCommands();
  const devices = useDeviceCommands();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const results = useMemo(() => searchCommands([...pages, ...devices], query), [pages, devices, query]);
  const current = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const go = (command: Command | undefined) => {
    onClose();
    // Ничего не подошло — ищем текст по всем компьютерам.
    navigate(command ? command.to : `/devices?q=${encodeURIComponent(query.trim())}`);
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (results.length > 0 || query.trim()) go(results[current]);
    }
  };

  // Окно модальное: Esc закрывает его откуда угодно, Tab не уводит фокус на страницу под ним.
  const onDialogKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab") {
      event.preventDefault();
      input.current?.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-gray-900/40 p-4 pt-[12vh]" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onDialogKey} className="w-full max-w-[560px] overflow-hidden rounded-card border border-line bg-white text-ink shadow-2xl">
        <h2 id={titleId} className="sr-only">
          Быстрый поиск
        </h2>
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search size={18} className="flex-none text-ink-muted" aria-hidden="true" />
          <input
            ref={input}
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls={listId}
            aria-activedescendant={results[current] ? `${listId}-${current}` : undefined}
            aria-label="Что найти"
            placeholder="Компьютер, клиент, ID или раздел…"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKey}
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-gray-400"
          />
          <kbd className="rounded-[5px] border border-line bg-page px-1.5 text-[11px] text-ink-muted">Esc</kbd>
        </div>
        <ul id={listId} role="listbox" aria-label="Результаты" className="max-h-[360px] overflow-y-auto p-2">
          {results.map((command, index) => {
            const selected = index === current;
            const showGroup = index === 0 || results[index - 1].group !== command.group;
            return (
              <li key={command.id} role="presentation">
                {showGroup && <div className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[.07em] text-ink-muted">{command.group}</div>}
                <div
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={selected}
                  onMouseMove={() => setActive(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => go(command)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-control px-2.5 py-2 text-sm ${selected ? "bg-brand-soft text-brand-darker" : "text-ink"}`}
                >
                  {command.group === "Компьютеры" && <Monitor size={15} className="flex-none text-ink-muted" aria-hidden="true" />}
                  <span className="font-medium">{command.label}</span>
                  {command.hint && <span className="truncate text-xs text-ink-muted">{command.hint}</span>}
                </div>
              </li>
            );
          })}
        </ul>
        {results.length === 0 && <p className="px-4 pb-4 text-sm text-ink-muted">Ничего не нашли. Enter — искать «{query.trim()}» среди всех компьютеров.</p>}
        <div className="flex gap-4 border-t border-line-soft px-4 py-2 text-[11.5px] text-ink-muted">
          <span>↑ ↓ — выбрать</span>
          <span>Enter — открыть</span>
        </div>
      </div>
    </div>
  );
}

/** Ctrl K (⌘K на Mac) открывает и закрывает быстрый поиск из любой страницы консоли. */
export function useCommandShortcut(toggle: () => void): void {
  const toggleRef = useRef(toggle);
  toggleRef.current = toggle;
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && (event.key === "k" || event.key === "K" || event.code === "KeyK")) {
        event.preventDefault();
        toggleRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
