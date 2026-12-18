import { ArrowDown, ArrowDownUp, ArrowUp } from "lucide-react";
import { useState } from "react";
import { nextSort, type SortState } from "../domain/sort";

/** Выбранный столбец и направление сортировки таблицы; toggle — щелчок по заголовку. */
export function useSort<K extends string>(initial: SortState<K> | null = null) {
  const [sort, setSort] = useState<SortState<K> | null>(initial);
  const toggle = (key: K) => setSort((current) => nextSort(current, key));
  return [sort, toggle] as const;
}

/** Заголовок столбца со стрелками, как в Service Desk: щелчок — сортировать, ещё раз — в обратную сторону. */
export function SortHeader<K extends string>({
  label,
  column,
  sort,
  onSort,
}: {
  label: string;
  column: K;
  sort: SortState<K> | null;
  onSort: (column: K) => void;
}) {
  const active = sort?.key === column;
  const Arrow = !active ? ArrowDownUp : sort.dir === "asc" ? ArrowUp : ArrowDown;
  const ariaSort = !active ? "none" : sort.dir === "asc" ? "ascending" : "descending";
  return (
    <th scope="col" aria-sort={ariaSort}>
      <button type="button" onClick={() => onSort(column)} className={`inline-flex items-center gap-1 uppercase hover:text-ink ${active ? "text-ink" : ""}`}>
        {label}
        <Arrow size={12} className={active ? "text-brand" : "text-ink-muted/50"} aria-hidden="true" />
      </button>
    </th>
  );
}
