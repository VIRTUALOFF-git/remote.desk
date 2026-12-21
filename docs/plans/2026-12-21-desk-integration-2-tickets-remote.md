# Связка с деском, часть 2: заявка — план работ (сторона Remote)

> **Для агентов-исполнителей:** обязательный навык — superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги — чек-боксы `- [ ]`.

**Цель:** из заявки Service Desk одним нажатием открывается Remote с компьютерами клиента; сеанс привязан к заявке; после завершения сервер сам считает минуты и ставит итог в очередь для деска; сеанс без заявки можно привязать сразу или позже из журнала; переходник деска сообщает итог обратно.

**Устройство:** в `remote-service` — поле `next` в пропуске входа (`/from-ticket?ticket=N`, клиент `&company=<uuid>` необязателен), четыре новых поля сеанса (`desk_state`, `desk_error`, `bill_capped`, `desk_attempt_id`), расчёт минут на сервере (вверх до 5, не меньше 5, не больше 240), элементы очереди `session.finished` / `session.create_ticket` в `desk_outbox` — у каждой постановки свой `attemptId` (он же хранится в сеансе как текущая попытка), привязка `POST /api/sessions/:id/ticket`, итог от переходника `POST /api/integration/desk/sessions/:id/result` (с `attemptId`; итог устаревшей попытки игнорируется), `source` учётки в `GET /api/auth/me`. Автозакрытие через 12 часов в деск само не отправляет — сеанс становится `failed` «Сеанс закрыт автоматически — проверьте время». Сеанс, который не начался (0 минут), привязать нельзя. В консоли — переход на `next` после входа, страница `/from-ticket`, окно сеанса с `?ticket=`, текст о списании по источнику учётки, окно «Привязать к заявке» после завершения и в журнале, колонка заявки с состоянием итога. Сторона деска (кнопка, `next` в пропуске, ключи повторов, разбор очереди в `remote-bridge`) — отдельный план в репозитории деска.

**Стек:** NestJS 10, Drizzle 0.38, PostgreSQL (в тестах PGlite), Vitest + supertest; консоль — React 18 + Vite 5 + Vitest + Testing Library.

**Документ с решениями:** [`../specs/2026-12-21-desk-tickets.md`](../specs/2026-12-21-desk-tickets.md). Общая связка — [`../specs/2026-12-20-desk-integration.md`](../specs/2026-12-20-desk-integration.md), вход через деск — [`../specs/2026-12-21-desk-login.md`](../specs/2026-12-21-desk-login.md).

**Правила:** TDD — сначала тест, убедиться, что он падает, потом код. Названия тестов — на русском (в старых файлах консоли, где тесты на английском, новые тесты всё равно пишем по-русски). Тексты интерфейса — на русском. Название исходного ядра нигде не писать (ни в коде консоли, ни в коммитах). Никаких адресов, ключей и имён клиентов — только заглушки (`example.test`, uuid из нулей и единиц). Ветка — `feat/desk-tickets`. Коммиты — только по слову владельца: шаги «Коммит» выполнять, когда владелец разрешил коммитить эту работу; иначе копить изменения в ветке. Файл `.claude/launch.json` не трогать и не коммитить.

**Команды (vitest запускается из каталога пакета):**
- Сервис, один файл: `cd services/remote-service && npx vitest run <путь>`; все тесты: `cd services/remote-service && npx vitest run`; типы: `cd services/remote-service && npx tsc --noEmit`.
- Консоль, один файл: `cd apps/web && npx vitest run <путь>`; все тесты: `cd apps/web && npx vitest run`; типы: `cd apps/web && npx tsc -b --noEmit`.
- Покрытие: `cd services/remote-service && npx vitest run --coverage`, `cd apps/web && npx vitest run --coverage`.

---

## Файлы

**Сервис (`services/remote-service`):**
- Изменить `src/auth/desk-ticket.ts` — поле `next` (проверка регулярным выражением), `src/auth/desk-login.service.ts`, `src/auth/auth.controller.ts` — `next` в ответе входа; `src/auth/auth.service.ts` — `source` учётки в профиле (`GET /auth/me`).
- Изменить `src/db/schema/sessions.ts` — `desk_state`, `desk_error`, `bill_capped`, `desk_attempt_id`; создать миграцию `drizzle/0008_desk_tickets.sql` + `drizzle/meta/0008_snapshot.json` + строка в `drizzle/meta/_journal.json` (генерируются).
- Изменить `src/sessions/session-view.ts` — новые поля в ответе `Session`.
- Создать `src/sessions/desk-billing.ts` — минуты к списанию, номер заявки из строки, состояние итога при завершении.
- Создать `src/sessions/desk-handoff.ts` — факты сеанса для деска, элементы очереди, постановка с новым `attemptId` (`queueForDesk`).
- Изменить `src/sessions/sessions.service.ts` — завершение и автозакрытие считают минуты и ставят итог в очередь; `src/sessions/sessions.controller.ts` — тело `end` без `billMinutes`, новый маршрут привязки.
- Создать `src/sessions/session-ticket.service.ts` — привязка к заявке; изменить `src/sessions/sessions.module.ts`.
- Изменить `src/desk-integration/desk-sync.service.ts`, `src/desk-integration/desk-integration.controller.ts` — итог от переходника.
- Изменить `src/journal/journal.ts` — события `session.ticket_bound`, `session.desk_result`.
- Изменить `src/devices/views.ts` — `externalId` клиента в ответе `GET /organizations`.
- Тесты: `src/auth/desk-ticket.test.ts`, `src/sessions/desk-billing.test.ts` (новый), `src/sessions/desk-handoff.test.ts` (новый), `src/sessions/sessions.service.test.ts`, `src/sessions/session-ticket.service.test.ts` (новый), `src/desk-integration/session-result.test.ts` (новый), `src/db/sessions-schema.test.ts`, `test/migrations.test.ts`, `test/desk-login.e2e.test.ts`, `test/sessions.e2e.test.ts`, `test/devices.e2e.test.ts`, `test/desk-organizations.e2e.test.ts`, `test/desk-tickets.e2e.test.ts` (новый); помощники `test/desk-ticket-helper.ts`, `test/desk-harness.ts`, `test/fixtures.ts`.

**Консоль (`apps/web/src`):**
- Изменить `domain/auth.ts` (`deskNextPath`), `auth/AuthContext.tsx`, `pages/login/DeskLoginPage.tsx`.
- Изменить `domain/connect.ts` (`ticketSessionUrl`, `ticketFromSearch`), создать `domain/fromTicket.ts`.
- Изменить `domain/sessions.ts` (состояние итога, `needsTicket`, `ticketLabel`, `parseTicketInput`, `boundLocally`, отметка «проверьте время»), `domain/liveSession.ts` (потолок 240).
- Изменить `api/types.ts`, `api/serverTypes.ts`, `api/httpApi.ts`, `api/httpMappers.ts`, `api/mockApi.ts`, `api/mock/activity.ts`.
- Создать `pages/BindTicketModal.tsx`, `pages/FromTicketPage.tsx`; изменить `App.tsx`, `pages/session/SessionWindowPage.tsx`, `pages/session/SidePanel.tsx`, `pages/SessionsPage.tsx`.
- Тесты: `domain/auth.test.ts`, `domain/connect.test.ts`, `domain/fromTicket.test.ts` (новый), `domain/sessions.test.ts`, `domain/liveSession.test.ts`, `api/httpApi.test.ts`, `api/httpMappers.test.ts`, `auth/deskLogin.test.tsx`, `pages/screens.test.tsx`, `pages/bindTicket.test.tsx` (новый), `pages/sessionsBind.test.tsx` (новый), `pages/fromTicket.test.tsx` (новый); данные `test/serverFixtures.ts`.

**Документы:** `docs/specs/2026-12-14-remote-service-api.md` — договор API.

---

## Сервис

### Задача 1: поле `next` в пропуске входа

**Files:**
- Modify: `services/remote-service/src/auth/desk-ticket.ts`
- Modify: `services/remote-service/test/desk-ticket-helper.ts`
- Test: `services/remote-service/src/auth/desk-ticket.test.ts`

- [ ] **Шаг 1: помощник тестов знает про `next`**

В `test/desk-ticket-helper.ts` в `interface TicketClaims` добавить последнее поле:

```ts
  /** Куда перейти после входа; нет — поле не кладётся в пропуск. */
  next?: unknown;
```

`claimsAt` не меняется: без подмены поле `next` в JSON не попадает.

- [ ] **Шаг 2: написать падающие тесты**

В `src/auth/desk-ticket.test.ts` в тесте «верный пропуск — содержимое» ожидание дополнить полем `next: null`:

```ts
      claims: { jti: claims.jti, sub: "desk-user-1", email: "Ivanov@Example.test", name: "Иванов Иван", role: "admin", next: null },
```

В конец файла добавить:

```ts
describe("поле next (куда перейти после входа)", () => {
  const COMPANY = "11111111-2222-4333-8444-555555555555";
  const GOOD = `/from-ticket?ticket=1024&company=${COMPANY}`;
  const nextOf = (next: unknown) => {
    const result = check(claimsAt(NOW_MS, { next }));
    if (!result.ok) throw new Error(`пропуск отклонён: ${result.cause}`);
    return result.claims.next;
  };

  test("без next — null", () => {
    expect(nextOf(undefined)).toBeNull();
  });

  test("страница заявки с номером и uuid клиента — переносится как есть", () => {
    expect(nextOf(GOOD)).toBe(GOOD);
    expect(nextOf(`/from-ticket?ticket=1024&company=${COMPANY.toUpperCase()}`)).not.toBeNull();
  });

  test("заявка без клиента — только номер, тоже допустимо", () => {
    expect(nextOf("/from-ticket?ticket=1024")).toBe("/from-ticket?ticket=1024");
  });

  test.each([
    ["другая страница", "/devices"],
    ["чужой сайт", `https://evil.example.test/from-ticket?ticket=1024&company=${COMPANY}`],
    ["двойная косая", `//evil.example.test/from-ticket?ticket=1024&company=${COMPANY}`],
    ["лишний параметр", `${GOOD}&x=1`],
    ["номер с нуля", `/from-ticket?ticket=0&company=${COMPANY}`],
    ["номер не число", `/from-ticket?ticket=abc&company=${COMPANY}`],
    ["номер длиннее 9 цифр", `/from-ticket?ticket=1234567890&company=${COMPANY}`],
    ["клиент не uuid", "/from-ticket?ticket=1024&company=не-uuid"],
    ["пустой клиент", "/from-ticket?ticket=1024&company="],
    ["параметры в другом порядке", `/from-ticket?company=${COMPANY}&ticket=1024`],
    ["число вместо строки", 42],
    ["объект", { path: GOOD }],
  ])("неверный next (%s) игнорируется, вход разрешён", (_title, next) => {
    expect(nextOf(next)).toBeNull();
  });

  test("next входит в подписанную часть: подмена при старой подписи — отказ", () => {
    const [, signature] = signTicket(claimsAt(NOW_MS)).split(".");
    const forged = Buffer.from(JSON.stringify(claimsAt(NOW_MS, { next: GOOD }))).toString("base64url");
    expect(verifyDeskTicket(`${forged}.${signature}`, PUBLIC_KEY, NOW_MS)).toEqual({ ok: false, cause: "signature" });
  });
});
```

- [ ] **Шаг 3: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run src/auth/desk-ticket.test.ts`
Expected: FAIL — в `claims` нет поля `next`.

- [ ] **Шаг 4: реализовать**

В `src/auth/desk-ticket.ts`:

После `const BASE64URL = …` добавить:

```ts
/**
 * Куда перейти после входа: только страница «Подключение по заявке» — номер заявки (до 9 цифр, не с нуля)
 * и, если у заявки есть клиент, uuid клиента в деске — ровно в этом порядке. Всё остальное игнорируется, вход ведёт на главную.
 */
export const DESK_NEXT = /^\/from-ticket\?ticket=[1-9]\d{0,8}(?:&company=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/i;

/** Допустимый `next` или null. Неверный `next` пропуск не портит — он просто не используется. */
export function deskNext(value: unknown): string | null {
  return typeof value === "string" && DESK_NEXT.test(value) ? value : null;
}
```

В `interface DeskTicketClaims` добавить последним полем:

```ts
  /** Куда перейти после входа (см. DESK_NEXT); null — на главную. */
  readonly next: string | null;
```

В `claimsSchema` после `role: …` добавить (тип не проверяем схемой, чтобы кривой `next` не отклонял весь пропуск):

```ts
  next: z.unknown().optional(),
```

В `verifyDeskTicket` возврат заменить на:

```ts
  return {
    ok: true,
    claims: {
      jti: claims.jti,
      sub: claims.sub,
      email: claims.email,
      name: deskName(claims.name, claims.email),
      role: claims.role,
      next: deskNext(claims.next),
    },
  };
```

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/auth/desk-ticket.test.ts`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/auth/desk-ticket.ts services/remote-service/src/auth/desk-ticket.test.ts services/remote-service/test/desk-ticket-helper.ts
git commit -m "feat: поле next в пропуске входа из Service Desk"
```

---

### Задача 2: `next` в ответе входа и источник учётки в профиле

**Files:**
- Modify: `services/remote-service/src/auth/auth.service.ts` (`CurrentEngineer`, `toCurrent` — поле `source`)
- Modify: `services/remote-service/src/auth/desk-login.service.ts`
- Modify: `services/remote-service/src/auth/auth.controller.ts`
- Modify: `services/remote-service/test/fixtures.ts` (`addEngineer` возвращает `source`)
- Test: `services/remote-service/test/desk-login.e2e.test.ts`, `services/remote-service/test/auth.e2e.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `test/auth.e2e.test.ts` проверку `/api/auth/me` дополнить:

```ts
  expect(me.body.data).toMatchObject({ login: "petrov", name: "Пётр Петров", source: "own" });
```

В `test/desk-login.e2e.test.ts` внутрь `describe("вход через деск", …)` (после `beforeAll` с `enableDirectly`) добавить:

```ts
  test("пропуск с next — адрес приходит вместе с учёткой", async () => {
    const next = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
    const res = await deskLogin(ticket({ sub: "sd-next-1", email: "next-1@example.test", next })).expect(200);
    expect(res.body.data).toMatchObject({ login: "next-1@example.test", next });
  });

  test("чужой адрес в next игнорируется — вход на главную", async () => {
    const res = await deskLogin(ticket({ sub: "sd-next-2", email: "next-2@example.test", next: "https://evil.example.test/" })).expect(200);
    expect(res.body.data.next).toBeNull();
  });

  test("пропуск без next — next: null", async () => {
    const res = await deskLogin(ticket({ sub: "sd-next-3", email: "next-3@example.test" })).expect(200);
    expect(res.body.data.next).toBeNull();
  });

  test("заявка без клиента — next только с номером", async () => {
    const res = await deskLogin(ticket({ sub: "sd-next-4", email: "next-4@example.test", next: "/from-ticket?ticket=77" })).expect(200);
    expect(res.body.data.next).toBe("/from-ticket?ticket=77");
  });

  test("профиль учётки из деска — source: service-desk (консоль по нему решает, писать ли «спишем в заявку»)", async () => {
    const res = await deskLogin(ticket({ sub: "sd-src-1", email: "src-1@example.test" })).expect(200);
    const cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
    const me = await request(h.app.getHttpServer()).get("/api/auth/me").set("Cookie", cookie).expect(200);
    expect(me.body.data).toMatchObject({ login: "src-1@example.test", source: "service-desk" });
  });
```

(Если в файле нет `import request from "supertest"` или харнес называется иначе — взять так, как уже сделано в соседних тестах этого файла.)

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run test/desk-login.e2e.test.ts`
Run: `cd services/remote-service && npx vitest run test/auth.e2e.test.ts`
Expected: FAIL — в ответе нет полей `next` и `source`.

- [ ] **Шаг 3: реализовать**

В `src/auth/auth.service.ts`:

```ts
export interface CurrentEngineer {
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly role: Role;
  /** Откуда учётка: своя Remote или из Service Desk (время в заявку списывается только у второй). */
  readonly source: "own" | "service-desk";
}

export function toCurrent(row: EngineerRow): CurrentEngineer {
  return { id: row.id, login: row.login, name: row.name, role: row.role, source: row.source };
}
```

`GET /auth/me` отдаёт `CurrentEngineer` как есть — поле `source` появится в ответе само (и в ответах входа).

В `test/fixtures.ts` в `addEngineer` возврат: `return { id: row.id, login: row.login, name: row.name, role: row.role, source: row.source };` (то же — в `addDeskEngineer` из задачи 5). Остальные места, где `CurrentEngineer` собирается вручную, найдёт `npx tsc --noEmit` — добавить им `source: "own"`.

В `src/auth/desk-login.service.ts`:

```ts
export type DeskLoginResult =
  | { readonly ok: true; readonly token: string; readonly engineer: CurrentEngineer; readonly next: string | null }
  | { readonly ok: false; readonly reason: "unavailable" | "blocked" | "invalid" };

type Opened = { readonly ok: true; readonly token: string; readonly engineer: CurrentEngineer; readonly next: string | null };
```

В `open(...)` возврат успеха:

```ts
      return { ok: true, token, engineer: toCurrent(row), next: claims.next };
```

В `src/auth/auth.controller.ts`, метод `desk`, последнюю строку заменить на:

```ts
    // next — куда консоли перейти после входа (страница заявки); null — на главную.
    return ok({ ...result.engineer, next: result.next });
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run test/desk-login.e2e.test.ts test/auth.e2e.test.ts src/auth && npx tsc --noEmit`
Expected: PASS. Если старые тесты сравнивают учётку через `toEqual` — дописать им `source`.

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/src/auth services/remote-service/test/desk-login.e2e.test.ts services/remote-service/test/auth.e2e.test.ts services/remote-service/test/fixtures.ts
git commit -m "feat: адрес перехода next при входе из деска и источник учётки в профиле"
```

---

### Задача 3: поля сеанса для деска и миграция 0008

`desk_attempt_id` в ответ `Session` не входит — это служебное поле переходника.

**Files:**
- Modify: `services/remote-service/src/db/schema/sessions.ts`
- Modify: `services/remote-service/src/sessions/session-view.ts`
- Create (генерируется): `services/remote-service/drizzle/0008_desk_tickets.sql`, `drizzle/meta/0008_snapshot.json`, строка в `drizzle/meta/_journal.json`
- Test: `services/remote-service/src/db/sessions-schema.test.ts`, `services/remote-service/test/migrations.test.ts`, `services/remote-service/src/sessions/sessions.service.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `src/db/sessions-schema.test.ts` тест «сеанс по умолчанию — через агента и без конца» заменить:

