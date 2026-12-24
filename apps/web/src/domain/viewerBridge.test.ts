import { describeChannel, describeTools, parseViewerMessage, toViewerMessage, type ViewerState } from "./viewerBridge";

const STATE = {
  phase: "connected",
  message: "",
  tone: "info",
  channel: { route: "relay", rttMs: 38, fps: 30, resolution: "1920×1080", mbps: 4.3 },
  displays: [0, 1],
  display: 1,
  viewOnly: false,
  privacy: { supported: true, state: "off" },
  drawing: { active: false, supported: null },
  service: true,
  scale: "fit",
  video: { supported: true, preset: "auto", status: "applied" },
  files: "allowed",
  plaque: true,
  interrupted: false,
};

describe("messages from the embedded viewer", () => {
  it("accepts the viewer's state report", () => {
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: STATE })).toEqual(STATE);
  });

  it("accepts a report without channel numbers while connecting", () => {
    const state = { ...STATE, phase: "connecting", channel: null, displays: [] };
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state })).toEqual(state);
  });

  it("ignores anything that is not a well-formed report", () => {
    expect(parseViewerMessage(null)).toBeNull();
    expect(parseViewerMessage("state")).toBeNull();
    expect(parseViewerMessage({ source: "other", type: "state", state: STATE })).toBeNull();
    expect(parseViewerMessage({ source: "vo-viewer", type: "hello", state: STATE })).toBeNull();
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: { ...STATE, phase: "hacked" } })).toBeNull();
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: { ...STATE, displays: ["0"] } })).toBeNull();
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: { ...STATE, channel: { route: "relay" } } })).toBeNull();
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: { ...STATE, message: 5 } })).toBeNull();
  });
});

describe("scale and picture quality from the viewer", () => {
  it("older viewer without these fields — fit and no quality menu", () => {
    const { scale: _scale, video: _video, ...old } = STATE;
    const parsed = parseViewerMessage({ source: "vo-viewer", type: "state", state: old });
    expect(parsed?.scale).toBe("fit");
    expect(parsed?.video).toEqual({ supported: false, preset: null, status: "unsupported" });
  });

  it("drops unknown values instead of trusting them", () => {
    const parsed = parseViewerMessage({ source: "vo-viewer", type: "state", state: { ...STATE, scale: "zoom", video: { supported: true, preset: "ultra", status: 5 } } });
    expect(parsed?.scale).toBe("fit");
    expect(parsed?.video).toEqual({ supported: true, preset: null, status: "idle" });
  });
});

describe("commands to the embedded viewer", () => {
  it("sends key combos, scale and quality by name only", () => {
    expect(toViewerMessage({ command: "keys", value: "run" })).toEqual({ source: "vo-console", command: "keys", value: "run" });
    expect(toViewerMessage({ command: "scale", value: "stretch" })).toEqual({ source: "vo-console", command: "scale", value: "stretch" });
    expect(toViewerMessage({ command: "quality", value: "text" })).toEqual({ source: "vo-console", command: "quality", value: "text" });
  });

  it("signs every command as coming from the console", () => {
    expect(toViewerMessage({ command: "viewOnly", value: true })).toEqual({ source: "vo-console", command: "viewOnly", value: true });
    expect(toViewerMessage({ command: "ctrlAltDel" })).toEqual({ source: "vo-console", command: "ctrlAltDel" });
  });
});

describe("connection line under the screen", () => {
  it("speaks plainly about the route and numbers", () => {
    expect(describeChannel(STATE.channel as never)).toEqual({ route: "Через ретранслятор", latency: "38 мс", video: "1920×1080 · 30 к/с", speed: "4,3 Мбит/с" });
    expect(describeChannel({ route: "direct", rttMs: 12, fps: 60, resolution: "", mbps: 10 }).route).toBe("Напрямую (P2P)");
    expect(describeChannel({ route: "pending", rttMs: 0, fps: 0, resolution: "", mbps: 0 })).toEqual({ route: "Подбираем маршрут", latency: "—", video: "0 к/с", speed: "0 Мбит/с" });
  });
});

