import { createHttpApi } from "./httpApi";
import type { ServerEngineer } from "./serverTypes";
import { LIVE, LOOSE, MIN, NOW, ORG, ORG_ALWAYS, PC, SERVER, SESSION, iso } from "../test/serverFixtures";

const ME: ServerEngineer = { id: "e1", login: "ivan", name: "Иван Демо", role: "senior", source: "own" };

interface Call {
  readonly method: string;
  readonly url: string;
  readonly body: unknown;
}

type Handler = (call: Call) => { status?: number; data?: unknown; error?: unknown; code?: string };

/** Подменённый сервер: «МЕТОД путь» (без строки запроса) → ответ. */
function fakeServer(routes: Record<string, Handler | unknown>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const call = { method: init.method ?? "GET", url, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const key = `${call.method} ${url.split("?")[0].replace(/^\/api/, "")}`;
    if (!(key in routes)) return new Response(JSON.stringify({ success: false, data: null, error: `нет пути ${key}` }), { status: 404 });
    const route = routes[key];
    const reply = typeof route === "function" ? (route as Handler)(call) : { data: route };
    const status = reply.status ?? 200;
    const ok = status < 400;
    const body = { success: ok, data: ok ? (reply.data ?? null) : null, error: reply.error ?? null };
    return new Response(JSON.stringify(reply.code ? { ...body, code: reply.code } : body), { status });
  });
  const onUnauthorized = vi.fn();
  const api = createHttpApi({ fetch: fetchMock as unknown as typeof fetch, onUnauthorized, clock: () => NOW });
  return { api, calls, onUnauthorized };
}

const BASE = { "GET /devices": [PC, SERVER], "GET /organizations": [ORG], "GET /auth/me": ME };

describe("httpApi: sign-in and profile", () => {
  it("reads the profile from /auth/me", async () => {
    const { api } = fakeServer(BASE);
    await expect(api.getProfile()).resolves.toMatchObject({ name: "Иван Демо", firstName: "Иван", role: "senior" });
  });

  it("signs in and out", async () => {
    const { api, calls } = fakeServer({ "POST /auth/login": ME, "POST /auth/logout": null });
    await expect(api.login("ivan", "secret-value")).resolves.toMatchObject({ login: "ivan" });
    await api.logout();
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", "/api/auth/login", { login: "ivan", password: "secret-value" }],
      ["POST", "/api/auth/logout", undefined],
    ]);
  });

  it("reads the desk sign-in link from /auth/options", async () => {
    const { api } = fakeServer({ "GET /auth/options": { deskLoginUrl: "https://desk.example.test/remote-login" } });
    await expect(api.getAuthOptions()).resolves.toEqual({ deskLoginUrl: "https://desk.example.test/remote-login" });
  });

  it("has no desk sign-in link when the service does not give one", async () => {
    const { api } = fakeServer({ "GET /auth/options": { deskLoginUrl: null } });
    await expect(api.getAuthOptions()).resolves.toEqual({ deskLoginUrl: null });
  });

  it("signs in with a Service Desk ticket", async () => {
    const { api, calls } = fakeServer({ "POST /auth/desk": ME });
    await expect(api.loginWithDesk("ticket-value")).resolves.toMatchObject({ login: "ivan", firstName: "Иван" });
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([["POST", "/api/auth/desk", { ticket: "ticket-value" }]]);
  });

  it("вход через Service Desk отдаёт адрес перехода next", async () => {
    const next = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
    const { api } = fakeServer({ "POST /auth/desk": { ...ME, next } });
    await expect(api.loginWithDesk("ticket-value")).resolves.toMatchObject({ login: "ivan", next });
  });

  it("без next от сервиса — поля next нет", async () => {
    const { api } = fakeServer({ "POST /auth/desk": { ...ME, next: null } });
    expect(await api.loginWithDesk("ticket-value")).not.toHaveProperty("next");
  });

  it("reports 401 to the console", async () => {
    const { api, onUnauthorized } = fakeServer({ "GET /auth/me": () => ({ status: 401 }) });
    await expect(api.getProfile()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalled();
  });

  it("reads the desk link state from /integration", async () => {
    const state = { enabled: true, enabledAt: "2026-12-20T10:00:00.000Z", lastExchangeAt: "2026-12-20T10:05:00.000Z", lastError: null, pendingOutbox: 3 };
    await expect(fakeServer({ "GET /integration": state }).api.getIntegration()).resolves.toEqual({
      connected: true,
      enabled: true,
      lastSyncAt: Date.parse("2026-12-20T10:05:00.000Z"),
      pendingOutbox: 3,
    });
  });

  it("says the desk has not shown up yet when there was no exchange", async () => {
    const state = { enabled: false, enabledAt: null, lastExchangeAt: null, lastError: "сеть недоступна", pendingOutbox: 0 };
    const result = await fakeServer({ "GET /integration": state }).api.getIntegration();
    expect(result).toEqual({ connected: false, enabled: false, pendingOutbox: 0, lastError: "сеть недоступна" });
    expect(result).not.toHaveProperty("lastSyncAt");
  });

  it("enables the desk link", async () => {
    const { api, calls } = fakeServer({ "POST /integration/enable": { removedOrganizations: 2, movedDevices: 5 } });
    await expect(api.enableIntegration()).resolves.toEqual({ removedOrganizations: 2, movedDevices: 5 });
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "/api/integration/enable" });
  });

  it("gives the source of each organization", async () => {
    const { api } = fakeServer({ "GET /organizations": [ORG, { ...ORG, id: "o2", source: "service-desk" }] });
    const list = await api.listOrgSummaries();
    expect(list.map((o) => o.source)).toEqual(["own", "service-desk"]);
  });
});

