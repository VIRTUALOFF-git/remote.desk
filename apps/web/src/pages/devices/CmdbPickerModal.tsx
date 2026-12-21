import { useState } from "react";
import { useLoad } from "../../api/ApiContext";
import type { DeviceDetails } from "../../api/types";
import { cmdbShortLabel, type CmdbItem, filterCmdbItems, linkedNote } from "../../domain/cmdb";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { StateView } from "../../ui/StateView";

interface CmdbPickerModalProps {
  readonly device: DeviceDetails;
  readonly busy: boolean;
  /** Ошибка последней попытки сохранить (пусто — нет). */
  readonly error: string;
  readonly onPick: (cmdbItemId: string) => void;
  readonly onClose: () => void;
}

/** Окно «Привязать»: карточки оборудования клиента этого ПК с поиском. */
export function CmdbPickerModal({ device, busy, error, onPick, onClose }: CmdbPickerModalProps) {
  const state = useLoad((api) => api.listCmdbItems(device.id), [device.id]);
  const [query, setQuery] = useState("");
  return (
    <Modal
      title={`Оборудование для ${device.name}`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <Button onClick={onClose} disabled={busy}>
          Отмена
        </Button>
      }
    >
      <TextField
        label="Поиск по имени, номеру карточки или серийному номеру"
        type="search"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {error && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <StateView state={state}>
        {(items) => <CmdbList items={filterCmdbItems(items, query)} currentId={device.cmdb?.id ?? null} busy={busy} onPick={onPick} />}
      </StateView>
    </Modal>
  );
}

function CmdbList({ items, currentId, busy, onPick }: { items: readonly CmdbItem[]; currentId: string | null; busy: boolean; onPick: (id: string) => void }) {
  if (items.length === 0) return <p className="text-[13px] text-ink-muted">Карточек не найдено</p>;
  return (
    <ul aria-label="Карточки оборудования" className="flex max-h-80 flex-col divide-y divide-line-soft overflow-y-auto">
      {items.map((item) => {
        const note = linkedNote(item, currentId);
        const current = item.id === currentId;
        const label = cmdbShortLabel(item);
        const details = [item.serialNumber, item.typeName, item.contactName].filter(Boolean).join(" · ");
        return (
          <li key={item.id} className="flex items-center gap-2.5 py-2 text-[13px]">
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{label}</b>
              {details && <span className="block truncate text-xs text-ink-muted">{details}</span>}
              {note && <span className="block text-xs text-amber-700">{note}</span>}
            </span>
            <Button variant="primary" className="min-h-[30px] px-2.5 text-xs" disabled={busy || current} aria-label={`Выбрать: ${label}`} onClick={() => onPick(item.id)}>
              {current ? "Выбрана" : "Выбрать"}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
