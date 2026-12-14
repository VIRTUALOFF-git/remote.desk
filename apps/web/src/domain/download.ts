/**
 * Страница скачивания программы: какие файлы есть, какую систему у посетителя
 * предложить первой и какая версия сейчас выложена.
 * Файлы кладёт scripts/publish-app.sh в /download/ под постоянными именами.
 */

export type Platform = "windows" | "mac" | "linux" | "mobile" | "unknown";

export interface DownloadItem {
  file: string;
  os: "windows" | "mac";
  title: string;
  note: string;
}

export const DOWNLOADS: readonly DownloadItem[] = [
  {
    file: "virtualoff-remote-windows-portable.zip",
    os: "windows",
    title: "Windows — разовая, без установки",
    note: "Чтобы инженер подключился сейчас. После сеанса на компьютере ничего не останется.",
  },
  {
    file: "virtualoff-remote-windows.exe",
    os: "windows",
    title: "Windows — с установкой",
    note: "Для постоянной помощи: в следующий раз не понадобятся коды.",
  },
  {
    file: "virtualoff-remote-mac-apple-silicon.pkg",
    os: "mac",
    title: "Mac с процессором Apple (M1–M4)",
    note: "Большинство Mac, купленных с конца 2020 года.",
  },
  {
    file: "virtualoff-remote-mac-intel.pkg",
    os: "mac",
    title: "Mac с процессором Intel",
    note: "Более старые Mac.",
  },
];

export const SUMS_FILE = "SHA256SUMS.txt";
export const VERSION_FILE = "version.txt";

export function downloadUrl(file: string): string {
  return `/download/${file}`;
}

/**
 * Система посетителя по строке браузера. iPad выдаёт себя за Mac,
 * но у него есть сенсорный экран — его считаем телефоном/планшетом.
 */
export function detectPlatform(userAgent: string, maxTouchPoints: number): Platform {
  if (/android|iphone|ipad|ipod|mobile/i.test(userAgent)) return "mobile";
  if (/windows nt/i.test(userAgent)) return "windows";
  if (/macintosh|mac os x/i.test(userAgent)) return maxTouchPoints > 1 ? "mobile" : "mac";
  if (/linux|x11|cros/i.test(userAgent)) return "linux";
  return "unknown";
}

/** Какие файлы показать крупно для этой системы; пусто — программы для неё нет. */
export function primaryDownloads(platform: Platform): DownloadItem[] {
  if (platform !== "windows" && platform !== "mac") return [];
  return DOWNLOADS.filter((item) => item.os === platform);
}

/** version.txt: «постоянное-имя  ←  имя-из-сборки-vX.Y.Z.расш» → { постоянное-имя: "X.Y.Z" }. */
export function parseVersions(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const match = /^(\S+)\s+←\s+\S*-v(\d+(?:\.\d+)+)\.[a-z]+\s*$/i.exec(line.trim());
    if (match) result[match[1]] = match[2];
  }
  return result;
}
