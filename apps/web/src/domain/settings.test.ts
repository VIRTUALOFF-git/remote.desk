import { compareVersions, routeShare, versionGroups } from "./settings";

describe("versions", () => {
  it("compares versions part by part", () => {
    expect(compareVersions("1.4.2", "1.4.2")).toBe(0);
    expect(compareVersions("1.4.10", "1.4.2")).toBeGreaterThan(0);
    expect(compareVersions("1.3.9", "1.4.0")).toBeLessThan(0);
    expect(compareVersions("2", "1.9.9")).toBeGreaterThan(0);
  });

  it("groups agents into fresh, recent and outdated", () => {
    const groups = versionGroups(
      [
        { version: "1.4.2", count: 131 },
        { version: "1.4.1", count: 20 },
        { version: "1.4.0", count: 9 },
        { version: "1.3.9", count: 5 },
        { version: "1.2.0", count: 3 },
      ],
      "1.4.2",
    );
    expect(groups).toEqual({ fresh: 131, recent: 29, outdated: 8 });
  });
});

describe("route share", () => {
  it("returns the percent of direct connections", () => {
    expect(routeShare(81, 19)).toEqual({ direct: 81, relay: 19 });
    expect(routeShare(2, 1)).toEqual({ direct: 67, relay: 33 });
    expect(routeShare(0, 0)).toEqual({ direct: 0, relay: 0 });
  });
});
