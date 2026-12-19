import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { WallData } from "../api/types";
import { PROBLEMS, perScreenMbps, tilesInGroup, toggleSelection, type TileStatus, type WallTile } from "../domain/wall";
import { useOrg } from "../layout/OrgContext";
import { Select } from "../ui/Select";
import { tabKeyHandler } from "../ui/tabs";
import { StateView } from "../ui/StateView";
import { NEEDS_SERVICE, sessionPath } from "./common";
import { PageTitle } from "../layout/PageTitle";

const DOT: Record<TileStatus, string> = { online: "bg-emerald-500", busy: "bg-amber-500", warning: "bg-red-500", idle: "bg-gray-400", offline: "bg-gray-600" };

const SCREEN: Record<TileStatus, string> = {
  online: "from-sky-800 to-slate-700",
  busy: "from-sky-800 to-slate-700",
  warning: "from-slate-700 to-red-950",
  idle: "from-gray-900 to-gray-800",
  offline: "from-gray-950 to-gray-950",
};

type TileSize = "s" | "m" | "l";

const TILE_SIZES: readonly { id: TileSize; label: string; min: string }[] = [
  { id: "s", label: "Мелко", min: "170px" },
  { id: "m", label: "Средне", min: "230px" },
  { id: "l", label: "Крупно", min: "340px" },
];

const BULK = ["Выполнить скрипт", "Отправить файл", "Сообщение на экран", "Обновить агент", "Перезагрузить ночью", "Разбудить"];

const DARK_BUTTON =
  "inline-flex min-h-10 items-center rounded-control border border-gray-700 bg-gray-800 px-3.5 text-[13px] font-semibold text-gray-200 hover:bg-gray-700 disabled:cursor-not-allowed disabled:opacity-50";

function Tile({ tile, checked, onCheck }: { tile: WallTile; checked: boolean; onCheck: () => void }) {
  const navigate = useNavigate();
  const border = checked ? "border-brand" : tile.status === "warning" ? "border-red-700" : "border-[#1A2230]";
  return (
    <div className={`overflow-hidden rounded-xl border-2 bg-[#1A2230] ${border}`}>
      <div className={`relative aspect-[16/10] bg-gradient-to-br ${SCREEN[tile.status]}`}>
        <button
          type="button"
          className="absolute inset-0 grid place-items-center text-xs text-slate-300 disabled:cursor-not-allowed"
          disabled={tile.status === "offline"}
          aria-label={`Открыть сеанс ${tile.name}`}
          onClick={() => navigate(sessionPath(tile.deviceId))}
        >
          {tile.status === "offline" ? "нет изображения" : <span className="h-[56%] w-[62%] rounded bg-white/10" aria-hidden="true" />}
        </button>
        <input type="checkbox" checked={checked} onChange={onCheck} aria-label={`Отметить ${tile.name}`} className="absolute left-2 top-2 h-5 w-5 accent-brand" />
        {tile.badge && <span className={`absolute right-2 top-2 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-white ${tile.status === "warning" ? "bg-red-700" : "bg-gray-900/80"}`}>{tile.badge}</span>}
      </div>
      <div className="flex flex-col gap-0.5 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${DOT[tile.status]}`} aria-hidden="true" />
          <b className="flex-1 text-[13px]">{tile.name}</b>
          <span className="text-xs text-gray-400">ЦП {tile.cpu === undefined ? "—" : `${tile.cpu}%`}</span>
        </div>
        <div className="text-xs text-gray-400">{tile.user}</div>
      </div>
    </div>
  );
}

