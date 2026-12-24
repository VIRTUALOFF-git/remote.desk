import { Building2 } from "lucide-react";
import { DeskManaged } from "../../ui/DeskMark";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { OrgSummary } from "../../api/types";
import { deviceAction, lastSeenLabel, type Device } from "../../domain/devices";
import { orgActivity } from "../../domain/orgs";
import { plural } from "../../domain/plural";
import { formatDuration, whenLabel, type SessionRecord } from "../../domain/sessions";
import { useOrg } from "../../layout/OrgContext";
import { Button } from "../../ui/Button";
import { PANEL_SLOT, PanelRow, PanelSection, QuickPanel } from "../../ui/QuickPanel";
import { NEEDS_SERVICE, sessionPath } from "../common";

type OrgTab = "info" | "devices" | "history";

const hours = (minutes: number) => (minutes / 60).toLocaleString("ru-RU", { maximumFractionDigits: 1 });

/** Полоса «в сети / не в сети»: доля парка, который сейчас доступен. */
export function FleetBar({ online, total }: { online: number; total: number }) {
  const percent = total > 0 ? Math.round((online / total) * 100) : 0;
  return (
    <div className="h-1.5 w-full rounded-full bg-gray-200" role="img" aria-label={`В сети ${online} из ${total}`}>
      <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
    </div>
  );
}

function DeviceList({ devices, now }: { devices: readonly Device[]; now: number }) {
  const navigate = useNavigate();
  if (devices.length === 0) return <p className="text-[13px] text-ink-muted">Компьютеров пока нет — привяжите их в «Неразобранных».</p>;
  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {devices.map((device) => {
        const offline = deviceAction(device) === "wake";
        return (
          <li key={device.id} className="flex items-center gap-2.5 py-2 text-[13px]">
            <span className={`h-2 w-2 flex-none rounded-full ${device.online ? "bg-emerald-500" : "bg-gray-300"}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{device.name}</b>
              <span className="block truncate text-xs text-ink-muted">
                {device.user} · {device.online ? "в сети" : lastSeenLabel(device, now)}
              </span>
            </span>
            <Button
              className="min-h-[30px] px-2.5 text-xs"
              disabled={offline}
              title={offline ? NEEDS_SERVICE : undefined}
              aria-label={`Подключиться: ${device.name}`}
              onClick={() => navigate(sessionPath(device.id))}
            >
              Подключиться
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function History({ sessions, now }: { sessions: readonly SessionRecord[]; now: number }) {
  if (sessions.length === 0) return <p className="text-[13px] text-ink-muted">Сеансов ещё не было.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {sessions.map((session) => (
        <li key={session.id} className="text-[13px]">
          <div className="text-xs text-ink-muted">{whenLabel(session.startedAt, now)}</div>
          <div>
            {session.device} · {session.engineer} · {formatDuration(session.durationMin)}
            {session.ticket ? ` · заявка #${session.ticket}` : " · без заявки"}
          </div>
        </li>
      ))}
    </ul>
  );
}

interface OrgCardProps {
  readonly org: OrgSummary;
  readonly devices: readonly Device[];
  readonly sessions: readonly SessionRecord[];
  readonly now: number;
  readonly onClose: () => void;
  readonly onRename: () => void;
  readonly onDelete: () => void;
  /** Почему клиента нельзя удалить; нет — можно. */
  readonly removalLock?: string;
}

/** Мини-карточка клиента справа от таблицы — как карточка в Service Desk. */
export function OrgCard({ org, devices, sessions, now, onClose, onRename, onDelete, removalLock }: OrgCardProps) {
  const navigate = useNavigate();
  const [, setOrg] = useOrg();
  const [tab, setTab] = useState<OrgTab>("info");
  const activity = orgActivity(org.name, devices, sessions, now);
  const openFiltered = (path: string) => {
    setOrg(org.name);
    navigate(path);
  };
  return (
    <aside aria-label="Карточка организации" className={PANEL_SLOT}>
      <QuickPanel
        icon={<Building2 size={16} />}
        title={org.name}
        subtitle={`${org.devices} ${plural(org.devices, ["компьютер", "компьютера", "компьютеров"])} · в сети ${org.online}`}
        onClose={onClose}
        tabs={{
          items: [
            { id: "info", label: "Сведения" },
            { id: "devices", label: `Компьютеры (${activity.devices.length})` },
            { id: "history", label: "История" },
          ],
          value: tab,
          onChange: setTab,
          idPrefix: `org-${org.id}`,
        }}
        stats={[
          { value: String(org.devices), label: plural(org.devices, ["компьютер", "компьютера", "компьютеров"]) },
          { value: String(activity.sessionsMonth), label: "сеансов за месяц" },
          { value: hours(activity.minutesMonth), label: "часов за месяц" },
        ]}
        footer={
          <>
            <Button variant="primary" className="min-h-[34px]" onClick={() => openFiltered("/devices")}>
              Компьютеры
            </Button>
            {org.source === "service-desk" ? (
              <DeskManaged className="self-center" />
            ) : (
              <>
                <Button className="min-h-[34px]" onClick={onRename}>
                  Переименовать
                </Button>
                <Button className="min-h-[34px] text-red-700" disabled={removalLock !== undefined} title={removalLock} onClick={onDelete}>
                  Удалить
                </Button>
              </>
            )}
          </>
        }
      >
        {tab === "info" && (
          <>
            <PanelSection title="Состояние парка">
              <FleetBar online={org.online} total={org.devices} />
              <dl>
                <PanelRow label="В сети">{org.online}</PanelRow>
                <PanelRow label="Не в сети">{org.devices - org.online}</PanelRow>
              </dl>
            </PanelSection>
            <PanelSection title="Работа за месяц">
              <dl>
                <PanelRow label="Сеансов">{activity.sessionsMonth}</PanelRow>
                <PanelRow label="Время">{formatDuration(activity.minutesMonth)}</PanelRow>
              </dl>
            </PanelSection>
            <PanelSection title="Последние сеансы">
              <History sessions={activity.recent.slice(0, 3)} now={now} />
            </PanelSection>
          </>
        )}
        {tab === "devices" && <DeviceList devices={activity.devices} now={now} />}
        {tab === "history" && <History sessions={activity.recent} now={now} />}
      </QuickPanel>
    </aside>
  );
}