describe("httpApi: engineers", () => {
  const VIEW = { ...ME, active: true, createdAt: iso(NOW), source: "own" };

  it("lists, creates, changes and resets the password", async () => {
    const { api, calls } = fakeServer({
      "GET /engineers": [VIEW],
      "POST /engineers": (call: Call) => ({ status: 201, data: { ...VIEW, ...(call.body as object), id: "e2" } }),
      "PATCH /engineers/e2": (call: Call) => ({ data: { ...VIEW, id: "e2", ...(call.body as object) } }),
      "POST /engineers/e2/password": null,
    });
    await expect(api.listEngineers()).resolves.toEqual([{ id: "e1", login: "ivan", name: "Иван Демо", role: "senior", active: true, createdAt: NOW, source: "own" }]);
    await expect(api.createEngineer({ login: "maria", name: "Мария", role: "engineer", password: "long-enough" })).resolves.toMatchObject({ id: "e2", login: "maria" });
    await expect(api.updateEngineer("e2", { active: false })).resolves.toMatchObject({ active: false });
    await api.setEngineerPassword("e2", "another-one");
    expect(calls.slice(1).map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", "/api/engineers", { login: "maria", name: "Мария", role: "engineer", password: "long-enough" }],
      ["PATCH", "/api/engineers/e2", { active: false }],
      ["POST", "/api/engineers/e2/password", { password: "another-one" }],
    ]);
  });

  it("marks engineers that come from Service Desk", async () => {
    const { api } = fakeServer({ "GET /engineers": [{ ...VIEW, source: "service-desk" }] });
    await expect(api.listEngineers()).resolves.toMatchObject([{ source: "service-desk" }]);
  });
});

describe("httpApi: organizations and devices", () => {
  it("lists active organizations and creates one", async () => {
    const { api, calls } = fakeServer({
      "GET /organizations": [ORG, { ...ORG, id: "o9", archived: true }],
      "POST /organizations": { ...ORG, id: "o5", name: "Новая" },
    });
    await expect(api.listOrganizations()).resolves.toEqual([{ id: "o1", name: ORG.name }]);
    await expect(api.createOrganization("  Новая ")).resolves.toEqual({ id: "o5", name: "Новая" });
    expect(calls[1].body).toEqual({ name: "Новая" });
  });

  it("lists groups of an organization", async () => {
    const { api, calls } = fakeServer({ "GET /organizations/o1/groups": [{ id: "g1", organizationId: "o1", name: "Бухгалтерия", devices: 1 }] });
    await expect(api.listGroups("o1")).resolves.toEqual([{ id: "g1", name: "Бухгалтерия" }]);
    expect(calls[0].url).toBe("/api/organizations/o1/groups");
  });

  it("lists devices, marking those with a running session as busy", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [LIVE] });
    const devices = await api.listDevices();
    expect(devices.map((d) => [d.id, d.busy, d.access])).toEqual([
      ["184 220 517", true, "consent"],
      ["730 118 442", false, "unattended"],
    ]);
    expect(calls.find((c) => c.url.startsWith("/api/sessions"))?.url).toContain("limit=200");
  });

  it("opens a device card by the computer ID with recent sessions", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [SESSION] });
    const details = await api.getDevice("184 220 517");
    expect(details).toMatchObject({ name: "ACC-PC01", busy: false });
    expect(details.recent).toHaveLength(1);
    expect(calls.at(-1)?.url).toBe("/api/sessions?deviceId=d1&limit=5");
  });

  it("says when the computer is not found", async () => {
    const { api } = fakeServer({ ...BASE, "GET /sessions": [] });
    await expect(api.getDevice("000 000 000")).rejects.toMatchObject({ status: 404, message: "Компьютер не найден" });
  });

  it("lists unassigned devices, assigns one and adds a PC by ID", async () => {
    const loose = { ...PC, id: "d9", organizationId: null, organizationName: null };
    const { api, calls } = fakeServer({
      "GET /devices": (call: Call) => ({ data: call.url.includes("unassigned=true") ? [loose] : [] }),
      "PATCH /devices/d9": loose,
      "POST /devices": () => ({ status: 201, data: PC }),
    });
    await expect(api.listUnassigned()).resolves.toMatchObject([{ id: "d9", engineId: "184 220 517" }]);
    await api.assignDevice("d9", { organizationId: "o1", groupId: "g1" });
    await api.assignDevice("d9", { organizationId: "o1" });
    await api.addDevice({ engineId: "184 220 517", name: " ACC-PC01 ", organizationId: "o1", kind: "server" });
    expect(calls.map((c) => c.body)).toEqual([
      undefined,
      { organizationId: "o1", groupId: "g1" },
      { organizationId: "o1" },
      { engineId: "184220517", name: "ACC-PC01", organizationId: "o1", kind: "server" },
    ]);
  });

  it("explains a duplicate computer ID", async () => {
    const { api } = fakeServer({ "POST /devices": () => ({ status: 409, error: "Компьютер с таким ID уже есть" }) });
    await expect(api.addDevice({ engineId: "184220517", name: "X", organizationId: "o1", kind: "workstation" })).rejects.toMatchObject({ status: 409 });
  });

  it("признак «защищён правилами» — у ПК и клиента", async () => {
    const { api } = fakeServer({ "GET /devices": [PC, { ...SERVER, protected: true }], "GET /organizations": [{ ...ORG, protected: true }, ORG_ALWAYS], "GET /sessions": [] });
    expect((await api.listDevices()).map((d) => d.protected)).toEqual([undefined, true]);
    expect((await api.listOrgSummaries()).map((o) => o.protected)).toEqual([true, undefined]);
  });

  it("shows the consent rule on a device card and changes it by the computer ID", async () => {
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "PATCH /devices/d1": (call: Call) => ({ data: { ...PC, consentOverride: (call.body as { consentOverride: string }).consentOverride, askConsent: true } }),
    });
    await expect(api.getDevice("184 220 517")).resolves.toMatchObject({ consent: { override: "inherit", ask: false } });
    await expect(api.setDeviceConsent("184 220 517", "ask")).resolves.toEqual({ override: "ask", ask: true });
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "/api/devices/d1", body: { consentOverride: "ask" } });
  });

  it("has no consent rule for a PC without a client", async () => {
    const { api } = fakeServer({ "GET /devices": [LOOSE], "GET /organizations": [ORG], "GET /sessions": [] });
    const details = await api.getDevice("999 000 111");
    expect(details.consent).toBeUndefined();
  });

  it("rejects a malformed computer ID before asking the service", async () => {
    const { api, calls } = fakeServer({});
    await expect(api.addDevice({ engineId: "12", name: "X", organizationId: "o1", kind: "workstation" })).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });
});

