import { HANDOFF_KEY, embeddedViewerUrl, isDevicePassword, launchViewer, parseConnectTarget, sessionWindowUrl, ticketFromSearch, ticketSessionUrl, viewerUrl, writeHandoff, hasHandoffFor } from "./connect";

describe("what the engineer typed in the connect field", () => {
  it("recognises a device ID with or without spaces and dashes", () => {
    expect(parseConnectTarget("184220517")).toEqual({ kind: "device", id: "184220517" });
    expect(parseConnectTarget(" 184 220 517 ")).toEqual({ kind: "device", id: "184220517" });
    expect(parseConnectTarget("184-220-517")).toEqual({ kind: "device", id: "184220517" });
  });

  it("treats an empty field as nothing to do", () => {
    expect(parseConnectTarget("")).toEqual({ kind: "empty" });
    expect(parseConnectTarget("   ")).toEqual({ kind: "empty" });
  });

  it("does not take a six-digit client code for a device ID", () => {
    expect(parseConnectTarget("482913")).toEqual({ kind: "code" });
    expect(parseConnectTarget("482 913")).toEqual({ kind: "code" });
  });

  it("leaves PC names and other text for the search that comes with the service", () => {
    expect(parseConnectTarget("ACC-PC01")).toEqual({ kind: "name" });
    expect(parseConnectTarget("12345")).toEqual({ kind: "name" });
    expect(parseConnectTarget("1".repeat(13))).toEqual({ kind: "name" });
  });
});

describe("viewer address", () => {
  it("passes only the device ID to the viewer", () => {
    expect(viewerUrl("184220517")).toBe("/control/?id=184220517");
  });

  it("uses a different viewer address when configured", () => {
    expect(viewerUrl("184220517", "https://example.test/control/")).toBe("https://example.test/control/?id=184220517");
  });

  it("asks the viewer for the embedded mode inside the session window", () => {
    expect(embeddedViewerUrl("184220517")).toBe("/control/?id=184220517&embed=1");
    expect(embeddedViewerUrl("184220517", { viewOnly: true })).toBe("/control/?id=184220517&embed=1&view=1");
  });
});

describe("session window address", () => {
  it("leads to the console's own session window", () => {
    expect(sessionWindowUrl("184220517")).toBe("/session/184220517");
    expect(sessionWindowUrl("184 220 517", "view")).toBe("/session/184%20220%20517?mode=view");
  });
});

describe("device password", () => {
  it("accepts exactly six characters without spaces", () => {
    expect(isDevicePassword("ab12cd")).toBe(true);
    expect(isDevicePassword(" ab12cd ")).toBe(true);
    expect(isDevicePassword("ab12c")).toBe(false);
    expect(isDevicePassword("ab 12cd")).toBe(false);
    expect(isDevicePassword("")).toBe(false);
  });
});

describe("opening the session window with a password", () => {
  function fakeStorage() {
    const map = new Map<string, string>();
    return {
      map,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    };
  }

  it("hands the password over through tab storage, never through the address", () => {
    const storage = fakeStorage();
    const seen: string[] = [];
    const open = vi.fn((_url: string) => {
      seen.push(storage.map.get(HANDOFF_KEY) ?? "");
      return { opener: {} as unknown };
    });
    const assign = vi.fn();
    launchViewer({ id: "184220517", password: " ab12cd " }, { storage, open, assign, now: 5_000 });

    expect(open).toHaveBeenCalledWith("/session/184220517");
    expect(open.mock.calls[0][0]).not.toContain("ab12cd");
    expect(JSON.parse(seen[0])).toEqual({ id: "184220517", pwd: "ab12cd", at: 5_000 });
    expect(storage.map.has(HANDOFF_KEY)).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it("cuts the new tab off from the console", () => {
    const tab = { opener: {} as unknown };
    launchViewer({ id: "184220517", password: "ab12cd" }, { storage: fakeStorage(), open: () => tab, assign: vi.fn(), now: 0 });
    expect(tab.opener).toBeNull();
  });

  it("opens the viewer in the same tab when new tabs are blocked, keeping the password for it", () => {
    const storage = fakeStorage();
    const assign = vi.fn();
    launchViewer({ id: "184220517", password: "ab12cd" }, { storage, open: () => null, assign, now: 0 });
    expect(assign).toHaveBeenCalledWith("/session/184220517");
    expect(storage.map.has(HANDOFF_KEY)).toBe(true);
  });

  it("passes a direct-connect pass to the viewer of the current tab as is", () => {
    const storage = fakeStorage();
    writeHandoff(storage, { id: "184220517", password: "invite:AB23CD45" }, 7_000);
    expect(JSON.parse(storage.map.get(HANDOFF_KEY) ?? "")).toEqual({ id: "184220517", pwd: "invite:AB23CD45", at: 7_000 });
  });
});

describe("handoff already waiting for the viewer", () => {
  const storageWith = (value: string | null) => ({ getItem: () => value });
  const entry = (data: object) => JSON.stringify(data);

  it("sees a fresh entry for the same ID", () => {
    expect(hasHandoffFor(storageWith(entry({ id: "184220517", pwd: "invite:AB23CD45", at: 1_000 })), "184 220 517", 2_000)).toBe(true);
  });

  it("ignores another ID, a stale or broken entry and an empty password", () => {
    expect(hasHandoffFor(storageWith(entry({ id: "111111111", pwd: "ab12cd", at: 1_000 })), "184220517", 2_000)).toBe(false);
    expect(hasHandoffFor(storageWith(entry({ id: "184220517", pwd: "ab12cd", at: 1_000 })), "184220517", 1_000 + 60_001)).toBe(false);
    expect(hasHandoffFor(storageWith(entry({ id: "184220517", pwd: "", at: 1_000 })), "184220517", 2_000)).toBe(false);
    expect(hasHandoffFor(storageWith("{не json"), "184220517", 2_000)).toBe(false);
    expect(hasHandoffFor(storageWith(null), "184220517", 2_000)).toBe(false);
    expect(hasHandoffFor({ getItem: () => { throw new Error("blocked"); } }, "184220517", 2_000)).toBe(false);
  });
});

describe("сеанс по заявке", () => {
  it("адрес окна сеанса несёт номер заявки", () => {
    expect(ticketSessionUrl("184 220 517", 1024)).toBe("/session/184%20220%20517?ticket=1024");
  });
  it("номер из адреса — только целое 1…999 999 999", () => {
    expect(ticketFromSearch("1024")).toBe(1024);
    for (const bad of [null, "", "0", "01", "abc", "1234567890", "-1", "1.5"]) expect(ticketFromSearch(bad)).toBeNull();
  });
});
