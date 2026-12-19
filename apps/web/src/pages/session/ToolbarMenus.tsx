import type { ReactNode } from "react";
import { NEEDS_CONNECTION, NEEDS_CONTROL, type KeyCombo, type QualityPreset, type SessionTools, type ViewerPage, type ViewerScale } from "../../domain/viewerBridge";
import { NEEDS_ENGINE } from "../common";
import type { Viewer } from "./RemoteScreen";
import { MenuHeading, MenuItem, MenuSeparator, ToolMenu } from "./ToolMenu";

const BLOCK_INPUT_HINT = "Отдельно пока нельзя: ввод у клиента блокируется только вместе с чёрным экраном (меню «···»)";
const WIN_L_HINT = "Windows не принимает Win+L от удалённой программы — заблокируйте через Ctrl+Alt+Del";
const NEEDS_VIDEO = "ПК пока не сообщил, какую картинку умеет — доступно после подключения";

const SCALES: readonly { id: ViewerScale; label: string; note: string }[] = [
  { id: "fit", label: "Вписать в окно", note: "Весь экран клиента целиком" },
  { id: "real", label: "Не увеличивать", note: "Маленький экран — как есть, большой — уменьшить до окна" },
  { id: "stretch", label: "Растянуть на всё окно", note: "Без полос по краям, пропорции могут исказиться" },
];

const QUALITIES: readonly { id: QualityPreset; label: string; note: string }[] = [
  { id: "auto", label: "Авто", note: "Поровну чёткости и плавности" },
  { id: "text", label: "Чёткость текста", note: "Для таблиц и мелкого шрифта" },
  { id: "smooth", label: "Плавность", note: "Для видео и слабой связи" },
];

const COMBOS: readonly { id: KeyCombo; label: string; shortcut: string }[] = [
  { id: "taskManager", label: "Диспетчер задач", shortcut: "Ctrl+Shift+Esc" },
  { id: "run", label: "Окно «Выполнить»", shortcut: "Win+R" },
  { id: "switchWindow", label: "Переключить окно", shortcut: "Alt+Tab" },
  { id: "desktop", label: "Показать рабочий стол", shortcut: "Win+D" },
  { id: "explorer", label: "Проводник", shortcut: "Win+E" },
  { id: "start", label: "Меню «Пуск»", shortcut: "Win" },
];

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** Во весь экран — средствами браузера (как F11, но только для окна сеанса). */
function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen?.();
  else void document.documentElement.requestFullscreen?.();
}

/** «Управление ▾»: управлять или только смотреть. */
export function ModeMenu({ control, onControl }: { control: boolean; onControl: (value: boolean) => void }) {
  return (
    <ToolMenu label="Режим" text={control ? "Управление" : "Только просмотр"} icon={<Glyph><path d="M4 4l7 17 2.5-7.5L21 11z" /></Glyph>}>
      {(close) => (
        <>
          <MenuItem label="Управление мышью и клавиатурой" note="Ваши действия передаются на ПК" pressed={control} onClick={() => { onControl(true); close(); }} />
          <MenuItem label="Только просмотр" note="Смотрите, ничего не нажимая у клиента" pressed={!control} onClick={() => { onControl(false); close(); }} />
          <MenuSeparator />
          <MenuItem label="Заблокировать ввод у клиента" disabled hint={BLOCK_INPUT_HINT} />
        </>
      )}
    </ToolMenu>
  );
}

