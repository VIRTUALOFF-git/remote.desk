/** Сравнение версий «1.4.10» и «1.4.2» по частям. */
export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export interface VersionCount {
  readonly version: string;
  readonly count: number;
}

export interface VersionGroups {
  /** Свежая версия. */
  readonly fresh: number;
  /** Та же ветка (1.4.x), но не последняя. */
  readonly recent: number;
  /** Старая ветка — пора обновлять. */
  readonly outdated: number;
}

const branch = (version: string): string => version.split(".").slice(0, 2).join(".");

export function versionGroups(versions: readonly VersionCount[], latest: string): VersionGroups {
  const sum = (match: (v: string) => boolean) => versions.filter((v) => match(v.version)).reduce((total, v) => total + v.count, 0);
  return {
    fresh: sum((v) => compareVersions(v, latest) >= 0),
    recent: sum((v) => compareVersions(v, latest) < 0 && branch(v) === branch(latest)),
    outdated: sum((v) => compareVersions(branch(v), branch(latest)) < 0),
  };
}

/** Доля соединений напрямую и через ретранслятор, в процентах. */
export function routeShare(direct: number, relay: number): { direct: number; relay: number } {
  const total = direct + relay;
  if (total === 0) return { direct: 0, relay: 0 };
  const directPercent = Math.round((direct / total) * 100);
  return { direct: directPercent, relay: 100 - directPercent };
}