function WallView({ wall, orgs, onOrg }: { wall: WallData; orgs: readonly string[]; onOrg: (org: string) => void }) {
  const groups = [...wall.groups, PROBLEMS];
  const [group, setGroup] = useState(groups[0]);
  const [selected, setSelected] = useState<string[]>([]);
  const [size, setSize] = useState<TileSize>("m");
  const minWidth = TILE_SIZES.find((t) => t.id === size)?.min ?? "230px";
  const tiles = tilesInGroup(wall.tiles, groups.includes(group) ? group : groups[0]);
  const visibleIds = tiles.map((t) => t.deviceId);
  const chooseGroup = (name: string) => {
    setGroup(name);
    setSelected([]);
  };

  return (
    <div className="flex flex-col gap-4 rounded-card bg-[#0F141C] p-6 text-gray-100">
      <div className="flex flex-wrap items-end gap-3">
        <PageTitle title={`Стена экранов · ${wall.org}`} subtitle="Живые миниатюры экранов. Щелчок — открыть, отметка — для массовых действий." />
        <div className="flex-1" />
        <div role="group" aria-label="Размер плиток" className="flex rounded-control bg-gray-800 p-1">
          {TILE_SIZES.map((option) => (
            <button key={option.id} type="button" aria-pressed={size === option.id} onClick={() => setSize(option.id)} className={`rounded-lg px-3 py-2 text-[13px] ${size === option.id ? "bg-gray-700 text-white" : "text-gray-400 hover:text-white"}`}>
              {option.label}
            </button>
          ))}
        </div>
        <Select label="Организация" tone="dark" value={wall.org} options={orgs.map((o) => ({ value: o, label: o }))} onChange={onOrg} buttonText={wall.org} className="w-56" />
        <div role="tablist" aria-label="Группы" className="flex flex-wrap gap-1 rounded-control bg-gray-800 p-1" onKeyDown={tabKeyHandler(groups, group, chooseGroup)}>
          {groups.map((name) => (
            <button key={name} type="button" role="tab" id={`wall-tab-${groups.indexOf(name)}`} aria-controls="wall-tiles" tabIndex={group === name ? 0 : -1} aria-selected={group === name} onClick={() => chooseGroup(name)} className={`rounded-lg px-3 py-2 text-[13px] ${group === name ? "bg-gray-700 text-white" : "text-gray-400 hover:text-white"}`}>
              {name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-700 bg-emerald-950 px-3.5 py-2.5">
        <b className="mr-2 text-sm" aria-live="polite">
          Выбрано: {selected.length}
        </b>
        {BULK.map((label, index) => (
          <button key={label} type="button" disabled title={selected.length ? NEEDS_SERVICE : "Сначала отметьте экраны"} className={`${DARK_BUTTON} ${index === 0 ? "border-brand bg-brand text-white" : ""}`}>
            {label}
          </button>
        ))}
        <button type="button" className={DARK_BUTTON} onClick={() => setSelected(selected.length ? [] : visibleIds)}>
          {selected.length ? "Снять отметки" : "Отметить все"}
        </button>
        <span className="ml-auto text-xs text-gray-400">
          Общий канал {wall.channelMbps} Мбит/с поделён между экранами — по {perScreenMbps(wall.channelMbps, tiles.length).toLocaleString("ru-RU")} Мбит/с
        </span>
      </div>

      <div id="wall-tiles" role="tabpanel" aria-labelledby={`wall-tab-${groups.indexOf(group)}`}>
      {tiles.length === 0 ? (
        <p className="py-10 text-center text-sm text-gray-400">В этой группе экранов нет.</p>
      ) : (
        <div className="grid gap-3.5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${minWidth}, 1fr))` }}>
          {tiles.map((tile) => (
            <Tile key={tile.deviceId} tile={tile} checked={selected.includes(tile.deviceId)} onCheck={() => setSelected((s) => toggleSelection(s, tile.deviceId))} />
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

/** Экран 8: стена экранов выбранной организации. */
export function WallPage() {
  const [org, setOrg] = useOrg();
  const state = useLoad(async (api) => {
    const [wall, overview] = await Promise.all([api.getWall(org || undefined), api.getOverview()]);
    return { wall, orgs: overview.organizations.map((o) => o.name) };
  }, [org]);
  return <StateView state={state}>{({ wall, orgs }) => <WallView key={wall.org} wall={wall} orgs={orgs} onOrg={setOrg} />}</StateView>;
}
