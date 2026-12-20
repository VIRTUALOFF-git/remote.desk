import { useEffect, useState } from "react";

/** Связку с Service Desk включили: строка состояния в меню перечитывается сразу. */
const INTEGRATION_CHANGED_EVENT = "remote:integration-changed";

export function announceIntegrationChanged(): void {
  window.dispatchEvent(new Event(INTEGRATION_CHANGED_EVENT));
}

/** Номер «версии» связки: растёт при каждом изменении — удобно как зависимость загрузки. */
export function useIntegrationVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(INTEGRATION_CHANGED_EVENT, bump);
    return () => window.removeEventListener(INTEGRATION_CHANGED_EVENT, bump);
  }, []);
  return version;
}
