/** Сортировка таблиц по столбцу — щелчок по заголовку, как в Service Desk. */

export type SortDir = "asc" | "desc";

export interface SortState<K extends string> {
  readonly key: K;
  readonly dir: SortDir;
}

export type SortValue = string | number | boolean | null | undefined;

/** По какому значению строки сортировать каждый столбец. */
export type SortAccessors<T, K extends string> = Record<K, (row: T) => SortValue>;

const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === "string" && typeof b === "string") return collator.compare(a, b);
  return Number(a) - Number(b);
}

const isEmpty = (value: SortValue): boolean => value === null || value === undefined || value === "";

/** Новый список в нужном порядке; пустые значения — всегда в конце, равные строки не меняются местами. */
export function sortRows<T, K extends string>(rows: readonly T[], sort: SortState<K> | null, accessors: SortAccessors<T, K>): T[] {
  if (!sort) return [...rows];
  const read = accessors[sort.key];
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    const a = read(left);
    const b = read(right);
    if (isEmpty(a) || isEmpty(b)) return Number(isEmpty(a)) - Number(isEmpty(b));
    return sign * compareValues(a, b);
  });
}

/** Щелчок по заголовку: новый столбец — по возрастанию, тот же — сменить направление. */
export function nextSort<K extends string>(current: SortState<K> | null, key: K): SortState<K> {
  if (current?.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: "asc" };
}
