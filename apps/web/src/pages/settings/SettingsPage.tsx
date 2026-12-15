import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import type { Cell, SecurityOption, ServerStatus, Settings } from "../../api/types";
import { routeShare, versionGroups } from "../../domain/settings";
import type { SettingsSection } from "../../layout/navigation";
import { TONES } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";
import { Toggle } from "../../ui/Toggle";
import { NEEDS_SERVICE } from "../common";
import { ConsentCard } from "./ConsentCard";

function CellText({ cell }: { cell: Cell }) {
  if (!cell.tone) return <span>{cell.text}</span>;
  return <span className={`inline-block rounded-md px-1.5 py-0.5 text-xs font-semibold ${TONES[cell.tone]}`}>{cell.text}</span>;
}

function Policies({ settings }: { settings: Settings }) {
  return (
    <Card
      title="Правила по клиентам"
      action={
        <div className="flex flex-wrap gap-2">
          <Button disabled title={NEEDS_SERVICE}>Шаблон по умолчанию</Button>
          <Button variant="primary" disabled title={NEEDS_SERVICE}>Добавить правило</Button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead>
            <tr className="text-left text-xs text-ink-muted">
              <th className="pb-2 font-semibold">Клиент</th>
              {settings.policyColumns.map((column) => (
                <th key={column} className="pb-2 font-semibold">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {settings.policies.map((policy) => (
              <tr key={policy.org} className="border-t border-gray-100">
                <td className="py-2.5">
                  <b>{policy.org}</b>
                  <span className="block text-xs text-ink-muted">{policy.summary}</span>
                </td>
                {policy.cells.map((cell, index) => (
                  <td key={settings.policyColumns[index]}>
                    <CellText cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Roles({ settings }: { settings: Settings }) {
  return (
    <Card title="Права сотрудников">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-[13px]">
          <thead>
            <tr className="text-left text-xs text-ink-muted">
              <th className="pb-2 font-semibold">Право</th>
              {settings.roles.map((role) => (
                <th key={role} className="pb-2 font-semibold">
                  {role}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {settings.permissions.map((permission) => (
              <tr key={permission.code} className="border-t border-gray-100">
                <td className="py-2" title={permission.code}>
                  {permission.label}
                </td>
                {permission.values.map((cell, index) => (
                  <td key={settings.roles[index]}>
                    <CellText cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-muted">Коды прав: {settings.permissions.map((p) => p.code).join(", ")}</p>
    </Card>
  );
}

/** Переключатели безопасности: сохраняются сразу, при ошибке остаются как были. */
function Security({ settings }: { settings: Settings }) {
  const api = useApi();
  const [options, setOptions] = useState<readonly SecurityOption[]>(settings.security);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");

  const change = async (option: SecurityOption, enabled: boolean) => {
    setPending(option.id);
    setError("");
    try {
      const saved = await api.setSecurityOption(option.id, enabled);
      setOptions((list) => list.map((o) => (o.id === saved.id ? saved : o)));
    } catch (failure) {
      setError(`Не удалось сохранить «${option.label}»: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setPending(null);
    }
  };

  return (
    <Card title="Безопасность">
      {options.map((option) => (
        <Toggle key={option.id} label={option.label} checked={option.enabled} disabled={pending === option.id} onChange={(enabled) => change(option, enabled)} />
      ))}
      {error && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-[13px] text-red-800">
          {error}
        </p>
      )}
      <p className="text-[13px] text-ink-muted">
        Хранить записи: <b className="text-ink">{settings.retention.recordingsDays} дней</b> · журнал сеансов: <b className="text-ink">{settings.retention.journalYears} года</b>
      </p>
    </Card>
  );
}

function Installers({ settings }: { settings: Settings }) {
  const { installer } = settings;
  const groups = versionGroups(installer.versions, installer.latest);
  return (
    <Card title="Установка агента" action={<Button variant="primary" disabled title={NEEDS_SERVICE}>Собрать установщик</Button>}>
      <p className="text-[13px] leading-relaxed text-ink-muted">Установщик знает клиента: после установки компьютер сам появляется в списке и привязывается к карточке оборудования по серийному номеру.</p>
      <code className="block overflow-x-auto whitespace-nowrap rounded-control bg-ink px-3.5 py-3 font-mono text-xs leading-relaxed text-emerald-100">{installer.command}</code>
      <div className="flex flex-wrap gap-2">
        {["Для GPO", "Для macOS (.pkg)", "Linux (.deb)", "Ссылка клиенту"].map((label) => (
          <Button key={label} disabled title={NEEDS_SERVICE}>
            {label}
          </Button>
        ))}
      </div>
      <dl className="flex flex-col gap-1.5 text-[13px]">
        <div className="flex justify-between">
          <dt>Версия {installer.latest} (свежая)</dt>
          <dd>{groups.fresh}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Та же ветка, не последняя</dt>
          <dd>{groups.recent}</dd>
        </div>
        <div className={`flex justify-between ${groups.outdated ? "font-semibold text-orange-800" : ""}`}>
          <dt>Устарели (старая ветка)</dt>
          <dd>{groups.outdated}</dd>
        </div>
      </dl>
      {groups.outdated > 0 && (
        <Button className="self-start" disabled title={NEEDS_SERVICE}>
          Обновить устаревшие
        </Button>
      )}
    </Card>
  );
}

const SERVER_DOT: Record<ServerStatus["state"], string> = { ok: "bg-emerald-500", warning: "bg-amber-500", down: "bg-red-500" };
const SERVER_STATE: Record<ServerStatus["state"], string> = { ok: "работает", warning: "есть замечания", down: "не работает" };

function Servers({ settings }: { settings: Settings }) {
  const share = routeShare(settings.routesToday.direct, settings.routesToday.relay);
  return (
    <Card title="Свои серверы соединения">
      <p className="text-[13px] leading-relaxed text-ink-muted">Всё идёт через наши серверы, а не чужое облако. Напрямую, когда сеть позволяет; иначе — через ретранслятор.</p>
      <ul className="flex flex-col gap-2.5 text-[13px]">
        {settings.servers.map((server) => (
          <li key={server.name} className="flex items-center gap-2.5 rounded-control border border-line px-3 py-2.5">
            <span className={`h-2.5 w-2.5 rounded-full ${SERVER_DOT[server.state]}`} role="img" aria-label={SERVER_STATE[server.state]} />
            <b className="flex-1">{server.name}</b>
            <span className={server.state === "ok" ? "text-ink-muted" : "text-orange-800"}>{server.detail}</span>
          </li>
        ))}
      </ul>
      <div className="h-2 overflow-hidden rounded-full bg-sky-200" role="img" aria-label={`Сегодня ${share.direct}% напрямую, ${share.relay}% через ретранслятор`}>
        <div className="h-2 bg-emerald-500" style={{ width: `${share.direct}%` }} />
      </div>
      <p className="text-[13px] text-ink-muted">
        Сегодня: {share.direct}% напрямую, {share.relay}% через ретранслятор
      </p>
    </Card>
  );
}

function SettingsView({ settings, section }: { settings: Settings; section?: SettingsSection }) {
  useEffect(() => {
    if (section) document.getElementById(`settings-${section}`)?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [section]);
  return (
    <>
      <div id="settings-policies" className="scroll-mt-6">
        <Policies settings={settings} />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(380px,1fr))] gap-5">
        <div id="settings-roles" className="scroll-mt-6">
          <Roles settings={settings} />
        </div>
        <Security settings={settings} />
        <ConsentCard />
        <div id="settings-installers" className="scroll-mt-6">
          <Installers settings={settings} />
        </div>
        <div id="settings-servers" className="scroll-mt-6">
          <Servers settings={settings} />
        </div>
      </div>
    </>
  );
}

/** Экран 7: правила, права ролей, безопасность, установщики и серверы — на одной странице, как в макете. */
export function SettingsPage({ section }: { section?: SettingsSection }) {
  const state = useLoad((api) => api.getSettings());
  return (
    <>
      <div>
        <h1 className="text-[26px] font-bold">Настройки удалённого доступа</h1>
        <p className="mt-1 text-sm text-ink-muted">Правила по клиентам, права сотрудников, установка агента и свои серверы соединения.</p>
      </div>
      <StateView state={state}>{(settings) => <SettingsView settings={settings} section={section} />}</StateView>
    </>
  );
}
