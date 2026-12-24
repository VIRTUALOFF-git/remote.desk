import { useEffect, type ReactNode } from "react";
import { detectPlatform, downloadUrl, primaryDownloads, type DownloadItem, type Platform } from "../domain/download";
import { buttonClass } from "../ui/Button";
import { Card } from "../ui/Card";
import { Logo } from "../ui/Logo";
import { AllVersions, fetchVersions, useVersions, VersionLabel, type Versions } from "./DownloadList";

function currentPlatform(): Platform {
  if (typeof navigator === "undefined") return "unknown";
  return detectPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

function DownloadButton({ item, version, primary }: { item: DownloadItem; version?: string; primary: boolean }) {
  return (
    <div className="flex flex-col gap-1.5">
      <a href={downloadUrl(item.file)} download className={buttonClass(primary ? "primary" : "secondary", "min-h-12 text-[15px]")}>
        Скачать: {item.title}
      </a>
      <div className="flex flex-wrap items-baseline gap-x-2 px-1 text-[13px] text-ink-muted">
        <span>{item.note}</span>
        <VersionLabel version={version} />
      </div>
    </div>
  );
}

const PLATFORM_HINTS: Partial<Record<Platform, ReactNode>> = {
  windows: <p className="text-[13px] text-ink-muted">Разовая программа скачивается архивом: откройте его и запустите программу из архива.</p>,
  mac: (
    <div className="flex flex-col gap-1.5 text-[13px] text-ink-muted">
      <p>
        Какой у вас Mac: меню с яблоком → «Об этом Mac». Строка «Чип» с Apple M1–M4 — первая кнопка, строка «Процессор» с Intel — вторая.
      </p>
      <p>
        Программа пока без подписи Apple: при первом запуске откройте «Системные настройки → Конфиденциальность и безопасность» и нажмите «Всё равно открыть».
      </p>
    </div>
  ),
};

const PLATFORM_NOTICE: Partial<Record<Platform, string>> = {
  mobile: "Откройте эту страницу на компьютере, которому нужна помощь: программа работает на Windows и Mac.",
  linux: "Для Linux программы пока нет. Скажите об этом инженеру — он поможет через показ экрана в браузере.",
};

const STEPS = [
  "Скачайте программу.",
  "Запустите её — установка для разовой помощи не нужна.",
  "Продиктуйте инженеру ID и пароль из окна программы. Подключиться без вас он не сможет.",
];

function ForThisComputer({ platform, versions }: { platform: Platform; versions: Versions }) {
  const items = primaryDownloads(platform);
  const notice = PLATFORM_NOTICE[platform];
  if (notice) {
    return (
      <Card>
        <p className="text-[15px] font-medium">{notice}</p>
      </Card>
    );
  }
  if (items.length === 0) return null;
  return (
    <section aria-label="Скачать для вашего компьютера" className="flex flex-col gap-4 rounded-card border border-line bg-white p-5">
      <h2 className="text-base font-semibold">Для вашего компьютера</h2>
      {items.map((item, index) => (
        <DownloadButton key={item.file} item={item} version={versions[item.file]} primary={index === 0} />
      ))}
      {PLATFORM_HINTS[platform]}
    </section>
  );
}

/** Открытая страница для клиентов: /download. Вход не нужен. */
export function DownloadPage({ platform = currentPlatform(), loadVersions = fetchVersions }: { platform?: Platform; loadVersions?: () => Promise<string> }) {
  const versions = useVersions(loadVersions);

  useEffect(() => {
    document.title = "Скачать программу — VIRTUAL OFFICE Remote";
  }, []);

  return (
    <div className="min-h-screen bg-page text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto max-w-[760px] px-4 py-3">
          <Logo />
        </div>
      </header>
      <main className="mx-auto flex max-w-[760px] flex-col gap-4 px-4 py-8">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-bold">Программа удалённой помощи</h1>
          <p className="text-[15px] text-ink-muted">
            Её попросит скачать инженер VIRTUALOFF, чтобы увидеть ваш экран и помочь. Подключиться без вашего разрешения он не сможет.
          </p>
        </div>
        <ForThisComputer platform={platform} versions={versions} />
        <Card title="Как это работает">
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
            {STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Card>
        <AllVersions versions={versions} />
      </main>
    </div>
  );
}
