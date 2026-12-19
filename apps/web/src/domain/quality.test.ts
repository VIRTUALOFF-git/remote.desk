import { connectionQuality } from "./quality";
import type { ViewerChannel } from "./viewerBridge";

const channel = (rttMs: number, fps: number): ViewerChannel => ({ route: "direct", rttMs, fps, resolution: "1920×1080", mbps: 4 });

describe("connectionQuality", () => {
  it("rates a fast smooth channel as excellent", () => {
    expect(connectionQuality(channel(24, 30))).toEqual({ label: "Отлично", tone: "good" });
  });

  it("rates noticeable delay or choppy video as good", () => {
    expect(connectionQuality(channel(120, 30)).label).toBe("Хорошо");
    expect(connectionQuality(channel(30, 12)).label).toBe("Хорошо");
  });

  it("rates long delay or very low frame rate as weak", () => {
    expect(connectionQuality(channel(250, 30))).toEqual({ label: "Слабо", tone: "bad" });
    expect(connectionQuality(channel(40, 5)).label).toBe("Слабо");
  });

  it("does not judge before numbers arrive", () => {
    expect(connectionQuality(channel(0, 0))).toEqual({ label: "Замеряем", tone: "unknown" });
    expect(connectionQuality(null)).toEqual({ label: "Нет связи", tone: "unknown" });
  });
});
