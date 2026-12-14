import { useEffect, useState } from "react";

/** Устройства разложили или добавили: счётчик «Неразобранных» в меню перечитывается. */
const DEVICES_CHANGED_EVENT = "remote:devices-changed";

export function announceDevicesChanged(): void {
  window.dispatchEvent(new Event(DEVICES_CHANGED_EVENT));
}

/** Номер «версии» устройств: растёт при каждом изменении — удобно как зависимость загрузки. */
export function useDevicesVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(DEVICES_CHANGED_EVENT, bump);
    return () => window.removeEventListener(DEVICES_CHANGED_EVENT, bump);
  }, []);
  return version;
}