describe("httpApi: overview, sessions, journal", () => {
  it("builds the home page from devices, sessions and codes", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [SESSION, LIVE], "GET /quick-codes/active": [{ id: "c1", ticket: null, expiresAt: iso(NOW + 5 * MIN) }] });
    const overview = await api.getOverview();
    expect(overview).toMatchObject({ devicesTotal: 2, sessionsToday: 2, live: [{ id: "s2" }], waitingCodes: [{ id: "c1", value: "••••••" }] });
    expect(calls.find((c) => c.url.startsWith("/api/sessions"))?.url).toContain(`from=${encodeURIComponent(new Date(2026, 11, 1).toISOString())}`);
  });

  it("remembers the value of a code issued here", async () => {
    const issued = { id: "c1", code: "482913", ticket: "10495", expiresAt: iso(NOW + 15 * MIN) };
    const { api, calls } = fakeServer({ ...BASE, "POST /quick-codes": () => ({ status: 201, data: issued }), "GET /sessions": [], "GET /quick-codes/active": [issued] });
    await expect(api.createQuickCode("10495")).resolves.toEqual({ id: "c1", value: "482913", ticket: "10495", expiresAt: NOW + 15 * MIN });
    expect(calls[0].body).toEqual({ ticket: "10495" });
    expect((await api.getOverview()).waitingCodes[0].value).toBe("482913");
  });

  it("issues a code without a ticket", async () => {
    const { api, calls } = fakeServer({ "POST /quick-codes": { id: "c2", code: "000111", ticket: null, expiresAt: iso(NOW) } });
    await expect(api.createQuickCode()).resolves.toMatchObject({ ticket: undefined });
    expect(calls[0].body).toEqual({});
  });

  it("lists sessions and the journal", async () => {
    const { api, calls } = fakeServer({
      "GET /sessions": [SESSION],
      "GET /journal": [{ id: "j1", at: iso(NOW), engineerId: "e1", engineerName: "Иван", action: "auth.login", targetType: null, targetId: null, details: {}, ip: null }],
    });
    await expect(api.listSessions()).resolves.toMatchObject([{ id: "s1", durationMin: 20 }]);
    await expect(api.listJournal()).resolves.toMatchObject([{ id: "j1", action: "auth.login" }]);
    expect(calls.map((c) => c.url)).toEqual(["/api/sessions?limit=200", "/api/journal?limit=200"]);
  });
});

