import { UNAUTHORIZED_EVENT, apiMode, createApi } from "./ApiContext";

afterEach(() => vi.unstubAllGlobals());

describe("choosing the API", () => {
  it("runs tests on the test data", () => {
    expect(import.meta.env.VITE_API).toBe("mock");
    expect(apiMode(import.meta.env.VITE_API)).toBe("mock");
  });

  it("uses the real service unless test data is asked for", () => {
    expect(apiMode(undefined)).toBe("http");
    expect(apiMode("http")).toBe("http");
  });

  it("gives test data in mock mode without network", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createApi("mock").getProfile()).resolves.toMatchObject({ login: "demo" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks the service in http mode and announces that sign-in is needed", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: false, data: null, error: null }), { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    const heard = vi.fn();
    window.addEventListener(UNAUTHORIZED_EVENT, heard);
    await expect(createApi("http").getProfile()).rejects.toMatchObject({ status: 401 });
    window.removeEventListener(UNAUTHORIZED_EVENT, heard);
    expect(fetchMock).toHaveBeenCalledWith("/api/auth/me", expect.objectContaining({ credentials: "include" }));
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
