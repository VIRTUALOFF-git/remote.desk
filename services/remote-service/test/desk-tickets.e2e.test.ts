import { eq } from "drizzle-orm";
import request from "supertest";
import { remoteSessions } from "../src/db/schema";
import { SessionsService } from "../src/sessions/sessions.service";
import { addDevice, addDeskOrganization, testClock } from "./fixtures";
import { deskClient, enableDirectly, type Harness, HASH, NOW, startApp } from "./desk-harness";
import { claimsAt, PUBLIC_KEY_B64, signTicket } from "./desk-ticket-helper";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const clock = testClock(NOW);
let h: Harness;
let cookie: string;
let deviceId: string;

const server = () => h.app.getHttpServer();
const desk = deskClient(() => h.app);
const asEngineer = {
  post: (url: string, body: object = {}) => request(server()).post(url).set("Cookie", cookie).send(body),
  get: (url: string) => request(server()).get(url).set("Cookie", cookie),
};
type OutboxItem = { id: string; kind: string; payload: Record<string, unknown> };
const pendingFor = async (sessionId: string): Promise<OutboxItem[]> =>
  ((await desk.get("/api/integration/desk/outbox?limit=200").expect(200)).body.data as OutboxItem[]).filter((i) => i.payload.sessionId === sessionId);

/** Вход через деск по пропуску на текущее время теста; заново — после сдвига часов дальше срока входа. */
async function signIn(): Promise<void> {
  const ticket = signTicket(claimsAt(clock.now().getTime(), { sub: "desk-emp-1", email: "emp@example.test" }));
  const res = await request(server()).post("/api/auth/desk").send({ ticket }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  h = await startApp({ DESK_INTEGRATION_KEY_HASH: HASH, DESK_LOGIN_PUBLIC_KEY: PUBLIC_KEY_B64 }, clock);
  await enableDirectly(h.t.db);
  deviceId = await addDevice(h.t.db, "555000111", "БУХ-03", await addDeskOrganization(h.t.db, "Клиент из деска", COMPANY));
  await signIn();
});
afterAll(async () => {
  await h.close();
});

test("сеанс по заявке: минуты, очередь, итог «отправлено», повтор итога", async () => {
  const started = await asEngineer.post("/api/sessions", { deviceId, ticket: "1024" }).expect(201);
  const id = started.body.data.id as string;
  clock.advance(31 * 60 * 1000);
  const ended = await asEngineer.post(`/api/sessions/${id}/end`, { note: "Готово" }).expect(200);
  expect(ended.body.data).toMatchObject({ billMinutes: 35, deskState: "queued", billCapped: false });

  const [item] = await pendingFor(id);
  expect(item).toMatchObject({
    kind: "session.finished",
    payload: { sessionId: id, ticketNumber: 1024, deskEngineerId: "desk-emp-1", minutes: 35, device: "БУХ-03", note: "Готово" },
  });
  const attemptId = item.payload.attemptId as string;

  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId, ok: true, ticketNumber: 1024 }).expect(200);
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId, ok: true, ticketNumber: 1024 }).expect(200);
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId, ok: false, error: "поздний отказ" }).expect(409);
  await desk.post("/api/integration/desk/outbox/ack", { ids: [item.id] }).expect(200);

  const list = await asEngineer.get(`/api/sessions?deviceId=${deviceId}&limit=10`).expect(200);
  expect(list.body.data.find((s: { id: string }) => s.id === id)).toMatchObject({ deskState: "sent", ticket: "1024" });
});

test("сеанс без заявки: ждёт привязки → «создать заявку» → номер новой заявки от деска", async () => {
  const { body } = await asEngineer.post("/api/sessions", { deviceId }).expect(201);
  const id = body.data.id as string;
  expect((await asEngineer.post(`/api/sessions/${id}/end`).expect(200)).body.data.deskState).toBe("none");
  expect(await pendingFor(id)).toEqual([]);

  const bound = await asEngineer.post(`/api/sessions/${id}/ticket`, { create: true }).expect(200);
  expect(bound.body.data).toMatchObject({ deskState: "queued", ticket: null });
  const [item] = await pendingFor(id);
  expect(item).toMatchObject({ kind: "session.create_ticket", payload: { companyId: COMPANY, deskEngineerId: "desk-emp-1" } });

  await asEngineer.post(`/api/sessions/${id}/ticket`, { ticket: 5 }).expect(409);
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId: item.payload.attemptId, ok: true, ticketNumber: 2048 }).expect(200);
  const list = await asEngineer.get(`/api/sessions?deviceId=${deviceId}&limit=10`).expect(200);
  expect(list.body.data.find((s: { id: string }) => s.id === id)).toMatchObject({ deskState: "sent", ticket: "2048" });
});

