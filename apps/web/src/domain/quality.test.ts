import { appendSample, barHeights, connectionQuality } from "./quality";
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

describe("latency history", () => {
  it("keeps the last samples only and skips empty ones", () => {
    let samples: number[] = [];
    for (let i = 1; i <= 70; i++) samples = appendSample(samples, i, 60);
    expect(samples).toHaveLength(60);
    expect(samples[0]).toBe(11);
    expect(appendSample([5], 0)).toEqual([5]);
  });

  it("turns samples into bar heights relative to the worst one", () => {
    expect(barHeights([10, 20, 40])).toEqual([25, 50, 100]);
    expect(barHeights([])).toEqual([]);
  });
});
