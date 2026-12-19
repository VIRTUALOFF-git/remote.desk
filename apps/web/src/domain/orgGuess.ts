import type { Device } from "./devices";

/** Имена, которые Windows и сборщики ставят всем подряд: по ним клиента не угадать. */
const GENERIC = new Set(["DESKTOP", "LAPTOP", "WIN", "WINDOWS", "PC", "USER", "ADMIN", "MINI", "NOTEBOOK", "COMPUTER", "HOME", "OFFICE"]);
const MIN_PREFIX = 3;

/** Имя без номера в конце, заглавными: «acc-pc03» → «ACC-PC». Стандартные имена — null. */
export function namePrefix(name: string): string | null {
  const upper = name.trim().toUpperCase();
  const prefix = upper.replace(/\d+$/, "").replace(/[-_ ]+$/, "");
  const head = upper.split(/[-_ ]/)[0];
  const base = prefix.length >= MIN_PREFIX ? prefix : upper;
  if (base.length < MIN_PREFIX || GENERIC.has(head) || GENERIC.has(base)) return null;
  return base;
}

export interface OrgGuess {
  readonly org: string;
  /** Привязанные ПК с похожим именем — показываем инженеру, почему так решили. */
  readonly like: readonly string[];
}

/** Подсказка «куда положить» по похожим именам уже привязанных ПК; решает всё равно инженер. */
export function guessOrg(name: string, devices: readonly Device[]): OrgGuess | null {
  const prefix = namePrefix(name);
  if (!prefix) return null;
  const byOrg = new Map<string, string[]>();
  for (const device of devices) {
    if (!device.org || namePrefix(device.name) !== prefix) continue;
    byOrg.set(device.org, [...(byOrg.get(device.org) ?? []), device.name]);
  }
  let best: OrgGuess | null = null;
  for (const [org, like] of byOrg) if (!best || like.length > best.like.length) best = { org, like };
  return best;
}
