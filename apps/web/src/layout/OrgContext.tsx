import { createContext, useContext, useState, type ReactNode } from "react";

/** Пустая строка — «все организации». */
type OrgState = readonly [string, (org: string) => void];

const OrgContext = createContext<OrgState>(["", () => undefined]);

/** Выбранная в шапке организация: по ней фильтруются устройства, сеансы и стена. */
export function OrgProvider({ children }: { children: ReactNode }) {
  const state = useState("");
  return <OrgContext.Provider value={state}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgState {
  return useContext(OrgContext);
}
