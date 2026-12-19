import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import { useOptionalAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import { ORG_CONSENT_LABEL, type OrgConsent } from "../../domain/consent";
import { orgInitials } from "../../domain/orgs";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";
import { Toggle } from "../../ui/Toggle";

export const ADMIN_ONLY = "Менять может только администратор";
const CARD_TITLE = "Разрешение пользователя ПК";

const ruleShort = (org: OrgConsent): string => (org.askConsent ? "спрашивать пользователя ПК" : "без вопроса пользователю");

/** Список клиентов слева, карточка-редактор выбранного справа; сохраняется сразу, при ошибке остаётся как было. */
function OrgConsentList({ initial, canEdit }: { initial: readonly OrgConsent[]; canEdit: boolean }) {
  const api = useApi();
  const [orgs, setOrgs] = useState(initial);
  const [selectedId, setSelectedId] = useState<string | null>(initial[0]?.id ?? null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => setOrgs(initial), [initial]);

  const change = async (org: OrgConsent, askConsent: boolean) => {
    setPending(org.id);
    setError("");
    try {
      const saved = await api.setOrganizationConsent(org.id, askConsent);
      setOrgs((list) => list.map((o) => (o.id === saved.id ? saved : o)));
    } catch (failure) {
      setError(`Не удалось сохранить правило для «${org.name}»: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setPending(null);
    }
  };

  if (orgs.length === 0) return <p className="text-[13px] text-ink-muted">Клиентов пока нет.</p>;
  const selected = orgs.find((o) => o.id === selectedId) ?? orgs[0];
  return (
    <div className="flex flex-wrap items-start gap-4">
      <ul aria-label="Клиенты" className="flex min-w-0 flex-[1_1_260px] flex-col gap-1">
        {orgs.map((org) => {
          const active = org.id === selected.id;
          return (
            <li key={org.id}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedId(org.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left ${active ? "border-brand/50 bg-brand-soft/50" : "border-line bg-white hover:bg-page"}`}
              >
                <span className="grid h-8 w-8 flex-none place-items-center rounded-[9px] bg-brand-soft text-[11px] font-semibold text-brand-darker" aria-hidden="true">
                  {orgInitials(org.name)}
                </span>
                <span className="min-w-0">
                  <b className="block truncate text-[13px]">{org.name}</b>
                  <span className="block truncate text-xs text-ink-muted">{ruleShort(org)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <section aria-label={`Правило: ${selected.name}`} className="flex min-w-0 flex-[2_1_320px] flex-col gap-3 rounded-xl border border-line bg-white p-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[.07em] text-ink-muted">Правило для клиента</div>
          <h3 className="text-[15px] font-semibold">{selected.name}</h3>
        </div>
        <div role="group" aria-label={selected.name} className="flex flex-col gap-1.5 rounded-[10px] bg-page px-3 py-2.5">
          <Toggle label={ORG_CONSENT_LABEL} checked={selected.askConsent} disabled={!canEdit || pending === selected.id} onChange={(ask) => change(selected, ask)} />
          <p className="text-xs text-ink-muted">
            {selected.askConsent
              ? "На ПК клиента появится окно «Разрешить / Отклонить», без ответа за 30 секунд — отказ."
              : "Подключение без пароля проходит сразу; пользователь видит значок на экране."}
          </p>
        </div>
        <p className="text-xs text-ink-muted">Рабочие часы, запись и передачу файлов для клиента можно будет задать здесь же, когда это появится в сервисе.</p>
        {error && (
          <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-[13px] text-red-800">
            {error}
          </p>
        )}
      </section>
    </div>
  );
}

/**
 * Экран настроек: у каких клиентов при подключении без пароля спрашивать пользователя ПК
 * (окно «Разрешить / Отклонить», 30 секунд). При вводе ID и пароля окна нет.
 */
export function ConsentCard() {
  const canEdit = isAdmin(useOptionalAuth()?.profile);
  const state = useLoad((api) => api.listOrganizationConsent());
  return (
    <Card title={CARD_TITLE} label={CARD_TITLE}>
      <p className="text-[13px] leading-relaxed text-ink-muted">
        При подключении без пароля на ПК появится окно «Разрешить / Отклонить»; без ответа за 30 секунд — отказ. При подключении по ID и паролю окна нет. Для отдельного ПК правило можно поменять в его карточке.
      </p>
      {!canEdit && <p className="text-[13px] font-semibold text-ink-muted">{ADMIN_ONLY}</p>}
      <StateView state={state}>{(orgs) => <OrgConsentList initial={orgs} canEdit={canEdit} />}</StateView>
    </Card>
  );
}
