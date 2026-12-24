import { useState } from "react";
import { useApi, useLoad } from "../../api/ApiContext";
import { useOptionalAuth } from "../../auth/AuthContext";
import { isAdmin } from "../../domain/auth";
import { type OrgRules, type Rules, type RulesOverview, type VersionedRules, isRulesConflict, sameRules } from "../../domain/rules";
import { Card } from "../../ui/Card";
import { ConfirmModal } from "../../ui/ConfirmModal";
import { errorMessage } from "../../ui/Field";
import { StateView } from "../../ui/StateView";
import { ADMIN_ONLY } from "../common";
import { RulesForm } from "./RulesForm";
import { RulesList } from "./RulesList";

/** Общие правила поменялись — у клиентов без своих они действуют сразу. */
const withDefaults = (overview: RulesOverview, { rules: defaults, version }: VersionedRules): RulesOverview => ({
  defaults,
  defaultsVersion: version,
  organizations: overview.organizations.map((org) => (org.own ? org : { ...org, rules: defaults })),
});

const withOrg = (overview: RulesOverview, saved: OrgRules): RulesOverview => ({
  ...overview,
  organizations: overview.organizations.map((org) => (org.id === saved.id ? saved : org)),
});

const CHANGED = "Правила уже изменил другой администратор";

function noteFor(org: OrgRules | undefined): string {
  if (!org) return "Действуют на всех клиентов без своих правил, на компьютеры без клиента и разовые подключения.";
  return org.own ? "Свои правила клиента — общие на него не действуют." : "Действуют общие правила. Сохраните изменения — у клиента появятся свои.";
}

function RulesEditor({ initial, canEdit }: { initial: RulesOverview; canEdit: boolean }) {
  const api = useApi();
  const [overview, setOverview] = useState(initial);
  const [selected, setSelected] = useState<string | null>(null);
  /** Несохранённая правка; null — показываем сохранённое. */
  const [draft, setDraft] = useState<Rules | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  /** Куда хотели перейти с несохранёнными изменениями. */
  const [leavingTo, setLeavingTo] = useState<{ readonly id: string | null } | null>(null);
  const [resetting, setResetting] = useState(false);

  const org = overview.organizations.find((o) => o.id === selected);
  const current = org?.rules ?? overview.defaults;
  const rules = draft ?? current;
  const dirty = !sameRules(rules, current);

  const show = (id: string | null) => {
    setSelected(id);
    setDraft(null);
    setSaved(false);
    setError("");
    setLeavingTo(null);
  };
  const select = (id: string | null) => {
    if (busy || id === selected) return;
    if (dirty) setLeavingTo({ id });
    else show(id);
  };

  /** Чужую правку не затираем: перечитываем и показываем свежее, свою нужно внести поверх. */
  const refresh = async () => {
    try {
      const fresh = await api.getRules();
      setOverview(fresh);
      setDraft(null);
      // Клиента за это время могли удалить — тогда показываем общие, без правки.
      if (selected !== null && !fresh.organizations.some((o) => o.id === selected)) setSelected(null);
      setError(`${CHANGED}. Показаны свежие — внесите изменения ещё раз.`);
    } catch (failure) {
      setError(`${CHANGED}, а перечитать их не удалось: ${errorMessage(failure)}. Обновите страницу.`);
    }
  };

  const save = async () => {
    setBusy(true);
    setSaved(false);
    setError("");
    try {
      const next = org ? withOrg(overview, await api.setOrganizationRules(org.id, rules, { version: org.version, defaultsVersion: overview.defaultsVersion })) : withDefaults(overview, await api.setDefaultRules(rules, overview.defaultsVersion));
      setOverview(next);
      setDraft(null);
      setSaved(true);
    } catch (failure) {
      if (isRulesConflict(failure)) await refresh();
      else setError(`Не удалось сохранить: ${errorMessage(failure)}`);
    } finally {
      setBusy(false);
    }
  };

  const reset = async (target: OrgRules) => {
    setSaved(false);
    try {
      setOverview(withOrg(overview, await api.resetOrganizationRules(target.id, target.version)));
      setDraft(null);
      setError("");
    } catch (failure) {
      // Прочие ошибки покажет окно подтверждения.
      if (!isRulesConflict(failure)) throw failure;
      await refresh();
    }
    setResetting(false);
  };

  return (
    <div className="flex flex-wrap items-start gap-4">
      <RulesList overview={overview} selected={selected} onSelect={select} />
      <RulesForm
        title={org?.name ?? "По умолчанию"}
        note={noteFor(org)}
        rules={rules}
        canEdit={canEdit}
        dirty={dirty}
        busy={busy}
        saved={saved}
        error={error}
        onChange={(next) => {
          setDraft(next);
          setSaved(false);
          setError("");
        }}
        onSave={() => void save()}
        onReset={org?.own ? () => setResetting(true) : undefined}
      />
      {leavingTo && (
        <ConfirmModal title="Не сохранять изменения?" confirmLabel="Не сохранять" busyLabel="Переходим…" onClose={() => setLeavingTo(null)} onConfirm={async () => show(leavingTo.id)}>
          <p>Правила «{org?.name ?? "По умолчанию"}» изменены, но не сохранены. При переходе изменения пропадут.</p>
        </ConfirmModal>
      )}
      {resetting && org && (
        <ConfirmModal title={`Вернуть общие правила: ${org.name}?`} confirmLabel="Вернуть" busyLabel="Возвращаем…" onClose={() => setResetting(false)} onConfirm={() => reset(org)}>
          <p>Свои правила клиента будут убраны, дальше на него действуют правила «По умолчанию».</p>
        </ConfirmModal>
      )}
    </div>
  );
}

/** Вкладка «Правила по клиентам»: общие правила и свои у клиентов. */
export function RulesCard() {
  const canEdit = isAdmin(useOptionalAuth()?.profile);
  const state = useLoad((api) => api.getRules());
  return (
    <Card title="Правила по клиентам">
      <p className="text-[13px] leading-relaxed text-ink-muted">
        Правила действуют на подключение из консоли без пароля. Вход по ID и паролю идёт мимо сервиса — на него действует только запрет файлов. Согласие для отдельного ПК можно задать в его карточке, оно сильнее.
      </p>
      <p className="text-[13px] leading-relaxed text-ink-muted">
        Правила для серверов действуют на компьютеры с типом «Сервер». Новые компьютеры приходят как рабочие станции — тип меняется в карточке ПК.
      </p>
      {!canEdit && <p className="text-[13px] font-semibold text-ink-muted">{ADMIN_ONLY}</p>}
      <StateView state={state}>{(overview) => <RulesEditor initial={overview} canEdit={canEdit} />}</StateView>
    </Card>
  );
}
