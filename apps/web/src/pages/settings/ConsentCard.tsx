import { useEffect, useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import { useOptionalAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import { ORG_CONSENT_LABEL, type OrgConsent } from "../../domain/consent";
import { Card } from "../../ui/Card";
import { StateView } from "../../ui/StateView";
import { Toggle } from "../../ui/Toggle";

export const ADMIN_ONLY = "Менять может только администратор";
const CARD_TITLE = "Разрешение пользователя ПК";

/** Список клиентов с переключателем; сохраняется сразу, при ошибке остаётся как было. */
function OrgConsentList({ initial, canEdit }: { initial: readonly OrgConsent[]; canEdit: boolean }) {
  const api = useApi();
  const [orgs, setOrgs] = useState(initial);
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
  return (
    <>
      <ul className="flex flex-col divide-y divide-gray-100">
        {orgs.map((org) => (
          <li key={org.id} role="group" aria-label={org.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <b className="min-w-[160px] flex-1 text-[13px]">{org.name}</b>
            <Toggle label={ORG_CONSENT_LABEL} checked={org.askConsent} disabled={!canEdit || pending === org.id} onChange={(ask) => change(org, ask)} />
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-[13px] text-red-800">
          {error}
        </p>
      )}
    </>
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
