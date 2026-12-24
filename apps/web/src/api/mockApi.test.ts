import { createMockApi } from "./mockApi";
import { MOCK_CMDB, MOCK_SERVICE_DEVICE } from "./mock/cmdb";

const NOW = new Date(2026, 11, 14, 12, 0).getTime();
const api = (signedIn = true) => createMockApi(() => NOW, { signedIn });

describe("mockApi: sign-in", () => {
  it("is signed in by default as an admin", async () => {
    await expect(api().getProfile()).resolves.toMatchObject({ role: "admin", login: "demo" });
  });

  it("asks to sign in, accepts the demo login and signs out", async () => {
    const mock = api(false);
    await expect(mock.getProfile()).rejects.toMatchObject({ status: 401 });
    await expect(mock.login("demo", "any-long-password")).resolves.toMatchObject({ login: "demo" });
    await expect(mock.getProfile()).resolves.toMatchObject({ login: "demo" });
    await mock.logout();
    await expect(mock.getProfile()).rejects.toMatchObject({ status: 401 });
  });

  it("rejects a wrong login and locks after five attempts", async () => {
    const mock = api(false);
    for (let i = 0; i < 5; i += 1) await expect(mock.login("demo", "short")).rejects.toMatchObject({ status: 401, message: "Неверный логин или пароль" });
    await expect(mock.login("demo", "any-long-password")).rejects.toMatchObject({ status: 429 });
  });

  it("has no Service Desk sign-in in the demo", async () => {
    const mock = api(false);
    await expect(mock.getAuthOptions()).resolves.toEqual({ deskLoginUrl: null });
    await expect(mock.loginWithDesk("any-ticket")).rejects.toMatchObject({ status: 503, message: "Вход через Service Desk не настроен" });
    await expect(mock.getProfile()).rejects.toMatchObject({ status: 401 });
  });
});

describe("mockApi: engineers", () => {
  it("adds, changes and resets the password, refusing duplicates", async () => {
    const mock = api();
    const before = await mock.listEngineers();
    const added = await mock.createEngineer({ login: "new", name: "Новый", role: "engineer", password: "long-enough" });
    expect(await mock.listEngineers()).toHaveLength(before.length + 1);
    await expect(mock.createEngineer({ login: "new", name: "Дубль", role: "engineer", password: "long-enough" })).rejects.toMatchObject({ status: 409 });
    await expect(mock.updateEngineer(added.id, { role: "senior", active: false })).resolves.toMatchObject({ role: "senior", active: false });
    await expect(mock.setEngineerPassword(added.id, "other-password")).resolves.toBeUndefined();
    await expect(mock.updateEngineer("nobody", { active: true })).rejects.toMatchObject({ status: 404 });
    await expect(mock.setEngineerPassword("nobody", "x")).rejects.toMatchObject({ status: 404 });
  });

  it("refuses to change an engineer that comes from Service Desk", async () => {
    const mock = api();
    const engineers = await mock.listEngineers();
    const fromDesk = engineers.find((e) => e.source === "service-desk");
    expect(fromDesk).toBeDefined();
    expect(engineers.filter((e) => e.source === "own").length).toBeGreaterThan(0);
    await expect(mock.updateEngineer(fromDesk!.id, { active: false })).rejects.toMatchObject({ status: 409, message: "Изменяется в Service Desk" });
    await expect(mock.setEngineerPassword(fromDesk!.id, "other-password")).rejects.toMatchObject({ status: 409 });
  });
});

describe("mockApi: consent of the PC user", () => {
  it("switches the client rule and the device rule, recomputing the result", async () => {
    const mock = api();
    const { defaultsVersion, organizations } = await mock.getRules();
    const [org] = organizations;
    expect(org).toMatchObject({ own: false, rules: { askConsent: false } });
    await expect(mock.setOrganizationRules(org.id, { ...org.rules, askConsent: true }, { version: null, defaultsVersion })).resolves.toMatchObject({ id: org.id, own: true });
    const device = (await mock.listDevices()).find((d) => d.org === org.name);
    if (!device) throw new Error("нет ПК у клиента");
    await expect(mock.getDevice(device.id)).resolves.toMatchObject({ consent: { override: "inherit", ask: true } });
    await expect(mock.setDeviceConsent(device.id, "skip")).resolves.toEqual({ override: "skip", ask: false });
    await expect(mock.getDevice(device.id)).resolves.toMatchObject({ consent: { override: "skip", ask: false } });
    await expect(mock.setOrganizationRules("nobody", org.rules, { version: null, defaultsVersion })).rejects.toMatchObject({ status: 404 });
    await expect(mock.setDeviceConsent("000 000 000", "ask")).rejects.toMatchObject({ status: 404 });
  });
});

