/**
 * Акцентный цвет консоли — как «Оформление» в Service Desk: десять цветов, по умолчанию зелёный.
 * Выбор хранится только в этом браузере. Tailwind берёт цвет brand из CSS-переменных (tailwind.config.js).
 */

export type AccentId =
  | "green"
  | "blue"
  | "indigo"
  | "teal"
  | "orange"
  | "yellow"
  | "rose"
  | "fuchsia"
  | "violet"
  | "gray";

export interface Accent {
  readonly id: AccentId;
  readonly label: string;
  /** Кнопки, активный пункт меню. */
  readonly base: string;
  /** Наведение. */
  readonly dark: string;
  /** Нажатие и текст на светлой подложке. */
  readonly darker: string;
  /** Светлая подложка выбранного. */
  readonly soft: string;
}

export const ACCENTS: readonly Accent[] = [
  { id: "green", label: "Зелёный", base: "#00A35E", dark: "#00854D", darker: "#00663B", soft: "#E6F9F1" },
  { id: "blue", label: "Синий", base: "#2563EB", dark: "#1D4ED8", darker: "#1E40AF", soft: "#EFF6FF" },
  { id: "indigo", label: "Индиго", base: "#6366F1", dark: "#4F46E5", darker: "#4338CA", soft: "#EEF2FF" },
  { id: "teal", label: "Бирюзовый", base: "#0D9488", dark: "#0F766E", darker: "#115E59", soft: "#F0FDFA" },
  { id: "orange", label: "Оранжевый", base: "#EA580C", dark: "#C2410C", darker: "#9A3412", soft: "#FFF7ED" },
  { id: "yellow", label: "Жёлтый", base: "#A16207", dark: "#854D0E", darker: "#713F12", soft: "#FEFCE8" },
  { id: "rose", label: "Розовый", base: "#E11D48", dark: "#BE123C", darker: "#9F1239", soft: "#FFF1F2" },
  { id: "fuchsia", label: "Фуксия", base: "#C026D3", dark: "#A21CAF", darker: "#86198F", soft: "#FDF4FF" },
  { id: "violet", label: "Фиолетовый", base: "#9333EA", dark: "#7E22CE", darker: "#6B21A8", soft: "#FAF5FF" },
  { id: "gray", label: "Серый", base: "#64748B", dark: "#475569", darker: "#334155", soft: "#F1F5F9" },
];

export const DEFAULT_ACCENT: AccentId = "green";

const STORAGE_KEY = "remote.accent";

function findAccent(id: string | null): Accent | undefined {
  return ACCENTS.find((accent) => accent.id === id);
}

/** «#00A35E» → «0 163 94»: так Tailwind сможет добавлять прозрачность (bg-brand/40). */
function channels(hex: string): string {
  const value = Number.parseInt(hex.slice(1), 16);
  return `${(value >> 16) & 255} ${(value >> 8) & 255} ${value & 255}`;
}

export function accentVars(id: AccentId): Record<string, string> {
  const accent = findAccent(id) ?? ACCENTS[0];
  return {
    "--brand": channels(accent.base),
    "--brand-dark": channels(accent.dark),
    "--brand-darker": channels(accent.darker),
    "--brand-soft": channels(accent.soft),
  };
}

/** Сохранённый цвет; если хранилище закрыто или там мусор — зелёный. */
export function readAccent(storage: Storage | undefined = globalThis.localStorage): AccentId {
  try {
    return findAccent(storage?.getItem(STORAGE_KEY) ?? null)?.id ?? DEFAULT_ACCENT;
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function saveAccent(id: AccentId, storage: Storage | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(STORAGE_KEY, id);
  } catch {
    // Браузер запретил хранилище (приватный режим): цвет действует до перезагрузки страницы.
  }
}

export function applyAccent(id: AccentId, root: HTMLElement = document.documentElement): void {
  for (const [name, value] of Object.entries(accentVars(id))) root.style.setProperty(name, value);
  root.dataset.accent = id;
}