/** «Вид ▾»: масштаб, качество картинки, полный экран и настройки экрана клиента. */
export function ViewMenu({ viewer }: { viewer: Viewer }) {
  const { send, state } = viewer;
  const connected = state?.phase === "connected";
  const video = state?.video;
  const canVideo = connected && Boolean(video?.supported);
  const openPage = (page: ViewerPage) => send({ command: "page", value: page });
  return (
    <ToolMenu label="Вид" icon={<Glyph><path d="M3 4h18v12H3zM8 20h8M12 16v4" /></Glyph>}>
      {(close) => (
        <>
          <MenuHeading>Масштаб</MenuHeading>
          {SCALES.map((scale) => (
            <MenuItem key={scale.id} label={scale.label} note={scale.note} pressed={connected && state?.scale === scale.id} disabled={!connected} hint={NEEDS_CONNECTION} onClick={() => { send({ command: "scale", value: scale.id }); close(); }} />
          ))}
          <MenuHeading>Качество картинки</MenuHeading>
          {QUALITIES.map((quality) => (
            <MenuItem key={quality.id} label={quality.label} note={quality.note} pressed={canVideo && video?.preset === quality.id} disabled={!canVideo} hint={NEEDS_VIDEO} onClick={() => { send({ command: "quality", value: quality.id }); close(); }} />
          ))}
          <MenuSeparator />
          <MenuItem label="Во весь экран" shortcut="F11" onClick={() => { toggleFullscreen(); close(); }} />
          <MenuItem label="Разрешение экрана клиента…" note="Сменить разрешение на ПК" disabled={!connected} hint={NEEDS_CONNECTION} onClick={() => { openPage("display"); close(); }} />
          <MenuItem label="Сеть" note="Маршрут и скорость" disabled={!connected} hint={NEEDS_CONNECTION} onClick={() => { openPage("network"); close(); }} />
        </>
      )}
    </ToolMenu>
  );
}

/** «Клавиши ▾»: сочетания, которые браузер не пропускает сам. */
export function KeysMenu({ viewer, tools, canControl }: { viewer: Viewer; tools: SessionTools; canControl: boolean }) {
  const { send } = viewer;
  return (
    <ToolMenu label="Клавиши" icon={<Glyph><path d="M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" /></Glyph>}>
      {(close) => (
        <>
          <MenuItem label="Ctrl+Alt+Del" note="Экран входа и блокировки" disabled={tools.sas.disabled} hint={tools.sas.hint} onClick={() => { send({ command: "ctrlAltDel" }); close(); }} />
          {COMBOS.map((combo) => (
            <MenuItem key={combo.id} label={combo.label} shortcut={combo.shortcut} disabled={!canControl} hint={NEEDS_CONTROL} onClick={() => { send({ command: "keys", value: combo.id }); close(); }} />
          ))}
          <MenuItem label="Заблокировать компьютер" shortcut="Win+L" disabled hint={WIN_L_HINT} />
        </>
      )}
    </ToolMenu>
  );
}

interface MoreMenuProps {
  readonly viewer: Viewer;
  readonly tools: SessionTools;
  readonly adHoc: boolean;
  readonly onScripts: () => void;
}

/** «···»: чёрный экран, скрипты и то, что ядро пока не умеет (видно, но выключено). */
export function MoreMenu({ viewer, tools, adHoc, onScripts }: MoreMenuProps) {
  const { send } = viewer;
  return (
    <ToolMenu label="Ещё" iconOnly align="right" icon={<Glyph><path d="M5 12h.01M12 12h.01M19 12h.01" /></Glyph>}>
      {(close) => (
        <>
          <MenuItem label="Чёрный экран" note="Клиент не видит, что вы делаете; его мышь и клавиатура отключены" pressed={tools.privacy.pressed} disabled={tools.privacy.disabled} hint={tools.privacy.hint} onClick={() => { send({ command: "privacy", value: tools.privacy.enable }); close(); }} />
          {!adHoc && <MenuItem label="Скрипты" note="Готовые действия команды" onClick={() => { onScripts(); close(); }} />}
          <MenuSeparator />
          {!adHoc && <MenuItem label="Снимок экрана в заявку" disabled hint={NEEDS_ENGINE} />}
          {!adHoc && <MenuItem label="Пригласить коллегу" disabled hint={NEEDS_ENGINE} />}
          <MenuItem label="Перезагрузка с возвратом" disabled hint={NEEDS_ENGINE} />
          <MenuItem label="Перезагрузка в безопасный режим" disabled hint={NEEDS_ENGINE} />
        </>
      )}
    </ToolMenu>
  );
}
