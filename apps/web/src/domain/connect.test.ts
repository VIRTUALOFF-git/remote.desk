import { parseConnectTarget, viewerUrl } from "./connect";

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
    expect(viewerUrl("184220517")).toBe("/control?id=184220517");
  });

  it("uses a different viewer address when configured", () => {
    expect(viewerUrl("184220517", "https://example.test/control/")).toBe("https://example.test/control/?id=184220517");
  });
});