describe("httpApi: session window", () => {
  it("окно по заявке: номер уходит в сервис при открытии сеанса", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [], "POST /sessions": () => ({ status: 201, data: { ...LIVE, deviceId: "d2", ticket: "1024" } }) });
    const window = await api.getSessionWindow("730 118 442", { ticket: 1024 });
    expect(calls.find((c) => c.url === "/api/sessions")?.body).toEqual({ deviceId: "d2", unattended: true, ticket: "1024" });
    expect(window.ticket?.id).toBe("1024");
  });

  it("открывает сеанс вместе с окном и завершает его с заметкой — минуты считает сервис", async () => {
    const started = { ...LIVE, id: "s9", deviceId: "d2" };
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /sessions": () => ({ status: 201, data: started }),
      "POST /sessions/s9/end": { ...started, endedAt: iso(NOW), deskState: "none" },
    });
    const window = await api.getSessionWindow("730 118 442");
    expect(window).toMatchObject({ name: "SRV-1C", engineer: "Иван Демо" });
    expect(calls.find((c) => c.url === "/api/sessions")?.body).toEqual({ deviceId: "d2", unattended: true });
    const ended = await api.endSession("730 118 442", { note: "  Перезапущена служба " });
    expect(calls.at(-1)).toMatchObject({ url: "/api/sessions/s9/end", body: { note: "Перезапущена служба" } });
    expect(ended).toEqual({ sessionId: "s9", deskState: "none" });
  });

  it("asks for consent when the engineer may not connect unattended", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /auth/me": { ...ME, role: "engineer" }, "GET /sessions": [], "POST /sessions": { ...LIVE, deviceId: "d2" } });
    await api.getSessionWindow("730 118 442");
    expect(calls.find((c) => c.url === "/api/sessions")?.body).toEqual({ deviceId: "d2", unattended: false });
  });

  it("opens a single session even if the window asks twice at once", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [], "POST /sessions": LIVE });
    await Promise.all([api.getSessionWindow("184 220 517"), api.getSessionWindow("184 220 517")]);
    expect(calls.filter((c) => c.url === "/api/sessions")).toHaveLength(1);
  });

  it("returns to the engineer's own open session after a page reload", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [LIVE, { ...LIVE, id: "s-other", engineerId: "e7" }], "POST /sessions/s2/end": LIVE });
    await api.getSessionWindow("184 220 517");
    expect(calls.some((c) => c.url === "/api/sessions")).toBe(false);
    expect(calls.find((c) => c.url.startsWith("/api/sessions"))?.url).toBe("/api/sessions?deviceId=d1&engineerId=e1&limit=20");
  });

  it("ends a session opened in another tab", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [LIVE], "POST /sessions/s2/end": LIVE });
    await api.endSession("184 220 517", { note: "" });
    expect(calls.at(-1)).toMatchObject({ url: "/api/sessions/s2/end", body: {} });
  });

  it("forgets the remembered session after sign-out: the next engineer looks up their own", async () => {
    const started = { ...LIVE, id: "s9", deviceId: "d2" };
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /sessions": () => ({ status: 201, data: started }),
      "POST /auth/logout": null,
    });
    await api.getSessionWindow("730 118 442");
    await api.logout();
    await expect(api.endSession("730 118 442", { note: "" })).rejects.toMatchObject({ status: 409 });
    expect(calls.some((c) => c.url === "/api/sessions/s9/end")).toBe(false);
  });

  it("forgets the remembered session after 401 too", async () => {
    const started = { ...LIVE, id: "s9", deviceId: "d2" };
    let signedIn = true;
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /auth/me": () => (signedIn ? { data: ME } : { status: 401 }),
      "GET /sessions": [],
      "POST /sessions": () => ({ status: 201, data: started }),
    });
    await api.getSessionWindow("730 118 442");
    signedIn = false;
    await expect(api.getProfile()).rejects.toMatchObject({ status: 401 });
    signedIn = true;
    await expect(api.endSession("730 118 442", { note: "" })).rejects.toMatchObject({ status: 409 });
    expect(calls.some((c) => c.url === "/api/sessions/s9/end")).toBe(false);
  });

  it("drops a remembered session the service says is already ended", async () => {
    const started = { ...LIVE, id: "s9", deviceId: "d2" };
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /sessions": () => ({ status: 201, data: started }),
      "POST /sessions/s9/end": () => ({ status: 409, error: "Сеанс уже закончен" }),
    });
    await api.getSessionWindow("730 118 442");
    await expect(api.endSession("730 118 442", { note: "" })).rejects.toMatchObject({ status: 409 });
    await expect(api.endSession("730 118 442", { note: "" })).rejects.toMatchObject({ message: "Открытый сеанс не найден" });
    expect(calls.filter((c) => c.url === "/api/sessions/s9/end")).toHaveLength(1);
  });

  it("says when there is no open session to end", async () => {
    const { api } = fakeServer({ ...BASE, "GET /sessions": [] });
    await expect(api.endSession("184 220 517", { note: "" })).rejects.toMatchObject({ status: 409, message: "Открытый сеанс не найден" });
  });
});