```ts
test("сеанс по умолчанию — через агента, без конца и без итога для деска", async () => {
  const [row] = await t.db.insert(remoteSessions).values({ deviceId, engineerId }).returning();
  expect(row).toMatchObject({ kind: "agent", endedAt: null, billMinutes: null, quickCodeId: null, deskState: "none", deskError: null, billCapped: false, deskAttemptId: null });
});

test("состояние итога — только из списка", async () => {
  await expect(t.db.insert(remoteSessions).values({ deviceId, engineerId, deskState: "lost" as never })).rejects.toThrow();
});
```

В `test/migrations.test.ts` перед `} finally {` первого теста добавить:

```ts
    // 0008: состояние итога для деска у сеанса.
    const [session] = await db.insert(schema.remoteSessions).values({ engineerId: deskEngineer.id }).returning();
    expect(session).toMatchObject({ deskState: "none", deskError: null, billCapped: false, deskAttemptId: null });
    await expect(
      db.insert(schema.remoteSessions).values({ engineerId: deskEngineer.id, deskState: "lost" as never }),
    ).rejects.toThrow();
```

В `src/sessions/sessions.service.test.ts`, тест «с согласия клиента: сеанс с именами и запись в журнал», в `toMatchObject` после `note: null,` добавить:

```ts
      deskState: "none",
      deskError: null,
      billCapped: false,
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run src/db/sessions-schema.test.ts src/sessions/sessions.service.test.ts test/migrations.test.ts`
Expected: FAIL — полей `deskState`, `deskError`, `billCapped` нет.

- [ ] **Шаг 3: схема**

В `src/db/schema/sessions.ts` после `export const sessionKind = …` добавить:

```ts
/**
 * Итог сеанса для Service Desk: none — не отправлялся (нет заявки), queued — в очереди,
 * sent — время списано и комментарий в заявке, failed — деск отказал (причина в desk_error),
 * own_account — учётка инженера не из деска, итог не отправляется.
 */
export const DESK_STATES = ["none", "queued", "sent", "failed", "own_account"] as const;
export type DeskState = (typeof DESK_STATES)[number];
export const sessionDeskState = pgEnum("session_desk_state", DESK_STATES);
```

В таблицу `remoteSessions` после `note: text("note"),` добавить:

```ts
    deskState: sessionDeskState("desk_state").notNull().default("none"),
    /** Почему деск отказал (для failed), до 300 знаков. */
    deskError: text("desk_error"),
    /** Списано 240 минут из большего — «проверьте время». */
    billCapped: boolean("bill_capped").notNull().default(false),
    /**
     * Текущая попытка отправки в деск (attemptId последнего элемента очереди). Итог от переходника
     * с другим attemptId — по устаревшей попытке, он игнорируется. Наружу не отдаётся.
     */
    deskAttemptId: uuid("desk_attempt_id"),
```

(`uuid` — добавить в импорт из `drizzle-orm/pg-core`, если его там нет.)

- [ ] **Шаг 4: поля в ответе `Session`**

В `src/sessions/session-view.ts`:

```ts
import type { DeskState } from "../db/schema";
```

В `interface SessionView` после `readonly note: string | null;`:

```ts
  readonly deskState: DeskState;
  readonly deskError: string | null;
  readonly billCapped: boolean;
```

В `const columns` после `note: remoteSessions.note,`:

```ts
  deskState: remoteSessions.deskState,
  deskError: remoteSessions.deskError,
  billCapped: remoteSessions.billCapped,
```

- [ ] **Шаг 5: сгенерировать миграцию**

Run: `cd services/remote-service && npx drizzle-kit generate --name desk_tickets`
Expected: создан `drizzle/0008_desk_tickets.sql` примерно такого вида:

```sql
CREATE TYPE "public"."session_desk_state" AS ENUM('none', 'queued', 'sent', 'failed', 'own_account');--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_state" "session_desk_state" DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_error" text;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "bill_capped" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "remote_sessions" ADD COLUMN "desk_attempt_id" uuid;
```

Проверить в `drizzle/meta/_journal.json`: у записи `0008_desk_tickets` поле `when` строго больше `1797808643997` (запись `0007`), иначе мигратор молча её пропустит (урок из conventions.md, §10). Если меньше — поправить вручную на `1797808643998` или больше.

- [ ] **Шаг 6: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/db/sessions-schema.test.ts src/sessions/sessions.service.test.ts test/migrations.test.ts`
Expected: PASS.

- [ ] **Шаг 7: коммит**

```bash
git add services/remote-service/src/db/schema/sessions.ts services/remote-service/src/sessions/session-view.ts services/remote-service/drizzle services/remote-service/src/db/sessions-schema.test.ts services/remote-service/test/migrations.test.ts services/remote-service/src/sessions/sessions.service.test.ts
git commit -m "feat: состояние итога для деска у сеанса (миграция 0008)"
```

---

### Задача 4: расчёт минут и номер заявки

**Files:**
- Create: `services/remote-service/src/sessions/desk-billing.ts`
- Test: `services/remote-service/src/sessions/desk-billing.test.ts`

- [ ] **Шаг 1: написать падающий тест**

`src/sessions/desk-billing.test.ts`:

```ts
import { AUTO_CLOSED_ERROR, BILL_CAP_MIN, billFor, deskStateOnEnd, ticketNumberOf } from "./desk-billing";

const START = new Date("2026-12-21T09:00:00Z");
const after = (ms: number) => new Date(START.getTime() + ms);
const MIN = 60_000;

describe("billFor: минуты к списанию", () => {
  test.each([
    ["ноль — 5 минут (минимум)", 0, 5],
    ["30 секунд — 5", 30_000, 5],
    ["ровно 5 минут — 5", 5 * MIN, 5],
    ["5 минут 1 секунда — 10", 5 * MIN + 1000, 10],
    ["ровно 30 минут — 30", 30 * MIN, 30],
    ["30 минут 1 мс — 35", 30 * MIN + 1, 35],
    ["ровно 240 минут — 240 без пометки", 240 * MIN, 240],
  ])("%s", (_title, elapsed, minutes) => {
    expect(billFor(START, after(elapsed))).toEqual({ minutes, capped: false });
  });

  test("дольше 4 часов — 240 и пометка «проверьте время»", () => {
    expect(billFor(START, after(240 * MIN + 1))).toEqual({ minutes: BILL_CAP_MIN, capped: true });
    expect(billFor(START, after(12 * 60 * MIN))).toEqual({ minutes: 240, capped: true });
  });

  test("конец раньше начала (сбой часов) — как ноль", () => {
    expect(billFor(START, after(-MIN))).toEqual({ minutes: 5, capped: false });
  });
});

describe("ticketNumberOf: номер заявки из строки", () => {
  test.each([
    ["1024", 1024],
    [" 1024 ", 1024],
    ["№1024", 1024],
    ["#7", 7],
    ["999999999", 999_999_999],
  ])("«%s» → %d", (ticket, number) => {
    expect(ticketNumberOf(ticket)).toBe(number);
  });

  test.each([[null], [""], ["SD-7"], ["0"], ["0123"], ["1234567890"], ["12a"], ["-5"]])("«%s» — не номер заявки деска", (ticket) => {
    expect(ticketNumberOf(ticket)).toBeNull();
  });
});

