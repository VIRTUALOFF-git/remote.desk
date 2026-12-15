/**
 * Согласие пользователя ПК при прямом подключении (без пароля):
 * у клиента — «спрашивать или нет», у ПК — своё правило поверх клиента.
 */
export type ConsentOverride = "inherit" | "ask" | "skip";

export const CONSENT_OVERRIDES: readonly ConsentOverride[] = ["inherit", "ask", "skip"];

export const CONSENT_OVERRIDE_LABELS: Record<ConsentOverride, string> = {
  inherit: "Как у клиента",
  ask: "Всегда спрашивать",
  skip: "Не спрашивать",
};

export const ORG_CONSENT_LABEL = "Спрашивать разрешение у пользователя ПК";

/** Настройка согласия у ПК и итог, который из неё получается. */
export interface DeviceConsent {
  readonly override: ConsentOverride;
  /** Итог: спрашивать ли разрешение при прямом подключении. */
  readonly ask: boolean;
}

/** Клиент и его правило согласия (экран настроек). */
export interface OrgConsent {
  readonly id: string;
  readonly name: string;
  readonly askConsent: boolean;
}

export function isConsentOverride(value: string): value is ConsentOverride {
  return (CONSENT_OVERRIDES as readonly string[]).includes(value);
}

/** Итог для ПК: «всегда» и «никогда» важнее правила клиента. */
export function resolveConsent(override: ConsentOverride, orgAsks: boolean): boolean {
  if (override === "ask") return true;
  if (override === "skip") return false;
  return orgAsks;
}

/** Понятная строка итога: что увидит пользователь ПК при прямом подключении. */
export function consentSummary(consent: DeviceConsent): string {
  return consent.ask
    ? "При подключении без пароля на ПК появится окно «Разрешить / Отклонить»"
    : "Подключение без пароля — без вопроса пользователю";
}