describe("httpApi: прямое подключение к привязанному ПК", () => {
  const PASS = "invite:AB23CD45";
  const issued = (session = { ...LIVE, id: "s9" }) => ({ status: 201, data: { engineId: "184220517", pass: PASS, expiresAt: iso(NOW + 2 * MIN), session } });
  const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST").map((c) => c.url);

  it("ищет привязанный ПК по точному ID без пробелов", async () => {
    const lookalike = { ...PC, id: "d7", engineId: "1842205170" };
    const { api, calls } = fakeServer({ "GET /devices": [lookalike, PC, LOOSE] });
    await expect(api.findLinkedDevice("184 220 517")).resolves.toBe("d1");
    expect(calls[0].url).toBe("/api/devices?q=184220517");
    await expect(api.findLinkedDevice("999-000-111")).resolves.toBeNull();
    await expect(api.findLinkedDevice("555666777")).resolves.toBeNull();
  });

  it("ручной ПК (не агент) напрямую не открывается", async () => {
    const { api } = fakeServer({ "GET /devices": [{ ...PC, source: "manual" }] });
    await expect(api.findLinkedDevice("184220517")).resolves.toBeNull();
  });

  it("берёт пропуск по договору и не держит его у себя", async () => {
    const { api, calls } = fakeServer({ "POST /devices/d1/connect": () => issued() });
    // Старый сервис без consentRequired — значит, не спрашивает.
    await expect(api.connectDirect("d1", { ticket: "10482" })).resolves.toEqual({
      engineId: "184220517",
      pass: PASS,
      expiresAt: NOW + 2 * MIN,
      sessionId: "s9",
      consentRequired: false,
    });
    expect(calls[0]).toMatchObject({ method: "POST", url: "/api/devices/d1/connect", body: { ticket: "10482" } });
  });

  it("передаёт, что на ПК спросят разрешение", async () => {
    const { api } = fakeServer({ "POST /devices/d1/connect": () => ({ ...issued(), data: { ...issued().data, consentRequired: true } }) });
    await expect(api.connectDirect("d1")).resolves.toMatchObject({ consentRequired: true });
  });

  it("ошибки выдачи пропуска — понятным текстом", async () => {
    const { api } = fakeServer({ "POST /devices/d1/connect": () => ({ status: 429, error: "rate" }) });
    await expect(api.connectDirect("d1")).rejects.toMatchObject({ status: 429, message: expect.stringMatching(/Подождите минуту/) });
  });

  it("окно сеанса привязанного ПК открывается по пропуску, без второго сеанса", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [], "POST /devices/d1/connect": () => issued(), "POST /sessions/s9/end": LIVE });
    const window = await api.getSessionWindow("184 220 517");
    expect(window.directPass).toBe(PASS);
    expect(window.notice).toBeUndefined();
    expect(calls.find((c) => c.url === "/api/devices/d1/connect")?.body).toEqual({ unattended: false });
    await api.endSession("184 220 517", { note: "" });
    expect(posts(calls)).toEqual(["/api/devices/d1/connect", "/api/sessions/s9/end"]);
  });

  it("при отказе 403 — обычный сеанс и подсказка ввести пароль", async () => {
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d1/connect": () => ({ status: 403, error: "Компьютер не привязан" }),
      "POST /sessions": () => ({ status: 201, data: LIVE }),
    });
    const window = await api.getSessionWindow("184 220 517");
    expect(window.directPass).toBeUndefined();
    expect(window.notice).toMatch(/^Компьютер не привязан\. Введите пароль/);
    expect(posts(calls)).toEqual(["/api/devices/d1/connect", "/api/sessions"]);
  });

  it("сервис без прямого подключения (404) — как раньше, без подсказки", async () => {
    const { api } = fakeServer({ ...BASE, "GET /sessions": [], "POST /sessions": () => ({ status: 201, data: LIVE }) });
    const window = await api.getSessionWindow("184 220 517");
    expect(window.directPass).toBeUndefined();
    expect(window.notice).toBeUndefined();
  });

  it.each([
    [503, "engine-unavailable", "Сервер соединения недоступен"],
    [409, "engine-not-found", "Сервер соединения не знает этот ПК"],
    [409, "engine-conflict", "Сервер соединения не может выдать пропуск"],
    [409, "not-agent", "ПК добавлен вручную"],
  ])("отказ %i (%s) — обычный сеанс и подсказка ввести пароль", async (status, code, error) => {
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d1/connect": () => ({ status, error, code }),
      "POST /sessions": () => ({ status: 201, data: LIVE }),
    });
    const window = await api.getSessionWindow("184 220 517");
    expect(window.directPass).toBeUndefined();
    expect(window.notice).toMatch(new RegExp(`^${error}.*Введите пароль`));
    expect(posts(calls)).toEqual(["/api/devices/d1/connect", "/api/sessions"]);
  });

  it("слишком часто (429) — окно не открывается, сеанс не заводим", async () => {
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d1/connect": () => ({ status: 429, error: "Слишком часто — подождите минуту или введите пароль", code: "rate-limited-device" }),
    });
    await expect(api.getSessionWindow("184 220 517")).rejects.toMatchObject({ status: 429 });
    expect(posts(calls)).toEqual(["/api/devices/d1/connect"]);
  });

  it("ПК не в сети (409 offline) — окно не открывается, текст понятный", async () => {
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d1/connect": () => ({ status: 409, error: "Компьютер не в сети", code: "offline" }),
    });
    await expect(api.getSessionWindow("184 220 517")).rejects.toMatchObject({ status: 409, message: "Компьютер не в сети." });
    expect(posts(calls)).toEqual(["/api/devices/d1/connect"]);
  });

  it("нужен номер заявки — сеанс мимо правила не заводим; с номером открывается", async () => {
    const refusal = { status: 409, error: "К серверам этого клиента подключаются только с номером заявки", code: "ticket-required" };
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d2/connect": (call: Call) => ((call.body as { ticket?: string }).ticket ? issued({ ...LIVE, ticket: "1024" }) : refusal),
    });
    await expect(api.getSessionWindow("730 118 442")).rejects.toMatchObject({ status: 409, code: "ticket-required" });
    expect(posts(calls)).toEqual(["/api/devices/d2/connect"]);
    await expect(api.getSessionWindow("730 118 442", { ticket: 1024 })).resolves.toMatchObject({ directPass: PASS, ticket: { id: "1024" } });
  });

  it("пропуск не выдан, а обычный сеанс без присмотра требует заявку — тоже ticket-required", async () => {
    const { api } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d2/connect": () => ({ status: 503, error: "выключено", code: "disabled" }),
      "POST /sessions": () => ({ status: 409, error: "нужен номер", code: "ticket-required" }),
    });
    await expect(api.getSessionWindow("730 118 442")).rejects.toMatchObject({ code: "ticket-required" });
  });

  it.each([
    ["прямое подключение требует номер", { status: 409, error: "нужен номер", code: "ticket-required" }],
    ["пропуск не выдан, а сеанс без присмотра требует номер", { status: 503, error: "недоступен", code: "engine-unavailable" }],
  ])("пароль уже введён, %s — обычный сеанс по ID и паролю, без окна номера", async (_name, direct) => {
    const { api, calls } = fakeServer({
      ...BASE,
      "GET /sessions": [],
      "POST /devices/d2/connect": () => direct,
      "POST /sessions": (call: Call) =>
        (call.body as { unattended?: boolean }).unattended ? { status: 409, error: "нужен номер", code: "ticket-required" } : { status: 201, data: LIVE },
    });
    const window = await api.getSessionWindow("730 118 442", { requestPass: false });
    expect(window.directPass).toBeUndefined();
    expect(calls.at(-1)).toMatchObject({ url: "/api/sessions", body: { deviceId: "d2" } });
    expect(calls.at(-1)?.body).not.toHaveProperty("unattended");
  });

  it("номер, дописанный сервисом в свой открытый сеанс, виден в окне", async () => {
    const { api } = fakeServer({ ...BASE, "GET /sessions": [LIVE], "POST /devices/d2/connect": () => issued({ ...LIVE, ticket: "77" }) });
    await expect(api.getSessionWindow("730 118 442", { ticket: 77 })).resolves.toMatchObject({ ticket: { id: "77" } });
  });

  it("неразобранный ПК — сразу обычный сеанс, пропуск не просим", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /devices": [LOOSE], "GET /sessions": [], "POST /sessions": () => ({ status: 201, data: LIVE }) });
    await api.getSessionWindow("999 000 111");
    expect(posts(calls)).toEqual(["/api/sessions"]);
  });

  it("после перезагрузки окна — новый пропуск в тот же сеанс", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [LIVE], "POST /devices/d1/connect": () => issued(LIVE), "POST /sessions/s2/end": LIVE });
    const window = await api.getSessionWindow("184 220 517");
    expect(window.directPass).toBe(PASS);
    await api.endSession("184 220 517", { note: "" });
    expect(posts(calls)).toEqual(["/api/devices/d1/connect", "/api/sessions/s2/end"]);
  });

  it("пропуск уже передан из карточки «Подключиться» — второй не просим, берём свой сеанс", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [LIVE] });
    const window = await api.getSessionWindow("184 220 517", { requestPass: false });
    expect(window.directPass).toBeUndefined();
    expect(posts(calls)).toEqual([]);
  });

  it("без своего сеанса пропуск просим, даже если сказано не просить", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [], "POST /devices/d1/connect": () => issued() });
    await api.getSessionWindow("184 220 517", { requestPass: false });
    expect(posts(calls)).toEqual(["/api/devices/d1/connect"]);
  });

  it("отказ 403 при своём открытом сеансе — второй сеанс не открываем", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [LIVE], "POST /devices/d1/connect": () => ({ status: 403, error: "Компьютер не привязан" }) });
    const window = await api.getSessionWindow("184 220 517");
    expect(window.notice).toMatch(/Введите пароль/);
    expect(posts(calls)).toEqual(["/api/devices/d1/connect"]);
  });
});

