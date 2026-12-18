import { CODE_TTL_MS, clientLink, connectionSteps, createQuickCode, formatCode, fromIssued, isExpired, programStep, remainingLabel } from "./quickCode";

describe("quick connect code", () => {
  it("has exactly six digits, including leading zeros", () => {
    const code = createQuickCode({ engineer: "eng-1", now: 0, random: () => 0.000123 });
    expect(code.value).toMatch(/^\d{6}$/);
    expect(code.value).toBe("000123");
  });

  it("expires fifteen minutes after creation", () => {
    const code = createQuickCode({ engineer: "eng-1", now: 1_000, random: () => 0.5 });
    expect(CODE_TTL_MS).toBe(15 * 60 * 1000);
    expect(code.expiresAt).toBe(1_000 + CODE_TTL_MS);
    expect(isExpired(code, code.expiresAt - 1)).toBe(false);
    expect(isExpired(code, code.expiresAt)).toBe(true);
  });

  it("is bound to the engineer and optional ticket", () => {
    const code = createQuickCode({ engineer: "eng-7", ticket: "10495", now: 0, random: () => 0.1 });
    expect(code.engineer).toBe("eng-7");
    expect(code.ticket).toBe("10495");
  });

  it("is shown as two groups of three digits", () => {
    expect(formatCode("482913")).toBe("482 913");
  });

  it("shows the time left as minutes and seconds", () => {
    const code = createQuickCode({ engineer: "e", now: 0, random: () => 0.2 });
    expect(remainingLabel(code, 0)).toBe("15:00");
    expect(remainingLabel(code, CODE_TTL_MS - 61_000)).toBe("01:01");
    expect(remainingLabel(code, CODE_TTL_MS + 5_000)).toBe("00:00");
  });
});

describe("default randomness", () => {
  it("uses the secure generator and still yields six digits", () => {
    const spy = vi.spyOn(globalThis.crypto, "getRandomValues");
    const code = createQuickCode({ engineer: "e", now: 0 });
    expect(spy).toHaveBeenCalled();
    expect(code.value).toMatch(/^\d{6}$/);
    spy.mockRestore();
  });
});

describe("client link", () => {
  it("joins the console address and the code without a double slash", () => {
    expect(clientLink("https://console.example/", "482913")).toBe("https://console.example/c/482913");
    expect(clientLink("https://console.example", "482913")).toBe("https://console.example/c/482913");
  });
});

describe("connection steps", () => {
  it("marks steps before the current one as done", () => {
    const steps = connectionSteps("program", 1);
    expect(steps.map((s) => s.state)).toEqual(["done", "current", "pending", "pending"]);
    expect(steps[0].label).toBe("Код создан");
    expect(steps[1].label).toBe("Клиент ввёл код в программе");
  });

  it("moves the program flow by the code state from the service", () => {
    expect(programStep("waiting", false)).toBe(1);
    expect(programStep("expired", false)).toBe(1);
    expect(programStep("redeemed", false)).toBe(2);
    expect(programStep("redeemed", true)).toBe(3);
    expect(programStep("closed", true)).toBe(4);
    expect(connectionSteps("program", 4).every((step) => step.state === "done")).toBe(true);
  });

  it("describes the browser-only and permanent flows differently", () => {
    expect(connectionSteps("view-only", 0)[2].label).toBe("Клиент выбирает, что показать");
    expect(connectionSteps("keep", 0)[2].label).toBe("Агент установлен");
  });
});

describe("code issued by the service", () => {
  it("keeps the id, value, ticket and expiry and counts the start back from the expiry", () => {
    const expiresAt = 1_000_000_000;
    expect(fromIssued({ id: "c1", value: "482913", ticket: "10495", expiresAt }, "ivan")).toEqual({
      id: "c1", value: "482913", engineer: "ivan", ticket: "10495", createdAt: expiresAt - CODE_TTL_MS, expiresAt,
    });
  });
});
