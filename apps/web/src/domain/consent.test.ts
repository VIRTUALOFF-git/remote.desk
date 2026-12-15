import { CONSENT_OVERRIDE_LABELS, CONSENT_OVERRIDES, consentSummary, isConsentOverride, resolveConsent } from "./consent";

describe("consent", () => {
  it.each([
    ["inherit", false, false],
    ["inherit", true, true],
    ["ask", false, true],
    ["skip", true, false],
  ] as const)("override %s, client asks %s → ask %s", (override, orgAsks, expected) => {
    expect(resolveConsent(override, orgAsks)).toBe(expected);
  });

  it("has a plain label for every choice", () => {
    expect(CONSENT_OVERRIDES.map((o) => CONSENT_OVERRIDE_LABELS[o])).toEqual(["Как у клиента", "Всегда спрашивать", "Не спрашивать"]);
  });

  it("recognises only known choices", () => {
    expect(isConsentOverride("ask")).toBe(true);
    expect(isConsentOverride("never")).toBe(false);
  });

  it("explains what the PC user will see", () => {
    expect(consentSummary({ override: "ask", ask: true })).toContain("Разрешить / Отклонить");
    expect(consentSummary({ override: "skip", ask: false })).toContain("без вопроса");
  });
});