test("отказ деска → привязка к другому номеру позже из журнала", async () => {
  const { body } = await asEngineer.post("/api/sessions", { deviceId, ticket: "999" }).expect(201);
  const id = body.data.id as string;
  await asEngineer.post(`/api/sessions/${id}/end`).expect(200);
  const [first] = await pendingFor(id);
  const oldAttempt = first.payload.attemptId as string;
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId: oldAttempt, ok: false, error: "Заявка №999 не найдена" }).expect(200);
  const failed = await asEngineer.get(`/api/sessions?deviceId=${deviceId}&limit=10`).expect(200);
  expect(failed.body.data.find((s: { id: string }) => s.id === id)).toMatchObject({ deskState: "failed", deskError: "Заявка №999 не найдена" });

  const rebound = await asEngineer.post(`/api/sessions/${id}/ticket`, { ticket: 1000 }).expect(200);
  expect(rebound.body.data).toMatchObject({ deskState: "queued", ticket: "1000", deskError: null });
  // Старый элемент подтверждён при перепривязке: в очереди только новая попытка.
  const pending = await pendingFor(id);
  expect(pending).toHaveLength(1);
  expect(pending[0].payload.attemptId).not.toBe(oldAttempt);

  // Запоздавший повтор старой попытки не ломает новую.
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId: oldAttempt, ok: false, error: "Заявка №999 не найдена" }).expect(200);
  const still = await asEngineer.get(`/api/sessions?deviceId=${deviceId}&limit=10`).expect(200);
  expect(still.body.data.find((s: { id: string }) => s.id === id)).toMatchObject({ deskState: "queued", deskError: null });
});

test("автозакрытый сеанс в деск сам не уходит; сеанс без подключения не привязывается", async () => {
  const { body } = await asEngineer.post("/api/sessions", { deviceId, ticket: "321" }).expect(201);
  const id = body.data.id as string;
  clock.advance(13 * 60 * 60 * 1000);
  await h.app.get(SessionsService).autoCloseStale();
  await signIn(); // прежний вход истёк за 13 часов
  expect(await pendingFor(id)).toEqual([]);
  const list = await asEngineer.get(`/api/sessions?deviceId=${deviceId}&limit=10`).expect(200);
  expect(list.body.data.find((s: { id: string }) => s.id === id)).toMatchObject({
    deskState: "failed",
    deskError: "Сеанс закрыт автоматически — проверьте время",
    billMinutes: 240,
    billCapped: true,
  });
  await asEngineer.post(`/api/sessions/${id}/ticket`, { ticket: 321 }).expect(200);

  // Отказ клиента: сеанс закрыт с 0 минут (как делает наблюдатель согласия).
  const denied = (await asEngineer.post("/api/sessions", { deviceId }).expect(201)).body.data.id as string;
  await h.t.db.update(remoteSessions).set({ endedAt: clock.now(), billMinutes: 0 }).where(eq(remoteSessions.id, denied));
  await asEngineer.post(`/api/sessions/${denied}/ticket`, { create: true }).expect(409);
});

test("кривые запросы — 400, без ключа — 401, неизвестный сеанс — 404", async () => {
  const id = "00000000-0000-4000-8000-000000000000";
  await asEngineer.post(`/api/sessions/${id}/ticket`, { ticket: "1024" }).expect(400);
  await asEngineer.post(`/api/sessions/${id}/ticket`, {}).expect(400);
  await asEngineer.post(`/api/sessions/${id}/ticket`, { ticket: 1, create: true }).expect(400);
  await asEngineer.post(`/api/sessions/${id}/ticket`, { ticket: 1 }).expect(404);
  const attemptId = "00000000-0000-4000-8000-0000000000a1";
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId, ok: true }).expect(400);
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { ok: true, ticketNumber: 1 }).expect(400);
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId: "не-uuid", ok: true, ticketNumber: 1 }).expect(400);
  await desk.post(`/api/integration/desk/sessions/не-uuid/result`, { attemptId, ok: true, ticketNumber: 1 }).expect(400);
  await desk.post(`/api/integration/desk/sessions/${id}/result`, { attemptId, ok: true, ticketNumber: 1 }).expect(404);
  await request(server()).post(`/api/integration/desk/sessions/${id}/result`).send({ attemptId, ok: true, ticketNumber: 1 }).expect(401);
});
