import { Card } from "../../ui/Card";
import { AllVersions, fetchVersions, useVersions } from "../DownloadList";

/** Вкладка «Установщики»: те же файлы, что на открытой странице /download. */
export function InstallersTab() {
  const versions = useVersions(fetchVersions);
  return (
    <div className="flex flex-col gap-5">
      <Card title="Установка программы">
        <p className="text-[13px] leading-relaxed text-ink-muted">
          После установки компьютер сам появляется в «Неразобранных» — отнесите его к клиенту. Для разовой помощи установка не нужна.
        </p>
        <a href="/download" target="_blank" rel="noreferrer" className="self-start text-sm font-semibold text-brand-darker hover:underline">
          Страница для клиента: /download
        </a>
      </Card>
      <AllVersions versions={versions} />
    </div>
  );
}
