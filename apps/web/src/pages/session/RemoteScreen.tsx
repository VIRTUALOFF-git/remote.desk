import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { embeddedViewerUrl } from "../../domain/connect";
import { describeChannel, parseViewerMessage, toViewerMessage, type ViewerCommand, type ViewerState } from "../../domain/viewerBridge";

export interface Viewer {
  readonly frameRef: RefObject<HTMLIFrameElement>;
  /** Последняя сводка от просмотрщика; null — он ещё не загрузился. */
  readonly state: ViewerState | null;
  readonly send: (command: ViewerCommand) => void;
}

/** Связь со встроенным просмотрщиком: слушаем только свой iframe со своего адреса. */
export function useViewer(): Viewer {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<ViewerState | null>(null);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) return;
      const parsed = parseViewerMessage(event.data);
      if (parsed) setState(parsed);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  const send = useCallback((command: ViewerCommand) => {
    frameRef.current?.contentWindow?.postMessage(toViewerMessage(command), window.location.origin);
  }, []);
  return { frameRef, state, send };
}

/** ID устройства без пробелов и дефисов — так его ждёт просмотрщик. */
export const plainDeviceId = (deviceId: string): string => deviceId.replace(/[\s-]+/g, "");

interface RemoteScreenProps {
  readonly viewer: Viewer;
  readonly deviceId: string;
  readonly name: string;
  /** Открыть просмотрщик сразу в режиме просмотра — до первой сводки от него. */
  readonly viewOnly: boolean;
}

export function RemoteScreen({ viewer, deviceId, name, viewOnly }: RemoteScreenProps) {
  // Адрес фиксируем при первом показе: смена режима идёт командами, перезагружать экран нельзя.
  const [src] = useState(() => embeddedViewerUrl(plainDeviceId(deviceId), { viewOnly }));
  return (
    <iframe
      ref={viewer.frameRef}
      title={`Экран удалённого компьютера ${name}`}
      src={src}
      allow="clipboard-read; clipboard-write; fullscreen; autoplay"
      className="absolute inset-0 h-full w-full border-0 bg-[#0B0F17]"
    />
  );
}

/** Строка под экраном: как идёт соединение — простыми словами. */
export function ConnectionLine({ state }: { state: ViewerState | null }) {
  if (state?.phase === "form") {
    return (
      <span className={state.tone === "error" ? "text-red-300" : "text-amber-300"}>
        ● {state.message || "Введите пароль устройства — он показан в программе на компьютере клиента"}
      </span>
    );
  }
  if (state?.phase !== "connected") return <span className="text-amber-300">● Подключаемся к компьютеру…</span>;
  if (!state.channel) return <span className="text-emerald-300">● На связи</span>;
  const line = describeChannel(state.channel);
  return (
    <>
      <span className="text-emerald-300">
        ● {line.route} · {line.latency}
      </span>
      <span>{line.video}</span>
      <span>{line.speed}</span>
    </>
  );
}
