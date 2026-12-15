import { useEffect, useState } from "react";
import { useApi } from "../api/ApiContext";
import { useOptionalAuth } from "../auth/AuthContext";
import { isAdmin } from "../domain/auth";
import { CONSENT_OVERRIDE_LABELS, CONSENT_OVERRIDES, consentSummary, type DeviceConsent, isConsentOverride } from "../domain/consent";
import { Select } from "../ui/Select";
import { ADMIN_ONLY } from "./settings/ConsentCard";

const TITLE = "Разрешение пользователя ПК";
const OPTIONS = CONSENT_OVERRIDES.map((value) => ({ value, label: CONSENT_OVERRIDE_LABELS[value] }));

/** Правило согласия в карточке ПК: админ выбирает из трёх, остальным — только текст. */
export function DeviceConsentBlock({ deviceId, initial }: { deviceId: string; initial: DeviceConsent }) {
  const api = useApi();
  const canEdit = isAdmin(useOptionalAuth()?.profile);
  const [consent, setConsent] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setConsent(initial);
    setError("");
  }, [initial]);

  const change = async (value: string) => {
    if (!isConsentOverride(value) || value === consent.override || saving) return;
    setSaving(true);
    setError("");
    try {
      setConsent(await api.setDeviceConsent(deviceId, value));
    } catch (failure) {
      setError(`Не удалось сохранить: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div role="group" aria-label={TITLE} className="flex flex-col gap-2 border-t border-gray-100 pt-3.5">
      <div className="text-[13px] font-semibold">{TITLE}</div>
      {canEdit ? (
        <Select label="Спрашивать разрешение" value={consent.override} options={OPTIONS} onChange={change} className="w-full sm:w-64" />
      ) : (
        <p className="text-[13px]">
          <b>{CONSENT_OVERRIDE_LABELS[consent.override]}</b> <span className="text-ink-muted">· {ADMIN_ONLY.toLowerCase()}</span>
        </p>
      )}
      <p className="text-[13px] text-ink-muted">{consentSummary(consent)}</p>
      {error && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-[13px] text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
