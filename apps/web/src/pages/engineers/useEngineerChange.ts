import { useState } from "react";
import { useApi } from "../../api/ApiContext";
import type { EngineerChange } from "../../api/types";
import { errorMessage } from "../../ui/Field";

export interface EngineerChanges {
  readonly busy: boolean;
  readonly error: string;
  readonly change: (patch: EngineerChange) => Promise<void>;
}

/** Смена роли или включение/выключение инженера — из строки таблицы и из карточки одинаково. */
export function useEngineerChange(engineerId: string, onChanged: () => void): EngineerChanges {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = async (patch: EngineerChange) => {
    setBusy(true);
    setError("");
    try {
      await api.updateEngineer(engineerId, patch);
      onChanged();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, change };
}
