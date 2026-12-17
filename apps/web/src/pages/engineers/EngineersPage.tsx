import { useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import { ROLE_LABELS, type Engineer, type EngineerChange, type Role } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Card } from "../../ui/Card";
import { ErrorText, errorMessage } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { StateView } from "../../ui/StateView";
import { NewEngineerModal, PasswordModal, ROLE_OPTIONS } from "./EngineerModals";
import { PageTitle } from "../../layout/PageTitle";
import { sortRows, type SortAccessors } from "../../domain/sort";
import { SortHeader, useSort } from "../../ui/SortHeader";

interface RowProps {
  readonly engineer: Engineer;
  readonly isSelf: boolean;
  readonly onChanged: () => void;
  readonly onPassword: () => void;
}

function EngineerRow({ engineer, isSelf, onChanged, onPassword }: RowProps) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = async (patch: EngineerChange) => {
    setBusy(true);
    setError("");
    try {
      await api.updateEngineer(engineer.id, patch);
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr className={`align-top ${engineer.active ? "" : "text-ink-muted"}`}>
      <td className="py-2.5 pr-3">
        <div className="font-semibold">{engineer.name}</div>
        <div className="text-xs text-ink-muted">{engineer.login}</div>
      </td>
      <td className="py-2.5 pr-3">
        {/* Свою роль админ не меняет: иначе можно потерять доступ к этому экрану. */}
        {isSelf ? (
          <Badge tone="green">{ROLE_LABELS[engineer.role]}</Badge>
        ) : (
          <Select label="Роль" value={engineer.role} options={ROLE_OPTIONS} onChange={(role) => change({ role: role as Role })} className="w-[170px]" />
        )}
      </td>
      <td className="py-2.5 pr-3">
        <Badge tone={engineer.active ? "green" : "gray"}>{engineer.active ? "работает" : "выключен"}</Badge>
      </td>
      <td className="py-2.5">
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
      </td>
    </tr>
  );
}

type Dialog = { kind: "new" } | { kind: "password"; engineer: Engineer } | null;

function EngineersView() {
  const [sort, onSort] = useSort<EngineerSortKey>();
  const { profile } = useAuth();
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState("");
  const state = useLoad((api) => api.listEngineers(), [version]);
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
        <Card>
          <StateView state={state}>
            {(engineers) => (
              <div className="overflow-x-auto">
                <table className="data-table text-left">
                  <thead>
                    <tr>
                      <SortHeader label="Инженер" column="name" sort={sort} onSort={onSort} />
                      <SortHeader label="Роль" column="role" sort={sort} onSort={onSort} />
                      <SortHeader label="Состояние" column="active" sort={sort} onSort={onSort} />
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {sortRows(engineers, sort, ENGINEER_SORT).map((engineer) => (
                      <EngineerRow
                        key={engineer.id}
                        engineer={engineer}
                        isSelf={engineer.login === profile?.login}
                        onChanged={reload}
                        onPassword={() => setDialog({ kind: "password", engineer })}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </StateView>
        </Card>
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

export function EngineersPage() {
  const { profile } = useAuth();
  if (!isAdmin(profile))
    return (
      <Card>
        <p className="text-sm text-ink-muted">Этот раздел доступен только администратору</p>
      </Card>
    );
  return <EngineersView />;
}
