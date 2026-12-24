import { Check, Minus, UserRound } from "lucide-react";
import { useState } from "react";
import { useLoad } from "../../api/ApiContext";
import { ROLE_LABELS, type Engineer, type LiveSession, type Role } from "../../api/types";
import { ROLE_HINTS, engineerStats, roleRights } from "../../domain/roles";
import { formatDuration, whenLabel, type SessionRecord } from "../../domain/sessions";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { DeskBadge, DeskManaged } from "../../ui/DeskMark";
import { ErrorText } from "../../ui/Field";
import { PANEL_SLOT, PanelSection, QuickPanel } from "../../ui/QuickPanel";
import { Select } from "../../ui/Select";
import { StateView } from "../../ui/StateView";
import { ROLE_OPTIONS } from "./EngineerModals";
import type { EngineerChanges } from "./useEngineerChange";

type EngineerTab = "rights" | "log";

const nowLabel = (engineer: Engineer, live: readonly LiveSession[]): string => {
  if (!engineer.active) return "Выключен";
  const session = live.find((s) => s.engineer === engineer.name);
  return session ? `В сеансе · ${session.device}` : "Не в сеансе";
};

interface EngineerCardProps {
  readonly engineer: Engineer;
  readonly isSelf: boolean;
  readonly sessions: readonly SessionRecord[];
  readonly live: readonly LiveSession[];
  readonly now: number;
  readonly changes: EngineerChanges;
  readonly onClose: () => void;
  readonly onPassword: () => void;
}

/** Мини-карточка инженера: что ему разрешает роль, цифры за месяц и последние сеансы. */
export function EngineerCard({ engineer, isSelf, sessions, live, now, changes, onClose, onPassword }: EngineerCardProps) {
  const [tab, setTab] = useState<EngineerTab>("rights");
  const permissions = useLoad((api) => api.getPermissions());
  const stats = engineerStats(engineer.name, sessions, now);
  const fromDesk = engineer.source === "service-desk";
  return (
    <aside aria-label="Карточка инженера" className={PANEL_SLOT}>
      <QuickPanel
        icon={<UserRound size={16} />}
        code={engineer.login}
        title={engineer.name}
        subtitle={nowLabel(engineer, live)}
        badges={
          <>
            <Badge tone="green">{ROLE_LABELS[engineer.role]}</Badge>
            {!engineer.active && <Badge tone="gray">выключен</Badge>}
            {fromDesk && <DeskBadge />}
          </>
        }
        onClose={onClose}
        tabs={{
          items: [
            { id: "rights", label: "Права" },
            { id: "log", label: "Журнал" },
          ],
          value: tab,
          onChange: setTab,
          idPrefix: `engineer-${engineer.id}`,
        }}
        stats={[
          { value: String(stats.sessionsMonth), label: "сеансов за месяц" },
          { value: stats.avgMinutes === null ? "—" : String(stats.avgMinutes), label: "мин в среднем" },
          { value: stats.rating === null ? "—" : stats.rating.toLocaleString("ru-RU", { maximumFractionDigits: 1 }), label: "оценка" },
        ]}
        footer={
          fromDesk ? (
            <DeskManaged className="self-center" />
          ) : (
            <>
              <Button className="min-h-[34px]" onClick={onPassword}>
                Сменить пароль
              </Button>
              <Button
                variant={engineer.active ? "danger" : "secondary"}
                className="min-h-[34px]"
                onClick={() => changes.change({ active: !engineer.active })}
                disabled={changes.busy || isSelf}
                title={isSelf ? "Себя выключить нельзя" : undefined}
              >
                {engineer.active ? "Выключить" : "Включить"}
              </Button>
            </>
          )
        }
      >
        {tab === "rights" ? (
          <>
            <PanelSection title="Роль">
              {isSelf ? (
                <p className="text-[13px]">{ROLE_LABELS[engineer.role]} — свою роль поменять нельзя.</p>
              ) : fromDesk ? (
                <p className="text-[13px]">{ROLE_LABELS[engineer.role]} — роль задаётся в Service Desk.</p>
              ) : (
                <Select label="Роль" value={engineer.role} options={ROLE_OPTIONS} onChange={(role) => changes.change({ role: role as Role })} />
              )}
              <p className="text-xs text-ink-muted">{ROLE_HINTS[engineer.role]}</p>
            </PanelSection>
            <PanelSection title="Что разрешено">
              <StateView state={permissions}>
                {(table) => (
                  <ul aria-label="Права роли" className="flex flex-col gap-1">
                    {roleRights(table, engineer.role).map((right) => (
                      <li key={right.id} className={`flex items-center gap-2 text-[13px] ${right.allowed ? "" : "text-ink-muted"}`}>
                        {right.allowed ? <Check size={15} className="text-brand" aria-label="можно" /> : <Minus size={15} aria-label="нельзя" />}
                        {right.label}
                      </li>
                    ))}
                  </ul>
                )}
              </StateView>
              <p className="text-xs text-ink-muted">Права задаёт роль. Ограничить доступ к отдельным клиентам можно будет вместе с сервисом.</p>
            </PanelSection>
            <ErrorText>{changes.error}</ErrorText>
          </>
        ) : stats.recent.length === 0 ? (
          <p className="text-[13px] text-ink-muted">Сеансов ещё не было.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {stats.recent.map((session) => (
              <li key={session.id} className="text-[13px]">
                <div className="text-xs text-ink-muted">{whenLabel(session.startedAt, now)}</div>
                <div>
                  {session.device} · {session.org} · {formatDuration(session.durationMin)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </QuickPanel>
    </aside>
  );
}
