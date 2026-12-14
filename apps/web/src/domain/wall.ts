export type TileStatus = "online" | "busy" | "warning" | "idle" | "offline";

export interface WallTile {
  readonly deviceId: string;
  readonly name: string;
  readonly user: string;
  readonly group: string;
  readonly status: TileStatus;
  /** Загрузка процессора, %; нет — компьютер не в сети. */
  readonly cpu?: number;
  /** Короткая пометка на миниатюре: «Диск 95%», «Иванова в сеансе». */
  readonly badge?: string;
}

/** Особая группа: компьютеры с предупреждением и не в сети. */
export const PROBLEMS = "Проблемные";

export function tilesInGroup(tiles: readonly WallTile[], group: string): WallTile[] {
  if (group === PROBLEMS) return tiles.filter((t) => t.status === "warning" || t.status === "offline");
  return tiles.filter((t) => t.group === group);
}

export function toggleSelection(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}

/** Общий канал делится поровну между экранами на стене. */
export function perScreenMbps(totalMbps: number, screens: number): number {
  return screens > 0 ? Math.round((totalMbps / screens) * 10) / 10 : 0;
}
