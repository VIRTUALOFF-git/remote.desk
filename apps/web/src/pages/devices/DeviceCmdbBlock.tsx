import { useState } from "react";
import { useApi } from "../../api/ApiContext";
import type { DeviceDetails } from "../../api/types";
import { cmdbLabel, NEEDS_DESK_CLIENT } from "../../domain/cmdb";
import { announceDevicesChanged } from "../../layout/devicesChanged";
import { Button } from "../../ui/Button";
import { errorMessage } from "../../ui/Field";
import { CmdbPickerModal } from "./CmdbPickerModal";

const TITLE = "Оборудование в деске";

/** Привязка ПК к карточке оборудования в Service Desk: показать, привязать, изменить, отвязать. */
export function DeviceCmdbBlock({ device }: { device: DeviceDetails }) {
  const api = useApi();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const card = device.cmdb;
  const blocked = device.cmdbLinkable ? undefined : NEEDS_DESK_CLIENT;

  const save = async (cmdbItemId: string | null) => {
    setBusy(true);
    setError("");
    try {
      await api.setDeviceCmdb(device.id, cmdbItemId);
      setPicking(false);
      // Список и карточка перечитываются: новая привязка видна везде.
      announceDevicesChanged();
    } catch (failure) {
      setError(`Не удалось сохранить: ${errorMessage(failure)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label={TITLE} className="flex flex-col gap-2 border-t border-gray-100 pt-3.5">
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="flex-none text-ink-muted">{TITLE}</span>
        <span className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{card ? cmdbLabel(card) : "не привязано"}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {/* У карточки ПК своя кнопка «Изменить» — у этой имя для экранного диктора уточнено. */}
        <Button
          className="min-h-8"
          disabled={Boolean(blocked) || busy}
          title={blocked}
          aria-label={card ? "Изменить оборудование" : undefined}
          onClick={() => setPicking(true)}
        >
          {card ? "Изменить" : "Привязать"}
        </Button>
        {card && (
          <Button className="min-h-8 text-red-700" disabled={busy} onClick={() => void save(null)}>
            Отвязать
          </Button>
        )}
      </div>
      {blocked && <p className="text-xs text-ink-muted">{blocked}</p>}
      {error && !picking && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      {picking && (
        <CmdbPickerModal
          device={device}
          busy={busy}
          error={error}
          onPick={(id) => void save(id)}
          onClose={() => {
            setPicking(false);
            setError("");
          }}
        />
      )}
    </div>
  );
}
