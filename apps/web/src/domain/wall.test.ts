import { PROBLEMS, perScreenMbps, tilesInGroup, toggleSelection, type WallTile } from "./wall";

const tiles: WallTile[] = [
  { deviceId: "1", name: "REG-01", user: "Окно 1", group: "Регистратура", status: "online", cpu: 12 },
  { deviceId: "2", name: "REG-02", user: "Окно 2", group: "Регистратура", status: "warning", cpu: 96, badge: "ЦП 96%" },
  { deviceId: "3", name: "LAB-01", user: "Лаборант", group: "Лаборатория", status: "offline" },
  { deviceId: "4", name: "LAB-02", user: "Лаборант", group: "Лаборатория", status: "busy", cpu: 30 },
];

describe("wall groups", () => {
  it("shows a group's tiles", () => {
    expect(tilesInGroup(tiles, "Лаборатория").map((t) => t.name)).toEqual(["LAB-01", "LAB-02"]);
  });

  it("collects warnings and offline computers into the problems group", () => {
    expect(tilesInGroup(tiles, PROBLEMS).map((t) => t.name)).toEqual(["REG-02", "LAB-01"]);
  });
});

describe("selection", () => {
  it("adds and removes an id without changing the original", () => {
    const start = ["1"];
    expect(toggleSelection(start, "2")).toEqual(["1", "2"]);
    expect(toggleSelection(start, "1")).toEqual([]);
    expect(start).toEqual(["1"]);
  });
});

describe("shared channel", () => {
  it("splits the channel between visible screens", () => {
    expect(perScreenMbps(12, 12)).toBe(1);
    expect(perScreenMbps(12, 5)).toBe(2.4);
    expect(perScreenMbps(12, 0)).toBe(0);
  });
});