describe("mockApi: правила клиента", () => {
  const SERVER_ID = "730 118 442";

  it("общие правила действуют на клиентов без своих; сброс возвращает общие", async () => {
    const mock = api();
    const { defaults, defaultsVersion, organizations } = await mock.getRules();
    const [first] = organizations;
    const { version } = await mock.setOrganizationRules(first.id, { ...defaults, serverTicketRequired: true }, { version: null, defaultsVersion });
    await mock.setDefaultRules({ ...defaults, askConsent: true }, defaultsVersion);
    // Устаревшие версии — отказ, как у сервиса.
    await expect(mock.setDefaultRules(defaults, defaultsVersion)).rejects.toMatchObject({ status: 409, code: "rules-changed" });
    await expect(mock.setOrganizationRules(first.id, defaults, { version: null, defaultsVersion })).rejects.toMatchObject({ code: "rules-changed" });
    // Своих нет, но форма построена на прежних общих — тоже отказ.
    await expect(mock.setOrganizationRules(organizations[1].id, defaults, { version: null, defaultsVersion })).rejects.toMatchObject({ code: "rules-changed" });
    await expect(mock.resetOrganizationRules(first.id, null)).rejects.toMatchObject({ code: "rules-changed" });
    const after = (await mock.getRules()).organizations;
    expect(after[0]).toMatchObject({ own: true, rules: { askConsent: false, serverTicketRequired: true } });
    expect(after[1]).toMatchObject({ own: false, rules: { askConsent: true } });
    await expect(mock.resetOrganizationRules(first.id, version)).resolves.toMatchObject({ own: false, rules: { askConsent: true } });
  });

  it("режим доступа и номер заявки для сервера — по правилам", async () => {
    const mock = api();
    const { defaults, defaultsVersion } = await mock.getRules();
    await expect(mock.getDevice(SERVER_ID)).resolves.toMatchObject({ access: "unattended" });
    const saved = await mock.setDefaultRules({ ...defaults, serverTicketRequired: true }, defaultsVersion);
    await expect(mock.connectDirect(SERVER_ID)).rejects.toMatchObject({ status: 409, code: "ticket-required" });
    await expect(mock.connectDirect(SERVER_ID, { ticket: "7" })).resolves.toMatchObject({ engineId: "730118442" });
    await expect(mock.getSessionWindow(SERVER_ID)).rejects.toMatchObject({ code: "ticket-required" });
    await expect(mock.getSessionWindow(SERVER_ID, { ticket: 7 })).resolves.toMatchObject({ name: "SRV-1C" });
    await expect(mock.getSessionWindow(SERVER_ID, { requestPass: false })).resolves.toMatchObject({ name: "SRV-1C" });
    await mock.setDefaultRules({ ...defaults, serversUnattended: false }, saved.version);
    await expect(mock.getDevice(SERVER_ID)).resolves.toMatchObject({ access: "consent" });
  });

  it("состояние серверов считается по тестовым ПК", async () => {
    const mock = api();
    const list = await mock.listDevices();
    await expect(mock.getServerStatus()).resolves.toMatchObject({ engine: "ok", devicesTotal: list.length, checkedAt: NOW });
  });
});