describe("httpApi: правила и настройки — только из сервиса", () => {
  const RULES = { askConsent: false, serversUnattended: true, serverTicketRequired: true, filesAllowed: true, workHours: null };

  it("читает, сохраняет и сбрасывает правила", async () => {
    const own = { id: "o1", name: ORG.name, own: true, version: "v-own", rules: RULES };
    const { api, calls } = fakeServer({
      "GET /rules": { defaults: RULES, defaultsVersion: "v-1", organizations: [own] },
      "PUT /rules/default": { rules: RULES, version: "v-2" },
      "PUT /rules/organizations/o1": own,
      "DELETE /rules/organizations/o1": { ...own, own: false },
    });
    await expect(api.getRules()).resolves.toEqual({ defaults: RULES, defaultsVersion: "v-1", organizations: [own] });
    await expect(api.setDefaultRules(RULES, "v-1")).resolves.toEqual({ rules: RULES, version: "v-2" });
    await expect(api.setOrganizationRules("o1", RULES, { version: null, defaultsVersion: "v-1" })).resolves.toEqual(own);
    await api.setOrganizationRules("o1", RULES, { version: "v-own", defaultsVersion: "v-1" });
    await expect(api.resetOrganizationRules("o1", "v-own")).resolves.toMatchObject({ own: false });
    await api.resetOrganizationRules("o1", null);
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["GET", "/api/rules", undefined],
      ["PUT", "/api/rules/default", { rules: RULES, version: "v-1" }],
      ["PUT", "/api/rules/organizations/o1", { rules: RULES, version: null, defaultsVersion: "v-1" }],
      ["PUT", "/api/rules/organizations/o1", { rules: RULES, version: "v-own" }],
      ["DELETE", "/api/rules/organizations/o1?version=v-own", undefined],
      ["DELETE", "/api/rules/organizations/o1", undefined],
    ]);
  });

  it("таблица прав и состояние серверов", async () => {
    const table = { roles: [{ id: "admin", label: "Админ" }], permissions: [{ id: "view", label: "Видеть", roles: ["admin"] }] };
    const { api } = fakeServer({
      "GET /rules/permissions": table,
      "GET /servers/status": { engine: "ok", devicesOnline: 3, devicesTotal: 7, checkedAt: iso(NOW) },
    });
    await expect(api.getPermissions()).resolves.toEqual(table);
    await expect(api.getServerStatus()).resolves.toEqual({ engine: "ok", devicesOnline: 3, devicesTotal: 7, checkedAt: NOW });
  });

  it("сервис молчит — ни один метод не подставляет придуманные данные", async () => {
    const { api } = fakeServer({});
    for (const read of [api.getRules, api.getPermissions, api.getServerStatus, api.listDevices, api.listSessions, api.getOverview, api.getIntegration]) {
      await expect(read()).rejects.toMatchObject({ status: 404 });
    }
  });

  it("says that screen recordings are not kept yet", async () => {
    await expect(fakeServer({}).api.getRecording("s1")).rejects.toThrow(/Записи экрана пока не ведутся/);
  });
});

