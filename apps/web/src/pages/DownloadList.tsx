import { useEffect, useState } from "react";
import { DOWNLOADS, SUMS_FILE, VERSION_FILE, downloadUrl, parseVersions } from "../domain/download";
import { buttonClass } from "../ui/Button";

export type Versions = Record<string, string>;

export async function fetchVersions(): Promise<string> {
  const response = await fetch(downloadUrl(VERSION_FILE), { cache: "no-store" });
  if (!response.ok) throw new Error(`version.txt: ${response.status}`);
  return response.text();
}

/** Номер версии необязателен: не загрузился — страница всё равно работает. */
export function useVersions(load: () => Promise<string>): Versions {
  const [versions, setVersions] = useState<Versions>({});
  useEffect(() => {
    let alive = true;
    load()
      .then((text) => alive && setVersions(parseVersions(text)))
      .catch(() => alive && setVersions({}));
    return () => {
      alive = false;
    };
  }, [load]);
  return versions;
}

export function VersionLabel({ version }: { version?: string }) {
  return version ? <span className="text-xs font-medium text-ink-muted">версия {version}</span> : null;
}

/** Все файлы программы с версиями — на открытой странице /download и в настройках. */
export function AllVersions({ versions }: { versions: Versions }) {
  return (
    <section aria-label="Все версии" className="flex flex-col gap-3 rounded-card border border-line bg-white p-5">
      <h2 className="text-base font-semibold">Все версии</h2>
      <ul className="flex flex-col divide-y divide-line">
        {DOWNLOADS.map((item) => (
          <li key={item.file} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{item.title}</div>
              <VersionLabel version={versions[item.file]} />
            </div>
            <a href={downloadUrl(item.file)} download className={buttonClass("secondary")}>
              Скачать
            </a>
          </li>
        ))}
      </ul>
      <a href={downloadUrl(SUMS_FILE)} className="self-start text-[13px] text-brand-darker underline underline-offset-2">
        Контрольные суммы SHA-256 — для проверки файлов
      </a>
    </section>
  );
}
