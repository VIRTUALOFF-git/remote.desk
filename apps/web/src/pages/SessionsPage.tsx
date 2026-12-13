import { useLoad } from "../api/ApiContext";
import { FLAG_LABELS, formatDuration, sessionFlags, type SessionRecord } from "../domain/sessions";
import { Badge } from "../ui/Badge";
import { Card, Stat } from "../ui/Card";
import { StateView } from "../ui/StateView";

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

function SessionsView({ sessions }: { sessions: SessionRecord[] }) {
  const totalMinutes = sessions.reduce((sum, s) => sum + s.durationMin, 0);
  const flagged = sessions.filter((s) => sessionFlags(s).length > 0).length;
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Stat label="Сеансов" value={sessions.length} />
        <Stat label="Время" value={formatDuration(totalMinutes)} />
        <Stat label="С записью" value={sessions.filter((s) => s.recorded).length} />
        <Stat label="Требуют внимания" value={flagged} />
      </div>
      <Card>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-muted">
              <th className="pb-2 font-semibold">Когда</th>
              <th className="pb-2 font-semibold">Инженер</th>
              <th className="pb-2 font-semibold">ПК · клиент</th>
              <th className="pb-2 font-semibold">Заявка</th>
              <th className="pb-2 font-semibold">Длительность</th>
              <th className="pb-2 font-semibold">Отметки</th>
              <th className="pb-2 font-semibold">Запись</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((session) => {
              const flags = sessionFlags(session);
              return (
                <tr key={session.id} className={`border-t border-gray-100 ${flags.length ? "bg-red-50/60" : ""}`}>
                  <td className="py-2.5 tabular-nums">{dateFormat.format(session.startedAt)}</td>
                  <td>{session.engineer}</td>
                  <td>
                    <b>{session.device}</b> <span className="text-ink-muted">· {session.org}</span>
                  </td>
                  <td>{session.ticket ? `#${session.ticket}` : <span className="text-red-800">нет</span>}</td>
                  <td>{formatDuration(session.durationMin)}</td>
                  <td className="space-x-1">
                    {session.unattended && <Badge tone="orange">без присмотра</Badge>}
                    {flags.map((flag) => (
                      <Badge key={flag} tone="red">{FLAG_LABELS[flag]}</Badge>
                    ))}
                  </td>
                  <td>{session.recorded ? "есть" : <span className="text-ink-muted">нет</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </>
  );
}

export function SessionsPage() {
  const state = useLoad((api) => api.listSessions());
  return (
    <>
      <h1 className="text-[26px] font-bold">Сеансы</h1>
      <StateView state={state}>{(sessions) => <SessionsView sessions={sessions} />}</StateView>
    </>
  );
}