describe("deskStateOnEnd: что делать с итогом при завершении", () => {
  test("учётка из деска и номер заявки — в очередь", () => {
    expect(deskStateOnEnd("service-desk", 1024, false)).toBe("queued");
  });
  test("учётка из деска без номера — ждёт привязки", () => {
    expect(deskStateOnEnd("service-desk", null, false)).toBe("none");
  });
  test("своя учётка Remote — не отправляем, с заявкой или без, и при автозакрытии тоже", () => {
    expect(deskStateOnEnd("own", 1024, false)).toBe("own_account");
    expect(deskStateOnEnd("own", null, false)).toBe("own_account");
    expect(deskStateOnEnd("own", 1024, true)).toBe("own_account");
  });
  test("автозакрытие через 12 часов — в деск само не уходит: failed, привязать вручную", () => {
    expect(deskStateOnEnd("service-desk", 1024, true)).toBe("failed");
    expect(deskStateOnEnd("service-desk", null, true)).toBe("failed");
    expect(AUTO_CLOSED_ERROR).toBe("Сеанс закрыт автоматически — проверьте время");
  });
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/sessions/desk-billing.test.ts`
Expected: FAIL — модуля `./desk-billing` нет.

- [ ] **Шаг 3: реализовать**

`src/sessions/desk-billing.ts`:

```ts
import type { DeskState } from "../db/schema";

/** Шаг округления и потолок списания (решения владельца 21.12.2026). */
export const BILL_STEP_MIN = 5;
export const BILL_CAP_MIN = 240;
const STEP_MS = BILL_STEP_MIN * 60_000;

export interface Bill {
  readonly minutes: number;
  /** Длительность больше потолка: списано 240, сеанс помечается «проверьте время». */
  readonly capped: boolean;
}

/** Минуты к списанию: вверх до 5, не меньше 5, не больше 240. Считается целыми шагами — без ошибок округления. */
export function billFor(startedAt: Date, endedAt: Date): Bill {
  const elapsedMs = Math.max(0, endedAt.getTime() - startedAt.getTime());
  const minutes = Math.max(1, Math.ceil(elapsedMs / STEP_MS)) * BILL_STEP_MIN;
  return minutes > BILL_CAP_MIN ? { minutes: BILL_CAP_MIN, capped: true } : { minutes, capped: false };
}

/** Номер заявки деска: 1–999 999 999, можно с «№» или «#» впереди. */
const TICKET_NUMBER = /^[#№]?\s*([1-9]\d{0,8})$/;

/** Номер заявки из поля `ticket` сеанса; null — номера нет или это не номер деска (например «SD-7»). */
export function ticketNumberOf(ticket: string | null): number | null {
  const match = ticket === null ? null : TICKET_NUMBER.exec(ticket.trim());
  return match === null ? null : Number(match[1]);
}

/** Причина у автозакрытого сеанса: время неизвестно, в деск само не уходит (решение владельца 21.12.2026). */
export const AUTO_CLOSED_ERROR = "Сеанс закрыт автоматически — проверьте время";

type EndState = Extract<DeskState, "queued" | "none" | "own_account" | "failed">;

/**
 * Состояние итога сразу после завершения: учётка не из деска итог не шлёт; автозакрытие — failed
 * (инженер проверит время и привяжет вручную); без номера — ждёт привязки; с номером — в очередь.
 */
export function deskStateOnEnd(source: "own" | "service-desk", ticketNumber: number | null, autoClosed: boolean): EndState {
  if (source === "own") return "own_account";
  if (autoClosed) return "failed";
  return ticketNumber === null ? "none" : "queued";
}
```

- [ ] **Шаг 4: убедиться, что тест проходит**

Run: `cd services/remote-service && npx vitest run src/sessions/desk-billing.test.ts`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/src/sessions/desk-billing.ts services/remote-service/src/sessions/desk-billing.test.ts
git commit -m "feat: расчёт минут к списанию и номер заявки деска"
```

---

### Задача 5: факты сеанса и элементы очереди для деска

**Files:**
- Create: `services/remote-service/src/sessions/desk-handoff.ts`
- Modify: `services/remote-service/test/fixtures.ts`
- Test: `services/remote-service/src/sessions/desk-handoff.test.ts`

- [ ] **Шаг 1: помощник — учётка из деска**

В `test/fixtures.ts` после `addEngineer` добавить:

```ts
/** Учётка из Service Desk (без пароля): externalId — id сотрудника в деске. */
export async function addDeskEngineer(db: Db, login: string, name: string, externalId: string, role: Role = "engineer"): Promise<CurrentEngineer> {
  const [row] = await db.insert(engineers).values({ login, name, role, source: "service-desk", externalId }).returning();
  return { id: row.id, login: row.login, name: row.name, role: row.role, source: row.source };
}

/** Клиент из Service Desk: externalId — uuid клиента в деске. */
export async function addDeskOrganization(db: Db, name: string, externalId: string): Promise<string> {
  const [row] = await db.insert(organizations).values({ name, source: "service-desk", externalId }).returning({ id: organizations.id });
  return row.id;
}
```

- [ ] **Шаг 2: написать падающий тест**

`src/sessions/desk-handoff.test.ts`:

```ts
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDeskOrganization, addDevice, addEngineer, addOrganization } from "../../test/fixtures";
import { deskOutbox, quickCodes, remoteSessions } from "../db/schema";
import { eq } from "drizzle-orm";
import {
  createTicketPayload,
  finishedPayload,
  loadSessionFacts,
  ONE_TIME_DEVICE,
  queueForDesk,
  SESSION_CREATE_TICKET,
  SESSION_FINISHED,
} from "./desk-handoff";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const STARTED = new Date("2026-12-21T09:00:00Z");
const ENDED = new Date("2026-12-21T09:30:00Z");

let t: TestDb;
let deskEngineerId: string;
let ownEngineerId: string;
let deskDevice: string;
let ownDevice: string;

beforeAll(async () => {
  t = await createTestDb();
  deskEngineerId = (await addDeskEngineer(t.db, "emp@example.test", "Сотрудник", "desk-emp-1")).id;
  ownEngineerId = (await addEngineer(t.db, "own", "Свой")).id;
  deskDevice = await addDevice(t.db, "100200300", "БУХ-03", await addDeskOrganization(t.db, "Клиент из деска", COMPANY));
  ownDevice = await addDevice(t.db, "100200301", "ПК-СВОЙ", await addOrganization(t.db, "Свой клиент"));
});
afterAll(() => t.close());

async function endedSession(values: Partial<typeof remoteSessions.$inferInsert>): Promise<string> {
  const [row] = await t.db
    .insert(remoteSessions)
    .values({ engineerId: deskEngineerId, startedAt: STARTED, endedAt: ENDED, billMinutes: 30, ...values })
    .returning({ id: remoteSessions.id });
  return row.id;
}

describe("loadSessionFacts", () => {
  test("сеанс к ПК клиента из деска: сотрудник, ПК, uuid клиента", async () => {
    const id = await endedSession({ deviceId: deskDevice, ticket: "1024", note: "Готово" });
    expect(await loadSessionFacts(t.db, id)).toMatchObject({
      sessionId: id,
      engineerId: deskEngineerId,
      engineerSource: "service-desk",
      deskEngineerId: "desk-emp-1",
      ticket: "1024",
      billMinutes: 30,
      note: "Готово",
      deskState: "none",
      device: "БУХ-03",
      companyId: COMPANY,
    });
  });

  test("ПК своего клиента — companyId null; своя учётка — без id сотрудника деска", async () => {
    const id = await endedSession({ deviceId: ownDevice, engineerId: ownEngineerId });
    expect(await loadSessionFacts(t.db, id)).toMatchObject({ engineerSource: "own", deskEngineerId: null, companyId: null, device: "ПК-СВОЙ" });
  });

  test("разовый ПК — имя из программы клиента (обрезано), без имени — «разовый ПК»", async () => {
    const [code] = await t.db
      .insert(quickCodes)
      .values({ codeHash: "h-1", engineerId: deskEngineerId, expiresAt: ENDED, hostname: `  ${"Ж".repeat(150)}  ` })
      .returning();
    const named = await endedSession({ kind: "one-time", quickCodeId: code.id });
    expect((await loadSessionFacts(t.db, named))?.device).toBe("Ж".repeat(100));
    const anonymous = await endedSession({ kind: "one-time" });
    expect((await loadSessionFacts(t.db, anonymous))?.device).toBe(ONE_TIME_DEVICE);
  });

  test("неизвестный сеанс — undefined", async () => {
    expect(await loadSessionFacts(t.db, "00000000-0000-4000-8000-000000000000")).toBeUndefined();
  });
});

describe("элементы очереди", () => {
  test("session.finished — как в спецификации", async () => {
    const id = await endedSession({ deviceId: deskDevice, ticket: "1024", note: "Готово" });
    const facts = await loadSessionFacts(t.db, id);
    if (facts === undefined) throw new Error("нет сеанса");
    expect(finishedPayload(facts, 1024)).toEqual({
      sessionId: id,
      ticketNumber: 1024,
      deskEngineerId: "desk-emp-1",
      minutes: 30,
      startedAt: STARTED.toISOString(),
      endedAt: ENDED.toISOString(),
      device: "БУХ-03",
      note: "Готово",
    });
  });

  test("session.create_ticket — те же поля без номера, плюс companyId", async () => {
    const id = await endedSession({ deviceId: deskDevice });
    const facts = await loadSessionFacts(t.db, id);
    if (facts === undefined) throw new Error("нет сеанса");
    const payload = createTicketPayload(facts);
    expect(payload).toMatchObject({ sessionId: id, deskEngineerId: "desk-emp-1", minutes: 30, device: "БУХ-03", note: null, companyId: COMPANY });
    expect(payload).not.toHaveProperty("ticketNumber");
  });

  test("незавершённый сеанс или учётка не из деска — ошибка, а не кривой элемент", async () => {
    const open = await endedSession({ endedAt: null, billMinutes: null });
    const own = await endedSession({ engineerId: ownEngineerId });
    for (const id of [open, own]) {
      const facts = await loadSessionFacts(t.db, id);
      if (facts === undefined) throw new Error("нет сеанса");
      expect(() => finishedPayload(facts, 1)).toThrow(/не готов/);
    }
  });

  test("queueForDesk: элемент в desk_outbox с новым attemptId, попытка запомнена в сеансе", async () => {
    const id = await endedSession({ deviceId: deskDevice, ticket: "1024" });
    const facts = await loadSessionFacts(t.db, id);
    if (facts === undefined) throw new Error("нет сеанса");
    const first = await queueForDesk(t.db, id, SESSION_FINISHED, finishedPayload(facts, 1024));
    const second = await queueForDesk(t.db, id, SESSION_CREATE_TICKET, createTicketPayload(facts));
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).not.toBe(first);
    const rows = (await t.db.select().from(deskOutbox)).filter((r) => r.payload.sessionId === id);
    expect(rows.map((r) => [r.kind, r.payload.attemptId, r.ackedAt])).toEqual([
      ["session.finished", first, null],
      ["session.create_ticket", second, null],
    ]);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskAttemptId).toBe(second);
  });
});
```

- [ ] **Шаг 3: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/sessions/desk-handoff.test.ts`
Expected: FAIL — модуля `./desk-handoff` нет.

- [ ] **Шаг 4: реализовать**

`src/sessions/desk-handoff.ts`:

```ts
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { type DeskState, deskOutbox, devices, engineers, organizations, quickCodes, remoteSessions } from "../db/schema";
import type { DbOrTx } from "../db/types";

/** Виды элементов очереди для деска (разбирает remote-bridge). */
export const SESSION_FINISHED = "session.finished";
export const SESSION_CREATE_TICKET = "session.create_ticket";
export type DeskOutboxKind = typeof SESSION_FINISHED | typeof SESSION_CREATE_TICKET;

/** Имя ПК в комментарии к заявке, если его не знают ни сервис, ни разовая программа. */
export const ONE_TIME_DEVICE = "разовый ПК";
/** Имя от разовой программы — недоверенный текст и попадает в видимый клиенту комментарий: ограничиваем длину. */
const DEVICE_NAME_MAX = 100;

/** Всё, что нужно знать о сеансе, чтобы решить судьбу итога и собрать элемент очереди. */
export interface SessionFacts {
  readonly sessionId: string;
  readonly engineerId: string;
  readonly engineerSource: "own" | "service-desk";
  /** id сотрудника в деске; null у своих учёток Remote. */
  readonly deskEngineerId: string | null;
  readonly ticket: string | null;
  readonly startedAt: Date;
  readonly endedAt: Date | null;
  readonly billMinutes: number | null;
  readonly note: string | null;
  readonly deskState: DeskState;
  readonly device: string;
  /** uuid клиента в деске, если ПК у клиента из деска; иначе null. */
  readonly companyId: string | null;
}

/**
 * Элемент `session.finished` без `attemptId` (его добавляет queueForDesk при постановке).
 * type, а не interface: jsonb ждёт Record<string, unknown>.
 */
export type SessionFinishedPayload = {
  readonly sessionId: string;
  readonly ticketNumber: number;
  readonly deskEngineerId: string;
  readonly minutes: number;
  readonly startedAt: string;
  readonly endedAt: string;
  readonly device: string;
  readonly note: string | null;
};

/** Элемент `session.create_ticket`: те же поля без номера, плюс клиент заявки. */
export type SessionCreateTicketPayload = Omit<SessionFinishedPayload, "ticketNumber"> & { readonly companyId: string | null };

function deviceLabel(deviceName: string | null, hostname: string | null): string {
  const name = (deviceName ?? hostname ?? "").trim().slice(0, DEVICE_NAME_MAX);
  return name === "" ? ONE_TIME_DEVICE : name;
}

/** Факты о сеансе одним запросом; undefined — сеанса нет. Внутри транзакции передавайте tx. */
export async function loadSessionFacts(db: DbOrTx, id: string): Promise<SessionFacts | undefined> {
  const [row] = await db
    .select({
      sessionId: remoteSessions.id,
      engineerId: remoteSessions.engineerId,
      engineerSource: engineers.source,
      deskEngineerId: engineers.externalId,
      ticket: remoteSessions.ticket,
      startedAt: remoteSessions.startedAt,
      endedAt: remoteSessions.endedAt,
      billMinutes: remoteSessions.billMinutes,
      note: remoteSessions.note,
      deskState: remoteSessions.deskState,
      deviceName: devices.name,
      hostname: quickCodes.hostname,
      orgSource: organizations.source,
      orgExternalId: organizations.externalId,
    })
    .from(remoteSessions)
    .innerJoin(engineers, eq(engineers.id, remoteSessions.engineerId))
    .leftJoin(devices, eq(devices.id, remoteSessions.deviceId))
    .leftJoin(organizations, eq(organizations.id, devices.organizationId))
    .leftJoin(quickCodes, eq(quickCodes.id, remoteSessions.quickCodeId))
    .where(eq(remoteSessions.id, id))
    .limit(1);
  if (row === undefined) return undefined;
  const { deviceName, hostname, orgSource, orgExternalId, ...rest } = row;
  return {
    ...rest,
    deskEngineerId: rest.engineerSource === "service-desk" ? rest.deskEngineerId : null,
    device: deviceLabel(deviceName, hostname),
    companyId: orgSource === "service-desk" ? orgExternalId : null,
  };
}

function common(facts: SessionFacts): Omit<SessionFinishedPayload, "ticketNumber"> {
  if (facts.deskEngineerId === null || facts.endedAt === null || facts.billMinutes === null) {
    throw new Error(`Сеанс ${facts.sessionId} не готов к отправке в Service Desk`);
  }
  return {
    sessionId: facts.sessionId,
    deskEngineerId: facts.deskEngineerId,
    minutes: facts.billMinutes,
    startedAt: facts.startedAt.toISOString(),
    endedAt: facts.endedAt.toISOString(),
    device: facts.device,
    note: facts.note,
  };
}

export function finishedPayload(facts: SessionFacts, ticketNumber: number): SessionFinishedPayload {
  return { ...common(facts), ticketNumber };
}

export function createTicketPayload(facts: SessionFacts): SessionCreateTicketPayload {
  return { ...common(facts), companyId: facts.companyId };
}

/**
 * Ставит сеанс в очередь для деска: новый attemptId на каждую постановку (завершение или привязка),
 * элемент в desk_outbox и текущая попытка в сеансе. Повторы одного элемента переходник шлёт с тем же
 * attemptId (ключ повтора в деске — `remote:<attemptId>`). Вызывать в той же транзакции, что меняет сеанс.
 */
export async function queueForDesk(
  db: DbOrTx,
  sessionId: string,
  kind: DeskOutboxKind,
  payload: SessionFinishedPayload | SessionCreateTicketPayload,
): Promise<string> {
  const attemptId = randomUUID();
  await db.insert(deskOutbox).values({ kind, payload: { ...payload, attemptId } });
  await db.update(remoteSessions).set({ deskAttemptId: attemptId }).where(eq(remoteSessions.id, sessionId));
  return attemptId;
}
```

- [ ] **Шаг 5: убедиться, что тест проходит**

Run: `cd services/remote-service && npx vitest run src/sessions/desk-handoff.test.ts`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/sessions/desk-handoff.ts services/remote-service/src/sessions/desk-handoff.test.ts services/remote-service/test/fixtures.ts
git commit -m "feat: элементы очереди session.finished и session.create_ticket"
```

---

### Задача 6: завершение и автозакрытие — минуты на сервере, итог в очередь

**Files:**
- Modify: `services/remote-service/src/sessions/sessions.service.ts`
- Test: `services/remote-service/src/sessions/sessions.service.test.ts`

- [ ] **Шаг 1: поправить старые тесты и написать новые**

В `src/sessions/sessions.service.test.ts`:

Импорты дополнить:

```ts
import { asc, desc, eq } from "drizzle-orm";
import { addDeskEngineer, addDevice, addEngineer, addOrganization, testClock } from "../../test/fixtures";
import { deskOutbox, journal, remoteSessions } from "../db/schema";
```

В `beforeAll` добавить (и объявить `let deskWorker: CurrentEngineer;` рядом с остальными):

```ts
  deskWorker = await addDeskEngineer(t.db, "emp@example.test", "Сотрудник деска", "desk-emp-1");
```

Тест «начавший заканчивает с минутами и заметкой; второй раз — 409» заменить:

```ts
  test("минуты считает сервер; своя учётка — итог не отправляется; второй раз — 409", async () => {
    clock.set(START);
    const session = await service.start(worker, { deviceId: workstation, ticket: "1024" }, null);
    clock.advance(HOUR);
    const ended = await service.end(worker, session.id, { note: "Принтер" }, "192.0.2.3");
    expect(ended).toMatchObject({
      endedAt: new Date(START.getTime() + HOUR).toISOString(),
      billMinutes: 60,
      billCapped: false,
      note: "Принтер",
      deskState: "own_account",
    });
    expect(await lastJournal()).toMatchObject({
      action: "session.ended",
      engineerId: worker.id,
      targetId: session.id,
      details: { billMinutes: 60, billCapped: false, deskState: "own_account" },
    });
    expect(await outboxFor(session.id)).toEqual([]);
    await expect(service.end(worker, session.id, {}, null)).rejects.toBeInstanceOf(ConflictException);
  });
```

В тесте «админ может закончить чужой сеанс» строку `expect(ended.billMinutes).toBeNull();` заменить на `expect(ended.billMinutes).toBe(5);`.

После `async function lastJournal()` добавить помощник:

```ts
/** Элементы очереди для деска по сеансу. */
async function outboxFor(sessionId: string) {
  const rows = await t.db.select().from(deskOutbox).orderBy(asc(deskOutbox.id));
  return rows.filter((row) => row.payload.sessionId === sessionId).map(({ kind, payload }) => ({ kind, payload }));
}
```

Внутрь `describe("конец сеанса", …)` добавить:

```ts
  test("учётка из деска и номер заявки — session.finished с attemptId в очереди, queued", async () => {
    clock.set(START);
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "№1024" }, null);
    clock.advance(31 * 60 * 1000);
    const ended = await service.end(deskWorker, session.id, { note: "Готово" }, null);
    expect(ended).toMatchObject({ billMinutes: 35, deskState: "queued", billCapped: false });
    expect(await outboxFor(session.id)).toEqual([
      {
        kind: "session.finished",
        payload: {
          sessionId: session.id,
          attemptId: expect.stringMatching(/^[0-9a-f-]{36}$/),
          ticketNumber: 1024,
          deskEngineerId: "desk-emp-1",
          minutes: 35,
          startedAt: START.toISOString(),
          endedAt: new Date(START.getTime() + 31 * 60 * 1000).toISOString(),
          device: "БУХ-01",
          note: "Готово",
        },
      },
    ]);
  });

  test("учётка из деска без заявки или с «SD-7» — ждёт привязки, очереди нет", async () => {
    for (const ticket of [undefined, "SD-7"]) {
      const session = await service.start(deskWorker, { deviceId: workstation, ticket }, null);
      const ended = await service.end(deskWorker, session.id, {}, null);
      expect(ended.deskState).toBe("none");
      expect(await outboxFor(session.id)).toEqual([]);
    }
  });

  test("дольше 4 часов — 240 минут и «проверьте время»", async () => {
    clock.set(START);
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "77" }, null);
    clock.advance(5 * HOUR);
    const ended = await service.end(deskWorker, session.id, {}, null);
    expect(ended).toMatchObject({ billMinutes: 240, billCapped: true, deskState: "queued" });
    expect((await outboxFor(session.id))[0].payload).toMatchObject({ minutes: 240, ticketNumber: 77 });
  });

  test("админ заканчивает чужой сеанс — итог от имени того, кто вёл сеанс", async () => {
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "88" }, null);
    const ended = await service.end(admin, session.id, {}, null);
    expect(ended.deskState).toBe("queued");
    expect((await outboxFor(session.id))[0].payload).toMatchObject({ deskEngineerId: "desk-emp-1" });
  });
```

В тест автозакрытия (тот, где проверяется `session.auto_closed`) — ничего не менять (там `toMatchObject` по `details: { engineerId }`); рядом добавить новый тест в тот же `describe`:

```ts
  test("автозакрытие: 240 минут, «проверьте время», в деск само не уходит — failed с причиной", async () => {
    clock.set(START);
    const session = await service.start(deskWorker, { deviceId: workstation, ticket: "555" }, null);
    clock.advance(SESSION_AUTO_CLOSE_MS + HOUR);
    expect(await service.autoCloseStale()).toBeGreaterThanOrEqual(1);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, session.id));
    expect(row).toMatchObject({
      billMinutes: 240,
      billCapped: true,
      deskState: "failed",
      deskError: "Сеанс закрыт автоматически — проверьте время",
      deskAttemptId: null,
    });
    expect(await outboxFor(session.id)).toEqual([]);
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run src/sessions/sessions.service.test.ts`
Expected: FAIL — `billMinutes` не считается, `deskState` остаётся `none`, очереди нет.

- [ ] **Шаг 3: реализовать**

В `src/sessions/sessions.service.ts`:

Импорты дополнить:

```ts
import { AUTO_CLOSED_ERROR, billFor, deskStateOnEnd, ticketNumberOf } from "./desk-billing";
import { finishedPayload, loadSessionFacts, queueForDesk, SESSION_FINISHED } from "./desk-handoff";
import type { DeskState } from "../db/schema";
```

`EndSessionInput` заменить:

```ts
/** Минуты считает сервер (вверх до 5, не больше 240); от консоли — только заметка. */
export interface EndSessionInput {
  readonly note?: string;
}

/** Что записано при завершении — уходит в журнал. */
export interface FinishDetails {
  readonly billMinutes: number;
  readonly billCapped: boolean;
  readonly deskState: DeskState;
}
```

Метод `end` — транзакцию заменить:

```ts
    return this.db.transaction(async (tx) => {
      const finished = await this.finishInTx(tx, id, this.clock.now(), input.note ?? null, false);
      if (finished === null) throw new ConflictException("Сеанс уже закончен");
      await appendJournal(tx, {
        engineerId: engineer.id,
        action: "session.ended",
        targetType: "session",
        targetId: id,
        details: { ...finished },
        ip,
      });
      return selectSession(tx, id);
    });
```

Метод `autoCloseStale` заменить:

```ts
  /**
   * Закрывает незакрытые сеансы старше 12 часов: 240 минут и «проверьте время»; в деск само не уходит
   * (failed с причиной AUTO_CLOSED_ERROR — инженер привяжет вручную). Возвращает, сколько закрыто.
   */
  async autoCloseStale(): Promise<number> {
    const now = this.clock.now();
    const border = new Date(now.getTime() - SESSION_AUTO_CLOSE_MS);
    return this.db.transaction(async (tx) => {
      const stale = await tx
        .select({ id: remoteSessions.id, engineerId: remoteSessions.engineerId })
        .from(remoteSessions)
        .where(and(isNull(remoteSessions.endedAt), lt(remoteSessions.startedAt, border)));
      let closed = 0;
      for (const session of stale) {
        const finished = await this.finishInTx(tx, session.id, now, null, true);
        if (finished === null) continue;
        closed += 1;
        await appendJournal(tx, {
          engineerId: null,
          action: "session.auto_closed",
          targetType: "session",
          targetId: session.id,
          details: { engineerId: session.engineerId, ...finished },
        });
      }
      return closed;
    });
  }
```

В конец класса добавить:

```ts
  /**
   * Закрывает открытый сеанс в транзакции: минуты по длительности, итог для деска — в очередь
   * (учётка из деска и номер заявки), own_account или, при автозакрытии, failed. null — сеанс уже закрыт.
   * Строка блокируется (FOR UPDATE): параллельное завершение получит null, а не двойной итог.
   */
  private async finishInTx(tx: DbOrTx, id: string, endedAt: Date, note: string | null, autoClosed: boolean): Promise<FinishDetails | null> {
    const [open] = await tx
      .select({ startedAt: remoteSessions.startedAt })
      .from(remoteSessions)
      .where(and(eq(remoteSessions.id, id), isNull(remoteSessions.endedAt)))
      .for("update");
    if (open === undefined) return null;

    const bill = billFor(open.startedAt, endedAt);
    await tx
      .update(remoteSessions)
      .set({ endedAt, billMinutes: bill.minutes, billCapped: bill.capped, note })
      .where(eq(remoteSessions.id, id));

    const facts = await loadSessionFacts(tx, id);
    if (facts === undefined) throw new Error(`Сеанс ${id} пропал во время завершения`);
    const ticketNumber = ticketNumberOf(facts.ticket);
    const deskState = deskStateOnEnd(facts.engineerSource, ticketNumber, autoClosed);
    if (deskState === "queued" && ticketNumber !== null) {
      await queueForDesk(tx, id, SESSION_FINISHED, finishedPayload(facts, ticketNumber));
    }
    // Автозакрытие: время неизвестно — помечаем «проверьте время» даже если вышло ровно 240.
    const billCapped = bill.capped || autoClosed;
    const deskError = deskState === "failed" ? AUTO_CLOSED_ERROR : null;
    if (deskState !== "none" || billCapped !== bill.capped) {
      await tx.update(remoteSessions).set({ deskState, deskError, billCapped }).where(eq(remoteSessions.id, id));
    }
    return { billMinutes: bill.minutes, billCapped, deskState };
  }
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/sessions`
Expected: PASS (в том числе `auto-closer.test.ts`, `consent-watcher.test.ts`, `direct-connect.service.test.ts` — их поведение не менялось).

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/src/sessions/sessions.service.ts services/remote-service/src/sessions/sessions.service.test.ts
git commit -m "feat: минуты сеанса считает сервер, итог с заявкой уходит в очередь деска"
```

---

### Задача 7: тело `POST /sessions/:id/end` без `billMinutes`

**Files:**
- Modify: `services/remote-service/src/sessions/sessions.controller.ts`
- Test: `services/remote-service/test/sessions.e2e.test.ts`

- [ ] **Шаг 1: поправить тесты**

В `test/sessions.e2e.test.ts`, тест «начало → список → конец → повторный конец 409»: отправку и проверку конца заменить:

```ts
  const ended = await request(server_)
    .post(`/api/sessions/${id}/end`)
    .set("Cookie", workerCookie)
    .send({ billMinutes: 15, note: "Готово" })
    .expect(200);
  // billMinutes от консоли больше не принимается: минуты считает сервер (сеанс короче 5 минут — 5).
  expect(ended.body.data).toMatchObject({ billMinutes: 5, billCapped: false, note: "Готово", deskState: "own_account" });
```

В тесте «неверные данные — 400» блок с `.send({ billMinutes: -5 })` заменить:

```ts
  await request(server_)
    .post(`/api/sessions/${workstation}/end`)
    .set("Cookie", workerCookie)
    .send({ note: "я".repeat(2001) })
    .expect(400);
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run test/sessions.e2e.test.ts`
Expected: FAIL — `billMinutes` из тела ещё доходит до сервиса (тип `EndSessionInput` его уже не знает, но схема пропускает), ответ `billMinutes: 15` не сходится — либо падает `tsc`.

- [ ] **Шаг 3: реализовать**

В `src/sessions/sessions.controller.ts` схему `endSchema` заменить:

```ts
/** Минуты считает сервер; лишнее поле billMinutes от старых вкладок консоли молча отбрасывается. */
const endSchema = optionalBody(
  z.object({
    note: z.string().trim().max(2000).optional(),
  }),
);
```

- [ ] **Шаг 4: убедиться, что тесты и типы проходят**

Run: `cd services/remote-service && npx vitest run test/sessions.e2e.test.ts && npx tsc --noEmit`
Expected: PASS, без ошибок типов.

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/src/sessions/sessions.controller.ts services/remote-service/test/sessions.e2e.test.ts
git commit -m "feat: конец сеанса принимает только заметку, минуты считает сервер"
```

---

### Задача 8: привязка к заявке `POST /api/sessions/:id/ticket`

**Files:**
- Create: `services/remote-service/src/sessions/session-ticket.service.ts`
- Modify: `services/remote-service/src/sessions/sessions.controller.ts`, `services/remote-service/src/sessions/sessions.module.ts`, `services/remote-service/src/journal/journal.ts`
- Test: `services/remote-service/src/sessions/session-ticket.service.test.ts`

- [ ] **Шаг 1: написать падающий тест**

`src/sessions/session-ticket.service.test.ts`:

```ts
import { ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { asc, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, addDeskOrganization, addDevice, addEngineer } from "../../test/fixtures";
import type { CurrentEngineer } from "../auth/auth.service";
import { deskOutbox, type DeskState, journal, remoteSessions } from "../db/schema";
import { SessionTicketService } from "./session-ticket.service";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const STARTED = new Date("2026-12-21T09:00:00Z");
const ENDED = new Date("2026-12-21T09:20:00Z");

let t: TestDb;
let service: SessionTicketService;
let emp: CurrentEngineer;
let colleague: CurrentEngineer;
let admin: CurrentEngineer;
let own: CurrentEngineer;
let device: string;

beforeAll(async () => {
  t = await createTestDb();
  service = new SessionTicketService(t.db);
  emp = await addDeskEngineer(t.db, "emp@example.test", "Сотрудник", "desk-emp-1");
  colleague = await addDeskEngineer(t.db, "col@example.test", "Коллега", "desk-emp-2");
  admin = await addDeskEngineer(t.db, "adm@example.test", "Админ", "desk-adm", "admin");
  own = await addEngineer(t.db, "own", "Своя учётка");
  device = await addDevice(t.db, "100200300", "БУХ-03", await addDeskOrganization(t.db, "Клиент", COMPANY));
});
afterAll(() => t.close());

async function session(
  values: { engineerId?: string; deskState?: DeskState; endedAt?: Date | null; deskError?: string; billMinutes?: number } = {},
): Promise<string> {
  const [row] = await t.db
    .insert(remoteSessions)
    .values({ engineerId: emp.id, deviceId: device, startedAt: STARTED, endedAt: ENDED, billMinutes: 20, ...values })
    .returning({ id: remoteSessions.id });
  return row.id;
}
const outboxFor = async (id: string) =>
  (await t.db.select().from(deskOutbox).orderBy(asc(deskOutbox.id))).filter((r) => r.payload.sessionId === id).map((r) => ({ kind: r.kind, payload: r.payload }));
const lastJournal = async () => (await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1))[0];

describe("привязка к существующей заявке", () => {
  test("номер — в сеанс и в очередь session.finished, состояние queued, запись в журнале", async () => {
    const id = await session();
    const view = await service.bind(emp, id, { ticket: 1024 }, "192.0.2.5");
    expect(view).toMatchObject({ id, ticket: "1024", deskState: "queued", deskError: null });
    expect(await outboxFor(id)).toEqual([
      {
        kind: "session.finished",
        payload: expect.objectContaining({ sessionId: id, ticketNumber: 1024, deskEngineerId: "desk-emp-1", minutes: 20, device: "БУХ-03" }),
      },
    ]);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskAttemptId).toBe((await outboxFor(id))[0].payload.attemptId);
    expect(await lastJournal()).toMatchObject({
      action: "session.ticket_bound",
      engineerId: emp.id,
      targetType: "session",
      targetId: id,
      details: { ticket: 1024 },
      ip: "192.0.2.5",
    });
  });

  test("после отказа деска (failed) можно привязать заново — причина стирается, попытка новая", async () => {
    const id = await session({ deskState: "failed", deskError: "Заявка не найдена" });
    await t.db.update(remoteSessions).set({ deskAttemptId: "00000000-0000-4000-8000-0000000000aa" }).where(eq(remoteSessions.id, id));
    expect(await service.bind(emp, id, { ticket: 77 }, null)).toMatchObject({ deskState: "queued", deskError: null, ticket: "77" });
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskAttemptId).not.toBe("00000000-0000-4000-8000-0000000000aa");
  });

  test("автозакрытый сеанс (failed «проверьте время») привязывается вручную", async () => {
    const id = await session({ deskState: "failed", deskError: "Сеанс закрыт автоматически — проверьте время", billMinutes: 240 });
    expect(await service.bind(emp, id, { ticket: 9 }, null)).toMatchObject({ deskState: "queued", deskError: null });
  });

  test("администратор привязывает чужой сеанс — итог от имени того, кто вёл", async () => {
    const id = await session();
    await service.bind(admin, id, { ticket: 5 }, null);
    expect((await outboxFor(id))[0].payload).toMatchObject({ deskEngineerId: "desk-emp-1" });
  });
});

describe("создание заявки", () => {
  test("в очередь session.create_ticket с клиентом; номер не меняется до ответа деска", async () => {
    const id = await session();
    const view = await service.bind(emp, id, { create: true }, null);
    expect(view).toMatchObject({ ticket: null, deskState: "queued" });
    const [item] = await outboxFor(id);
    expect(item.kind).toBe("session.create_ticket");
    expect(item.payload).toMatchObject({ sessionId: id, companyId: COMPANY, deskEngineerId: "desk-emp-1" });
    expect(item.payload).not.toHaveProperty("ticketNumber");
    expect((await lastJournal()).details).toEqual({ create: true });
  });
});

describe("отказы", () => {
  test("неизвестный сеанс — 404", async () => {
    await expect(service.bind(emp, "00000000-0000-4000-8000-000000000000", { ticket: 1 }, null)).rejects.toBeInstanceOf(NotFoundException);
  });

  test("чужой сеанс инженер не привязывает — 403", async () => {
    await expect(service.bind(colleague, await session(), { ticket: 1 }, null)).rejects.toBeInstanceOf(ForbiddenException);
  });

  test("сеанс не начался (отказ клиента, 0 минут) — 409, очередь не трогается", async () => {
    const id = await session({ billMinutes: 0 });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toThrow(/не начался/);
    expect(await outboxFor(id)).toEqual([]);
  });

  test("сеанс ещё идёт — 409", async () => {
    const id = await session({ endedAt: null });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toThrow(/ещё идёт/);
  });

  test.each<DeskState>(["queued", "sent", "own_account"])("состояние %s — 409, очередь не трогается", async (deskState) => {
    const id = await session({ deskState });
    await expect(service.bind(emp, id, { ticket: 1 }, null)).rejects.toBeInstanceOf(ConflictException);
    expect(await outboxFor(id)).toEqual([]);
  });

  test("учётка инженера сеанса не из деска — 409 с понятным текстом", async () => {
    const id = await session({ engineerId: own.id });
    await expect(service.bind(own, id, { ticket: 1 }, null)).rejects.toThrow(/не из Service Desk/);
    const [row] = await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id));
    expect(row.deskState).toBe("none");
  });
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/sessions/session-ticket.service.test.ts`
Expected: FAIL — модуля `./session-ticket.service` нет.

- [ ] **Шаг 3: события журнала**

В `src/journal/journal.ts` после `| "session.denied"` добавить:

```ts
  // Связка с Service Desk: привязка сеанса к заявке и итог от переходника деска.
  | "session.ticket_bound"
  | "session.desk_result"
```

- [ ] **Шаг 4: служба привязки**

`src/sessions/session-ticket.service.ts`:

```ts
import { ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { CurrentEngineer } from "../auth/auth.service";
import { type DeskState, remoteSessions } from "../db/schema";
import { DB, type Db } from "../db/types";
import { appendJournal } from "../journal/journal";
import {
  createTicketPayload,
  finishedPayload,
  loadSessionFacts,
  queueForDesk,
  SESSION_CREATE_TICKET,
  SESSION_FINISHED,
  type SessionFacts,
} from "./desk-handoff";
import { type SessionView, selectSession } from "./session-view";

/** Номер существующей заявки или «создать новую». */
export type TicketTarget = { readonly ticket: number } | { readonly create: true };

/** Привязать можно, пока итог не ушёл: не отправлялся (none) или деск отказал (failed). */
const BINDABLE: readonly DeskState[] = ["none", "failed"];

/** Проверки привязки: кто, когда и для какой учётки. Бросает понятную ошибку API. */
export function assertCanBind(engineer: CurrentEngineer, facts: SessionFacts): void {
  if (facts.engineerId !== engineer.id && engineer.role !== "admin") {
    throw new ForbiddenException("Привязать сеанс к заявке может только тот, кто его вёл, или администратор");
  }
  if (facts.endedAt === null) throw new ConflictException("Сеанс ещё идёт — привязать его можно после завершения");
  // Отказ клиента закрывает сеанс с 0 минут: подключения не было, списывать нечего.
  if (facts.billMinutes === 0) throw new ConflictException("Сеанс не начался — привязывать к заявке нечего");
  if (!BINDABLE.includes(facts.deskState)) throw new ConflictException("Сеанс уже привязан к заявке");
  if (facts.engineerSource !== "service-desk") {
    throw new ConflictException("Учётка инженера не из Service Desk — время в заявку не списать");
  }
}

/** Привязка закрытого сеанса к заявке деска (сразу после сеанса или позже из журнала). */
@Injectable()
export class SessionTicketService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async bind(engineer: CurrentEngineer, id: string, target: TicketTarget, ip: string | null): Promise<SessionView> {
    return this.db.transaction(async (tx) => {
      // Блокировка строки: две привязки одного сеанса идут по очереди, вторая получит 409.
      const [locked] = await tx.select({ id: remoteSessions.id }).from(remoteSessions).where(eq(remoteSessions.id, id)).for("update");
      const facts = locked === undefined ? undefined : await loadSessionFacts(tx, id);
      if (facts === undefined) throw new NotFoundException("Сеанс не найден");
      assertCanBind(engineer, facts);

      if ("ticket" in target) {
        await queueForDesk(tx, id, SESSION_FINISHED, finishedPayload(facts, target.ticket));
        await tx.update(remoteSessions).set({ deskState: "queued", deskError: null, ticket: String(target.ticket) }).where(eq(remoteSessions.id, id));
      } else {
        // companyId может быть null — деск создаст заявку без клиента.
        await queueForDesk(tx, id, SESSION_CREATE_TICKET, createTicketPayload(facts));
        await tx.update(remoteSessions).set({ deskState: "queued", deskError: null }).where(eq(remoteSessions.id, id));
      }
      await appendJournal(tx, {
        engineerId: engineer.id,
        action: "session.ticket_bound",
        targetType: "session",
        targetId: id,
        details: "ticket" in target ? { ticket: target.ticket } : { create: true },
        ip,
      });
      return selectSession(tx, id);
    });
  }
}
```

- [ ] **Шаг 5: маршрут и модуль**

В `src/sessions/sessions.controller.ts`:

```ts
import { SessionTicketService } from "./session-ticket.service";

/** Номер заявки деска (1…999 999 999) или создание новой. Лишние поля — 400. */
const bindSchema = z.union([
  z.object({ ticket: z.number().int().min(1).max(999_999_999) }).strict(),
  z.object({ create: z.literal(true) }).strict(),
]);
```

Конструктор:

```ts
  constructor(
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(SessionTicketService) private readonly tickets: SessionTicketService,
  ) {}
```

Метод после `end`:

```ts
  /** Привязать закрытый сеанс к заявке Service Desk: номер существующей или «создать заявку». */
  @Post(":id/ticket")
  @HttpCode(200)
  @Requires("connect")
  async bindTicket(
    @Param("id", new ZodPipe(uuidParam)) id: string,
    @Body(new ZodPipe(bindSchema)) body: z.infer<typeof bindSchema>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.tickets.bind(engineer, id, body, request.ip ?? null));
  }
```

В `src/sessions/sessions.module.ts`: `import { SessionTicketService } from "./session-ticket.service";` и в `providers` после `SessionsService,` добавить `SessionTicketService,`.

- [ ] **Шаг 6: убедиться, что тесты и типы проходят**

Run: `cd services/remote-service && npx vitest run src/sessions test/sessions.e2e.test.ts && npx tsc --noEmit`
Expected: PASS; e2e подтверждает, что модуль собирается (урок §10 conventions.md про `import type` в конструкторе).

- [ ] **Шаг 7: коммит**

```bash
git add services/remote-service/src/sessions/session-ticket.service.ts services/remote-service/src/sessions/session-ticket.service.test.ts services/remote-service/src/sessions/sessions.controller.ts services/remote-service/src/sessions/sessions.module.ts services/remote-service/src/journal/journal.ts
git commit -m "feat: привязка закрытого сеанса к заявке Service Desk"
```

---

### Задача 9: итог от переходника `POST /api/integration/desk/sessions/:id/result`

**Files:**
- Modify: `services/remote-service/src/desk-integration/desk-sync.service.ts`
- Modify: `services/remote-service/src/desk-integration/desk-integration.controller.ts`
- Test: `services/remote-service/src/desk-integration/session-result.test.ts`

- [ ] **Шаг 1: написать падающий тест**

`src/desk-integration/session-result.test.ts`:

```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskEngineer, testClock } from "../../test/fixtures";
import { type DeskState, integrationState, journal, remoteSessions } from "../db/schema";
import { DeskSyncService } from "./desk-sync.service";

const NOW = new Date("2026-12-21T10:00:00Z");
let t: TestDb;
let sync: DeskSyncService;
let engineerId: string;

beforeAll(async () => {
  t = await createTestDb();
  sync = new DeskSyncService(t.db, testClock(NOW));
  engineerId = (await addDeskEngineer(t.db, "emp@example.test", "Сотрудник", "desk-emp-1")).id;
});
afterAll(() => t.close());

const ATTEMPT = "00000000-0000-4000-8000-0000000000a1";
const OLD_ATTEMPT = "00000000-0000-4000-8000-0000000000a0";

async function session(deskState: DeskState, ticket: string | null = null): Promise<string> {
  const [row] = await t.db
    .insert(remoteSessions)
    .values({ engineerId, startedAt: NOW, endedAt: NOW, billMinutes: 5, deskState, ticket, deskAttemptId: ATTEMPT })
    .returning({ id: remoteSessions.id });
  return row.id;
}
const row = async (id: string) => (await t.db.select().from(remoteSessions).where(eq(remoteSessions.id, id)))[0];
const lastJournal = async () => (await t.db.select().from(journal).orderBy(desc(journal.id)).limit(1))[0];

test("успех: sent, номер заявки записан (в том числе новой), журнал, отметка связи", async () => {
  const id = await session("queued");
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 2048 })).toEqual({ deskState: "sent" });
  expect(await row(id)).toMatchObject({ deskState: "sent", ticket: "2048", deskError: null });
  expect(await lastJournal()).toMatchObject({
    action: "session.desk_result",
    engineerId: null,
    targetType: "session",
    targetId: id,
    details: { attemptId: ATTEMPT, ok: true, ticketNumber: 2048 },
  });
  const [state] = await t.db.select().from(integrationState);
  expect(state.lastExchangeAt).toEqual(NOW);
});

test("отказ: failed и причина", async () => {
  const id = await session("queued", "1024");
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: false, error: "Заявка №1024 закрыта" })).toEqual({ deskState: "failed" });
  expect(await row(id)).toMatchObject({ deskState: "failed", deskError: "Заявка №1024 закрыта", ticket: "1024" });
  expect((await lastJournal()).details).toEqual({ attemptId: ATTEMPT, ok: false, error: "Заявка №1024 закрыта" });
});

test("повтор того же итога той же попытки — 200 без изменений и без новой записи в журнале", async () => {
  const id = await session("queued");
  await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 });
  const before = (await lastJournal()).id;
  expect(await sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 })).toEqual({ deskState: "sent" });
  expect((await lastJournal()).id).toBe(before);
});

test("противоположный итог той же попытки — 409", async () => {
  const sent = await session("sent");
  await expect(sync.sessionResult(sent, { attemptId: ATTEMPT, ok: false, error: "x" })).rejects.toBeInstanceOf(ConflictException);
  const failed = await session("failed");
  await expect(sync.sessionResult(failed, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 })).rejects.toBeInstanceOf(ConflictException);
});

test("итог устаревшей попытки (сеанс уже перепривязан) — 200, состояние не меняется", async () => {
  const id = await session("queued");
  const before = (await lastJournal())?.id;
  expect(await sync.sessionResult(id, { attemptId: OLD_ATTEMPT, ok: false, error: "старый отказ" })).toEqual({ deskState: "queued" });
  expect(await row(id)).toMatchObject({ deskState: "queued", deskError: null });
  expect((await lastJournal())?.id).toBe(before);
});

test.each<DeskState>(["none", "own_account"])("сеанс в состоянии %s итога не ждёт — 409", async (deskState) => {
  const id = await session(deskState);
  await expect(sync.sessionResult(id, { attemptId: ATTEMPT, ok: true, ticketNumber: 1 })).rejects.toBeInstanceOf(ConflictException);
});

test("неизвестный сеанс — 404", async () => {
  await expect(
    sync.sessionResult("00000000-0000-4000-8000-000000000000", { attemptId: ATTEMPT, ok: true, ticketNumber: 1 }),
  ).rejects.toBeInstanceOf(NotFoundException);
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/desk-integration/session-result.test.ts`
Expected: FAIL — `sync.sessionResult is not a function`.

- [ ] **Шаг 3: служба**

В `src/desk-integration/desk-sync.service.ts`:

Импорты:

```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { type DeskState, deskOutbox, integrationState, organizations, remoteSessions } from "../db/schema";
```

После `export interface OutboxItem { … }`:

```ts
/** Итог переходника по элементу очереди сеанса; attemptId — из элемента очереди. */
export type DeskResult = { readonly attemptId: string } & (
  | { readonly ok: true; readonly ticketNumber: number }
  | { readonly ok: false; readonly error: string }
);
```

Метод в класс (после `ack`):

```ts
  /**
   * Итог по сеансу от переходника: sent и номер заявки (в том числе новой) или failed с причиной.
   * Итог устаревшей попытки (сеанс уже перепривязан) — 200 без изменений. Для текущей попытки:
   * queued → итог; тот же итог повторно — без изменений; противоположный или сеанс не ждёт итога — 409.
   */
  async sessionResult(id: string, result: DeskResult): Promise<{ deskState: DeskState }> {
    await this.touch();
    const target = result.ok ? "sent" : "failed";
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ deskState: remoteSessions.deskState, attemptId: remoteSessions.deskAttemptId })
        .from(remoteSessions)
        .where(eq(remoteSessions.id, id))
        .for("update");
      if (row === undefined) throw new NotFoundException("Сеанс не найден");
      if (row.attemptId !== result.attemptId) return { deskState: row.deskState };
      if (row.deskState === target) return { deskState: target };
      if (row.deskState !== "queued") throw new ConflictException("Сеанс не ждёт такого итога из Service Desk");
      await tx
        .update(remoteSessions)
        .set(result.ok ? { deskState: "sent", ticket: String(result.ticketNumber), deskError: null } : { deskState: "failed", deskError: result.error })
        .where(eq(remoteSessions.id, id));
      await appendJournal(tx, {
        engineerId: null,
        action: "session.desk_result",
        targetType: "session",
        targetId: id,
        details: result.ok
          ? { attemptId: result.attemptId, ok: true, ticketNumber: result.ticketNumber }
          : { attemptId: result.attemptId, ok: false, error: result.error },
      });
      return { deskState: target };
    });
  }
```

- [ ] **Шаг 4: маршрут**

В `src/desk-integration/desk-integration.controller.ts`:

```ts
import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { uuidParam } from "../common/query";

/** Причина отказа деска: до 300 знаков (длиннее — обрезаем, чтобы не застрял элемент очереди). */
const DESK_ERROR_MAX = 300;
const attemptId = z.string().uuid();
const sessionResult = z.discriminatedUnion("ok", [
  z.object({ attemptId, ok: z.literal(true), ticketNumber: z.number().int().min(1).max(999_999_999) }),
  z.object({
    attemptId,
    ok: z.literal(false),
    error: z.string().trim().min(1, "не может быть пустой").max(2000).transform((text) => text.slice(0, DESK_ERROR_MAX)),
  }),
]);
```

Метод в класс:

```ts
  /** Итог по сеансу: время списано и комментарий в заявке — или почему не получилось. */
  @Post("sessions/:id/result")
  @HttpCode(200)
  async sessionResult(
    @Param("id", new ZodPipe(uuidParam)) id: string,
    @Body(new ZodPipe(sessionResult)) body: z.infer<typeof sessionResult>,
  ) {
    return ok(await this.sync.sessionResult(id, body));
  }
```

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/desk-integration test/desk-integration.e2e.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/desk-integration/desk-sync.service.ts services/remote-service/src/desk-integration/desk-integration.controller.ts services/remote-service/src/desk-integration/session-result.test.ts
git commit -m "feat: итог по сеансу от переходника Service Desk"
```

---

### Задача 10: `externalId` клиента в списке организаций

**Files:**
- Modify: `services/remote-service/src/devices/views.ts`
- Test: `services/remote-service/test/devices.e2e.test.ts`, `services/remote-service/test/desk-organizations.e2e.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `test/devices.e2e.test.ts` в ожидании созданной организации (рядом со строкой `archived: false,`, около строки 71) добавить `externalId: null,`.

В конец `test/desk-organizations.e2e.test.ts` добавить:

```ts
test("список организаций отдаёт uuid клиента в деске (для страницы «Подключение по заявке»)", async () => {
  const res = await request(app.getHttpServer()).get("/api/organizations").set("Cookie", cookie).expect(200);
  const desk = res.body.data.find((o: { id: string }) => o.id === deskOrgId);
  expect(desk).toMatchObject({ source: "service-desk", externalId: "33333333-3333-4333-8333-333333333333" });
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run test/devices.e2e.test.ts test/desk-organizations.e2e.test.ts`
Expected: FAIL — поля `externalId` нет.

- [ ] **Шаг 3: реализовать**

В `src/devices/views.ts`, `interface OrganizationView`, после `readonly source: …;`:

```ts
  /** uuid клиента в Service Desk (только у клиентов из деска), иначе null. */
  readonly externalId: string | null;
```

В `toOrganizationView` после `source: row.source,`:

```ts
    externalId: row.source === "service-desk" ? row.externalId : null,
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run test/devices.e2e.test.ts test/desk-organizations.e2e.test.ts`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/src/devices/views.ts services/remote-service/test/devices.e2e.test.ts services/remote-service/test/desk-organizations.e2e.test.ts
git commit -m "feat: uuid клиента деска в списке организаций"
```

---

### Задача 11: сквозной тест сценария «заявка → сеанс → итог»

**Files:**
- Modify: `services/remote-service/test/desk-harness.ts`
- Create: `services/remote-service/test/desk-tickets.e2e.test.ts`

- [ ] **Шаг 1: часы в помощнике**

В `test/desk-harness.ts`: `import type { Clock } from "../src/db/types";`, сигнатуру `startApp` заменить:

```ts
/** Отдельное приложение со своей базой: тесты не зависят от порядка и чужих данных. Часы можно подменить. */
export async function startApp(
  overrides: Partial<AppConfig> = { DESK_INTEGRATION_KEY_HASH: HASH },
  clock: Clock = { now: () => NOW },
): Promise<Harness> {
  const db = await createTestDb();
  const nest = await createApp(db.db, testConfig({ COOKIE_SECURE: false, ...overrides }), { logger: false, clock });
```

(остальное тело — без изменений).

- [ ] **Шаг 2: написать тест (код уже есть — тест должен сразу пройти; если падает — ищем ошибку в задачах 3–10)**

`test/desk-tickets.e2e.test.ts`:

```ts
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

beforeAll(async () => {
  h = await startApp({ DESK_INTEGRATION_KEY_HASH: HASH, DESK_LOGIN_PUBLIC_KEY: PUBLIC_KEY_B64 }, clock);
  await enableDirectly(h.t.db);
  deviceId = await addDevice(h.t.db, "555000111", "БУХ-03", await addDeskOrganization(h.t.db, "Клиент из деска", COMPANY));
  const ticket = signTicket(claimsAt(clock.now().getTime(), { sub: "desk-emp-1", email: "emp@example.test" }));
  const res = await request(server()).post("/api/auth/desk").send({ ticket }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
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
  const [, second] = await pendingFor(id);
  expect(second.payload.attemptId).not.toBe(oldAttempt);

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
```

- [ ] **Шаг 3: запустить**

Run: `cd services/remote-service && npx vitest run test/desk-tickets.e2e.test.ts`
Expected: PASS.

- [ ] **Шаг 4: весь сервис и покрытие**

Run: `cd services/remote-service && npx vitest run --coverage && npx tsc --noEmit`
Expected: все тесты PASS; в отчёте покрытия `src/sessions/desk-billing.ts`, `desk-handoff.ts`, `session-ticket.service.ts`, `sessions.service.ts`, `src/desk-integration/desk-sync.service.ts` — не ниже 80% строк.

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/test/desk-harness.ts services/remote-service/test/desk-tickets.e2e.test.ts
git commit -m "test: сквозной сценарий заявки деска в remote-service"
```

---

## Консоль

### Задача 12: переход после входа по `next`

**Files:**
- Modify: `apps/web/src/domain/auth.ts`, `apps/web/src/api/types.ts`, `apps/web/src/api/serverTypes.ts`, `apps/web/src/api/httpApi.ts`, `apps/web/src/auth/AuthContext.tsx`, `apps/web/src/pages/login/DeskLoginPage.tsx`
- Test: `apps/web/src/domain/auth.test.ts`, `apps/web/src/api/httpApi.test.ts`, `apps/web/src/auth/deskLogin.test.tsx`

- [ ] **Шаг 1: написать падающие тесты**

В конец `src/domain/auth.test.ts` (импорт `deskNextPath` из `./auth` добавить к существующему):

```ts
describe("deskNextPath: куда перейти после входа через Service Desk", () => {
  const GOOD = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
  it("страница заявки — как есть", () => {
    expect(deskNextPath(GOOD)).toBe(GOOD);
  });
  it("заявка без клиента — тоже страница заявки", () => {
    expect(deskNextPath("/from-ticket?ticket=1024")).toBe("/from-ticket?ticket=1024");
  });
  it.each([[undefined], [null], [""], ["/devices"], ["https://evil.example.test/"], ["//evil.example.test"], [`${GOOD}&x=1`], ["/from-ticket?ticket=1024&company="], [42]])(
    "иначе — на главную (%s)",
    (value) => {
      expect(deskNextPath(value)).toBe("/");
    },
  );
});
```

В `src/api/httpApi.test.ts` после теста «signs in with a Service Desk ticket» добавить:

```ts
  it("вход через Service Desk отдаёт адрес перехода next", async () => {
    const next = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
    const { api } = fakeServer({ "POST /auth/desk": { ...ME, next } });
    await expect(api.loginWithDesk("ticket-value")).resolves.toMatchObject({ login: "ivan", next });
  });

  it("без next от сервиса — поля next нет", async () => {
    const { api } = fakeServer({ "POST /auth/desk": { ...ME, next: null } });
    expect(await api.loginWithDesk("ticket-value")).not.toHaveProperty("next");
  });
```

В `src/auth/deskLogin.test.tsx` внутрь `describe("вход через Service Desk (/login/desk)", …)` добавить:

```ts
  it("после входа из заявки открывает страницу «Подключение по заявке»", async () => {
    const api = signedOut();
    const next = "/from-ticket?ticket=1024&company=11111111-2222-4333-8444-555555555555";
    vi.spyOn(api, "loginWithDesk").mockImplementation(async () => ({ ...(await api.login("demo", "any-long-password")), next }));
    function SearchProbe() {
      const location = useLocation();
      return <output data-testid="search">{`${location.pathname}${location.search}`}</output>;
    }
    renderWithApi(
      <>
        <App />
        <SearchProbe />
      </>,
      { api, route: "/login/desk#ticket=one-time.ticket" },
    );
    expect(await screen.findByTestId("search")).toHaveTextContent(next);
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/domain/auth.test.ts src/api/httpApi.test.ts src/auth/deskLogin.test.tsx`
Expected: FAIL — `deskNextPath` не экспортируется, `next` теряется.

- [ ] **Шаг 3: реализовать**

`src/domain/auth.ts` — в конец:

```ts
/** Куда можно перейти после входа через Service Desk: только «Подключение по заявке» (как проверяет сервис). */
const DESK_NEXT = /^\/from-ticket\?ticket=[1-9]\d{0,8}(?:&company=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/i;

/** Адрес из ответа входа или главная. Проверяем ещё раз: консоль не верит ответу на слово. */
export function deskNextPath(next: unknown): string {
  return typeof next === "string" && DESK_NEXT.test(next) ? next : "/";
}
```

`src/api/types.ts` — после `interface Profile`:

```ts
/** Ответ входа через Service Desk: профиль и (если вход из заявки) куда перейти. */
export interface DeskLogin extends Profile {
  readonly next?: string;
}
```

и в `RemoteApi` строку `loginWithDesk(ticket: string): Promise<Profile>;` заменить на `loginWithDesk(ticket: string): Promise<DeskLogin>;`.

`src/api/serverTypes.ts` — после `ServerEngineer`:

```ts
/** `POST /auth/desk`: учётка и адрес перехода (null — на главную). */
export interface ServerDeskLogin extends ServerEngineer {
  readonly next?: string | null;
}
```

`src/api/httpApi.ts` — импорт `ServerDeskLogin` в список из `./serverTypes`, строку `loginWithDesk` заменить:

```ts
    loginWithDesk: async (ticket) => {
      const signedIn = await http.post<ServerDeskLogin>("/auth/desk", { ticket });
      return signedIn.next ? { ...toProfile(signedIn), next: signedIn.next } : toProfile(signedIn);
    },
```

`src/auth/AuthContext.tsx`:

```ts
import { deskNextPath } from "../domain/auth";
```

В `interface Auth` строку `loginWithDesk` заменить:

```ts
  /** Вход по одноразовому пропуску из Service Desk. Возвращает, куда перейти (страница заявки или «/»). */
  readonly loginWithDesk: (ticket: string) => Promise<string>;
```

В `value`:

```ts
      loginWithDesk: async (ticket) => {
        const { next, ...profile } = await api.loginWithDesk(ticket);
        setState({ status: "signed-in", profile });
        return deskNextPath(next);
      },
```

`src/pages/login/DeskLoginPage.tsx` — в эффекте отправки:

```ts
    loginWithDesk(ticket).then(
      (next) => navigate(next, { replace: true }),
      (failure: unknown) => setError(deskLoginErrorText(failure)),
    );
```

- [ ] **Шаг 4: убедиться, что тесты и типы проходят**

Run: `cd apps/web && npx vitest run src/domain/auth.test.ts src/api/httpApi.test.ts src/auth && npx tsc -b --noEmit`
Expected: PASS (страницы `/from-ticket` ещё нет — тест проверяет только адрес).

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/domain/auth.ts apps/web/src/domain/auth.test.ts apps/web/src/api/types.ts apps/web/src/api/serverTypes.ts apps/web/src/api/httpApi.ts apps/web/src/api/httpApi.test.ts apps/web/src/auth/AuthContext.tsx apps/web/src/auth/deskLogin.test.tsx apps/web/src/pages/login/DeskLoginPage.tsx
git commit -m "feat: консоль переходит на страницу заявки после входа из Service Desk"
```

---

### Задача 13: окно сеанса с номером заявки `?ticket=`

**Files:**
- Modify: `apps/web/src/domain/connect.ts`, `apps/web/src/api/types.ts`, `apps/web/src/api/httpApi.ts`, `apps/web/src/api/mockApi.ts`, `apps/web/src/pages/session/SessionWindowPage.tsx`
- Test: `apps/web/src/domain/connect.test.ts`, `apps/web/src/api/httpApi.test.ts`, `apps/web/src/pages/screens.test.tsx`

- [ ] **Шаг 1: написать падающие тесты**

В конец `src/domain/connect.test.ts` (импорт `ticketFromSearch`, `ticketSessionUrl` из `./connect`):

```ts
describe("сеанс по заявке", () => {
  it("адрес окна сеанса несёт номер заявки", () => {
    expect(ticketSessionUrl("184 220 517", 1024)).toBe("/session/184%20220%20517?ticket=1024");
  });
  it("номер из адреса — только целое 1…999 999 999", () => {
    expect(ticketFromSearch("1024")).toBe(1024);
    for (const bad of [null, "", "0", "01", "abc", "1234567890", "-1", "1.5"]) expect(ticketFromSearch(bad)).toBeNull();
  });
});
```

В `src/api/httpApi.test.ts` в `describe("httpApi: session window", …)` добавить:

```ts
  it("окно по заявке: номер уходит в сервис при открытии сеанса", async () => {
    const { api, calls } = fakeServer({ ...BASE, "GET /sessions": [], "POST /sessions": () => ({ status: 201, data: { ...LIVE, deviceId: "d2", ticket: "1024" } }) });
    const window = await api.getSessionWindow("730 118 442", { ticket: 1024 });
    expect(calls.find((c) => c.url === "/api/sessions")?.body).toEqual({ deviceId: "d2", unattended: true, ticket: "1024" });
    expect(window.ticket?.id).toBe("1024");
  });
```

В `src/pages/screens.test.tsx` в `describe("session window", …)` добавить:

```ts
  it("передаёт номер заявки из адреса при открытии сеанса", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const open = vi.spyOn(api, "getSessionWindow");
    renderSession("/session/730%20118%20442?ticket=1024", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(open).toHaveBeenCalledWith("730 118 442", expect.objectContaining({ ticket: 1024 }));
  });

  it("кривой номер заявки в адресе не передаётся", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const open = vi.spyOn(api, "getSessionWindow");
    renderSession("/session/730%20118%20442?ticket=abc", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(open.mock.calls[0][1]).not.toHaveProperty("ticket");
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/domain/connect.test.ts src/api/httpApi.test.ts src/pages/screens.test.tsx`
Expected: FAIL.

- [ ] **Шаг 3: реализовать**

`src/domain/connect.ts` — после `sessionWindowUrl`:

```ts
/** Окно сеанса, привязанного к заявке Service Desk: номер уйдёт в сервис при открытии сеанса. */
export function ticketSessionUrl(id: string, ticket: number): string {
  return `${sessionWindowUrl(id)}?${new URLSearchParams({ ticket: String(ticket) }).toString()}`;
}

/** Номер заявки из адреса: целое 1…999 999 999, иначе null. */
export function ticketFromSearch(value: string | null): number | null {
  return value !== null && /^[1-9]\d{0,8}$/.test(value) ? Number(value) : null;
}
```

`src/api/types.ts` — в `RemoteApi` строку `getSessionWindow` заменить:

```ts
  /** requestPass: false — пропуск уже передан просмотрщику (карточка «Подключиться»), второй не просить; ticket — номер заявки деска. */
  getSessionWindow(deviceId: string, options?: { readonly requestPass?: boolean; readonly ticket?: number }): Promise<SessionWindow>;
```

`src/api/httpApi.ts`:

```ts
  /** Номер заявки для тела запроса: только если он есть. */
  const ticketField = (ticket: number | undefined) => (ticket ? { ticket: String(ticket) } : {});
```

`startDirect` — добавить параметр `ticket: number | undefined` последним, внутри: `const issued = await issuePass(device.id, { unattended, ...ticketField(ticket) });` и `startSession(device.id, unattended, ticket)`.

```ts
  const startSession = (deviceId: string, unattended: boolean, ticket?: number) =>
    http.post<ServerSession>("/sessions", { deviceId, unattended, ...ticketField(ticket) });

  const openWindow = async (engineId: string, requestPass: boolean, ticket: number | undefined): Promise<SessionWindow> => {
    // …как было, но:
    const direct = wantsPass ? await startDirect(device, unattended, existing, ticket) : null;
    const session = existing ?? direct?.session ?? (await startSession(device.id, unattended, ticket));
    // …остальное без изменений
  };
```

```ts
    getSessionWindow: (deviceId, { requestPass = true, ticket } = {}) => {
      const pending = opening.get(deviceId);
      if (pending) return pending;
      const next = openWindow(deviceId, requestPass, ticket).finally(() => opening.delete(deviceId));
      opening.set(deviceId, next);
      return next;
    },
```

`src/api/mockApi.ts` — `getSessionWindow` заменить:

```ts
    getSessionWindow: async (deviceId, options) => {
      const window = sessionWindowFor(findDevice(deviceId), clock());
      // Сеанс из заявки деска: номер берём из адреса, описание придёт из деска.
      return options?.ticket && !window.ticket
        ? { ...window, ticket: { id: String(options.ticket), title: "Заявка из Service Desk", checklist: [] } }
        : window;
    },
```

`src/pages/session/SessionWindowPage.tsx`:

```ts
import { deviceIdFrom, hasHandoffFor, ticketFromSearch, writeHandoff } from "../../domain/connect";
```

`useSessionWindow` — сигнатура `function useSessionWindow(deviceId: string, isValid: boolean, ticket: number | null): WindowLoad`, вызов:

```ts
    api.getSessionWindow(deviceId, { requestPass: !viewerHasHandoff(deviceId), ...(ticket ? { ticket } : {}) }).then(
```

и зависимости эффекта `[api, deviceId, isValid, ticket]`.

В `SessionWindowPage`:

```ts
  const ticket = ticketFromSearch(params.get("ticket"));
  const state = useSessionWindow(raw, deviceId !== null, ticket);
```

(строку `const [params] = useSearchParams();` поднять выше вызова `useSessionWindow`).

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run src/domain/connect.test.ts src/api/httpApi.test.ts src/pages/screens.test.tsx && npx tsc -b --noEmit`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/domain/connect.ts apps/web/src/domain/connect.test.ts apps/web/src/api/types.ts apps/web/src/api/httpApi.ts apps/web/src/api/httpApi.test.ts apps/web/src/api/mockApi.ts apps/web/src/pages/session/SessionWindowPage.tsx apps/web/src/pages/screens.test.tsx
git commit -m "feat: окно сеанса открывается с номером заявки из адреса"
```

---

### Задача 14: состояние итога в данных сеанса

**Files:**
- Modify: `apps/web/src/domain/sessions.ts`, `apps/web/src/api/serverTypes.ts`, `apps/web/src/api/httpMappers.ts`, `apps/web/src/api/mock/activity.ts`, `apps/web/src/test/serverFixtures.ts`
- Test: `apps/web/src/domain/sessions.test.ts`, `apps/web/src/api/httpMappers.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `src/domain/sessions.test.ts` импорт расширить: `boundLocally, needsTicket, parseTicketInput, ticketLabel`. В конец файла:

```ts
describe("заявка и итог для Service Desk", () => {
  it("номер заявки из ввода инженера", () => {
    expect(parseTicketInput("1024")).toBe(1024);
    expect(parseTicketInput(" №1024 ")).toBe(1024);
    expect(parseTicketInput("#7")).toBe(7);
    for (const bad of ["", "SD-7", "0", "012", "1234567890", "12a"]) expect(parseTicketInput(bad)).toBeNull();
  });

  it("подпись в колонке «Заявка»", () => {
    expect(ticketLabel({ ...base, deskState: "sent", billMinutes: 30 })).toBe("№10482 · 30 мин");
    expect(ticketLabel({ ...base, deskState: "queued" })).toBe("№10482 · ждёт отправки");
    expect(ticketLabel({ ...base, ticket: undefined, deskState: "queued" })).toBe("новая заявка · ждёт отправки");
    expect(ticketLabel({ ...base, deskState: "failed", deskError: "Заявка закрыта" })).toBe("не удалось: Заявка закрыта");
    expect(ticketLabel({ ...base, deskState: "own_account" })).toBe("время не списано: учётка не из Service Desk");
    expect(ticketLabel({ ...base, deskState: "none" })).toBe("№10482");
    expect(ticketLabel({ ...base, ticket: undefined })).toBe("—");
  });

  it("красный сеанс: закончен без номера заявки или деск отказал", () => {
    expect(needsTicket({ ...base, ticket: undefined })).toBe(true);
    expect(needsTicket({ ...base, ticket: "SD-7" })).toBe(true);
    expect(needsTicket({ ...base, deskState: "failed" })).toBe(true);
    expect(needsTicket(base)).toBe(false);
    expect(needsTicket({ ...base, ticket: undefined, live: true })).toBe(false);
    expect(needsTicket({ ...base, ticket: undefined, deskState: "own_account" })).toBe(false);
    expect(needsTicket({ ...base, ticket: undefined, deskState: "queued" })).toBe(false);
    // Подключения не было (клиент отказал) — привязывать нечего.
    expect(needsTicket({ ...base, ticket: undefined, billMinutes: 0 })).toBe(false);
  });

  it("отметка «проверьте время» у урезанных до 240 минут", () => {
    expect(sessionFlags({ ...base, billCapped: true })).toContain("check-time");
    expect(FLAG_LABELS["check-time"]).toBe("проверьте время");
  });

  it("после привязки строка сразу «ждёт отправки», исходная не меняется", () => {
    const red = { ...base, ticket: undefined, deskState: "failed" as const, deskError: "x" };
    expect(boundLocally(red, { ticket: 77 })).toMatchObject({ ticket: "77", deskState: "queued", deskError: undefined });
    expect(boundLocally(red, { create: true })).toMatchObject({ ticket: undefined, deskState: "queued" });
    expect(red.deskState).toBe("failed");
  });
});
```

(`FLAG_LABELS` добавить в импорт.)

В `src/api/httpMappers.test.ts` тест «converts a finished session» заменить:

```ts
  it("converts a finished session", () => {
    expect(toSessionRecord(SESSION, NOW)).toEqual({
      id: "s1", startedAt: NOW - 30 * MIN, durationMin: 20, engineer: "Иван Д.", device: "ACC-PC01", org: ORG.name,
      ticket: "10482", unattended: false, recorded: false, note: "Готово",
      deskState: "sent", billMinutes: 20, billCapped: false,
    });
  });

  it("идущий сеанс помечен live; причина отказа деска переносится", () => {
    expect(toSessionRecord(LIVE, NOW)).toMatchObject({ live: true, deskState: "none" });
    expect(toSessionRecord({ ...SESSION, deskState: "failed", deskError: "Заявка закрыта" }, NOW)).toMatchObject({ deskState: "failed", deskError: "Заявка закрыта" });
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/domain/sessions.test.ts src/api/httpMappers.test.ts`
Expected: FAIL.

- [ ] **Шаг 3: домен**

`src/domain/sessions.ts`:

`SessionRecord` дополнить (поля необязательные — старые тестовые записи остаются верными):

```ts
  /** Сеанс ещё идёт. */
  readonly live?: boolean;
  /** Что с итогом для Service Desk; нет — не отправлялся. */
  readonly deskState?: DeskState;
  /** Почему деск отказал (для failed). */
  readonly deskError?: string;
  /** Сколько минут списано (считает сервис). */
  readonly billMinutes?: number;
  /** Списано 240 минут из большего — «проверьте время». */
  readonly billCapped?: boolean;
```

Перед `interface SessionRecord`:

```ts
/** Итог сеанса для Service Desk (как в сервисе). */
export type DeskState = "none" | "queued" | "sent" | "failed" | "own_account";

/** Привязка к заявке: номер существующей или «создать новую». */
export type TicketTarget = { readonly ticket: number } | { readonly create: true };

/** Номер заявки деска из ввода: 1…999 999 999, можно с «№» или «#». null — не номер. */
export function parseTicketInput(value: string): number | null {
  const match = /^[#№]?\s*([1-9]\d{0,8})$/.exec(value.trim());
  return match ? Number(match[1]) : null;
}

/** Сеанс надо привязать к заявке: закончен, подключение было, итог не ушёл и номера нет (или деск отказал). */
export function needsTicket(session: SessionRecord): boolean {
  if (session.live || session.billMinutes === 0) return false;
  const state = session.deskState ?? "none";
  if (state === "failed") return true;
  return state === "none" && parseTicketInput(session.ticket ?? "") === null;
}

/** Подпись в колонке «Заявка» журнала. */
export function ticketLabel(session: SessionRecord): string {
  const number = session.ticket ? `№${session.ticket}` : "";
  switch (session.deskState ?? "none") {
    case "sent":
      return `${number} · ${session.billMinutes ?? 0} мин`;
    case "queued":
      return `${number || "новая заявка"} · ждёт отправки`;
    case "failed":
      return `не удалось: ${session.deskError ?? "причина неизвестна"}`;
    case "own_account":
      return "время не списано: учётка не из Service Desk";
    default:
      return number || "—";
  }
}

/** Строка журнала сразу после привязки — пока не пришёл ответ деска. Исходная запись не меняется. */
export function boundLocally(session: SessionRecord, target: TicketTarget): SessionRecord {
  return { ...session, deskState: "queued", deskError: undefined, ticket: "ticket" in target ? String(target.ticket) : session.ticket };
}
```

`SessionFlag` и `sessionFlags`, `FLAG_LABELS`, `matchesView`:

```ts
export type SessionFlag = "no-ticket" | "outside-hours" | "night-unattended" | "check-time";

export function sessionFlags(session: SessionRecord): SessionFlag[] {
  const hour = new Date(session.startedAt).getHours();
  const outsideHours = hour < WORK_START_HOUR || hour >= WORK_END_HOUR;
  const flags: SessionFlag[] = [];
  if (needsTicket(session)) flags.push("no-ticket");
  if (outsideHours) flags.push("outside-hours");
  if (outsideHours && session.unattended) flags.push("night-unattended");
  if (session.billCapped) flags.push("check-time");
  return flags;
}

export const FLAG_LABELS: Record<SessionFlag, string> = {
  "no-ticket": "без заявки",
  "outside-hours": "вне рабочих часов",
  "night-unattended": "ночью без присмотра",
  "check-time": "проверьте время",
};
```

В `matchesView` строку `if (view === "no-ticket") return !session.ticket;` заменить на `if (view === "no-ticket") return needsTicket(session);`.

- [ ] **Шаг 4: данные сервиса и преобразование**

`src/api/serverTypes.ts`: `import type { DeskState } from "../domain/sessions";`, в `ServerSession` после `note`:

```ts
  readonly deskState: DeskState;
  readonly deskError: string | null;
  readonly billCapped: boolean;
```

В `ServerOrganization` после `source`: `readonly externalId: string | null;` (понадобится в задаче 19; добавляем сейчас, чтобы поправить данные тестов один раз).

`src/test/serverFixtures.ts`: в `ORG` добавить `externalId: null`, в `ORG_ALWAYS` — `externalId: "11111111-2222-4333-8444-555555555555"`; в `SESSION` — `deskState: "sent", deskError: null, billCapped: false`; в `LIVE` — `deskState: "none"`.

`src/api/httpMappers.ts`, `toSessionRecord`:

```ts
export function toSessionRecord(session: ServerSession, now: number): SessionRecord {
  return {
    id: session.id,
    startedAt: time(session.startedAt),
    durationMin: durationMin(session, now),
    engineer: session.engineerName,
    device: session.deviceName ?? ONE_TIME_PC,
    org: session.organizationName ?? "",
    ticket: session.ticket ?? undefined,
    unattended: false,
    recorded: false,
    note: session.note ?? undefined,
    ...(session.endedAt ? {} : { live: true }),
    deskState: session.deskState,
    ...(session.deskError ? { deskError: session.deskError } : {}),
    ...(session.billMinutes !== null ? { billMinutes: session.billMinutes } : {}),
    billCapped: session.billCapped,
  };
}
```

`src/api/mock/activity.ts`, `sessionsAt` — показать все состояния (поля дописать в конец объектов):
- `s-101`: `deskState: "sent", billMinutes: 15`
- `s-102`: `deskState: "queued", billMinutes: 25`
- `s-104`: `deskState: "failed", deskError: "Заявка №10466 уже закрыта", billMinutes: 10`
- `s-105`: `deskState: "sent", billMinutes: 240, billCapped: true`
- `s-106`: `deskState: "own_account", billMinutes: 10`

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run && npx tsc -b --noEmit`
Expected: PASS (весь пакет: поменялись общие данные тестов).

- [ ] **Шаг 6: коммит**

```bash
git add apps/web/src/domain/sessions.ts apps/web/src/domain/sessions.test.ts apps/web/src/api/serverTypes.ts apps/web/src/api/httpMappers.ts apps/web/src/api/httpMappers.test.ts apps/web/src/api/mock/activity.ts apps/web/src/test/serverFixtures.ts
git commit -m "feat: состояние итога для деска в журнале сеансов консоли"
```

---

### Задача 15: завершение сеанса — минуты считает сервис, текст по источнику учётки

**Files:**
- Modify: `apps/web/src/api/types.ts`, `apps/web/src/api/serverTypes.ts`, `apps/web/src/api/httpMappers.ts`, `apps/web/src/api/httpApi.ts`, `apps/web/src/api/mockApi.ts`, `apps/web/src/api/mock/directory.ts`, `apps/web/src/domain/liveSession.ts`, `apps/web/src/pages/session/SidePanel.tsx`, `apps/web/src/pages/session/SessionWindowPage.tsx`
- Test: `apps/web/src/domain/liveSession.test.ts`, `apps/web/src/api/httpApi.test.ts`, `apps/web/src/api/httpMappers.test.ts`, `apps/web/src/pages/screens.test.tsx`

- [ ] **Шаг 1: написать падающие тесты**

`src/domain/liveSession.test.ts`, в тест `billableMinutes` добавить:

```ts
    // Как в сервисе: больше 240 минут не списываем.
    expect(billableMinutes(5 * 60 * 60 * 1000)).toBe(240);
```

и новый тест (импорт `billingText`, `NOT_BILLED` из `./liveSession`):

```ts
describe("billingText: что будет со временем после сеанса", () => {
  it("учётка из Service Desk — спишем в заявку", () => {
    expect(billingText("service-desk", 15)).toBe("спишем 15 мин в заявку");
  });
  it("своя учётка Remote — время не будет списано", () => {
    expect(billingText("own", 15)).toBe(NOT_BILLED);
    expect(NOT_BILLED).toBe("время не будет списано: учётка не из Service Desk");
  });
});
```

`src/api/httpMappers.test.ts` — в тест `toProfile` (или новый рядом):

```ts
  it("профиль несёт источник учётки; старый сервис без source — своя учётка", () => {
    expect(toProfile({ id: "e1", login: "ivan", name: "Иван Демо", role: "senior", source: "service-desk" }).source).toBe("service-desk");
    expect(toProfile({ id: "e1", login: "ivan", name: "Иван Демо", role: "senior" } as never).source).toBe("own");
  });
```

`src/api/httpApi.test.ts` — у константы `ME` добавить `source: "own"`.

`src/api/httpApi.test.ts`, тест «starts a session when the window opens and ends it with minutes and a note» заменить конец:

```ts
    const ended = await api.endSession("730 118 442", { note: "  Перезапущена служба " });
    expect(calls.at(-1)).toMatchObject({ url: "/api/sessions/s9/end", body: { note: "Перезапущена служба" } });
    expect(ended).toEqual({ sessionId: "s9", deskState: "none" });
```

Во всём файле заменить старые параметры (одна команда):

Run: `cd apps/web && sed -i 's/{ attachSummary: false, resolveTicket: false, note: "" }/{ note: "" }/g' src/api/httpApi.test.ts`

`src/pages/screens.test.tsx`, тест «ends the session through the confirmation dialog» заменить:

```ts
  it("завершает сеанс через окно подтверждения: время спишется в заявку само", async () => {
    const user = userEvent.setup();
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Показать панель справа" }));
    await user.type(screen.getByLabelText(/Заметка/), "Готово");
    expect(screen.queryByRole("checkbox", { name: /Решена/ })).not.toBeInTheDocument();
    expect(screen.getByText(/спишем 15 мин в заявку/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Спишем 15 мин в заявку №10477");
    expect(dialog).toHaveTextContent("Заметка войдёт в комментарий");
    await user.click(within(dialog).getByRole("button", { name: "Продолжить сеанс" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
  });

  it("своя учётка Remote — честно пишем, что время не будет списано", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const own = { ...(await api.getProfile()), source: "own" as const };
    vi.spyOn(api, "getProfile").mockResolvedValue(own);
    vi.spyOn(api, "login").mockResolvedValue(own);
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Показать панель справа" }));
    expect(screen.getByText(/время не будет списано: учётка не из Service Desk/)).toBeInTheDocument();
    expect(screen.queryByText(/спишем \d+ мин в заявку/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Время не будет списано: учётка не из Service Desk");
  });
```

(Профиль в тестах берётся тем же путём, что и в `renderSession`; если он приходит не через `getProfile`/`login` — подменить тот метод, через который `AuthProvider` получает профиль.)

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/domain/liveSession.test.ts src/api/httpApi.test.ts src/pages/screens.test.tsx`
Expected: FAIL.

- [ ] **Шаг 3: реализовать**

Профиль — источник учётки:

- `src/api/types.ts`, `interface Profile` — поле `readonly source: "own" | "service-desk";` (откуда учётка: от этого зависит, спишется ли время в заявку).
- `src/api/serverTypes.ts`, `ServerEngineer` — `readonly source?: "own" | "service-desk";` (старый сервис поля не отдаёт).
- `src/api/httpMappers.ts`:

```ts
export function toProfile({ name, login, role, source }: ServerEngineer): Profile {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word[0].toUpperCase()).join("") || "?";
  return { name, firstName: words[0] ?? name, initials, login, role, source: source === "service-desk" ? "service-desk" : "own" };
}
```

- `src/api/mock/directory.ts`: `DEMO_PROFILE` — добавить `source: "service-desk"` (демо показывает поведение учётки из деска). Прочие места, где `Profile` собирается вручную, найдёт `npx tsc -b --noEmit`.

`src/domain/liveSession.ts`:

```ts
/** Текст для учётки не из деска: её время в заявку не уходит. */
export const NOT_BILLED = "время не будет списано: учётка не из Service Desk";

/** Что будет со временем после сеанса — по источнику учётки инженера. */
export function billingText(source: "own" | "service-desk", minutes: number): string {
  return source === "service-desk" ? `спишем ${minutes} мин в заявку` : NOT_BILLED;
}

/** Больше стольких минут в заявку не списывается (как в сервисе). */
export const BILL_CAP_MIN = 240;

/** Сколько минут спишется в заявку: вверх до шага, не меньше шага и не больше 240. */
export function billableMinutes(elapsedMs: number, step = 5): number {
  const minutes = Math.max(0, elapsedMs) / 60_000;
  return Math.min(BILL_CAP_MIN, Math.max(step, Math.ceil(minutes / step) * step));
}
```

`src/api/types.ts`: импорт `DeskState`, `TicketTarget` из `../domain/sessions`; `EndSessionOptions` заменить:

```ts
/** Минуты считает сервис; от консоли — только заметка инженера. */
export interface EndSessionOptions {
  readonly note: string;
}

/** Что сервис ответил на завершение: сеанс и что будет с итогом для деска. */
export interface EndedSession {
  readonly sessionId: string;
  readonly deskState: DeskState;
}
```

и в `RemoteApi`: `endSession(deviceId: string, options: EndSessionOptions): Promise<EndedSession>;`.

`src/api/httpApi.ts`, `endSession`:

```ts
    endSession: async (deviceId, { note }) => {
      let sessionId = openSessions.get(deviceId);
      if (!sessionId) {
        const [engineer, { device }] = await Promise.all([me(), locate(deviceId)]);
        sessionId = (await findOwnOpenSession(device.id, engineer.id))?.id;
      }
      if (!sessionId) throw new ApiError(409, "Открытый сеанс не найден");
      let ended: ServerSession;
      try {
        ended = await http.post<ServerSession>(`/sessions/${seg(sessionId)}/end`, { note: note.trim() || undefined });
      } catch (error) {
        // Сеанс уже закончен или его нет — запомненный id больше не нужен.
        if (error instanceof ApiError && (error.status === 404 || error.status === 409)) openSessions.delete(deviceId);
        throw error;
      }
      openSessions.delete(deviceId);
      return { sessionId: ended.id, deskState: ended.deskState };
    },
```

`src/api/mockApi.ts`, `endSession`:

```ts
    endSession: async (deviceId) => {
      const device = findDevice(deviceId);
      // Как у сервиса для учётки из деска: с заявкой — в очередь, без — ждёт привязки.
      return { sessionId: `mock-${device.id}`, deskState: device.ticket ? "queued" : "none" };
    },
```

`src/pages/session/SidePanel.tsx`:
- удалить `interface EndChoices`, поля `choices`/`onChoices` из `TicketProps`, их деструктуризацию в `TicketTab` и константу `CHECK`, если она больше нигде не нужна (проверить поиском);
- `<fieldset …>` «При завершении:» (с тремя галочками) заменить:

```tsx
      <p className="border-t border-gray-100 pt-3 text-[13px] text-ink-muted">
        {source === "service-desk"
          ? `При завершении ${billingText(source, billableMinutes(elapsedMs))} и оставим в ней комментарий — его увидит клиент. Статус заявки меняется только в Service Desk.`
          : `При завершении ${NOT_BILLED}.`}
      </p>
```

где `const source = useAuth().profile?.source ?? "own";` в начале `TicketTab` (импорт `useAuth` из `../../auth/AuthContext`, `billingText`, `NOT_BILLED` — из `../../domain/liveSession`).

- `SidePanelProps`/`SidePanel` — убрать передачу `choices`, `onChoices`.

`src/pages/session/SessionWindowPage.tsx`:
- импорт: `import { SidePanel, type SideTab } from "./SidePanel";`;
- `EndDialogProps` — убрать `choices`, добавить:

```ts
  /** Сеанс закончен без заявки: предложить привязать (id сеанса в сервисе). */
  readonly onUnbound: (sessionId: string) => void;
```

- `endLines`:

```ts
function endLines({ data, adHoc, minutes, note, source }: Pick<EndDialogProps, "data" | "adHoc" | "minutes" | "note"> & { source: "own" | "service-desk" }): string[] {
  if (adHoc) return ["Компьютера нет в системе — сеанс не попадёт в журнал"];
  if (source !== "service-desk") return ["Время не будет списано: учётка не из Service Desk"];
  if (!data.ticket) return ["Сеанс без заявки — после завершения предложим привязать его к заявке"];
  const lines = [`Спишем ${minutes} мин в заявку №${data.ticket.id} и оставим комментарий, его увидит клиент`, note.trim() && "Заметка войдёт в комментарий"];
  return lines.filter((line): line is string => Boolean(line));
}
```

  В `EndDialog`: `const source = useAuth().profile?.source ?? "own";` и вызов `endLines({ ...props, source })` вместо `endLines(props)`.

- в `EndDialog` деструктуризацию поправить (`const { data, adHoc, note, onClose, onLeave, onUnbound } = props;`), `finish`:

```ts
  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      if (adHoc) {
        onLeave();
        navigate("/");
        return;
      }
      const ended = await api.endSession(data.deviceId, { note });
      onLeave();
      if (ended.deskState === "none") onUnbound(ended.sessionId);
      else navigate("/sessions");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };
```

- в `SessionView` удалить `const [choices, setChoices] = …`, у `<SidePanel …>` убрать `choices={choices} onChoices={setChoices}`, у `<EndDialog …>` убрать `choices={choices}` и временно передать `onUnbound={() => undefined}` (окно привязки — задача 17).

- [ ] **Шаг 4: убедиться, что тесты и типы проходят**

Run: `cd apps/web && npx vitest run && npx tsc -b --noEmit`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/api/types.ts apps/web/src/api/httpApi.ts apps/web/src/api/httpApi.test.ts apps/web/src/api/mockApi.ts apps/web/src/domain/liveSession.ts apps/web/src/domain/liveSession.test.ts apps/web/src/pages/session/SidePanel.tsx apps/web/src/pages/session/SessionWindowPage.tsx apps/web/src/pages/screens.test.tsx
git commit -m "feat: время сеанса списывается без галочек, минуты считает сервис"
```

---

### Задача 16: окно «Привязать к заявке» и метод API

**Files:**
- Create: `apps/web/src/pages/BindTicketModal.tsx`
- Modify: `apps/web/src/api/types.ts`, `apps/web/src/api/httpApi.ts`, `apps/web/src/api/mockApi.ts`
- Test: `apps/web/src/pages/bindTicket.test.tsx`, `apps/web/src/api/httpApi.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `src/api/httpApi.test.ts` новый блок:

```ts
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
```

`src/pages/bindTicket.test.tsx`:

```tsx
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../api/http";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";
import { BindTicketModal } from "./BindTicketModal";

function setup() {
  const api = createMockApi(() => FIXED_NOW);
  const bind = vi.spyOn(api, "bindSessionTicket").mockResolvedValue(undefined);
  const onDone = vi.fn();
  const onLater = vi.fn();
  renderWithApi(<BindTicketModal sessionId="s-77" device="БУХ-03" onDone={onDone} onLater={onLater} />, { api });
  return { bind, onDone, onLater, user: userEvent.setup() };
}

describe("окно «Привязать к заявке»", () => {
  it("номер заявки — привязка и закрытие", async () => {
    const { bind, onDone, user } = setup();
    expect(screen.getByRole("dialog", { name: "Привязать к заявке" })).toHaveTextContent("БУХ-03");
    await user.type(screen.getByLabelText("Номер заявки"), "№1024");
    await user.click(screen.getByRole("button", { name: "Привязать" }));
    expect(bind).toHaveBeenCalledWith("s-77", { ticket: 1024 });
    expect(onDone).toHaveBeenCalledWith({ ticket: 1024 });
  });

  it("не номер — подсказка, запроса нет", async () => {
    const { bind, user } = setup();
    await user.type(screen.getByLabelText("Номер заявки"), "SD-7");
    await user.click(screen.getByRole("button", { name: "Привязать" }));
    expect(screen.getByRole("alert")).toHaveTextContent("только цифры");
    expect(bind).not.toHaveBeenCalled();
  });

  it("«Создать заявку» — в деске появится новая заявка", async () => {
    const { bind, onDone, user } = setup();
    await user.click(screen.getByRole("button", { name: "Создать заявку" }));
    expect(bind).toHaveBeenCalledWith("s-77", { create: true });
    expect(onDone).toHaveBeenCalledWith({ create: true });
  });

  it("отказ сервиса показывается, окно остаётся", async () => {
    const { bind, onDone, user } = setup();
    bind.mockRejectedValue(new ApiError(409, "Учётка инженера не из Service Desk — время в заявку не списать"));
    await user.click(screen.getByRole("button", { name: "Создать заявку" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("не из Service Desk");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("«Позже» — без запроса", async () => {
    const { bind, onLater, user } = setup();
    await user.click(screen.getByRole("button", { name: "Позже" }));
    expect(onLater).toHaveBeenCalled();
    expect(bind).not.toHaveBeenCalled();
  });
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/pages/bindTicket.test.tsx src/api/httpApi.test.ts`
Expected: FAIL.

- [ ] **Шаг 3: API**

`src/api/types.ts` — в `RemoteApi` после `endSession`:

```ts
  /** Привязать закрытый сеанс к заявке Service Desk: номер существующей или «создать заявку». */
  bindSessionTicket(sessionId: string, target: TicketTarget): Promise<void>;
```

`src/api/httpApi.ts` — после `endSession`:

```ts
    bindSessionTicket: async (sessionId, target) => {
      await http.post(`/sessions/${seg(sessionId)}/ticket`, target);
    },
```

`src/api/mockApi.ts`:

```ts
import { boundLocally } from "../domain/sessions";
```

в начале `createMockApi`:

```ts
  /** Привязки к заявкам в тестовой реализации — в памяти. */
  let bound: ReadonlyMap<string, Parameters<typeof boundLocally>[1]> = new Map();
  const sessionsNow = () => sessionsAt(clock()).map((s) => (bound.has(s.id) ? boundLocally(s, bound.get(s.id)!) : s));
```

`listSessions: async () => sessionsNow(),` и метод:

```ts
    bindSessionTicket: async (sessionId, target) => {
      if (!sessionId.startsWith("mock-") && !sessionsAt(clock()).some((s) => s.id === sessionId)) throw new ApiError(404, "Сеанс не найден");
      bound = new Map([...bound, [sessionId, target]]);
    },
```

(в `getRecording` оставить `sessionsAt(clock())`.)

- [ ] **Шаг 4: окно**

`src/pages/BindTicketModal.tsx`:

```tsx
import { useId, useState, type FormEvent } from "react";
import { useApi } from "../api/ApiContext";
import { parseTicketInput, type TicketTarget } from "../domain/sessions";
import { Button } from "../ui/Button";
import { ErrorText, TextField, errorMessage } from "../ui/Field";
import { Modal } from "../ui/Modal";

interface BindTicketModalProps {
  readonly sessionId: string;
  /** Имя ПК — чтобы инженер понял, о каком сеансе речь. */
  readonly device: string;
  /** Сервис принял привязку: итог ушёл в очередь для Service Desk. */
  readonly onDone: (target: TicketTarget) => void;
  /** «Позже» или закрытие: сеанс останется красным в журнале, привязать можно оттуда. */
  readonly onLater: () => void;
}

const BAD_NUMBER = "Введите номер заявки — только цифры, например 1024";

/** Окно «Привязать к заявке»: номер существующей заявки или «Создать заявку» в Service Desk. */
export function BindTicketModal({ sessionId, device, onDone, onLater }: BindTicketModalProps) {
  const api = useApi();
  const formId = useId();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (target: TicketTarget) => {
    setBusy(true);
    setError("");
    try {
      await api.bindSessionTicket(sessionId, target);
      onDone(target);
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const ticket = parseTicketInput(value);
    if (ticket === null) return setError(BAD_NUMBER);
    void send({ ticket });
  };

  return (
    <Modal
      title="Привязать к заявке"
      onClose={busy ? () => undefined : onLater}
      footer={
        <>
          <Button onClick={onLater} disabled={busy}>
            Позже
          </Button>
          <Button onClick={() => void send({ create: true })} disabled={busy}>
            Создать заявку
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={busy}>
            {busy ? "Отправляем…" : "Привязать"}
          </Button>
        </>
      }
    >
      <p className="text-sm text-ink-muted">
        Сеанс с {device} прошёл без заявки. Укажите её номер — время спишется в неё, а в заявке появится комментарий, видимый клиенту. Или создайте новую заявку в Service Desk.
      </p>
      <form id={formId} onSubmit={submit}>
        <TextField
          label="Номер заявки"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Например, 1024"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError("");
          }}
        />
      </form>
      <ErrorText>{error}</ErrorText>
    </Modal>
  );
}
```

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run src/pages/bindTicket.test.tsx src/api && npx tsc -b --noEmit`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add apps/web/src/pages/BindTicketModal.tsx apps/web/src/pages/bindTicket.test.tsx apps/web/src/api/types.ts apps/web/src/api/httpApi.ts apps/web/src/api/httpApi.test.ts apps/web/src/api/mockApi.ts
git commit -m "feat: окно «Привязать к заявке» в консоли"
```

---

### Задача 17: окно привязки сразу после сеанса без заявки

**Files:**
- Modify: `apps/web/src/pages/session/SessionWindowPage.tsx`
- Test: `apps/web/src/pages/screens.test.tsx`

- [ ] **Шаг 1: написать падающие тесты**

В `src/pages/screens.test.tsx` в `describe("session window", …)`:

```ts
  it("сеанс без заявки: после завершения — окно привязки, потом журнал", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "endSession").mockResolvedValue({ sessionId: "s-77", deskState: "none" });
    const bind = vi.spyOn(api, "bindSessionTicket").mockResolvedValue(undefined);
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    const dialog = await screen.findByRole("dialog", { name: "Привязать к заявке" });
    await user.type(within(dialog).getByLabelText("Номер заявки"), "1024");
    await user.click(within(dialog).getByRole("button", { name: "Привязать" }));
    expect(bind).toHaveBeenCalledWith("s-77", { ticket: 1024 });
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
  });

  it("окно привязки можно закрыть «Позже» — сеанс останется красным в журнале", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "endSession").mockResolvedValue({ sessionId: "s-78", deskState: "none" });
    const bind = vi.spyOn(api, "bindSessionTicket");
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    await user.click(within(await screen.findByRole("dialog", { name: "Привязать к заявке" })).getByRole("button", { name: "Позже" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
    expect(bind).not.toHaveBeenCalled();
  });

  it("своя учётка Remote — окна привязки нет, сразу журнал", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    vi.spyOn(api, "endSession").mockResolvedValue({ sessionId: "s-79", deskState: "own_account" });
    renderSession("/session/730%20118%20442", api);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    await user.click(screen.getByRole("button", { name: "Завершить сеанс" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Завершить" }));
    expect(await screen.findByText("Журнал открыт")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Привязать к заявке" })).not.toBeInTheDocument();
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/pages/screens.test.tsx`
Expected: FAIL — окна привязки нет.

- [ ] **Шаг 3: реализовать**

В `src/pages/session/SessionWindowPage.tsx`:

```ts
import { BindTicketModal } from "../BindTicketModal";
```

В `SessionView`:

```ts
  const navigate = useNavigate();
  /** id сеанса, закрытого без заявки: показываем окно привязки. */
  const [unbound, setUnbound] = useState<string | null>(null);
```

(хуки — до любого раннего `return`, урок §10 conventions.md.)

У `<EndDialog …>` вместо временного `onUnbound={() => undefined}`:

```tsx
          onUnbound={(sessionId) => {
            setEnding(false);
            setUnbound(sessionId);
          }}
```

Перед закрывающим `</div>` корня `SessionView`:

```tsx
      {unbound && <BindTicketModal sessionId={unbound} device={data.name} onDone={() => navigate("/sessions")} onLater={() => navigate("/sessions")} />}
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run src/pages/screens.test.tsx && npx tsc -b --noEmit`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/pages/session/SessionWindowPage.tsx apps/web/src/pages/screens.test.tsx
git commit -m "feat: после сеанса без заявки консоль предлагает привязать его"
```

---

### Задача 18: журнал сеансов — колонка заявки и привязка позже

**Files:**
- Modify: `apps/web/src/pages/SessionsPage.tsx`
- Test: `apps/web/src/pages/sessionsBind.test.tsx`

- [ ] **Шаг 1: написать падающий тест**

`src/pages/sessionsBind.test.tsx`:

```tsx
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";
import { createMockApi } from "../api/mockApi";
import { FIXED_NOW, renderWithApi } from "../test/render";

const row = (device: RegExp) => screen.getAllByRole("row").find((r) => device.test(r.textContent ?? "")) as HTMLElement;

describe("журнал сеансов: заявка и итог для Service Desk", () => {
  it("колонка заявки показывает, что с итогом", async () => {
    renderWithApi(<App />, { route: "/sessions" });
    await screen.findByRole("region", { name: "Сеансы" });
    expect(row(/ACC-PC01.*Сегодня 10:28|Сегодня 10:28.*ACC-PC01/)).toHaveTextContent("№10482 · 15 мин");
    expect(row(/REG-01/)).toHaveTextContent("№10490 · ждёт отправки");
    expect(row(/NAS-01/)).toHaveTextContent("не удалось: Заявка №10466 уже закрыта");
    expect(row(/SRV-LAB/)).toHaveTextContent("время не списано: учётка не из Service Desk");
  });

  it("урезанный до 240 минут сеанс помечен «проверьте время»", async () => {
    renderWithApi(<App />, { route: "/sessions" });
    await screen.findByRole("region", { name: "Сеансы" });
    expect(screen.getByText(/проверьте время/)).toBeInTheDocument();
  });

  it("красный сеанс привязывается к заявке из журнала", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const bind = vi.spyOn(api, "bindSessionTicket");
    renderWithApi(<App />, { route: "/sessions", api });
    await screen.findByRole("region", { name: "Сеансы" });
    await user.click(within(row(/SRV-1C/)).getByRole("button", { name: /Привязать к заявке/ }));
    const dialog = screen.getByRole("dialog", { name: "Привязать к заявке" });
    await user.type(within(dialog).getByLabelText("Номер заявки"), "1024");
    await user.click(within(dialog).getByRole("button", { name: "Привязать" }));
    expect(bind).toHaveBeenCalledWith("s-103", { ticket: 1024 });
    expect(await within(row(/SRV-1C/)).findByText("№1024 · ждёт отправки")).toBeInTheDocument();
    expect(within(row(/SRV-1C/)).queryByRole("button", { name: /Привязать к заявке/ })).not.toBeInTheDocument();
  });

  it("у сеанса с отказом деска тоже есть кнопка «Привязать к заявке»", async () => {
    renderWithApi(<App />, { route: "/sessions" });
    await screen.findByRole("region", { name: "Сеансы" });
    expect(within(row(/NAS-01/)).getByRole("button", { name: /Привязать к заявке/ })).toBeInTheDocument();
    expect(within(row(/REG-01/)).queryByRole("button", { name: /Привязать к заявке/ })).not.toBeInTheDocument();
  });
});
```

(Если устройство `ACC-PC01` встречается в двух строках, `row` берёт первую по порядку сортировки «новые сверху» — это сеанс s-101 «Сегодня 10:28»; при иной сортировке поправить выбор строки на `whenLabel`.)

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd apps/web && npx vitest run src/pages/sessionsBind.test.tsx`
Expected: FAIL.

- [ ] **Шаг 3: реализовать**

`src/pages/SessionsPage.tsx`:

Импорты:

```ts
import { boundLocally, FLAG_LABELS, filterSessions, matchesView, needsTicket, type SessionView, formatDuration, sessionFlags, sessionStats, sessionsToCsv, ticketLabel, whenLabel, type SessionRecord, type TicketTarget } from "../domain/sessions";
import { BindTicketModal } from "./BindTicketModal";
```

`SessionRow` — пропсы и ячейка заявки:

```tsx
function SessionRow({ session, now, selected, onWatch, onBind }: { session: SessionRecord; now: number; selected: boolean; onWatch: () => void; onBind: () => void }) {
  const flags = sessionFlags(session);
  const bad = flags.length > 0;
  const unbound = needsTicket(session);
  return (
    <tr className={`${selected ? "bg-brand-soft/60" : bad ? "bg-red-50/60" : ""}`}>
      {/* …ячейки «Когда», «Инженер», «Компьютер» без изменений… */}
      <td>
        <span className={unbound ? "text-red-800" : session.deskState === "own_account" ? "text-ink-muted" : ""}>{ticketLabel(session)}</span>
        {unbound && (
          <button
            type="button"
            onClick={onBind}
            aria-label={`Привязать к заявке: ${session.device} ${whenLabel(session.startedAt, now)}`}
            className="ml-2 text-xs font-semibold text-brand-dark hover:text-brand-darker"
          >
            Привязать к заявке
          </button>
        )}
      </td>
      {/* …остальные ячейки без изменений… */}
    </tr>
  );
}
```

В `SessionsView`:

```ts
  /** Привязанные в этой вкладке сеансы — «ждёт отправки» до ответа деска (исходный список не меняем). */
  const [bound, setBound] = useState<ReadonlyMap<string, TicketTarget>>(new Map());
  const [binding, setBinding] = useState<SessionRecord | null>(null);
  const current = useMemo(() => sessions.map((s) => (bound.has(s.id) ? boundLocally(s, bound.get(s.id) as TicketTarget) : s)), [sessions, bound]);
```

Во всех местах `SessionsView`, где используется `sessions` (`engineers`, `orgs`, `filterSessions(...)`), заменить на `current`.

В `rows.map(...)` передать `onBind={() => setBinding(session)}`.

В конец фрагмента `SessionsView` (перед `</>`):

```tsx
      {binding && (
        <BindTicketModal
          sessionId={binding.id}
          device={binding.device}
          onDone={(target) => {
            setBound(new Map([...bound, [binding.id, target]]));
            setStatus("Сеанс отправлен в Service Desk — время спишется, когда деск ответит");
            setBinding(null);
          }}
          onLater={() => setBinding(null)}
        />
      )}
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run src/pages && npx tsc -b --noEmit`
Expected: PASS (в том числе `sessionsView.test.tsx`, `sorting.test.tsx`).

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/pages/SessionsPage.tsx apps/web/src/pages/sessionsBind.test.tsx
git commit -m "feat: журнал сеансов показывает итог для деска и привязку к заявке"
```

---

### Задача 19: страница «Подключение по заявке» `/from-ticket`

**Files:**
- Create: `apps/web/src/domain/fromTicket.ts`, `apps/web/src/pages/FromTicketPage.tsx`
- Modify: `apps/web/src/api/types.ts`, `apps/web/src/api/httpApi.ts`, `apps/web/src/api/mockApi.ts`, `apps/web/src/App.tsx`
- Test: `apps/web/src/domain/fromTicket.test.ts`, `apps/web/src/api/httpApi.test.ts`, `apps/web/src/pages/fromTicket.test.tsx`

- [ ] **Шаг 1: написать падающие тесты**

`src/domain/fromTicket.test.ts`:

```ts
import { readTicketLink } from "./fromTicket";

const COMPANY = "11111111-2222-4333-8444-555555555555";

describe("readTicketLink: ссылка из заявки", () => {
  it("номер и uuid клиента", () => {
    expect(readTicketLink(new URLSearchParams(`ticket=1024&company=${COMPANY}`))).toEqual({ ticket: 1024, company: COMPANY });
  });
  it("заявка без клиента — только номер, company: null", () => {
    expect(readTicketLink(new URLSearchParams("ticket=1024"))).toEqual({ ticket: 1024, company: null });
  });
  it.each([["без номера", `company=${COMPANY}`], ["номер не число", `ticket=x&company=${COMPANY}`], ["клиент не uuid", "ticket=1024&company=abc"], ["пустой клиент", "ticket=1024&company="], ["пусто", ""]])(
    "повреждённая ссылка (%s) — null",
    (_title, search) => {
      expect(readTicketLink(new URLSearchParams(search))).toBeNull();
    },
  );
});
```

В `src/api/httpApi.test.ts` новый блок (импорт `ORG_ALWAYS` из фикстур добавить):

```ts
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
```

`src/pages/fromTicket.test.tsx`:

```tsx
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { App } from "../App";
import { MOCK_DESK_COMPANY } from "../api/mockApi";
import { renderWithApi } from "../test/render";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

const open = (search: string) =>
  renderWithApi(
    <>
      <App />
      <LocationProbe />
    </>,
    { route: `/from-ticket?${search}` },
  );

describe("страница «Подключение по заявке»", () => {
  it("показывает заявку, клиента и его компьютеры; подключение несёт номер заявки", async () => {
    const user = userEvent.setup();
    open(`ticket=1024&company=${MOCK_DESK_COMPANY}`);
    const card = await screen.findByRole("region", { name: "Заявка №1024 · ООО «Пример»" });
    await user.click(within(card).getByRole("button", { name: "Подключиться: SRV-1C" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=1024");
  });

  it("клиента ещё нет в Remote — объяснение и все компьютеры по кнопке, номер заявки сохраняется", async () => {
    const user = userEvent.setup();
    open("ticket=2048&company=99999999-2222-4333-8444-555555555555");
    expect(await screen.findByText("Клиент заявки ещё не появился в Remote")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Показать все компьютеры" }));
    await user.click(await screen.findByRole("button", { name: "Подключиться: SRV-1C" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=2048");
  });

  it("заявка без клиента — номер заявки и сразу все компьютеры, подключение привязано к заявке", async () => {
    const user = userEvent.setup();
    open("ticket=77");
    expect(await screen.findByRole("region", { name: "Заявка №77" })).toHaveTextContent("У заявки нет клиента");
    expect(screen.queryByRole("button", { name: "Показать все компьютеры" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Подключиться: SRV-1C" }));
    expect(screen.getByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=77");
  });

  it("повреждённая ссылка — понятная ошибка", async () => {
    open("ticket=abc");
    expect(await screen.findByRole("alert")).toHaveTextContent("Ссылка из заявки повреждена");
  });
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/domain/fromTicket.test.ts src/api/httpApi.test.ts src/pages/fromTicket.test.tsx`
Expected: FAIL.

- [ ] **Шаг 3: домен и API**

`src/domain/fromTicket.ts`:

```ts
import { ticketFromSearch } from "./connect";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ссылка из заявки Service Desk: номер заявки и (если у заявки есть клиент) uuid клиента в деске. */
export interface TicketLink {
  readonly ticket: number;
  readonly company: string | null;
}

/** Параметры страницы /from-ticket; null — ссылка повреждена (клиент указан, но не uuid — тоже повреждена). */
export function readTicketLink(search: URLSearchParams): TicketLink | null {
  const ticket = ticketFromSearch(search.get("ticket"));
  if (ticket === null) return null;
  const company = search.get("company");
  if (company === null) return { ticket, company: null };
  return UUID.test(company) ? { ticket, company } : null;
}
```

`src/api/types.ts`:

```ts
/** Клиент заявки Service Desk в Remote. */
export interface TicketClient {
  /** null — клиент ещё не пришёл из деска (или удалён). */
  readonly organization: OrgRef | null;
  /** Компьютеры клиента; пусто, если клиента нет. */
  readonly devices: readonly Device[];
}
```

и в `RemoteApi` после `listOrgSummaries`:

```ts
  /** Клиент заявки по uuid клиента в деске и его компьютеры (страница «Подключение по заявке»). */
  getTicketClient(companyId: string): Promise<TicketClient>;
```

`src/api/httpApi.ts`:

```ts
    getTicketClient: async (companyId) => {
      const [deviceList, orgs, sessions] = await Promise.all([devices(), organizations(), http.get<ServerSession[]>("/sessions", { limit: PAGE })]);
      const wanted = companyId.toLowerCase();
      const org = orgs.find((o) => o.source === "service-desk" && !o.archived && o.externalId?.toLowerCase() === wanted);
      if (!org) return { organization: null, devices: [] };
      const busy = new Set(sessions.filter(isOpen).map((s) => s.deviceId));
      return {
        organization: { id: org.id, name: org.name },
        devices: deviceList.filter((d) => d.organizationId === org.id).map((d) => toDevice(d, org, busy.has(d.id))),
      };
    },
```

`src/api/mockApi.ts`:

```ts
import { toDevice } from "./mock/devices"; // уже импортирован — проверить
/** Тестовый uuid клиента в деске: это первая тестовая организация. */
export const MOCK_DESK_COMPANY = "00000000-0000-4000-8000-000000000001";
```

метод:

```ts
    getTicketClient: async (companyId) => {
      const org = SEED_ORGS[0];
      if (companyId.toLowerCase() !== MOCK_DESK_COMPANY) return { organization: null, devices: [] };
      return { organization: { id: org.id, name: org.name }, devices: devicesNow().filter((d) => d.org === org.name).map(toDevice) };
    },
```

- [ ] **Шаг 4: страница и маршрут**

`src/pages/FromTicketPage.tsx`:

```tsx
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import type { TicketClient } from "../api/types";
import { ticketSessionUrl } from "../domain/connect";
import { deviceAction, type Device } from "../domain/devices";
import { readTicketLink, type TicketLink } from "../domain/fromTicket";
import { PageTitle } from "../layout/PageTitle";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { StateView } from "../ui/StateView";
import { NEEDS_SERVICE } from "./common";

const SUBTITLE = "Подключение привязано к заявке: после сеанса время и комментарий уйдут в неё сами.";

/** Страница из кнопки «Подключиться» в заявке Service Desk: компьютеры клиента заявки. */
export function FromTicketPage() {
  const [params] = useSearchParams();
  const link = readTicketLink(params);
  return (
    <>
      <PageTitle title="Подключение по заявке" subtitle={SUBTITLE} />
      {link ? <TicketClientView link={link} /> : <BadLink />}
    </>
  );
}

function BadLink() {
  return (
    <Card>
      <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
        Ссылка из заявки повреждена — откройте её из Service Desk ещё раз.
      </p>
      <Link to="/devices" className="self-start text-sm font-semibold text-brand-darker hover:underline">
        Все компьютеры
      </Link>
    </Card>
  );
}

function TicketClientView({ link }: { link: TicketLink }) {
  if (link.company === null) return <NoClientCard ticket={link.ticket} />;
  return <KnownClientView ticket={link.ticket} company={link.company} />;
}

/** У заявки нет клиента: номер заявки и все компьютеры — подключение всё равно привязано к заявке. */
function NoClientCard({ ticket }: { ticket: number }) {
  const title = `Заявка №${ticket}`;
  return (
    <Card title={title} label={title}>
      <p className="text-[13px] text-ink-muted">У заявки нет клиента — выберите компьютер из всех.</p>
      <AllDevices ticket={ticket} />
    </Card>
  );
}

function KnownClientView({ ticket, company }: { ticket: number; company: string }) {
  const state = useLoad((api) => api.getTicketClient(company), [company]);
  return <StateView state={state}>{(client) => <ClientCard link={{ ticket, company }} client={client} />}</StateView>;
}

function ClientCard({ link, client }: { link: TicketLink; client: TicketClient }) {
  const [showAll, setShowAll] = useState(false);
  if (!client.organization) {
    return (
      <Card title={`Заявка №${link.ticket}`} label={`Заявка №${link.ticket}`}>
        <p className="text-sm">Клиент заявки ещё не появился в Remote</p>
        <p className="text-[13px] text-ink-muted">Он придёт из Service Desk при следующем обмене. Пока можно выбрать компьютер из всех — подключение всё равно будет привязано к заявке.</p>
        {showAll ? (
          <AllDevices ticket={link.ticket} />
        ) : (
          <button type="button" onClick={() => setShowAll(true)} className="self-start text-sm font-semibold text-brand-darker hover:underline">
            Показать все компьютеры
          </button>
        )}
      </Card>
    );
  }
  const title = `Заявка №${link.ticket} · ${client.organization.name}`;
  return (
    <Card title={title} label={title}>
      <TicketDevices devices={client.devices} ticket={link.ticket} />
    </Card>
  );
}

function AllDevices({ ticket }: { ticket: number }) {
  const state = useLoad((api) => api.listDevices());
  return <StateView state={state}>{(devices) => <TicketDevices devices={devices} ticket={ticket} />}</StateView>;
}

function TicketDevices({ devices, ticket }: { devices: readonly Device[]; ticket: number }) {
  const navigate = useNavigate();
  if (devices.length === 0) return <p className="text-[13px] text-ink-muted">У клиента пока нет компьютеров в Remote.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line-soft">
      {devices.map((device) => {
        const offline = deviceAction(device) === "wake";
        return (
          <li key={device.id} className="flex items-center gap-2.5 py-2 text-[13px]">
            <span className={`h-2 w-2 flex-none rounded-full ${device.online ? "bg-emerald-500" : "bg-gray-300"}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{device.name}</b>
              <span className="block truncate text-xs text-ink-muted">
                {device.org} · {device.user} · {device.online ? "в сети" : "не в сети"}
              </span>
            </span>
            <Button
              variant="primary"
              className="min-h-[30px] px-2.5 text-xs"
              disabled={offline}
              title={offline ? NEEDS_SERVICE : undefined}
              aria-label={`Подключиться: ${device.name}`}
              onClick={() => navigate(ticketSessionUrl(device.id, ticket))}
            >
              Подключиться
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
```

`src/App.tsx`: `import { FromTicketPage } from "./pages/FromTicketPage";` и внутри `<Route element={<AppLayout />}>` после `quick`:

```tsx
              {/* Из кнопки «Подключиться» в заявке Service Desk: /from-ticket?ticket=…[&company=…] */}
              <Route path="from-ticket" element={<FromTicketPage />} />
```

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run && npx tsc -b --noEmit`
Expected: PASS. Если тест «показывает заявку…» падает на `disabled` у SRV-1C — проверить в `api/mock/devices.ts`, что SRV-1C в сети и не занят (`online: true, busy: false`), а `deviceAction` для него не `wake`.

- [ ] **Шаг 6: коммит**

```bash
git add apps/web/src/domain/fromTicket.ts apps/web/src/domain/fromTicket.test.ts apps/web/src/pages/FromTicketPage.tsx apps/web/src/pages/fromTicket.test.tsx apps/web/src/api/types.ts apps/web/src/api/httpApi.ts apps/web/src/api/httpApi.test.ts apps/web/src/api/mockApi.ts apps/web/src/App.tsx
git commit -m "feat: страница «Подключение по заявке» в консоли"
```

---

### Задача 20: договор API, общая проверка и ревью

**Files:**
- Modify: `docs/specs/2026-12-14-remote-service-api.md`

- [ ] **Шаг 1: договор API**

В `docs/specs/2026-12-14-remote-service-api.md`:
- строку `POST /sessions/:id/end` заменить: тело `{ note? }`; ответ `Session`; минуты считает сервер (вверх до 5, не меньше 5, не больше 240 — тогда `billCapped: true`); с заявкой и учёткой из деска — итог `session.finished` в очередь (`deskState: queued`), учётка `own` — `own_account`, без номера заявки — `none`; `billMinutes` из тела игнорируется; автозакрытие через 12 часов в деск не шлёт — `failed`, `deskError` «Сеанс закрыт автоматически — проверьте время», `billCapped: true`;
- добавить строку `POST /sessions/:id/ticket` — тело `{ ticket: число }` или `{ create: true }`; `Session` (200); только закрытый сеанс со `deskState` `none | failed`, не с 0 минут (не начался — 409), своим инженером или `admin`, учётка инженера сеанса — из деска; 403 / 404 / 409; каждая привязка — новая попытка (`attemptId`); журнал `session.ticket_bound`; право `connect`;
- `GET /auth/me` (и ответы входа) — учётка с полем `source: own | service-desk`;
- в описание `Session` добавить поля `deskState: none | queued | sent | failed | own_account`, `deskError: string | null`, `billCapped: boolean`;
- в описание `Organization` добавить `externalId: string | null` (uuid клиента в деске, только у `source = service-desk`);
- в раздел входа: ответ `POST /auth/desk` — учётка и `next: string | null` (`/from-ticket?ticket=N`, клиент `&company=<uuid>` необязателен);
- в раздел интеграции: `POST /integration/desk/sessions/:id/result` (ключ интеграции) — тело `{ attemptId, ok: true, ticketNumber }` или `{ attemptId, ok: false, error }` (обрезается до 300 знаков); ответ `{ deskState }`; итог устаревшей попытки — 200 без изменений; для текущей попытки: `queued` → итог, повтор того же — 200, противоположный или сеанс не ждёт итога — 409; журнал `session.desk_result`; элементы очереди `session.finished` / `session.create_ticket` — как в спецификации части 2, с `attemptId` (новый uuid на каждую постановку; `companyId` может быть `null`).

- [ ] **Шаг 2: полная проверка**

Run: `cd services/remote-service && npx vitest run --coverage && npx tsc --noEmit`
Run: `cd apps/web && npx vitest run --coverage && npx tsc -b --noEmit`
Expected: всё PASS; покрытие бизнес-логики (сервисы `src/sessions/*`, `src/desk-integration/desk-sync.service.ts`, домен консоли `src/domain/*`) — не ниже 80%.

- [ ] **Шаг 3: проверка на секреты и название ядра**

Run: `git diff main --stat` и `git diff main | grep -nE "([0-9]{1,3}\.){3}[0-9]{1,3}|password=|BEGIN (PRIVATE|OPENSSH)|token=" || true`
Expected: только адреса из документационных диапазонов (`192.0.2.x`, `198.51.100.x`) в тестах, никаких ключей. Название исходного ядра в изменениях не встречается (проверить поиском по его имени без учёта регистра).

- [ ] **Шаг 4: ревью**

Запустить ревью кода и безопасности изменений ветки (агенты code-reviewer и security-reviewer; затронуты вход, права, очередь для деска). Важное и критичное — исправить до коммита.

- [ ] **Шаг 5: коммит**

```bash
git add docs/specs/2026-12-14-remote-service-api.md
git commit -m "docs: договор API — заявка деска, итоги сеансов, next"
```

**Выкладка (не в этом плане):** сначала деск (ticket-service, worklog-service, engineer-service, web, remote-bridge), потом Remote. При выкладке Remote — запись в `ЖУРНАЛ.md` до публикации (правило AGENTS.md); миграция `0008` применяется сервисом при старте.
