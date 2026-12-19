/** Пункт быстрого поиска (Ctrl K): страница консоли или компьютер. */
export interface Command {
  readonly id: string;
  readonly group: "Страницы" | "Компьютеры";
  readonly label: string;
  /** Клиент, пользователь, ID — по ним тоже ищем. */
  readonly hint?: string;
  readonly to: string;
}

const DEFAULT_LIMIT = 8;

const normalize = (text: string): string => text.toLocaleLowerCase("ru-RU").replace(/ё/g, "е");

/** Цифры ID пишут и с пробелами, и без: сравниваем без пробелов. */
const compact = (text: string): string => text.replace(/\s+/g, "");

/** Подходящие пункты: каждое слово запроса есть в названии или подсказке; начало названия — выше. */
export function searchCommands(items: readonly Command[], query: string, limit = DEFAULT_LIMIT): Command[] {
  const q = normalize(query.trim());
  if (!q) return items.slice(0, limit);
  const words = q.split(/\s+/);
  const qCompact = compact(q);
  const scored = items.flatMap((item, index) => {
    const haystack = normalize(`${item.label} ${item.hint ?? ""}`);
    const matches = words.every((word) => haystack.includes(word)) || (/\d/.test(qCompact) && compact(haystack).includes(qCompact));
    if (!matches) return [];
    const starts = normalize(item.label).startsWith(words[0]) ? 0 : 1;
    return [{ item, rank: starts, index }];
  });
  return scored
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map((entry) => entry.item);
}