describe("httpApi: правка и удаление устройств и клиентов", () => {
  it("карточка знает клиента и тип — для окна «Изменить»", async () => {
    const { api } = fakeServer({ ...BASE, "GET /sessions": [] });
    await expect(api.getDevice("730 118 442")).resolves.toMatchObject({ organizationId: "o1", kind: "server" });
  });

  it("правит ПК по ID компьютера; клиента шлёт, только если он сменился", async () => {
    const { api, calls } = fakeServer({ ...BASE, "PATCH /devices/d1": PC });
    await api.updateDevice("184 220 517", { name: " Бухгалтер ", organizationId: "o1", kind: "server" });
    await api.updateDevice("184 220 517", { name: "Бухгалтер", organizationId: null, kind: "workstation" });
    const patches = calls.filter((c) => c.method === "PATCH");
    expect(patches.map((c) => [c.url, c.body])).toEqual([
      ["/api/devices/d1", { name: "Бухгалтер", kind: "server" }],
      ["/api/devices/d1", { name: "Бухгалтер", kind: "workstation", organizationId: null }],
    ]);
  });

  it("удаляет ПК по ID компьютера", async () => {
    const { api, calls } = fakeServer({ ...BASE, "DELETE /devices/d1": { id: "d1" } });
    await api.deleteDevice("184 220 517");
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", url: "/api/devices/d1", body: undefined });
  });

  it("клиенты со счётчиками, переименование и удаление", async () => {
    const { api, calls } = fakeServer({
      "GET /organizations": [{ ...ORG, devices: 3, online: 1 }, { ...ORG, id: "o9", archived: true }],
      "PATCH /organizations/o1": (call: Call) => ({ data: { ...ORG, ...(call.body as object) } }),
      "DELETE /organizations/o1": { id: "o1", devices: 3 },
    });
    await expect(api.listOrgSummaries()).resolves.toEqual([{ id: "o1", name: ORG.name, devices: 3, online: 1, source: "own" }]);
    await expect(api.renameOrganization("o1", "  Новое имя ")).resolves.toEqual({ id: "o1", name: "Новое имя" });
    await expect(api.deleteOrganization("o1")).resolves.toBe(3);
    expect(calls.slice(1).map((c) => [c.method, c.url, c.body])).toEqual([
      ["PATCH", "/api/organizations/o1", { name: "Новое имя" }],
      ["DELETE", "/api/organizations/o1", undefined],
    ]);
  });
});

describe("httpApi: привязка сеанса к заявке", () => {
  it("номер или «создать заявку» — POST /sessions/:id/ticket", async () => {
    const { api, calls } = fakeServer({ "POST /sessions/s1/ticket": SESSION });
    await api.bindSessionTicket("s1", { ticket: 1024 });
    await api.bindSessionTicket("s1", { create: true });
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", "/api/sessions/s1/ticket", { ticket: 1024 }],
      ["POST", "/api/sessions/s1/ticket", { create: true }],
    ]);
  });

  it("отказ сервиса — с его текстом", async () => {
    const { api } = fakeServer({ "POST /sessions/s1/ticket": () => ({ status: 409, error: "Сеанс уже привязан к заявке" }) });
    await expect(api.bindSessionTicket("s1", { ticket: 1 })).rejects.toMatchObject({ status: 409, message: "Сеанс уже привязан к заявке" });
  });
});

