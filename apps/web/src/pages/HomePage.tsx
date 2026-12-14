import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { Attention, LiveSession, Organization, Overview } from "../api/types";
import { isDevicePassword, launchViewer, parseConnectTarget, type ConnectTarget } from "../domain/connect";
import { plural } from "../domain/plural";
import { Button } from "../ui/Button";
import { Card, Stat } from "../ui/Card";
import { SourceBadge } from "../ui/Badge";
import { StateView } from "../ui/StateView";
import { useNow } from "../ui/useNow";

/** Подсказка на кнопках, которые заработают вместе с сервером пропусков. */
export const NEEDS_SERVICE = "Заработает после подключения сервера пропусков";

const ATTENTION_STYLE: Record<Attention["level"], string> = {
  critical: "bg-red-50 text-red-800",
  warning: "bg-orange-50 text-orange-800",
  info: "bg-gray-100 text-gray-700",
};

function elapsed(startedAt: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - startedAt) / 60_000));
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Открывает удалённый рабочий стол в новой вкладке, чтобы консоль оставалась под рукой. */
export type OpenViewer = (target: { id: string; password: string }) => void;

const openInNewTab: OpenViewer = (target) => {
  launchViewer(target, {
    storage: window.sessionStorage,
    open: (url) => window.open(url, "_blank"),
    assign: (url) => window.location.assign(url),
    now: Date.now(),
  });
};

const PASSWORD_HINT = {
  missing: "Введите пароль — он показан в программе на компьютере клиента.",
  invalid: "Пароль — 6 символов без пробелов, как в программе у клиента.",
};

const CONNECT_HINT: Record<Exclude<ConnectTarget["kind"], "device">, string> = {
  empty: "Введите ID устройства — он показан в программе на компьютере клиента.",
  code: "Это код клиента. Подключение по коду заработает вместе с сервером пропусков — пока введите ID устройства.",
  name: "Поиск по имени ПК появится вместе с сервисом. Пока введите ID устройства — он показан в программе у клиента.",
};

function ConnectCard({ openViewer }: { openViewer: OpenViewer }) {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const [hint, setHint] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const target = parseConnectTarget(value);
    if (target.kind === "device") {
      if (!isDevicePassword(password)) {
        setHint(password.trim() ? PASSWORD_HINT.invalid : PASSWORD_HINT.missing);
        return;
      }
      setHint(null);
      openViewer({ id: target.id, password: password.trim() });
      setPassword("");
      return;
    }
    setHint(CONNECT_HINT[target.kind]);
  };

  return (
    <section className="col-span-full flex flex-col gap-3 rounded-card border border-ink bg-ink p-[18px] text-white lg:col-span-2">
      <label htmlFor="connect-id" className="text-[13px] font-semibold text-gray-300">
        Подключиться
      </label>
      <form className="flex flex-wrap gap-2" onSubmit={submit}>
        <input
          id="connect-id"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setHint(null);
          }}
          autoComplete="off"
          aria-describedby={hint ? "connect-hint" : undefined}
          placeholder="ID устройства, имя ПК или код клиента"
          className="h-[46px] min-w-[200px] flex-[2_1_220px] rounded-control border border-gray-700 bg-gray-800 px-3 text-[15px] text-white placeholder:text-gray-400"
        />
        <input
          id="connect-password"
          type="password"
          aria-label="Пароль"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            setHint(null);
          }}
          maxLength={6}
          autoComplete="off"
          aria-describedby={hint ? "connect-hint" : undefined}
          placeholder="Пароль"
          className="h-[46px] min-w-[120px] flex-[1_1_120px] rounded-control border border-gray-700 bg-gray-800 px-3 text-[15px] tracking-wider text-white placeholder:tracking-normal placeholder:text-gray-400"
        />
        <Button type="submit" variant="primary" className="min-h-[46px]">
          Подключиться
        </Button>
      </form>
      {hint && (
        <p id="connect-hint" role="status" className="text-[13px] leading-snug text-gray-300">
          {hint}
        </p>
      )}
      <div className="flex flex-wrap gap-2.5">
        <Button variant="dark" onClick={() => navigate("/quick")}>Создать код для клиента</Button>
        <Button variant="dark" disabled title={NEEDS_SERVICE}>Только показ экрана</Button>
        <Button variant="dark" disabled title={NEEDS_SERVICE}>Прямой IP</Button>
      </div>
    </section>
  );
}

function LiveSessions({ sessions, now }: { sessions: readonly LiveSession[]; now: number }) {
  return (
    <Card title="Идут сейчас">
      {sessions.length === 0 && <p className="text-sm text-ink-muted">Сейчас никто не подключён.</p>}
      {sessions.map((session) => (
        <div key={session.id} className="flex items-center gap-3 border-t border-gray-100 pt-2.5 text-sm">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <b>{session.device}</b> <span className="text-ink-muted">· {session.org}</span>
            <div className="text-xs text-ink-muted">
              {session.engineer} · {session.ticket ? `заявка #${session.ticket}` : "без заявки"}
            </div>
          </div>
          <SourceBadge source={session.source} />
          <span className="w-[52px] text-right tabular-nums">{elapsed(session.startedAt, now)}</span>
          <Button className="min-h-[34px]" disabled title={NEEDS_SERVICE} aria-label={`Присоединиться к сеансу ${session.device}`}>
            Присоединиться
          </Button>
        </div>
      ))}
    </Card>
  );
}

function Organizations({ organizations }: { organizations: readonly Organization[] }) {
  return (
    <Card title="Организации">
      <table className="w-full text-sm">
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
        </div>
      ))}
    </Card>
  );
}

function OverviewView({ data, now, openViewer }: { data: Overview; now: number; openViewer: OpenViewer }) {
  const orgCount = data.organizations.length;
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-4">
        <ConnectCard openViewer={openViewer} />
        <Stat
          label="Устройства в сети"
          value={data.devicesOnline}
          suffix={`из ${data.devicesTotal}`}
          hint={`${orgCount} ${plural(orgCount, ["организация", "организации", "организаций"])}`}
        />
        <Stat
          label="Сегодня"
          value={data.sessionsToday}
          suffix={plural(data.sessionsToday, ["сеанс", "сеанса", "сеансов"])}
          hint={`${data.oneTimeToday} ${plural(data.oneTimeToday, ["разовый", "разовых", "разовых"])} по коду`}
        />
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
          <LiveSessions sessions={data.live} now={now} />
          <Organizations organizations={data.organizations} />
        </div>
        <aside className="flex max-w-[400px] flex-[1_1_320px] flex-col gap-5">
          <AttentionList items={data.attention} />
        </aside>
      </div>
    </>
  );
}

export function HomePage({ now, openViewer = openInNewTab }: { now?: number; openViewer?: OpenViewer }) {
  const tick = useNow(30_000, { active: now === undefined });
  const state = useLoad((api) => api.getOverview());
  return (
    <>
      <div>
        <h1 className="text-[26px] font-bold">Главная</h1>
        <p className="mt-1 text-sm text-ink-muted">Найдите компьютер и подключитесь, или создайте код для клиента.</p>
      </div>
      <StateView state={state}>{(data) => <OverviewView data={data} now={now ?? tick} openViewer={openViewer} />}</StateView>
    </>
  );
}
