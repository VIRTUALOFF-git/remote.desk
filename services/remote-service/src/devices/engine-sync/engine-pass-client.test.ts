import { consentEngineerName, EnginePassClient, EnginePassError, PASS_TTL_SECONDS } from "./engine-pass-client";
import type { FetchFn } from "./engine-client";

const TOKEN = "service-token-for-tests-0123456789abcdef";
const CONFIG = { url: "https://engine.example.test:9100", token: TOKEN };

interface Call {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function fakeFetch(response: Response | Error) {
  const calls: Call[] = [];
  const fn: FetchFn = async (input, init) => {
    calls.push({ url: String(input), init });
    if (response instanceof Error) throw response;
    return response;
  };
  return { fn, calls };
}

const OK_BODY = { code: "Ab3dE6gH", expires_at: 1_765_000_120, pass_id: "pass-1" };

async function errorOf(promise: Promise<unknown>): Promise<EnginePassError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(EnginePassError);
  return error as EnginePassError;
}

test("просит пропуск по служебному пути с ключом и сроком 2 минуты", async () => {
  const { fn, calls } = fakeFetch(json(200, OK_BODY));
  const pass = await new EnginePassClient(CONFIG, fn).issuePass("123 456", { engineer: "Иван Петров" });

  expect(pass).toEqual({ code: "Ab3dE6gH", expiresAt: new Date(1_765_000_120_000), passId: "pass-1", consentRequired: false });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://engine.example.test:9100/api/service/devices/123%20456/pass");
  expect(calls[0].init?.method).toBe("POST");
  const headers = new Headers(calls[0].init?.headers);
  expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
  expect(headers.get("Content-Type")).toBe("application/json");
  expect(headers.get("Cookie")).toBeNull();
  expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ttl_seconds: PASS_TTL_SECONDS, consent: { required: false, engineer: "Иван Петров" } });
  expect(PASS_TTL_SECONDS).toBe(120);
  expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
});

test("перенаправления не следует — ключ не уходит на другой адрес", async () => {
  const { fn, calls } = fakeFetch(json(200, OK_BODY));
  await new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров" });
  expect(calls[0].init?.redirect).toBe("error");
});

test.each([
  [401, "unauthorized"],
  [403, "unauthorized"],
  [404, "not-found"],
  [409, "conflict"],
  [429, "rate-limited"],
  [503, "unavailable"],
  [500, "unavailable"],
] as const)("ответ %i — причина %s", async (status, reason) => {
  const { fn } = fakeFetch(json(status, { error: "x" }));
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров" }));
  expect(error.reason).toBe(reason);
  expect(error.message).toContain(String(status));
});

test("сеть недоступна или тайм-аут — unavailable", async () => {
  const { fn } = fakeFetch(new TypeError("fetch failed"));
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров" }));
  expect(error.reason).toBe("unavailable");
  expect(error.message).toContain("недоступен");
});

test.each([
  ["не JSON", new Response("<html>", { status: 200 })],
  ["код не из 8 символов", json(200, { ...OK_BODY, code: "short" })],
  ["нет срока", json(200, { code: OK_BODY.code, pass_id: "p" })],
  ["срок не число", json(200, { ...OK_BODY, expires_at: "завтра" })],
  ["нет pass_id", json(200, { code: OK_BODY.code, expires_at: OK_BODY.expires_at })],
])("непонятный ответ (%s) — bad-response", async (_name, response) => {
  const { fn } = fakeFetch(response);
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров" }));
  expect(error.reason).toBe("bad-response");
});

test("ключ не попадает в текст ошибки ни при каком сбое", async () => {
  const failures: Array<Response | Error> = [
    json(401, { token: TOKEN }),
    new Error(`boom ${TOKEN}`),
    json(200, { code: TOKEN }),
  ];
  for (const failure of failures) {
    const { fn } = fakeFetch(failure);
    const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров" }));
    expect(error.message).not.toContain(TOKEN);
    expect(String(error.stack)).not.toContain(TOKEN);
  }
});

test("пустой ID не уходит на сервер", async () => {
  const { fn, calls } = fakeFetch(json(200, OK_BODY));
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("", { engineer: "Иван Петров" }));
  expect(error.reason).toBe("not-found");
  expect(calls).toHaveLength(0);
});

