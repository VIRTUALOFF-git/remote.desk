import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useApi, useLoad } from "../../api/ApiContext";
import { ApiError } from "../../api/http";
import { useOptionalAuth } from "../../auth/AuthContext";
import { agoLabel } from "../../domain/time";
import { isAdmin } from "../../domain/auth";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { useNow } from "../../ui/useNow";
import { SETTINGS_SECTIONS, isSettingsSection, settingsPath, type SettingsSection } from "../../layout/navigation";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";
import { Tabs, type TabItem } from "../../ui/TabBar";
import { AppearanceCard } from "./AppearanceCard";
import { InstallersTab } from "./InstallersTab";
import { RolesTab } from "./RolesTab";
import { RulesCard } from "./RulesCard";
import { ServersTab } from "./ServersTab";
import { PageTitle } from "../../layout/PageTitle";
import { announceIntegrationChanged } from "../../layout/integrationChanged";

const SETTINGS_TABS: readonly TabItem<SettingsSection>[] = SETTINGS_SECTIONS;

function TabContent({ tab }: { tab: SettingsSection }) {
  switch (tab) {
    case "policies":
      return <RulesCard />;
    case "roles":
      return <RolesTab />;
    case "installers":
      return <InstallersTab />;
    case "integrations":
      return <Integrations />;
    case "servers":
      return <ServersTab />;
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

/** Экран 7: разделы настроек — вкладками, как в Service Desk; вкладка видна в адресе (/settings/servers). */
export function SettingsPage() {
  const { section } = useParams();
  const navigate = useNavigate();
  const tab = isSettingsSection(section) ? section : "policies";
  // replace: стрелки на клавиатуре листают вкладки — не засоряем историю «Назад».
  const choose = (id: SettingsSection) => navigate(settingsPath(id), { replace: true });
  return (
    <>
      <PageTitle title="Настройки удалённого доступа" subtitle="Правила по клиентам, права сотрудников, установка программы, интеграции, сервер соединения и оформление." />
      <Tabs label="Разделы настроек" tabs={SETTINGS_TABS} value={tab} onChange={choose} idPrefix="settings" />
      <div id="settings-panel" role="tabpanel" tabIndex={0} className="focus:outline-none" aria-labelledby={`settings-tab-${tab}`}>
        <TabContent tab={tab} />
      </div>
    </>
  );
}
