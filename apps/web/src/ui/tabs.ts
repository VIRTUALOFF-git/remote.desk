import type { KeyboardEvent } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Стрелки, Home и End для списка вкладок: выбирают соседнюю вкладку и ставят на неё фокус.
 * Вкладки внутри tablist должны идти в том же порядке, что и ids.
 */
export function tabKeyHandler<T extends string>(ids: readonly T[], current: T, choose: (id: T) => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const index = ids.indexOf(current);
    let next: number;
    if (event.key in STEP) next = (index + STEP[event.key] + ids.length) % ids.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = ids.length - 1;
    else return;
    event.preventDefault();
    choose(ids[next]);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
}
