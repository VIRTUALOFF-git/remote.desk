import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import {
  FLAG_LABELS,
  boundLocally,
  filterSessions,
  formatDuration,
  matchesView,
  needsTicket,
  sessionFlags,
  sessionStats,
  sessionsToCsv,
  ticketLabel,
  whenLabel,
  type SessionRecord,
  type SessionView,
  type TicketTarget,
} from "../domain/sessions";
import { BindTicketModal } from "./BindTicketModal";
import { useOrg } from "../layout/OrgContext";
import { sameMonth } from "../domain/time";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { FilterPills } from "../ui/FilterPills";
import { Select, withAll } from "../ui/Select";
import { StateView } from "../ui/StateView";
import { RecordingPanel } from "./RecordingPanel";
import { PageTitle } from "../layout/PageTitle";
import { sortRows, type SortAccessors } from "../domain/sort";
import { SortHeader, useSort } from "../ui/SortHeader";

const MONTH = "month";


/** Скачивает CSV: с BOM, чтобы Excel понял русские буквы. */
function downloadCsv(csv: string, name: string): void {
  const url = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function Tile({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className={`rounded-card border p-4 ${alert ? "border-red-200 bg-red-50 text-red-800" : "border-line bg-white"}`}>
      <div className={`text-[13px] ${alert ? "" : "text-ink-muted"}`}>{label}</div>
      <div className="mt-1 text-[26px] font-bold">{value}</div>
    </div>
  );
}

function SessionRow({ session, now, selected, onWatch, onBind }: { session: SessionRecord; now: number; selected: boolean; onWatch: () => void; onBind: () => void }) {
  const flags = sessionFlags(session);
  const bad = flags.length > 0;
  const unbound = needsTicket(session);
  return (
    <tr className={`${selected ? "bg-brand-soft/60" : bad ? "bg-red-50/60" : ""}`}>
      <td className="py-2.5 pl-4 text-ink-muted">{whenLabel(session.startedAt, now)}</td>
      <td>{session.engineer}</td>
      <td>
        <b className="font-semibold">{session.device}</b> <span className="text-ink-muted">· {session.org}</span>
      </td>
      <td>
        <span className={unbound ? "text-red-800" : session.deskState === "own_account" ? "text-ink-muted" : ""}>{ticketLabel(session)}</span>
        {unbound && (
          <button
            type="button"
            onClick={onBind}
            aria-label={`Привязать к заявке: ${session.device} ${whenLabel(session.startedAt, now)}`}
            className="ml-2 text-xs font-semibold text-brand-dark hover:text-brand-darker"
          >
            Привязать к заявке
          </button>
        )}
      </td>
      <td className="tabular-nums">{formatDuration(session.durationMin)}</td>
      <td className="text-xs">
        {bad ? <span className="font-semibold text-red-800">{flags.map((f) => FLAG_LABELS[f]).join(" · ")}</span> : <span className="text-ink-muted">{session.note ?? "Без замечаний"}</span>}
      </td>
      <td className="pr-4">
        {session.recorded ? (
          <button type="button" className="font-semibold text-brand-dark hover:text-brand-darker" aria-label={`Смотреть запись ${session.device} ${whenLabel(session.startedAt, now)}`} onClick={onWatch}>
            Смотреть
          </button>
        ) : (
          <span className="text-ink-muted">—</span>
        )}
      </td>
    </tr>
  );
}

type SessionSortKey = "when" | "engineer" | "device" | "ticket" | "duration";

const SESSION_SORT: SortAccessors<SessionRecord, SessionSortKey> = {
  when: (s) => s.startedAt,
  engineer: (s) => s.engineer,
  device: (s) => s.device,
  ticket: (s) => s.ticket,
  duration: (s) => s.durationMin,
};

const VIEWS: readonly SessionView[] = ["all", "today", "attention", "no-ticket"];
const toView = (value: string | null): SessionView => VIEWS.find((v) => v === value) ?? "all";

function SessionsView({ sessions, now }: { sessions: SessionRecord[]; now: number }) {
  const [org, setOrg] = useOrg();
  const [engineer, setEngineer] = useState("");
  const [period, setPeriod] = useState(MONTH);
  const [watching, setWatching] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  /** Привязанные в этой вкладке сеансы — «ждёт отправки» до ответа деска (исходный список не меняем). */
  const [bound, setBound] = useState<ReadonlyMap<string, TicketTarget>>(new Map());
  const [binding, setBinding] = useState<SessionRecord | null>(null);
  const current = useMemo(
    () =>
      sessions.map((s) => {
        const target = bound.get(s.id);
        return target ? boundLocally(s, target) : s;
      }),
    [sessions, bound],
  );
  // С Главной можно прийти сразу на нужный отбор: /sessions?view=no-ticket.
  const [params] = useSearchParams();
  const [view, setView] = useState<SessionView>(() => toView(params.get("view")));

  const engineers = useMemo(() => [...new Set(current.map((s) => s.engineer))].sort(), [current]);
  const orgs = useMemo(() => [...new Set(current.map((s) => s.org))].sort(), [current]);
  const filtered = filterSessions(current, { engineer, org });
  const [sort, onSort] = useSort<SessionSortKey>({ key: "when", dir: "desc" });
  const inPeriod = period === MONTH ? filtered.filter((s) => sameMonth(s.startedAt, now)) : filtered;
  const rows = sortRows(inPeriod.filter((s) => matchesView(s, view, now)), sort, SESSION_SORT);
  const viewCount = (v: SessionView) => inPeriod.filter((s) => matchesView(s, v, now)).length;
  const stats = sessionStats(filtered, now);
  const watched = rows.find((s) => s.id === watching) ?? rows.find((s) => s.recorded);
  const monthName = new Date(now).toLocaleString("ru-RU", { month: "long" });

  const exportCsv = () => {
    try {
      downloadCsv(sessionsToCsv(rows), `журнал-сеансов-${new Date(now).toISOString().slice(0, 7)}.csv`);
      setStatus(`Выгружено сеансов: ${rows.length}`);
    } catch (error) {
      setStatus(`Не удалось выгрузить: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <PageTitle title="Журнал сеансов" subtitle="Кто, куда, когда и что делал. Нельзя удалить или изменить — только смотреть." />
        <div className="flex-1" />
        <Select label="Период" value={period} options={[{ value: MONTH, label: monthName }, { value: "", label: "Всё время" }]} onChange={setPeriod} className="w-48" />
        <Select label="Инженер" value={engineer} options={withAll(engineers)} onChange={setEngineer} className="w-48" />
        <Select label="Клиент" value={org} options={withAll(orgs)} onChange={setOrg} className="w-52" />
        <Button onClick={exportCsv}>Выгрузить для клиента</Button>
      </div>
      {status && (
        <p role="status" className="text-sm text-ink-muted">
          {status}
        </p>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
        <Tile label="Сеансов за месяц" value={String(stats.count)} />
        <Tile label="Часов на удалёнке" value={`${stats.hours.toLocaleString("ru-RU")} ч`} />
        <Tile label="Решено за 1 сеанс" value={stats.firstTimeFixPercent === null ? "—" : `${stats.firstTimeFixPercent}%`} />
        <Tile label="Средняя оценка клиентов" value={stats.averageRating === null ? "—" : stats.averageRating.toLocaleString("ru-RU")} />
        <button
          type="button"
          onClick={() => {
            setPeriod(MONTH);
            setView("attention");
          }}
          aria-label={`Требуют внимания: ${stats.attention} — показать`}
          className={`rounded-card border p-4 text-left ${stats.attention > 0 ? "border-red-200 bg-red-50 text-red-800 hover:border-red-300" : "border-line bg-white hover:bg-page"}`}
        >
          <span className={`block text-[13px] ${stats.attention > 0 ? "" : "text-ink-muted"}`}>Требуют внимания — показать</span>
          <span className="mt-1 block text-[26px] font-bold">{stats.attention}</span>
        </button>
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <section aria-label="Сеансы" className="min-w-0 flex-[999_1_720px] overflow-hidden rounded-card border border-line bg-white">
          <div className="border-b border-line px-4 py-3">
            <FilterPills
              label="Показать"
              value={view}
              onChange={setView}
              options={[
                { value: "all", label: "Все", count: viewCount("all") },
                { value: "today", label: "Сегодня", count: viewCount("today") },
                { value: "attention", label: "Требуют внимания", count: viewCount("attention"), dot: "bg-red-500" },
                { value: "no-ticket", label: "Без заявки", count: viewCount("no-ticket"), dot: "bg-orange-500" },
              ]}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="data-table min-w-[860px]">
              <thead>
                <tr>
                  <SortHeader label="Когда" column="when" sort={sort} onSort={onSort} />
                  <SortHeader label="Инженер" column="engineer" sort={sort} onSort={onSort} />
                  <SortHeader label="Компьютер · клиент" column="device" sort={sort} onSort={onSort} />
                  <SortHeader label="Заявка" column="ticket" sort={sort} onSort={onSort} />
                  <SortHeader label="Длит." column="duration" sort={sort} onSort={onSort} />
                  <th>Отметки</th>
                  <th>Запись</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((session) => (
                  <SessionRow key={session.id} session={session} now={now} selected={session.id === watched?.id} onWatch={() => setWatching(session.id)} onBind={() => setBinding(session)} />
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">Сеансов нет</p>}
        </section>
        {watched ? (
          <RecordingPanel session={watched} />
        ) : (
          <Card className="max-w-[460px] flex-[1_1_360px]">
            <p className="text-sm text-ink-muted">Записей за выбранный период нет.</p>
          </Card>
        )}
      </div>
      {binding && (
        <BindTicketModal
          sessionId={binding.id}
          device={binding.device}
          onDone={(target) => {
            setBound(new Map([...bound, [binding.id, target]]));
            setStatus("Сеанс отправлен в Service Desk — время спишется, когда деск ответит");
            setBinding(null);
          }}
          onLater={() => setBinding(null)}
        />
      )}
    </>
  );
}

export function SessionsPage({ now }: { now?: number }) {
  const [mountedAt] = useState(() => Date.now());
  const state = useLoad((api) => api.listSessions());
  return <StateView state={state}>{(sessions) => <SessionsView sessions={sessions} now={now ?? mountedAt} />}</StateView>;
}