describe("session tools reported by the viewer", () => {
  it("falls back to 'unavailable' when an older viewer sends no tool state", () => {
    const { privacy: _p, drawing: _d, service: _s, ...old } = STATE;
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: old })).toEqual({
      ...old,
      privacy: { supported: false, state: "unsupported" },
      drawing: { active: false, supported: null },
      service: null,
    });
  });

  it("does not trust malformed tool state", () => {
    const state = { ...STATE, privacy: { supported: "yes", state: "hacked" }, drawing: { active: 1 }, service: "no" };
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state })).toMatchObject({
      privacy: { supported: false, state: "unsupported" },
      drawing: { active: false, supported: null },
      service: null,
    });
  });

  it("sends privacy and drawing switches", () => {
    expect(toViewerMessage({ command: "privacy", value: true })).toEqual({ source: "vo-console", command: "privacy", value: true });
    expect(toViewerMessage({ command: "draw", value: false })).toEqual({ source: "vo-console", command: "draw", value: false });
  });
});

describe("toolbar buttons", () => {
  const connected = STATE as ViewerState;

  it("all three are off until the PC is connected", () => {
    const tools = describeTools(null, false);
    expect(tools.privacy.disabled).toBe(true);
    expect(tools.draw.disabled).toBe(true);
    expect(tools.sas.disabled).toBe(true);
  });

  it("black screen follows the state reported by the PC", () => {
    expect(describeTools(connected, true).privacy).toMatchObject({ disabled: false, pressed: false });
    const on = { ...connected, privacy: { supported: true, state: "on" as const } };
    expect(describeTools(on, true).privacy).toMatchObject({ disabled: false, pressed: true, enable: false });
    const starting = { ...connected, privacy: { supported: true, state: "starting" as const } };
    expect(describeTools(starting, true).privacy).toMatchObject({ pressed: true, disabled: true });
    const stopping = { ...connected, privacy: { supported: true, state: "stopping" as const } };
    expect(describeTools(stopping, true).privacy.disabled).toBe(true);
    const unsupported = { ...connected, privacy: { supported: false, state: "unsupported" as const } };
    expect(describeTools(unsupported, true).privacy).toMatchObject({ disabled: true });
    expect(describeTools(unsupported, true).privacy.hint).toMatch(/Чёрный экран недоступен/);
  });

  it("drawing is offered until the PC says it cannot draw", () => {
    expect(describeTools(connected, true).draw).toMatchObject({ disabled: false, pressed: false, enable: true });
    const active = { ...connected, drawing: { active: true, supported: true } };
    expect(describeTools(active, true).draw).toMatchObject({ pressed: true, enable: false });
    const unsupported = { ...connected, drawing: { active: false, supported: false } };
    expect(describeTools(unsupported, true).draw.disabled).toBe(true);
    expect(describeTools(unsupported, true).draw.hint).toMatch(/обновить программу/);
  });

  it("Ctrl+Alt+Del needs control mode and the Windows service", () => {
    expect(describeTools(connected, true).sas.disabled).toBe(false);
    expect(describeTools(connected, false).sas.disabled).toBe(true);
    const noService = { ...connected, service: false };
    expect(describeTools(noService, true).sas.disabled).toBe(true);
    expect(describeTools(noService, true).sas.hint).toMatch(/служб/);
    expect(describeTools({ ...connected, service: null }, true).sas.disabled).toBe(false);
  });
});

describe("плашка на ПК и запрет файлов", () => {
  const parse = (extra: object) => parseViewerMessage({ source: "vo-viewer", type: "state", state: { ...STATE, ...extra } });

  it("старый просмотрщик полей не шлёт — файлы как раньше, про плашку не знаем", () => {
    const { files: _files, plaque: _plaque, interrupted: _interrupted, ...old } = STATE;
    expect(parseViewerMessage({ source: "vo-viewer", type: "state", state: old })).toMatchObject({ files: "allowed", plaque: null, interrupted: false });
  });

  it("принимает только известные значения", () => {
    expect(parse({ files: "denied", plaque: false, interrupted: true })).toMatchObject({ files: "denied", plaque: false, interrupted: true });
    expect(parse({ files: "not-enforced" })?.files).toBe("not-enforced");
    expect(parse({ files: "maybe", plaque: "yes", interrupted: 1 })).toMatchObject({ files: "allowed", plaque: null, interrupted: false });
  });
});
