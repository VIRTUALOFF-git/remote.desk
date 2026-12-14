import { formatEngineId, normalizeEngineId, sameEngineId } from "./engineId";

describe("computer ID", () => {
  it("groups digits by three for reading aloud", () => {
    expect(formatEngineId("184220517")).toBe("184 220 517");
    expect(formatEngineId("1842205170")).toBe("184 220 517 0");
    expect(formatEngineId("184 220 517")).toBe("184 220 517");
  });

  it("keeps non-numeric IDs as they are", () => {
    expect(formatEngineId("guest-551208")).toBe("guest-551208");
  });

  it("accepts an ID typed with spaces or dashes", () => {
    expect(normalizeEngineId(" 184 220-517 ")).toBe("184220517");
  });

  it("rejects too short, too long or non-numeric input", () => {
    expect(normalizeEngineId("1234567")).toBeNull();
    expect(normalizeEngineId("1234567890123")).toBeNull();
    expect(normalizeEngineId("ACC-PC01")).toBeNull();
    expect(normalizeEngineId("")).toBeNull();
  });

  it("compares IDs regardless of spaces", () => {
    expect(sameEngineId("184 220 517", "184220517")).toBe(true);
    expect(sameEngineId("184 220 517", "184220518")).toBe(false);
  });
});
