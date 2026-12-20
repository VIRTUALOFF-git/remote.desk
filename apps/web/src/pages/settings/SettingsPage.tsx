import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useApi, useLoad } from "../../api/ApiContext";
import { ApiError } from "../../api/http";
import { useOptionalAuth } from "../../auth/AuthContext";
import { agoLabel } from "../../domain/time";
import { isAdmin } from "../../domain/auth";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { useNow } from "../../ui/useNow";
import type { Cell, SecurityOption, ServerStatus, Settings } from "../../api/types";
import { routeShare, versionGroups } from "../../domain/settings";
import { SETTINGS_SECTIONS, isSettingsSection, settingsPath, type SettingsSection } from "../../layout/navigation";
import { TONES } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";
import { Tabs, type TabItem } from "../../ui/TabBar";
import { Toggle } from "../../ui/Toggle";
import { NEEDS_SERVICE } from "../common";
import { AppearanceCard } from "./AppearanceCard";
import { ConsentCard } from "./ConsentCard";
import { PageTitle } from "../../layout/PageTitle";
import { announceIntegrationChanged } from "../../layout/integrationChanged";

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
        <table className="data-table min-w-[820px]">
          <thead>
            <tr>
              <th>Клиент</th>
              {settings.policyColumns.map((column) => (
                <th key={column} className="pb-2 font-semibold">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {settings.policies.map((policy) => (
              <tr key={policy.org}>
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
        <table className="data-table min-w-[420px]">
          <thead>
            <tr>
              <th>Право</th>
              {settings.roles.map((role) => (
                <th key={role} className="pb-2 font-semibold">
                  {role}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {settings.permissions.map((permission) => (
              <tr key={permission.code}>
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

const SETTINGS_TABS: readonly TabItem<SettingsSection>[] = SETTINGS_SECTIONS;

function TabContent({ tab, settings }: { tab: SettingsSection; settings: Settings }) {
  switch (tab) {
    case "policies":
      return (
        <div className="flex flex-col gap-5">
          <Policies settings={settings} />
          <ConsentCard />
        </div>
      );
    case "roles":
      return (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(380px,1fr))] gap-5">
          <Roles settings={settings} />
          <Security settings={settings} />
        </div>
      );
    case "installers":
      return <Installers settings={settings} />;
    case "integrations":
      return <Integrations />;
    case "servers":
      return <Servers settings={settings} />;
    case "appearance":
      return <AppearanceCard />;
  }
}

/** Окно с предупреждением перед включением связки: ручные организации исчезнут. */
interface EnableIntegrationModalProps {
  readonly onClose: () => void;
  readonly onEnabled: (result: { removedOrganizations: number; movedDevices: number }) => void;
  /** Сервис ответил 409: связку уже включил кто-то другой. */
  readonly onAlreadyEnabled: () => void;
}

function EnableIntegrationModal({ onClose, onEnabled, onAlreadyEnabled }: EnableIntegrationModalProps) {
  const api = useApi();
  const confirm = async () => {
    try {
      onEnabled(await api.enableIntegration());
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) return onAlreadyEnabled();
      throw failure;
    }
  };
  return (
    <ConfirmModal title="Включить связку с Service Desk?" confirmLabel="Включить" busyLabel="Включаем…" onClose={onClose} onConfirm={confirm}>
      <p>
        Организации, заведённые вручную, будут удалены. Их компьютеры перейдут в «Неразобранные», история сеансов сохранится. Дальше клиенты берутся только
        из Service Desk. Выключить связку можно только на сервере.
      </p>
    </ConfirmModal>
  );
}

/** Связь с Service Desk: состояние и включение связки (только администратор). */
function Integrations() {
  const now = useNow(60_000);
  const canEnable = isAdmin(useOptionalAuth()?.profile);
  const [version, setVersion] = useState(0);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState("");
  const state = useLoad((api) => api.getIntegration(), [version]);

  /** Окно закрывается, состояние перечитывается здесь и в меню. */
  const finish = (text: string) => {
    setAsking(false);
    setNotice(text);
    setVersion((v) => v + 1);
    announceIntegrationChanged();
  };
  const enabled = (result: { removedOrganizations: number; movedDevices: number }) =>
    finish(`Связка включена. Удалено организаций: ${result.removedOrganizations}, компьютеров в «Неразобранных»: ${result.movedDevices}`);

  return (
    <Card title="Service Desk" label="Service Desk">
      {notice && (
        <p role="status" className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      <StateView state={state}>
        {(integration) => (
          <>
            <ul className="flex flex-col gap-1 text-[13px] leading-relaxed text-ink-muted">
              <li>{integration.enabled ? "Связка: включена" : "Связка: не включена"}</li>
              <li>
                {integration.lastSyncAt !== undefined
                  ? `Последний обмен: ${agoLabel(integration.lastSyncAt, now)}`
                  : "Переходник деска ещё не выходил на связь"}
              </li>
              <li>Ждут отправки в деск: {integration.pendingOutbox}</li>
            </ul>
            {integration.lastError && <p className="text-[13px] text-red-700">Ошибка переходника: {integration.lastError}</p>}
            {canEnable && !integration.enabled && integration.connected && (
              <Button variant="primary" className="self-start" onClick={() => setAsking(true)}>
                Включить связку с Service Desk
              </Button>
            )}
            {canEnable && !integration.enabled && !integration.connected && (
              <p className="text-[13px] text-ink-muted">Кнопка включения появится, когда переходник Service Desk выйдет на связь</p>
            )}
          </>
        )}
      </StateView>
      {asking && (
        <EnableIntegrationModal onClose={() => setAsking(false)} onEnabled={enabled} onAlreadyEnabled={() => finish("Связка с Service Desk уже включена")} />
      )}
    </Card>
  );
}

/** Разделы настроек — вкладками, как в Service Desk; вкладка видна в адресе (/settings/servers). */
function SettingsView({ settings, tab }: { settings: Settings; tab: SettingsSection }) {
  const navigate = useNavigate();
  // replace: стрелки на клавиатуре листают вкладки — не засоряем историю «Назад».
  const choose = (id: SettingsSection) => navigate(settingsPath(id), { replace: true });
  return (
    <>
      <Tabs label="Разделы настроек" tabs={SETTINGS_TABS} value={tab} onChange={choose} idPrefix="settings" />
      <div id="settings-panel" role="tabpanel" tabIndex={0} className="focus:outline-none" aria-labelledby={`settings-tab-${tab}`}>
        <TabContent tab={tab} settings={settings} />
      </div>
    </>
  );
}

/** Экран 7: все настройки — вкладками на одной странице; в левом меню только пункт «Настройки». */
export function SettingsPage() {
  const { section } = useParams();
  const tab = isSettingsSection(section) ? section : "policies";
  const state = useLoad((api) => api.getSettings());
  return (
    <>
      <PageTitle title="Настройки удалённого доступа" subtitle="Правила по клиентам, права сотрудников, установка агента, интеграции, серверы соединения и оформление." />
      <StateView state={state}>{(settings) => <SettingsView settings={settings} tab={tab} />}</StateView>
    </>
  );
}
