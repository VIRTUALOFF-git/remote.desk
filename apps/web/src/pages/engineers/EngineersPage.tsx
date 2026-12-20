import { useState } from "react";
import { useLoad } from "../../api/ApiContext";
import { ROLE_LABELS, type Engineer, type LiveSession, type Role } from "../../api/types";
import { engineerStats } from "../../domain/roles";
import type { SessionRecord } from "../../domain/sessions";
import { FilterPills } from "../../ui/FilterPills";
import { useNow } from "../../ui/useNow";
import { EngineerCard } from "./EngineerCard";
import { useEngineerChange } from "./useEngineerChange";
import { useAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import { Badge } from "../../ui/Badge";
import { DeskBadge, DeskManaged } from "../../ui/DeskMark";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { ErrorText } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { StateView } from "../../ui/StateView";
import { NewEngineerModal, PasswordModal, ROLE_OPTIONS } from "./EngineerModals";
import { PageTitle } from "../../layout/PageTitle";
import { sortRows, type SortAccessors } from "../../domain/sort";
import { SortHeader, useSort } from "../../ui/SortHeader";

interface RowProps {
  readonly engineer: Engineer;
  readonly isSelf: boolean;
  readonly selected: boolean;
  readonly busyNow: string;
  readonly sessionsMonth: number;
  readonly onSelect: () => void;
  readonly onChanged: () => void;
  readonly onPassword: () => void;
}

function EngineerRow({ engineer, isSelf, selected, busyNow, sessionsMonth, onSelect, onChanged, onPassword }: RowProps) {
  const { busy, error, change } = useEngineerChange(engineer.id, onChanged);
  const fromDesk = engineer.source === "service-desk";

  return (
    <tr
      className={`cursor-pointer align-top ${engineer.active ? "" : "text-ink-muted"} ${selected ? "bg-brand-soft/60 shadow-[inset_3px_0_0_rgb(var(--brand))]" : "hover:bg-gray-50"}`}
      onClick={(event) => {
        if (!(event.target as Element).closest("[role=dialog],[role=listbox],button:not([aria-pressed])")) onSelect();
      }}
    >
      <td className="py-2.5 pr-3">
        <button type="button" aria-pressed={selected} className="text-left">
          <span className="block font-semibold">{engineer.name}</span>
          <span className="block text-xs text-ink-muted">{engineer.login}</span>
        </button>
        {fromDesk && <DeskBadge className="mt-1 inline-block" />}
      </td>
      <td className="py-2.5 pr-3">
        {/* Свою роль админ не меняет: иначе можно потерять доступ к этому экрану. Роль учётки из деска задаёт деск. */}
        {isSelf || fromDesk ? (
          <Badge tone="green">{ROLE_LABELS[engineer.role]}</Badge>
        ) : (
          <Select label="Роль" value={engineer.role} options={ROLE_OPTIONS} onChange={(role) => change({ role: role as Role })} className="w-[170px]" />
        )}
      </td>
      <td className="py-2.5 pr-3">
        <Badge tone={engineer.active ? "green" : "gray"}>{engineer.active ? "работает" : "выключен"}</Badge>
        {busyNow && <div className="mt-1 text-xs text-blue-700">в сеансе · {busyNow}</div>}
      </td>
      <td className="py-2.5 pr-3 tabular-nums">{sessionsMonth}</td>
      <td className="py-2.5">
        {fromDesk ? (
          <div className="text-right">
            <DeskManaged />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap justify-end gap-2">
              <Button onClick={onPassword}>Сменить пароль</Button>
              <Button
                variant={engineer.active ? "danger" : "secondary"}
                onClick={() => change({ active: !engineer.active })}
                disabled={busy || isSelf}
                title={isSelf ? "Себя выключить нельзя" : undefined}
              >
                {engineer.active ? "Выключить" : "Включить"}
              </Button>
            </div>
            <ErrorText>{error}</ErrorText>
          </>
        )}
      </td>
    </tr>
  );
}

type Dialog = { kind: "new" } | { kind: "password"; engineer: Engineer } | null;

type EngineerFilter = "all" | "active" | "off" | "admin";

const FILTERS: Readonly<Record<EngineerFilter, (e: Engineer) => boolean>> = {
  all: () => true,
  active: (e) => e.active,
  off: (e) => !e.active,
  admin: (e) => e.role === "admin",
};

interface EngineersData {
  readonly engineers: readonly Engineer[];
  readonly sessions: readonly SessionRecord[];
  readonly live: readonly LiveSession[];
}

/** Карточка выбранного: своя загрузка изменений, как у строки. */
function SelectedCard({
  engineer,
  isSelf,
  data,
  now,
  onClose,
  onChanged,
  onPassword,
}: {
  engineer: Engineer;
  isSelf: boolean;
  data: EngineersData;
  now: number;
  onClose: () => void;
  onChanged: () => void;
  onPassword: () => void;
}) {
  const changes = useEngineerChange(engineer.id, onChanged);
  return <EngineerCard engineer={engineer} isSelf={isSelf} sessions={data.sessions} live={data.live} now={now} changes={changes} onClose={onClose} onPassword={onPassword} />;
}

function EngineersView({ now }: { now?: number }) {
  const [sort, onSort] = useSort<EngineerSortKey>();
  const { profile } = useAuth();
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<EngineerFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const tick = useNow(60_000, { active: now === undefined });
  const at = now ?? tick;
  // Журнал и «кто сейчас в сеансе» — только для цифр; без них список инженеров всё равно открывается.
  const state = useLoad(
    async (api): Promise<EngineersData> => {
      const [engineers, sessions, live] = await Promise.all([
        api.listEngineers(),
        api.listSessions().catch(() => []),
        api.getOverview().then(
          (o) => o.live,
          () => [],
        ),
      ]);
      return { engineers, sessions, live };
    },
    [version],
  );
  const reload = () => setVersion((v) => v + 1);

  return (
    <>
      <PageTitle
        title="Инженеры"
        subtitle="Учётные записи для входа в консоль. Удалить инженера нельзя — только выключить: его сеансы остаются в журнале."
        actions={
          <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>
            Добавить инженера
          </Button>
        }
      />
      <p role="status" className="min-h-5 text-sm font-semibold text-brand-darker">
        {notice}
      </p>
      <section aria-label="Список инженеров">
        <>
          <StateView state={state}>
            {(data) => {
              const { engineers } = data;
              const shown = engineers.filter(FILTERS[filter]);
              const selected = shown.find((e) => e.id === selectedId) ?? null;
              const count = (f: EngineerFilter) => engineers.filter(FILTERS[f]).length;
              return (
                <div className="flex flex-wrap items-start gap-5">
                  <div className="flex min-w-0 flex-[999_1_620px] flex-col gap-3 rounded-card border border-line bg-white p-4 shadow-card">
                    <FilterPills
                      label="Показать"
                      value={filter}
                      onChange={setFilter}
                      options={[
                        { value: "all", label: "Все", count: count("all") },
                        {
                          value: "active",
                          label: "Работают",
                          count: count("active"),
                          dot: "bg-emerald-500",
                        },
                        {
                          value: "off",
                          label: "Выключены",
                          count: count("off"),
                          dot: "bg-gray-400",
                        },
                        { value: "admin", label: "Админы", count: count("admin") },
                      ]}
                    />
                    <div className="overflow-x-auto">
                      <table className="data-table text-left">
                        <thead>
                          <tr>
                            <SortHeader label="Инженер" column="name" sort={sort} onSort={onSort} />
                            <SortHeader label="Роль" column="role" sort={sort} onSort={onSort} />
                            <SortHeader label="Состояние" column="active" sort={sort} onSort={onSort} />
                            <th>Сеансов, мес.</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {sortRows(shown, sort, ENGINEER_SORT).map((engineer) => (
                            <EngineerRow
                              key={engineer.id}
                              engineer={engineer}
                              isSelf={engineer.login === profile?.login}
                              selected={engineer.id === selected?.id}
                              busyNow={data.live.find((s) => s.engineer === engineer.name)?.device ?? ""}
                              sessionsMonth={engineerStats(engineer.name, data.sessions, at).sessionsMonth}
                              onSelect={() => setSelectedId(engineer.id)}
                              onChanged={reload}
                              onPassword={() => setDialog({ kind: "password", engineer })}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  {selected && (
                    <SelectedCard
                      key={selected.id}
                      engineer={selected}
                      isSelf={selected.login === profile?.login}
                      data={data}
                      now={at}
                      onClose={() => setSelectedId(null)}
                      onChanged={reload}
                      onPassword={() => setDialog({ kind: "password", engineer: selected })}
                    />
                  )}
                </div>
              );
            }}
          </StateView>
        </>
      </section>
      {dialog?.kind === "new" && (
        <NewEngineerModal
          onClose={() => setDialog(null)}
          onCreated={(engineer) => {
            setNotice(`${engineer.name} добавлен`);
            setDialog(null);
            reload();
          }}
        />
      )}
      {dialog?.kind === "password" && (
        <PasswordModal
          engineer={dialog.engineer}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setNotice(`Пароль для ${dialog.engineer.name} изменён`);
            setDialog(null);
          }}
        />
      )}
    </>
  );
}

/** Экран «Инженеры»: только для администратора. */
type EngineerSortKey = "name" | "role" | "active";

const ENGINEER_SORT: SortAccessors<Engineer, EngineerSortKey> = {
  name: (e) => e.name,
  role: (e) => ROLE_LABELS[e.role],
  active: (e) => (e.active ? 0 : 1),
};

export function EngineersPage({ now }: { now?: number }) {
  const { profile } = useAuth();
  if (!isAdmin(profile))
    return (
      <Card>
        <p className="text-sm text-ink-muted">Этот раздел доступен только администратору</p>
      </Card>
    );
  return <EngineersView now={now} />;
}
