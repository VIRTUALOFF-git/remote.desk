import { EngineClient, EngineError, type FetchFn } from "./engine-client";

const CONFIG = { url: "https://engine.example.test:9100", username: "admin", password: "секрет" };

interface Call {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
}

const loginOk = (token = "tok-1") =>
  json(200, { ok: true }, { "Set-Cookie": `cd_admin_session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/` });

const page = (devices: unknown[], total: number) => json(200, { devices, devices_page: { total, limit: 200, offset: 0 } });

const pc = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  online: false,
  kind: "device",
  client_version: "1.4.0",
  client_platform: "windows",
  updated_at: 1_765_000_000,
  ...extra,
});

/** Поддельный fetch: отвечает по очереди и запоминает запросы. */
function fakeFetch(responses: Array<Response | Error>) {
  const calls: Call[] = [];
  const fn: FetchFn = async (input, init) => {
    calls.push({ url: String(input), init });
    const next = responses.shift();
    if (next === undefined) throw new Error("лишний запрос");
    if (next instanceof Error) throw next;
    return next;
  };
  return { fn, calls };
}

test("входит, передаёт cookie и читает список ПК", async () => {
  const { fn, calls } = fakeFetch([loginOk(), page([pc("100"), pc("200", { online: true, updated_at: 0 })], 2)]);
  const devices = await new EngineClient(CONFIG, fn).listDevices();

  expect(calls[0].url).toBe("https://engine.example.test:9100/api/admin/login");
  expect(calls[0].init?.method).toBe("POST");
  expect(JSON.parse(String(calls[0].init?.body))).toEqual({ username: "admin", password: "секрет" });

  const list = new URL(calls[1].url);
  expect(list.pathname).toBe("/api/admin/overview");
  expect(Object.fromEntries(list.searchParams)).toMatchObject({
    device_kind: "pc",
    device_filter: "all",
    device_sort: "device_id",
    device_order: "asc",
    device_limit: "200",
    device_offset: "0",
  });
  expect(new Headers(calls[1].init?.headers).get("Cookie")).toBe("cd_admin_session=tok-1");

  expect(devices).toEqual([
    { engineId: "100", online: false, version: "1.4.0", platform: "windows", updatedAt: new Date(1_765_000_000_000) },
    { engineId: "200", online: true, version: "1.4.0", platform: "windows", updatedAt: null },
  ]);
});

test("листает страницы, пока не прочтёт всё", async () => {
  const first = Array.from({ length: 200 }, (_, i) => pc(String(1000 + i)));
  const { fn, calls } = fakeFetch([loginOk(), page(first, 201), page([pc("9999")], 201)]);
  const devices = await new EngineClient(CONFIG, fn).listDevices();
  expect(devices).toHaveLength(201);
  expect(new URL(calls[2].url).searchParams.get("device_offset")).toBe("200");
});

test("пропускает телефоны, браузерные просмотрщики и консольные клиенты", async () => {
  const { fn } = fakeFetch([
    loginOk(),
    page(
      [
        pc("100"),
        pc("web-abc", { kind: "web" }),
        pc("cli-abc", { kind: "cli" }),
        pc("C-abc"),
        pc("300", { kind: "mobile", client_platform: "android" }),
        pc("301", { client_platform: "iOS" }),
      ],
      6,
    ),
  ]);
  const devices = await new EngineClient(CONFIG, fn).listDevices();
  expect(devices.map((d) => d.engineId)).toEqual(["100"]);
});

test("пустые версия и система — null", async () => {
  const { fn } = fakeFetch([loginOk(), page([{ id: "100", online: true }], 1)]);
  const [device] = await new EngineClient(CONFIG, fn).listDevices();
  expect(device).toEqual({ engineId: "100", online: true, version: null, platform: null, updatedAt: null });
});

test("второй раз не входит заново, пока вход жив", async () => {
  const { fn, calls } = fakeFetch([loginOk(), page([pc("1")], 1), page([pc("1")], 1)]);
  const client = new EngineClient(CONFIG, fn);
  await client.listDevices();
  await client.listDevices();
  expect(calls.filter((c) => c.url.endsWith("/api/admin/login"))).toHaveLength(1);
});

test("401 на списке — входит заново и повторяет", async () => {
  const { fn, calls } = fakeFetch([
    loginOk("old"),
    page([pc("1")], 1),
    json(401, { ok: false, error: "unauthorized" }),
    loginOk("new"),
    page([pc("2")], 1),
  ]);
  const client = new EngineClient(CONFIG, fn);
  await client.listDevices();
  const devices = await client.listDevices();
  expect(devices.map((d) => d.engineId)).toEqual(["2"]);
  expect(new Headers(calls[4].init?.headers).get("Cookie")).toBe("cd_admin_session=new");
});

test("401 и после повторного входа — ошибка, без бесконечного цикла", async () => {
  const { fn } = fakeFetch([loginOk(), json(401, {}), loginOk(), json(401, {})]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(EngineError);
});

test("неверная учётка — понятная ошибка", async () => {
  const { fn } = fakeFetch([json(401, { ok: false, error: "unauthorized" })]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(/учётк/);
});

test("слишком много попыток входа — понятная ошибка", async () => {
  const { fn } = fakeFetch([json(429, { ok: false, error: "too_many_login_attempts", retry_after: 60 })]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(/попыток/);
});

test("служебный API выключен — понятная ошибка", async () => {
  const { fn } = fakeFetch([json(503, { ok: false, error: "admin_disabled" })]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(/503/);
});

test("вход без cookie в ответе — ошибка", async () => {
  const { fn } = fakeFetch([json(200, { ok: true })]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(/cookie/);
});

test("ошибка сервера на списке — ошибка с кодом", async () => {
  const { fn } = fakeFetch([loginOk(), json(500, {})]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(/500/);
});

test("непонятный ответ — ошибка, а не мусор в базе", async () => {
  const { fn } = fakeFetch([loginOk(), json(200, { devices: "нет" })]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow(/ответ/);
});

test("сеть недоступна — ошибка пробрасывается", async () => {
  const { fn } = fakeFetch([new TypeError("fetch failed")]);
  await expect(new EngineClient(CONFIG, fn).listDevices()).rejects.toThrow("fetch failed");
});

test("пароль не попадает в текст ошибок", async () => {
  const { fn } = fakeFetch([json(401, {})]);
  const error = await new EngineClient(CONFIG, fn).listDevices().catch((e: unknown) => e);
  expect(String(error)).not.toContain("секрет");
});