describe("согласие пользователя ПК", () => {
  test("с именем инженера — в теле consent, ответ consent_required разбирается", async () => {
    const { fn, calls } = fakeFetch(json(200, { ...OK_BODY, consent_required: true }));
    const pass = await new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров", askConsent: true });
    expect(pass.consentRequired).toBe(true);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      ttl_seconds: PASS_TTL_SECONDS,
      consent: { required: true, engineer: "Иван Петров" },
    });
  });

  test("без согласия уходит только имя для плашки; consent_required не флаг — bad-response", async () => {
    const { fn, calls } = fakeFetch(json(200, { ...OK_BODY, consent_required: "да" }));
    const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100", { engineer: "Иван Петров" }));
    expect(error.reason).toBe("bad-response");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ttl_seconds: PASS_TTL_SECONDS, consent: { required: false, engineer: "Иван Петров" } });
  });

  test("имя инженера: без управляющих символов, не длиннее 64, пустое — «Инженер»", () => {
    expect(consentEngineerName("  Иван\u0000\n Петров\u007f ")).toBe("Иван Петров");
    expect([...consentEngineerName("Я".repeat(100))]).toHaveLength(64);
    expect(consentEngineerName("\u0001\t ")).toBe("Инженер");
  });
});

describe("состояние пропуска", () => {
  test("GET по служебному пути с ключом, итог и время решения", async () => {
    const { fn, calls } = fakeFetch(json(200, { state: "consent_denied", decided_at: 1_765_000_100 }));
    const state = await new EnginePassClient(CONFIG, fn).passState("p/1");
    expect(state).toEqual({ state: "consent_denied", decidedAt: new Date(1_765_000_100_000) });
    expect(calls[0].url).toBe("https://engine.example.test:9100/api/service/passes/p%2F1");
    expect(calls[0].init?.method).toBe("GET");
    expect(calls[0].init?.redirect).toBe("error");
    expect(new Headers(calls[0].init?.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("ещё ждёт — decided_at null", async () => {
    const { fn } = fakeFetch(json(200, { state: "consent_pending", decided_at: null }));
    await expect(new EnginePassClient(CONFIG, fn).passState("p")).resolves.toEqual({ state: "consent_pending", decidedAt: null });
    const cancelled = fakeFetch(json(200, { state: "consent_cancelled", decided_at: 1_765_000_100 })).fn;
    await expect(new EnginePassClient(CONFIG, cancelled).passState("p")).resolves.toEqual({
      state: "consent_cancelled",
      decidedAt: new Date(1_765_000_100_000),
    });
  });

  test("404 — пропуск неизвестен (null)", async () => {
    const { fn } = fakeFetch(json(404, {}));
    await expect(new EnginePassClient(CONFIG, fn).passState("p")).resolves.toBeNull();
  });

  test("сбои: 401 — unauthorized, сеть — unavailable, неизвестное состояние — bad-response", async () => {
    expect((await errorOf(new EnginePassClient(CONFIG, fakeFetch(json(401, {})).fn).passState("p"))).reason).toBe("unauthorized");
    expect((await errorOf(new EnginePassClient(CONFIG, fakeFetch(new Error(TOKEN)).fn).passState("p"))).reason).toBe("unavailable");
    const odd = fakeFetch(json(200, { state: "что-то", decided_at: null })).fn;
    expect((await errorOf(new EnginePassClient(CONFIG, odd).passState("p"))).reason).toBe("bad-response");
  });
});

describe("запрет файлов и прерывания", () => {
  test("полный список ID уходит на служебный путь, ответ — умеет ли программа", async () => {
    const { fn, calls } = fakeFetch(json(200, { programs: { "100": true, "200": false } }));
    const programs = await new EnginePassClient(CONFIG, fn).setFilesDenied(["100", "200"]);
    expect([...programs]).toEqual([["100", true], ["200", false]]);
    expect(calls[0].url).toBe("https://engine.example.test:9100/api/service/policies");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ files_denied: ["100", "200"] });
  });

  test("прерывания: номер, ПК и время", async () => {
    const { fn } = fakeFetch(json(200, { interrupts: [{ id: "a", device_id: "100", at_ms: 1_765_000_000_123 }] }));
    expect(await new EnginePassClient(CONFIG, fn).interrupts()).toEqual([{ id: "a", engineId: "100", at: new Date(1_765_000_000_123) }]);
  });

  test.each([
    ["старый сервер без этих адресов", 404, {}, "not-found"],
    ["непонятный ответ", 200, { programs: [1], interrupts: [{}] }, "bad-response"],
  ])("%s", async (_name, status, body, reason) => {
    expect((await errorOf(new EnginePassClient(CONFIG, fakeFetch(json(status, body)).fn).setFilesDenied([]))).reason).toBe(reason);
    expect((await errorOf(new EnginePassClient(CONFIG, fakeFetch(json(status, body)).fn).interrupts())).reason).toBe(reason);
  });
});
