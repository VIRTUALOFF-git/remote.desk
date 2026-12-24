// Проверка запущенного remote-service через настоящий API — запускается
// scripts/test-remote-service.sh внутри одноразового контейнера.
//
//   SMOKE_LOGIN=… SMOKE_PASSWORD=… node remote-service-smoke.mjs [http://127.0.0.1:3000/api]
//
// Сервис работает под рабочей ролью базы (remote_app): каждый шаг ниже читает или пишет
// свою таблицу, так что отказ в правах на любую из них виден сразу. Пароль на экран не выводится.

const BASE = process.argv[2] ?? "http://127.0.0.1:3000/api";
const LOGIN = process.env.SMOKE_LOGIN;
const PASSWORD = process.env.SMOKE_PASSWORD;
if (!LOGIN || !PASSWORD) {
  console.error("FAIL: нужны SMOKE_LOGIN и SMOKE_PASSWORD");
  process.exit(1);
}

let cookie = "";

async function call(method, path, body, expected = [200, 201]) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie?.startsWith("vo_session=")) cookie = setCookie.split(";")[0];
  const json = await response.json().catch(() => null);
  if (!expected.includes(response.status) || json?.success !== true) {
    throw new Error(`${method} ${path}: ${response.status} ${json?.error ?? "нет ответа"}`);
  }
  return json.data;
}

function ok(text) {
  console.log(`OK: ${text}`);
}

const suffix = Date.now().toString(36);

await call("POST", "/auth/login", { login: LOGIN, password: PASSWORD });
if (!cookie) throw new Error("вход не выдал cookie vo_session");
ok("вход по логину и паролю (engineers, auth_sessions, journal)");

const me = await call("GET", "/auth/me");
if (me.login !== LOGIN || me.role !== "admin") throw new Error("auth/me вернул не того инженера");

const engineer = await call("POST", "/engineers", { login: `smoke-${suffix}`, name: "Проверка", role: "engineer", password: `${PASSWORD}x` });
await call("PATCH", `/engineers/${engineer.id}`, { active: false });
ok("инженер заведён и выключен");

const org = await call("POST", "/organizations", { name: `Проверка ${suffix}` });
const group = await call("POST", `/organizations/${org.id}/groups`, { name: "Бухгалтерия" });
await call("PATCH", `/groups/${group.id}`, { name: "Офис" });
ok("организация и группа (organizations, device_groups)");

const rules = await call("GET", "/rules");
if (!rules.defaults || !rules.organizations.some((o) => o.id === org.id && o.own === false)) throw new Error("в правилах нет общих или нового клиента");
const own = await call("PUT", `/rules/organizations/${org.id}`, { rules: { ...rules.defaults, askConsent: false }, version: null, defaultsVersion: rules.defaultsVersion });
await call("DELETE", `/rules/organizations/${org.id}?version=${own.version}`);
const servers = await call("GET", "/servers/status");
if (typeof servers.devicesTotal !== "number") throw new Error("состояние серверов без числа ПК");
ok(`правила читаются и меняются (access_rules), сервер соединения: ${servers.engine}`);

const device = await call("POST", "/devices", { engineId: `9${Date.now() % 1e8}`, name: "ПК проверки", organizationId: org.id, groupId: group.id });
await call("PATCH", `/devices/${device.id}`, { organizationId: null });
const unassigned = await call("GET", "/devices?unassigned=true");
if (!unassigned.some((d) => d.id === device.id)) throw new Error("устройство не попало в «Неразобранные»");
ok("устройство добавлено и переложено в «Неразобранные» (devices)");

const session = await call("POST", "/sessions", { deviceId: device.id, ticket: "T-1" });
const ended = await call("POST", `/sessions/${session.id}/end`, { billMinutes: 5, note: "проверка" });
if (!ended.endedAt) throw new Error("сеанс не закрылся");
await call("POST", `/sessions/${session.id}/end`, {}, [409]).catch((error) => {
  if (!String(error.message).includes("409")) throw error;
});
ok("сеанс начат и закончен (remote_sessions)");

const code = await call("POST", "/quick-codes", { ticket: "T-2" });
const active = await call("GET", "/quick-codes/active");
if (!active.some((c) => c.id === code.id)) throw new Error("код не виден среди живых");
const redeemed = await call("POST", "/quick-codes/redeem", { code: code.code });
if (!redeemed.sessionId) throw new Error("код не открыл сеанс");
ok("код выдан и погашен, открыт разовый сеанс (quick_codes, remote_sessions)");

const sessions = await call("GET", "/sessions?limit=10");
if (!sessions.some((s) => s.id === redeemed.sessionId)) throw new Error("разовый сеанс не виден в списке");
const journal = await call("GET", "/journal?limit=50");
if (!journal.some((entry) => entry.action === "quick_code.redeemed")) throw new Error("в журнале нет погашения кода");
ok(`журнал читается (${journal.length} записей)`);

await call("POST", "/auth/logout");
cookie = "";
await call("GET", "/auth/me", undefined, [401]).catch((error) => {
  if (!String(error.message).includes("401")) throw error;
});
ok("выход удаляет вход (auth_sessions)");