describe("httpApi: клиент заявки", () => {
  it("находит клиента деска по uuid и отдаёт его компьютеры", async () => {
    const deskPc = { ...PC, id: "d9", engineId: "555000111", name: "БУХ-03", organizationId: ORG_ALWAYS.id, organizationName: ORG_ALWAYS.name };
    const { api } = fakeServer({ "GET /devices": [PC, deskPc], "GET /organizations": [ORG, ORG_ALWAYS], "GET /sessions": [] });
    const client = await api.getTicketClient("11111111-2222-4333-8444-555555555555");
    expect(client.organization).toEqual({ id: ORG_ALWAYS.id, name: ORG_ALWAYS.name });
    expect(client.devices.map((d) => d.name)).toEqual(["БУХ-03"]);
  });

  it("клиента ещё нет в Remote — organization: null", async () => {
    const { api } = fakeServer({ "GET /devices": [PC], "GET /organizations": [ORG], "GET /sessions": [] });
    await expect(api.getTicketClient("99999999-2222-4333-8444-555555555555")).resolves.toEqual({ organization: null, devices: [] });
  });
});

describe("httpApi: оборудование в деске", () => {
  const CARD = { id: "c-512", name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1" };
  const DESK_PC = { ...PC, organizationId: "o2", organizationName: ORG_ALWAYS.name, cmdb: CARD };
  const DESK = { "GET /devices": [DESK_PC, SERVER], "GET /organizations": [ORG, ORG_ALWAYS], "GET /auth/me": ME, "GET /sessions": [] };

  it("карточка ПК: привязанная карточка и можно ли привязывать — только у клиента из деска", async () => {
    const { api } = fakeServer(DESK);
    await expect(api.getDevice("184 220 517")).resolves.toMatchObject({ cmdb: CARD, cmdbLinkable: true });
    await expect(api.getDevice("730 118 442")).resolves.toMatchObject({ cmdbLinkable: false });
    expect((await api.getDevice("730 118 442")).cmdb).toBeUndefined();
  });

  it("в списке ПК — карточка у привязанных", async () => {
    const { api } = fakeServer(DESK);
    const list = await api.listDevices();
    expect(list.find((d) => d.name === "ACC-PC01")?.cmdb).toEqual(CARD);
  });

  it("карточки клиента ПК — по организации ПК", async () => {
    const { api, calls } = fakeServer({
      ...DESK,
      "GET /organizations/o2/cmdb-items": [
        { id: "c-512", name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: null, typeName: "Рабочая станция", contactName: null, linkedDevice: { id: "d1", name: "ACC-PC01" } },
      ],
    });
    await expect(api.listCmdbItems("184 220 517")).resolves.toEqual([
      { id: "c-512", name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: null, typeName: "Рабочая станция", contactName: null, linkedTo: "ACC-PC01" },
    ]);
    expect(calls.at(-1)?.url).toBe("/api/organizations/o2/cmdb-items");
  });

  it("ПК без клиента — карточек нет, сервис не спрашиваем", async () => {
    const { api, calls } = fakeServer({ ...DESK, "GET /devices": [LOOSE] });
    await expect(api.listCmdbItems("999 000 111")).resolves.toEqual([]);
    expect(calls.some((c) => c.url.includes("cmdb-items"))).toBe(false);
  });

  it("привязка и отвязка — PUT /devices/:id/cmdb по id ПК в сервисе", async () => {
    const { api, calls } = fakeServer({ ...DESK, "PUT /devices/d1/cmdb": DESK_PC });
    await api.setDeviceCmdb("184 220 517", "c-513");
    await api.setDeviceCmdb("184 220 517", null);
    expect(calls.filter((c) => c.method === "PUT").map((c) => [c.url, c.body])).toEqual([
      ["/api/devices/d1/cmdb", { cmdbItemId: "c-513" }],
      ["/api/devices/d1/cmdb", { cmdbItemId: null }],
    ]);
  });

  it("ПК по id в сервисе → ID для окна сеанса; нет такого — null", async () => {
    const { api } = fakeServer({ "GET /devices/d1": PC, "GET /devices/d404": () => ({ status: 404, error: "Устройство не найдено" }) });
    await expect(api.findDeviceById("d1")).resolves.toBe("184 220 517");
    await expect(api.findDeviceById("d404")).resolves.toBeNull();
  });

  it("окно сеанса привязанного ПК — с подписью карточки", async () => {
    const { api } = fakeServer({
      ...DESK,
      "GET /sessions": [],
      "POST /devices/d1/connect": () => ({ status: 404, error: "нет" }),
      "POST /sessions": () => ({ status: 201, data: LIVE }),
    });
    await expect(api.getSessionWindow("184 220 517")).resolves.toMatchObject({ cmdb: "№512 · БУХ-03" });
  });
});
