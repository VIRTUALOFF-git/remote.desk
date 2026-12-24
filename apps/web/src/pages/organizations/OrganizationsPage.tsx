import { useRef, useState, type FormEvent } from "react";
import { DeskBadge, DeskManaged } from "../../ui/DeskMark";
import { useApi, useLoad } from "../../api/ApiContext";
import type { OrgSummary } from "../../api/types";
import { useOptionalAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import type { Device } from "../../domain/devices";
import { orgActivity } from "../../domain/orgs";
import type { SessionRecord } from "../../domain/sessions";
import { useNow } from "../../ui/useNow";
import { FleetBar, OrgCard } from "./OrgCard";
import { plural } from "../../domain/plural";
import { announceDevicesChanged, useDevicesVersion } from "../../layout/devicesChanged";
import { Button } from "../../ui/Button";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { ErrorText, TextField, errorMessage } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { StateView } from "../../ui/StateView";
import { ORG_LOCKED } from "../common";
import { NewOrgModal } from "../unassigned/NewOrgModal";
import { PageTitle } from "../../layout/PageTitle";
import { sortRows } from "../../domain/sort";
import { SortHeader, useSort } from "../../ui/SortHeader";

const computers = (n: number) => `${n} ${plural(n, ["компьютер", "компьютера", "компьютеров"])}`;

function RenameOrgModal({ org, onClose, onSaved }: { org: OrgSummary; onClose: () => void; onSaved: () => void }) {
  const api = useApi();
  const [name, setName] = useState(org.name);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Ref, а не состояние: два Enter подряд приходят раньше, чем React перерисует форму.
  const sending = useRef(false);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (sending.current) return;
    if (!name.trim()) return setError("Введите название организации");
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api.renameOrganization(org.id, name.trim());
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure));
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Переименовать организацию"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          <Button variant="primary" onClick={() => submit()} disabled={busy}>
            {busy ? "Сохраняем…" : "Сохранить"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-3">
        <TextField label="Название" value={name} onChange={(e) => setName(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function DeleteOrgModal({ org, onClose, onDeleted }: { org: OrgSummary; onClose: () => void; onDeleted: (moved: number) => void }) {
  const api = useApi();
  return (
    <ConfirmModal
      title={`Удалить «${org.name}»?`}
      confirmLabel="Удалить"
      busyLabel="Удаляем…"
      onClose={onClose}
      onConfirm={async () => onDeleted(await api.deleteOrganization(org.id))}
    >
      <p>Организация пропадёт из списков и выпадашек.</p>
      <p>
        {org.devices > 0
          ? `Её ${computers(org.devices)} перейдут в «Неразобранные» — их можно будет привязать к другому клиенту.`
          : "Компьютеров у неё нет."}{" "}
        История сеансов и журнал сохранятся.
      </p>
    </ConfirmModal>
  );
}

type Dialog = { kind: "new" } | { kind: "rename" | "delete"; org: OrgSummary } | null;

interface OrgData {
  readonly orgs: readonly OrgSummary[];
  readonly devices: readonly Device[];
  readonly sessions: readonly SessionRecord[];
}

interface OrgTableProps extends OrgData {
  readonly now: number;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly onRename: (org: OrgSummary) => void;
  readonly onDelete: (org: OrgSummary) => void;
  readonly removalLock: (org: OrgSummary) => string | undefined;
}

function OrgTable({ orgs, devices, sessions, now, selectedId, onSelect, onRename, onDelete, removalLock }: OrgTableProps) {
  const [sort, onSort] = useSort<"name" | "devices" | "online" | "sessions">();
  if (orgs.length === 0) return <p className="py-6 text-center text-sm text-ink-muted">Организаций пока нет</p>;
  const monthly = new Map(orgs.map((org) => [org.id, orgActivity(org.name, devices, sessions, now).sessionsMonth]));
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[720px]">
        <thead>
          <tr>
            <SortHeader label="Организация" column="name" sort={sort} onSort={onSort} />
            <SortHeader label="Компьютеры" column="devices" sort={sort} onSort={onSort} />
            <SortHeader label="Состояние парка" column="online" sort={sort} onSort={onSort} />
            <SortHeader label="Сеансы, мес." column="sessions" sort={sort} onSort={onSort} />
            <th>
              <span className="sr-only">Действия</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sortRows(orgs, sort, { name: (o) => o.name, devices: (o) => o.devices, online: (o) => (o.devices ? o.online / o.devices : 0), sessions: (o) => monthly.get(o.id) ?? 0 }).map((org) => {
            const selected = org.id === selectedId;
            return (
              <tr
                key={org.id}
                className={`cursor-pointer ${selected ? "bg-brand-soft/60 shadow-[inset_3px_0_0_rgb(var(--brand))]" : "hover:bg-gray-50"}`}
                onClick={(event) => {
                  if (!(event.target as Element).closest("[role=dialog]")) onSelect(org.id);
                }}
              >
                <td className="py-2.5 pl-4">
                  <button type="button" aria-pressed={selected} className="whitespace-nowrap text-left font-semibold">
                    {org.name}
                  </button>
                  {org.source === "service-desk" && (
                    <DeskBadge className="ml-2" />
                  )}
                </td>
                <td className="whitespace-nowrap text-[13px] text-ink-muted">
                  {computers(org.devices)} · в сети {org.online}
                </td>
                <td className="w-[160px]">
                  <FleetBar online={org.online} total={org.devices} />
                  <span className={`mt-1 block text-xs ${org.devices - org.online > 0 ? "text-amber-700" : "text-emerald-700"}`}>
                    {org.devices === 0 ? "нет компьютеров" : org.devices === org.online ? "все в сети" : `${org.devices - org.online} не в сети`}
                  </span>
                </td>
                <td className="tabular-nums">{monthly.get(org.id) ?? 0}</td>
                <td className="py-2 pr-4">
                  {org.source === "service-desk" ? (
                    <div className="text-right">
                      <DeskManaged />
                    </div>
                  ) : (
                  <div className="flex justify-end gap-2">
                    <Button className="min-h-[34px]" aria-label={`Переименовать: ${org.name}`} onClick={() => onRename(org)}>
                      Переименовать
                    </Button>
                    <Button className="min-h-[34px] text-red-700" aria-label={`Удалить: ${org.name}`} disabled={removalLock(org) !== undefined} title={removalLock(org)} onClick={() => onDelete(org)}>
                      Удалить
                    </Button>
                  </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Клиенты: список со счётчиками, создание, переименование и удаление. */
export function OrganizationsPage({ now }: { now?: number }) {
  const version = useDevicesVersion();
  const tick = useNow(60_000, { active: now === undefined });
  // ПК и журнал — только для карточки и цифр за месяц: без них список всё равно показываем.
  const state = useLoad(
    async (api): Promise<OrgData> => {
      const [orgs, devices, sessions] = await Promise.all([api.listOrgSummaries(), api.listDevices().catch(() => []), api.listSessions().catch(() => [])]);
      return { orgs, devices, sessions };
    },
    [version],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [integrationVersion, setIntegrationVersion] = useState(0);
  const integration = useLoad((api) => api.getIntegration(), [integrationVersion]);
  const deskOwnsOrganizations = integration.status === "ready" && integration.data.enabled;
  // Пока не знаем, включена ли связка, ручное создание не предлагаем: при связке клиентов заводят в деске.
  const canCreate = integration.status === "ready" && !integration.data.enabled;
  const admin = isAdmin(useOptionalAuth()?.profile);
  // Решает сервис (403), здесь — только показать заранее.
  const removalLock = (org: OrgSummary) => (org.protected && !admin ? ORG_LOCKED : undefined);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState("");

  const done = (text: string) => {
    setDialog(null);
    setNotice(text);
    announceDevicesChanged();
  };

  return (
    <>
      <PageTitle
        title="Организации"
        subtitle={deskOwnsOrganizations ? "Клиенты из Service Desk. Новых клиентов заводят в деске." : "Клиенты, к которым привязаны компьютеры."}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>
              Новая организация
            </Button>
          ) : undefined
        }
      />
      {integration.status === "error" && (
        <p className="flex flex-wrap items-center gap-3 rounded-control border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Не удалось узнать состояние связки с Service Desk
          <Button className="min-h-[30px]" onClick={() => setIntegrationVersion((v) => v + 1)}>
            Повторить
          </Button>
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      <StateView state={state}>
        {(data) => {
          const selected = data.orgs.find((org) => org.id === selectedId) ?? null;
          return (
            <div className="flex flex-wrap items-start gap-5">
              <section aria-label="Список организаций" className="min-w-0 flex-[999_1_640px] overflow-hidden rounded-card border border-line bg-white">
                <OrgTable
                  {...data}
                  now={now ?? tick}
                  selectedId={selected?.id ?? null}
                  onSelect={setSelectedId}
                  onRename={(org) => setDialog({ kind: "rename", org })}
                  onDelete={(org) => setDialog({ kind: "delete", org })}
                  removalLock={removalLock}
                />
              </section>
              {selected && (
                <OrgCard
                  key={selected.id}
                  org={selected}
                  devices={data.devices}
                  sessions={data.sessions}
                  now={now ?? tick}
                  onClose={() => setSelectedId(null)}
                  onRename={() => setDialog({ kind: "rename", org: selected })}
                  onDelete={() => setDialog({ kind: "delete", org: selected })}
                  removalLock={removalLock(selected)}
                />
              )}
            </div>
          );
        }}
      </StateView>
      {dialog?.kind === "new" && <NewOrgModal onClose={() => setDialog(null)} onCreated={(org) => done(`Организация «${org.name}» создана`)} />}
      {dialog?.kind === "rename" && <RenameOrgModal org={dialog.org} onClose={() => setDialog(null)} onSaved={() => done("Название сохранено")} />}
      {dialog?.kind === "delete" && (
        <DeleteOrgModal
          org={dialog.org}
          onClose={() => setDialog(null)}
          onDeleted={(moved) => done(moved > 0 ? `«${dialog.org.name}» удалена, ${computers(moved)} — в «Неразобранных»` : `«${dialog.org.name}» удалена`)}
        />
      )}
    </>
  );
}
