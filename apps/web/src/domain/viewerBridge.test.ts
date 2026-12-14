import { describeChannel, parseViewerMessage, toViewerMessage } from "./viewerBridge";

const STATE = {
  phase: "connected",
  message: "",
  tone: "info",
  channel: { route: "relay", rttMs: 38, fps: 30, resolution: "1920×1080", mbps: 4.3 },
  displays: [0, 1],
  display: 1,
  viewOnly: false,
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

describe("commands to the embedded viewer", () => {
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