describe("mockApi: organizations and unassigned devices", () => {
  it("lists organizations with groups and creates a new one", async () => {
    const mock = api();
    const orgs = await mock.listOrganizations();
    expect(orgs.length).toBeGreaterThan(0);
    expect((await mock.listGroups(orgs[0].id)).length).toBeGreaterThan(0);
    await expect(mock.listGroups("nobody")).resolves.toEqual([]);
    await expect(mock.createOrganization("  Новая ")).resolves.toMatchObject({ name: "Новая" });
    await expect(mock.createOrganization("Новая")).rejects.toMatchObject({ status: 409 });
    await expect(mock.createOrganization(" ")).rejects.toMatchObject({ status: 400 });
  });

  it("в демо связка включена, поэтому все клиенты — из Service Desk", async () => {
    const mock = api();
    expect((await mock.getIntegration()).enabled).toBe(true);
    const summaries = await mock.listOrgSummaries();
    expect(summaries.length).toBeGreaterThan(0);
    expect(summaries.every((o) => o.source === "service-desk")).toBe(true);
    // В выпадашках клиент остаётся просто «id и название».
    expect(Object.keys((await mock.listOrganizations())[0]).sort()).toEqual(["id", "name"]);
  });

  it("клиент, заведённый вручную, помечен своим", async () => {
    const mock = api();
    await mock.createOrganization("Новая");
    const created = (await mock.listOrgSummaries()).find((o) => o.name === "Новая");
    expect(created?.source).toBe("own");
  });

  it("assigns an unassigned device", async () => {
    const mock = api();
    const [first, ...rest] = await mock.listUnassigned();
    const [org] = await mock.listOrganizations();
    await mock.assignDevice(first.id, { organizationId: org.id });
    expect(await mock.listUnassigned()).toHaveLength(rest.length);
    await expect(mock.assignDevice(first.id, { organizationId: org.id })).rejects.toMatchObject({ status: 404 });
  });

  it("adds a PC by ID and refuses a taken or malformed ID", async () => {
    const mock = api();
    const [org] = await mock.listOrganizations();
    await mock.addDevice({ engineId: "111 222 333", name: "NEW", organizationId: org.id, kind: "workstation" });
    await expect(mock.addDevice({ engineId: "111222333", name: "NEW", organizationId: org.id, kind: "workstation" })).rejects.toMatchObject({ status: 409 });
    await expect(mock.addDevice({ engineId: "184 220 517", name: "X", organizationId: org.id, kind: "workstation" })).rejects.toMatchObject({ status: 409 });
    await expect(mock.addDevice({ engineId: "12", name: "X", organizationId: org.id, kind: "workstation" })).rejects.toMatchObject({ status: 400 });
  });
});

describe("mockApi: codes and journal", () => {
  it("issues a 15-minute code bound to the ticket", async () => {
    const code = await api().createQuickCode("10495");
    expect(code).toMatchObject({ ticket: "10495", expiresAt: NOW + 15 * 60_000 });
    expect(code.value).toMatch(/^\d{6}$/);
  });

  it("has journal entries", async () => {
    expect((await api().listJournal()).length).toBeGreaterThan(0);
  });
});

describe("mockApi: прямое подключение", () => {
  it("находит привязанный ПК по ID и выдаёт пропуск", async () => {
    const mock = api();
    const id = await mock.findLinkedDevice("184220517");
    expect(id).not.toBeNull();
    const pass = await mock.connectDirect(id ?? "");
    expect(pass.engineId).toBe("184220517");
    expect(pass.pass).toMatch(/^invite:[2-9A-HJ-NP-Z]{8}$/);
    expect(pass.expiresAt).toBe(NOW + 2 * 60_000);
  });

  it("незнакомый ID — не привязан; ПК не в сети — 409; чужой id — 404", async () => {
    const mock = api();
    await expect(mock.findLinkedDevice("555 666 777")).resolves.toBeNull();
    const offline = await mock.findLinkedDevice("184 220 902");
    await expect(mock.connectDirect(offline ?? "")).rejects.toMatchObject({ status: 409 });
    await expect(mock.connectDirect("нет-такого")).rejects.toMatchObject({ status: 404 });
  });
});

describe("тестовая реализация: оборудование в деске", () => {
  it("привязка, «последнее побеждает» и отвязка", async () => {
    const api = createMockApi(() => NOW);
    const before = await api.listCmdbItems("184 220 902");
    expect(before.find((i) => i.name === "БУХ-03")?.linkedTo).toBe("ACC-PC01");
    await api.setDeviceCmdb("184 220 902", MOCK_CMDB[0].id);
    expect((await api.getDevice("184 220 902")).cmdb).toMatchObject({ name: "БУХ-03", cardNo: 512 });
    expect((await api.getDevice("184 220 517")).cmdb).toBeUndefined();
    await api.setDeviceCmdb("184 220 902", null);
    expect((await api.getDevice("184 220 902")).cmdb).toBeUndefined();
  });

  it("карточка чужого клиента — 409, карточки нет — 404", async () => {
    const api = createMockApi(() => NOW);
    await expect(api.setDeviceCmdb("184 220 902", MOCK_CMDB[3].id)).rejects.toMatchObject({ status: 409 });
    await expect(api.setDeviceCmdb("184 220 902", "нет")).rejects.toMatchObject({ status: 404 });
  });

  it("ПК по id в сервисе", async () => {
    const api = createMockApi(() => NOW);
    await expect(api.findDeviceById(MOCK_SERVICE_DEVICE)).resolves.toBe("730 118 442");
    await expect(api.findDeviceById("00000000-0000-4000-8000-000000000999")).resolves.toBeNull();
  });
});
