import { Link, useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { Attention, Integration, LiveSession, Organization, Overview, Profile, WaitingCode } from "../api/types";
import { plural } from "../domain/plural";
import { formatCode, remainingLabel } from "../domain/quickCode";
import { greeting } from "../domain/time";
import { SourceBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card, Stat } from "../ui/Card";
import { StateView } from "../ui/StateView";
import { useNow } from "../ui/useNow";
import { ConnectCard, type OpenViewer } from "./ConnectCard";
import { elapsed, sessionPath } from "./common";

const ATTENTION_STYLE: Record<Attention["level"], string> = {
  critical: "bg-red-50 text-red-800",
  warning: "bg-orange-50 text-orange-800",
  info: "bg-gray-100 text-gray-700",
};

function LiveSessions({ sessions, now }: { sessions: readonly LiveSession[]; now: number }) {
  const navigate = useNavigate();
  return (
    <Card title="Идут сейчас" action={<Link to="/sessions" className="text-[13px] font-semibold text-brand-dark hover:text-brand-darker">Все сеансы</Link>}>
      {sessions.length === 0 && <p className="text-sm text-ink-muted">Сейчас никто не подключён.</p>}
      {sessions.map((session) => (
        <div key={session.id} className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-2.5 text-sm">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <b>{session.device}</b> <span className="text-ink-muted">· {session.org}</span>
            <div className="text-xs text-ink-muted">
              {session.engineer} · {session.ticket ? `заявка #${session.ticket}` : "без заявки"}
            </div>
          </div>
          <SourceBadge source={session.source} />
          <span className="w-[52px] text-right tabular-nums">{elapsed(session.startedAt, now)}</span>
          <Button className="min-h-[34px]" onClick={() => navigate(sessionPath(session.deviceId))} aria-label={`Присоединиться к сеансу ${session.device}`}>
            Присоединиться
          </Button>
        </div>
      ))}
    </Card>
  );
}

function Organizations({ organizations }: { organizations: readonly Organization[] }) {
  return (
    <Card title="Организации" action={<Button className="min-h-[34px]" disabled title="Раздел «Организации» — скоро">Добавить свою</Button>}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-muted">
              <th className="pb-2 font-semibold">Название</th>
              <th className="pb-2 font-semibold">Устройств</th>
              <th className="pb-2 font-semibold">В сети</th>
              <th className="pb-2 font-semibold">Сеансов/мес</th>
              <th className="pb-2 font-semibold">Откуда</th>
            </tr>
          </thead>
          <tbody>
            {organizations.map((org) => (
              <tr key={org.name} className="border-t border-gray-100">
                <td className="py-2 font-semibold">{org.name}</td>
                <td>{org.devices}</td>
                <td>{org.online}</td>
                <td>{org.sessionsPerMonth}</td>
                <td>
                  <SourceBadge source={org.source} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function AttentionList({ items }: { items: readonly Attention[] }) {
  return (
    <Card title="Требует внимания">
      {items.length === 0 && <p className="text-sm text-ink-muted">Всё в порядке.</p>}
      {items.map((item) => (
        <div key={item.id} className={`rounded-control px-3 py-2.5 text-[13px] leading-snug ${ATTENTION_STYLE[item.level]}`}>
          {item.text}
          {item.action && (
            <>
              {" — "}
              <Link to={item.action.to} className="font-semibold underline">
                {item.action.label}
              </Link>
            </>
          )}
        </div>
      ))}
    </Card>
  );
}

function WaitingCodes({ codes, now }: { codes: readonly WaitingCode[]; now: number }) {
  const active = codes.filter((code) => code.expiresAt > now);
  return (
    <Card title="Коды, ждут клиента">
      {active.length === 0 && <p className="text-sm text-ink-muted">Активных кодов нет.</p>}
      {active.map((code) => (
        <div key={code.id ?? code.value} className="flex items-center justify-between text-sm">
          <b className="tracking-[0.08em] tabular-nums">{formatCode(code.value)}</b>
          <span className="tabular-nums text-ink-muted">
            {code.ticket ? `#${code.ticket}` : "без заявки"} · {remainingLabel(code, now)}
          </span>
        </div>
      ))}
    </Card>
  );
}

interface HomeData {
  readonly overview: Overview;
  readonly profile: Profile;
  readonly integration: Integration;
}

function OverviewView({ data: { overview, profile, integration }, now, openViewer }: { data: HomeData; now: number; openViewer?: OpenViewer }) {
  const orgCount = overview.organizations.length;
  return (
    <>
      <div>
        <h1 className="text-[26px] font-bold">
          {greeting(new Date(now).getHours())}, {profile.firstName}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          {integration.connected
            ? "Сервис работает сам по себе. Service Desk подключён как источник организаций, оборудования и заявок."
            : "Сервис работает сам по себе. Service Desk можно подключить в разделе «Интеграции»."}
        </p>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4">
        <ConnectCard openViewer={openViewer} />
        <Stat
          label="Устройства в сети"
          value={overview.devicesOnline}
          suffix={`из ${overview.devicesTotal}`}
          hint={`${orgCount} ${plural(orgCount, ["организация", "организации", "организаций"])}`}
        />
        <Stat
          label="Сегодня"
          value={overview.sessionsToday}
          suffix={plural(overview.sessionsToday, ["сеанс", "сеанса", "сеансов"])}
          hint={`${overview.oneTimeToday} ${plural(overview.oneTimeToday, ["разовый", "разовых", "разовых"])} по коду`}
        />
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          <LiveSessions sessions={overview.live} now={now} />
          <Organizations organizations={overview.organizations} />
        </div>
        <aside className="flex max-w-[400px] flex-[1_1_320px] flex-col gap-5">
          <AttentionList items={overview.attention} />
          <WaitingCodes codes={overview.waitingCodes} now={now} />
        </aside>
      </div>
    </>
  );
}

export function HomePage({ now, openViewer }: { now?: number; openViewer?: OpenViewer }) {
  const tick = useNow(1000, { active: now === undefined });
  const state = useLoad(async (api): Promise<HomeData> => {
    const [overview, profile, integration] = await Promise.all([api.getOverview(), api.getProfile(), api.getIntegration()]);
    return { overview, profile, integration };
  });
  return <StateView state={state}>{(data) => <OverviewView data={data} now={now ?? tick} openViewer={openViewer} />}</StateView>;
}
