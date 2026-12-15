import { EnginePassClient, EnginePassError, PASS_TTL_SECONDS } from "./engine-pass-client";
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
  const pass = await new EnginePassClient(CONFIG, fn).issuePass("123 456");

  expect(pass).toEqual({ code: "Ab3dE6gH", expiresAt: new Date(1_765_000_120_000), passId: "pass-1" });
  expect(calls).toHaveLength(1);
  expect(calls[0].url).toBe("https://engine.example.test:9100/api/service/devices/123%20456/pass");
  expect(calls[0].init?.method).toBe("POST");
  const headers = new Headers(calls[0].init?.headers);
  expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
  expect(headers.get("Content-Type")).toBe("application/json");
  expect(headers.get("Cookie")).toBeNull();
  expect(JSON.parse(String(calls[0].init?.body))).toEqual({ ttl_seconds: PASS_TTL_SECONDS });
  expect(PASS_TTL_SECONDS).toBe(120);
  expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal);
});

test("перенаправления не следует — ключ не уходит на другой адрес", async () => {
  const { fn, calls } = fakeFetch(json(200, OK_BODY));
  await new EnginePassClient(CONFIG, fn).issuePass("100");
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
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100"));
  expect(error.reason).toBe(reason);
  expect(error.message).toContain(String(status));
});

test("сеть недоступна или тайм-аут — unavailable", async () => {
  const { fn } = fakeFetch(new TypeError("fetch failed"));
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100"));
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
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100"));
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
    const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass("100"));
    expect(error.message).not.toContain(TOKEN);
    expect(String(error.stack)).not.toContain(TOKEN);
  }
});

test("пустой ID не уходит на сервер", async () => {
  const { fn, calls } = fakeFetch(json(200, OK_BODY));
  const error = await errorOf(new EnginePassClient(CONFIG, fn).issuePass(""));
  expect(error.reason).toBe("not-found");
  expect(calls).toHaveLength(0);
});
