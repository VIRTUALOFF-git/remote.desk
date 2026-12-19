import { Clock, History, Monitor, Unlink } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { Attention, Integration, LiveSession, Overview, Profile, WaitingCode } from "../api/types";
import type { Device } from "../domain/devices";
import { recentDevices } from "../domain/recent";
import { plural } from "../domain/plural";
import { formatCode, remainingLabel } from "../domain/quickCode";
import { greeting } from "../domain/time";
import { SourceBadge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card, Stat } from "../ui/Card";
import { StateView } from "../ui/StateView";
import { useNow } from "../ui/useNow";
import type { OpenViewer } from "./ConnectCard";
import { HomeConnect } from "./home/HomeConnect";
import { elapsed, sessionPath } from "./common";
import { PageTitle } from "../layout/PageTitle";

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
        <div key={session.id} className="flex flex-wrap items-center gap-3 pt-2.5 text-sm">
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
  readonly devices: readonly Device[];
  readonly recent: readonly Device[];
}

function NoTicketTile({ count }: { count: number }) {
  const navigate = useNavigate();
  return (
    <section className="rounded-card border border-orange-200 bg-orange-50 p-4 text-orange-900">
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-item bg-white/70 text-orange-600" aria-hidden="true">
        <Unlink size={18} />
      </span>
      <div className="mt-3 text-2xl font-semibold leading-none">{count}</div>
      <div className="mt-1 text-[13px]">
        {plural(count, ["Сеанс", "Сеанса", "Сеансов"])} без заявки —{" "}
        <button type="button" className="font-semibold underline" onClick={() => navigate("/sessions?view=no-ticket")}>
          привязать
        </button>
      </div>
    </section>
  );
}

function OverviewView({ data: { overview, profile, integration, devices, recent }, now, openViewer }: { data: HomeData; now: number; openViewer?: OpenViewer }) {
  const orgCount = overview.organizations.length;
  return (
    <>
      <PageTitle
        title={`${greeting(new Date(now).getHours())}, ${profile.firstName}`}
        subtitle={
          integration.connected
            ? "Сервис работает сам по себе. Service Desk подключён как источник организаций, оборудования и заявок."
            : "Сервис работает сам по себе. Service Desk можно подключить в «Настройках» на вкладке «Интеграции»."
        }
      />
      <HomeConnect devices={devices} recent={recent} openViewer={openViewer} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Stat
          icon={Monitor}
          label="Компьютеров в сети"
          value={overview.devicesOnline}
          suffix={`из ${overview.devicesTotal}`}
          hint={`${orgCount} ${plural(orgCount, ["организация", "организации", "организаций"])}`}
        />
        <Stat
          icon={History}
          tone="blue"
          label={`${plural(overview.sessionsToday, ["Сеанс", "Сеанса", "Сеансов"])} сегодня · ${overview.oneTimeToday} по коду`}
          value={overview.sessionsToday}
        />
        <Stat
          icon={Clock}
          tone="violet"
          label="Ушло в заявки сегодня"
          value={`${Math.floor(overview.minutesToday / 60)} ч ${overview.minutesToday % 60} м`}
        />
        <NoTicketTile count={overview.noTicketToday} />
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          <LiveSessions sessions={overview.live} now={now} />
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
    // Список ПК и журнал нужны только для подсказок и «Недавних»: без них Главная всё равно открывается.
    const [overview, profile, integration, devices, sessions] = await Promise.all([
      api.getOverview(),
      api.getProfile(),
      api.getIntegration(),
      api.listDevices().catch(() => []),
      api.listSessions().catch(() => []),
    ]);
    return { overview, profile, integration, devices, recent: recentDevices(sessions, devices) };
  });
  return <StateView state={state}>{(data) => <OverviewView data={data} now={now ?? tick} openViewer={openViewer} />}</StateView>;
}
