import { useRef, useState, type FormEvent } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import type { OrgSummary } from "../../api/types";
import { plural } from "../../domain/plural";
import { announceDevicesChanged, useDevicesVersion } from "../../layout/devicesChanged";
import { Button } from "../../ui/Button";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { ErrorText, TextField, errorMessage } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { StateView } from "../../ui/StateView";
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

function OrgTable({ orgs, onRename, onDelete }: { orgs: readonly OrgSummary[]; onRename: (org: OrgSummary) => void; onDelete: (org: OrgSummary) => void }) {
  const [sort, onSort] = useSort<"name" | "devices">();
  if (orgs.length === 0) return <p className="py-6 text-center text-sm text-ink-muted">Организаций пока нет</p>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table min-w-[560px]">
        <thead>
          <tr>
            <SortHeader label="Организация" column="name" sort={sort} onSort={onSort} />
            <SortHeader label="Компьютеры" column="devices" sort={sort} onSort={onSort} />
            <th>
              <span className="sr-only">Действия</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {sortRows(orgs, sort, { name: (o) => o.name, devices: (o) => o.devices }).map((org) => (
            <tr key={org.id}>
              <td className="py-2.5 pl-4 font-semibold">{org.name}</td>
              <td className="text-[13px] text-ink-muted">
                {computers(org.devices)} · в сети {org.online}
              </td>
              <td className="py-2 pr-4">
                <div className="flex flex-wrap justify-end gap-2">
                  <Button className="min-h-[34px]" aria-label={`Переименовать: ${org.name}`} onClick={() => onRename(org)}>
                    Переименовать
                  </Button>
                  <Button className="min-h-[34px] text-red-700" aria-label={`Удалить: ${org.name}`} onClick={() => onDelete(org)}>
                    Удалить
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Клиенты: список со счётчиками, создание, переименование и удаление. */
export function OrganizationsPage() {
  const version = useDevicesVersion();
  const state = useLoad((api) => api.listOrgSummaries(), [version]);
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
        subtitle="Клиенты, к которым привязаны компьютеры."
        actions={
          <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>
            Новая организация
          </Button>
        }
      />
      {notice && (
        <p role="status" className="rounded-control border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      <section aria-label="Список организаций" className="overflow-hidden rounded-card border border-line bg-white">
        <StateView state={state}>
          {(orgs) => (
            <OrgTable orgs={orgs} onRename={(org) => setDialog({ kind: "rename", org })} onDelete={(org) => setDialog({ kind: "delete", org })} />
          )}
        </StateView>
      </section>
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
