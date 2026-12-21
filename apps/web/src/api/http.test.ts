import { ApiError, createHttp, errorText } from "./http";

/** Ответ сервиса в виде { success, data, error }. */
function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function setup(response: Response | Error, onUnauthorized = vi.fn()) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  const http = createHttp({ baseUrl: "/api", fetch: fetchMock as unknown as typeof fetch, onUnauthorized });
  return { http, fetchMock, onUnauthorized };
}

describe("http client", () => {
  it("отправляет PUT с телом", async () => {
    const { http, fetchMock } = setup(reply(200, { success: true, data: { ok: 1 }, error: null }));
    await expect(http.put("/devices/d1/cmdb", { cmdbItemId: null })).resolves.toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledWith("/api/devices/d1/cmdb", expect.objectContaining({ method: "PUT", body: JSON.stringify({ cmdbItemId: null }) }));
  });

  it("sends cookies and JSON and returns data", async () => {
    const { http, fetchMock } = setup(reply(200, { success: true, data: { id: "1" }, error: null }));
    await expect(http.post("/auth/login", { login: "a", password: "b" })).resolves.toEqual({ id: "1" });
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/login", {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ login: "a", password: "b" }),
    });
  });

  it("builds a query string and skips empty parameters", async () => {
    const { http, fetchMock } = setup(reply(200, { success: true, data: [], error: null }));
    await http.get("/devices", { unassigned: true, q: "", organizationId: undefined, limit: 5 });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/devices?unassigned=true&limit=5");
  });

  it("sends GET without a body and PATCH with one", async () => {
    const { http, fetchMock } = setup(reply(200, { success: true, data: null, error: null }));
    await http.get("/auth/me");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "GET", body: undefined });
    fetchMock.mockResolvedValueOnce(reply(200, { success: true, data: { ok: 1 }, error: null }));
    await expect(http.patch("/engineers/1", { active: false })).resolves.toEqual({ ok: 1 });
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "PATCH", body: '{"active":false}' });
  });

  it("accepts an empty 204 reply", async () => {
    const { http } = setup(new Response(null, { status: 204 }));
    await expect(http.post("/auth/logout")).resolves.toBeNull();
  });

  it("uses the service error text and keeps the status", async () => {
    const { http } = setup(reply(409, { success: false, data: null, error: "Компьютер с таким ID уже есть" }));
    const error = await http.post("/devices", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: "Компьютер с таким ID уже есть" });
  });

  it("reads an error object with code and message", async () => {
    const { http } = setup(reply(400, { success: false, data: null, error: { code: "VALIDATION", message: "Имя не заполнено" } }));
    await expect(http.post("/organizations", {})).rejects.toMatchObject({ status: 400, code: "VALIDATION", message: "Имя не заполнено" });
  });

  it("reads the machine reason from the envelope's code field next to a text error", async () => {
    const { http } = setup(reply(409, { success: false, data: null, error: "ПК не в сети", code: "offline" }));
    await expect(http.post("/devices/d1/connect", {})).rejects.toMatchObject({ status: 409, code: "offline", message: "ПК не в сети" });
  });

  it("falls back to a plain Russian text when the service gave none", async () => {
    const { http } = setup(new Response("<html>Bad gateway</html>", { status: 502 }));
    await expect(http.get("/devices")).rejects.toMatchObject({ status: 502, message: errorText(502) });
  });

  it("treats success: false as an error even with status 200", async () => {
    const { http } = setup(reply(200, { success: false, data: null, error: null }));
    await expect(http.get("/devices")).rejects.toMatchObject({ status: 200, message: errorText(500) });
  });

  it("treats a 200 reply that is not the service envelope (e.g. index.html) as an error", async () => {
    const page = new Response("<!doctype html><html></html>", { status: 200, headers: { "Content-Type": "text/html" } });
    await expect(setup(page).http.get("/devices")).rejects.toMatchObject({ status: 502, message: errorText(502) });
  });

  it("treats JSON without success: true as an error", async () => {
    await expect(setup(reply(200, { data: [1] })).http.get("/devices")).rejects.toMatchObject({ status: 502 });
  });

  it("reports that the service cannot be reached", async () => {
    const { http } = setup(new TypeError("Failed to fetch"));
    await expect(http.get("/devices")).rejects.toMatchObject({ status: 0, message: errorText(0) });
  });

  it("calls the sign-in hook on 401", async () => {
    const { http, onUnauthorized } = setup(reply(401, { success: false, data: null, error: "Не вошёл" }));
    await expect(http.get("/auth/me")).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("does not call the sign-in hook for other errors", async () => {
    const { http, onUnauthorized } = setup(reply(403, { success: false, data: null, error: null }));
    await expect(http.get("/engineers")).rejects.toMatchObject({ status: 403, message: errorText(403) });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("has a text for every status class", () => {
    for (const status of [0, 400, 401, 403, 404, 409, 429, 500, 418]) expect(errorText(status)).toMatch(/[А-Яа-я]/);
    expect(errorText(429)).toMatch(/Слишком много попыток/);
  });
});
