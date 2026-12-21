# Связка с деском, часть 4: оборудование (CMDB) — план работ (сторона Remote)

> **Для агентов-исполнителей:** обязательный навык — superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги — чек-боксы `- [ ]`.

**Цель:** компьютер в Remote связывается вручную с карточкой оборудования клиента из Service Desk (в Remote и в деске, одна карточка — один ПК, последнее изменение побеждает); переходник деска раз в минуту присылает копию карточек, забирает список ПК с «в сети» и привязкой и передаёт привязки, сделанные в деске; из деска можно одним щелчком открыть окно сеанса нужного ПК (`next=/connect/<uuid>`).

**Устройство:** в `remote-service` — таблица `cmdb_items` (копия карточек), поле `devices.cmdb_item_id` (уникально среди непустых, ссылка на карточку), таблица `desk_cmdb_requests` (применённые привязки из деска — для повтора с тем же `requestId`), миграция `0009_desk_cmdb`. Вся логика привязки — в одном месте, `src/devices/cmdb-links.ts` (`setDeviceCmdb` — проверки и «последнее побеждает», `unlinkDevices` — снятие привязок системой). Маршруты: `PUT /api/devices/:id/cmdb` и `GET /api/organizations/:id/cmdb-items` для консоли; `PUT /api/integration/desk/cmdb/snapshot` (тело до 8 МБ в сервисе и nginx), `GET /api/integration/desk/devices`, `POST /api/integration/desk/devices/:id/cmdb` для переходника. Привязка снимается и сама: ПК перенесли к другому клиенту или удалили, клиента удалили, карточка исчезла из деска или ушла к другому клиенту. `next` пропуска входа допускает `/connect/<uuid>[?ticket=N]`. В консоли — страница `/connect/:serviceId` (находит ПК по id в сервисе и открывает окно сеанса `/session/<ID ПК>[?ticket=N]`), блок «Оборудование в деске» с окном выбора карточки в карточке ПК, имя и номер карточки в списке ПК и в окне сеанса. Сторона деска (cmdb-service, engineer-service, worklog-service, web, remote-bridge) — отдельный план в репозитории деска.

**Стек:** NestJS 10, Drizzle 0.38, PostgreSQL (в тестах PGlite), Vitest + supertest; консоль — React 18 + Vite 5 + Vitest + Testing Library; nginx консоли.

**Документ с решениями:** [`../specs/2026-12-21-desk-cmdb.md`](../specs/2026-12-21-desk-cmdb.md). Общая связка — [`../specs/2026-12-20-desk-integration.md`](../specs/2026-12-20-desk-integration.md), заявка — [`../specs/2026-12-21-desk-tickets.md`](../specs/2026-12-21-desk-tickets.md), как сделана часть 2 — [`2026-12-21-desk-integration-2-tickets-remote.md`](2026-12-21-desk-integration-2-tickets-remote.md).

**Правила:** TDD — сначала тест, убедиться, что он падает, потом код. Названия тестов — на русском (в старых файлах консоли, где тесты на английском, новые всё равно по-русски). Тексты интерфейса — на русском. Название исходного ядра нигде не писать (ни в коде, ни в коммитах). Никаких адресов, ключей и имён клиентов — только заглушки (`example.test`, uuid из нулей и единиц, адреса `192.0.2.x`/`198.51.100.x`). Ветка — `feat/desk-cmdb`. Коммиты — только по слову владельца: шаги «Коммит» выполнять, когда владелец разрешил коммитить эту работу; иначе копить изменения в ветке. Файл `.claude/launch.json` не трогать и не коммитить.

**Команды (vitest запускается из каталога пакета):**
- Сервис, один файл: `cd services/remote-service && npx vitest run <путь>`; все тесты: `cd services/remote-service && npx vitest run`; типы: `cd services/remote-service && npx tsc --noEmit`.
- Консоль, один файл: `cd apps/web && npx vitest run <путь>`; все тесты: `cd apps/web && npx vitest run`; типы: `cd apps/web && npx tsc -b --noEmit`.
- Покрытие: `cd services/remote-service && npx vitest run --coverage`, `cd apps/web && npx vitest run --coverage`.

**Решения по неясностям спецификации (приняты в этом плане, владелец может поправить):**
1. Окно сеанса консоли открывается по ID компьютера в движке (`/session/184%20220%20517`), а не по uuid. Поэтому `/connect/<uuid>` — отдельная страница: она спрашивает сервис о ПК по uuid и переходит в `/session/<ID ПК>[?ticket=N]`.
2. Списка карточек для окна выбора в спецификации нет — добавлен `GET /api/organizations/:id/cmdb-items` (право `view`), поиск — в консоли.
3. Привязка снимается сама (журнал `device.cmdb_unlinked` с `reason`), когда ПК перенесли к другому клиенту, удалили, удалили его клиента, карточка исчезла из деска или перешла к другому клиенту: иначе осталась бы привязка «ПК клиента А ↔ карточка клиента Б».
4. `synced_at` карточки — когда она последний раз пришла с изменениями (не каждую минуту: иначе 20 000 записей в минуту без дела). Время последнего обмена — как и раньше, `integration_state.last_exchange_at`.
5. Повтор привязки из деска хранится в таблице `desk_cmdb_requests` (только успешные; отказ 404/409 откатывается, переходник закрывает запрос).
6. Привязки из деска применяются в порядке прихода (до минуты задержки); если инженер Remote изменил привязку в эту минуту, запрос деска её перезапишет. Точнее (с `requestedAt`) — доработкой позже.
7. Имя карточки обязательно (до 300 знаков); серийный номер, модель, тип, контакт — необязательны (пустая строка → null). 20 000 карточек обычной длины ≈ 6–7 МБ; с полями предельной длины тело может превысить 8 МБ — тогда 413, переходник сообщит ошибку.
8. Переходник делает в минуту больше запросов (снимок карточек, список ПК, привязки) — в nginx зона `vo_desk` поднимается с 30 до 60 запросов в минуту (запас 20).
9. `PUT /api/devices/:id/cmdb` отвечает карточкой ПК (`Device`), как `PATCH /devices/:id`.

---

## Файлы

**Сервис (`services/remote-service`):**
- Изменить `src/auth/desk-ticket.ts` — `next=/connect/<uuid>[?ticket=N]`.
- Создать `src/db/schema/cmdb.ts` (`cmdb_items`, `desk_cmdb_requests`); изменить `src/db/schema/devices.ts` (`cmdb_item_id`), `src/db/schema/index.ts`; миграция `drizzle/0009_desk_cmdb.sql` + `drizzle/meta/0009_snapshot.json` + строка в `drizzle/meta/_journal.json` (генерируются).
- Изменить `src/journal/journal.ts` — события `device.cmdb_linked`, `device.cmdb_unlinked`.
- Создать `src/devices/cmdb-links.ts` — привязка, «последнее побеждает», снятие привязок системой.
- Изменить `src/devices/devices.service.ts` (снятие при переносе и удалении, карточка в ответе), `src/devices/organization-removal.ts` (снятие при удалении клиента), `src/devices/views.ts` (`cmdb` в `DeviceView`, `CmdbItemView`).
- Создать `src/devices/cmdb.service.ts`; изменить `src/devices/devices.controller.ts`, `src/devices/devices.module.ts`.
- Создать `src/desk-integration/exchange.ts` (отметка обмена и проверка «связка включена» — общие), `src/desk-integration/cmdb-snapshot.ts`, `src/desk-integration/desk-cmdb.service.ts`; изменить `src/desk-integration/desk-sync.service.ts`, `src/desk-integration/desk-integration.controller.ts`, `src/desk-integration/desk-integration.module.ts`.
- Изменить `src/common/body-guards.ts`, `src/create-app.ts` — лимит 8 МБ для снимка карточек.
- Тесты: `src/auth/desk-ticket.test.ts`, `src/db/schema/cmdb.test.ts` (новый), `src/devices/cmdb-links.test.ts` (новый), `src/devices/cmdb-unlink.test.ts` (новый), `src/desk-integration/cmdb-snapshot.test.ts` (новый), `test/migrations.test.ts`, `test/desk-login.e2e.test.ts`, `test/devices.e2e.test.ts`, `test/cmdb.e2e.test.ts` (новый), `test/desk-cmdb.e2e.test.ts` (новый), `test/desk-cmdb-flow.e2e.test.ts` (новый), `test/desk-body-limit.e2e.test.ts`.

**Edge:** `engine/public/console.conf.template` — 8 МБ для `/api/integration/desk/cmdb/snapshot`, зона `vo_desk` 60 р/мин.

**Консоль (`apps/web/src`):**
- Изменить `domain/auth.ts` (`deskNextPath`); создать `domain/cmdb.ts`, `domain/connectLink.ts`.
- Изменить `domain/devices.ts` (`Device.cmdb`), `api/types.ts`, `api/serverTypes.ts`, `api/http.ts` (`put`), `api/httpMappers.ts`, `api/httpApi.ts`, `api/mockApi.ts`, `api/mock/devices.ts`, `api/mock/activity.ts`; создать `api/mock/cmdb.ts`.
- Создать `pages/ConnectFromDeskPage.tsx`, `pages/devices/DeviceCmdbBlock.tsx`, `pages/devices/CmdbPickerModal.tsx`; изменить `App.tsx`, `pages/DevicesPage.tsx`, `pages/session/SessionToolbar.tsx`.
- Тесты: `domain/auth.test.ts`, `domain/cmdb.test.ts` (новый), `domain/connectLink.test.ts` (новый), `api/http.test.ts`, `api/httpApi.test.ts`, `api/httpMappers.test.ts`, `pages/connectFromDesk.test.tsx` (новый), `pages/devices/cmdb.test.tsx` (новый), `pages/screens.test.tsx`.

**Документы:** `docs/specs/2026-12-14-remote-service-api.md` — договор API.

---

## Сервис

### Задача 1: `next=/connect/<uuid>` в пропуске входа

**Files:**
- Modify: `services/remote-service/src/auth/desk-ticket.ts`
- Test: `services/remote-service/src/auth/desk-ticket.test.ts`, `services/remote-service/test/desk-login.e2e.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В конец `src/auth/desk-ticket.test.ts` добавить:

```ts
describe("поле next: подключение к ПК из деска", () => {
  const DEVICE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  const nextOf = (next: unknown) => {
    const result = check(claimsAt(NOW_MS, { next }));
    if (!result.ok) throw new Error(`пропуск отклонён: ${result.cause}`);
    return result.claims.next;
  };

  test("окно сеанса ПК по uuid — переносится как есть", () => {
    expect(nextOf(`/connect/${DEVICE}`)).toBe(`/connect/${DEVICE}`);
    expect(nextOf(`/connect/${DEVICE.toUpperCase()}`)).not.toBeNull();
  });

  test("с номером заявки — тоже", () => {
    expect(nextOf(`/connect/${DEVICE}?ticket=1024`)).toBe(`/connect/${DEVICE}?ticket=1024`);
  });

  test.each([
    ["не uuid", "/connect/184220517"],
    ["косая в конце", `/connect/${DEVICE}/`],
    ["номер с нуля", `/connect/${DEVICE}?ticket=0`],
    ["номер не число", `/connect/${DEVICE}?ticket=abc`],
    ["лишний параметр", `/connect/${DEVICE}?ticket=1024&x=1`],
    ["другой параметр", `/connect/${DEVICE}?company=${DEVICE}`],
    ["чужой сайт", `https://evil.example.test/connect/${DEVICE}`],
    ["двойная косая", `//evil.example.test/connect/${DEVICE}`],
  ])("неверный next (%s) игнорируется", (_title, next) => {
    expect(nextOf(next)).toBeNull();
  });

  test("страница заявки по-прежнему допустима", () => {
    expect(nextOf("/from-ticket?ticket=1024")).toBe("/from-ticket?ticket=1024");
  });
});
```

В `test/desk-login.e2e.test.ts` в `describe("вход через деск")` после теста «пропуск с next — адрес приходит вместе с учёткой» добавить:

```ts
  test("пропуск с next на окно сеанса ПК — адрес приходит вместе с учёткой", async () => {
    const next = "/connect/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee?ticket=1024";
    const res = await deskLogin(ticket({ sub: "sd-next-c", email: "next-c@example.test", next })).expect(200);
    expect(res.body.data).toMatchObject({ login: "next-c@example.test", next });
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run src/auth/desk-ticket.test.ts test/desk-login.e2e.test.ts`
Expected: FAIL — `/connect/…` даёт `null`.

- [ ] **Шаг 3: расширить `DESK_NEXT`**

В `src/auth/desk-ticket.ts` заменить комментарий и объявление `DESK_NEXT`:

```ts
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Куда перейти после входа — только две страницы, ровно в таком виде:
 * «Подключение по заявке» — номер заявки (до 9 цифр, не с нуля) и, если есть, uuid клиента в деске;
 * окно сеанса ПК из деска — uuid ПК в Remote и, если есть, номер заявки.
 * Всё остальное игнорируется, вход ведёт на главную.
 */
export const DESK_NEXT = new RegExp(
  `^(?:/from-ticket\\?ticket=${TICKET_NUMBER}(?:&company=${UUID})?|/connect/${UUID}(?:\\?ticket=${TICKET_NUMBER})?)$`,
  "i",
);
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/auth/desk-ticket.test.ts test/desk-login.e2e.test.ts`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add services/remote-service/src/auth/desk-ticket.ts services/remote-service/src/auth/desk-ticket.test.ts services/remote-service/test/desk-login.e2e.test.ts
git commit -m "feat: next=/connect/<uuid> в пропуске входа из деска"
```

---

### Задача 2: таблицы карточек и привязки, миграция 0009

**Files:**
- Create: `services/remote-service/src/db/schema/cmdb.ts`
- Modify: `services/remote-service/src/db/schema/devices.ts`, `services/remote-service/src/db/schema/index.ts`
- Create (генерируется): `services/remote-service/drizzle/0009_desk_cmdb.sql`, `drizzle/meta/0009_snapshot.json`, строка в `drizzle/meta/_journal.json`
- Test: `services/remote-service/src/db/schema/cmdb.test.ts` (новый), `services/remote-service/test/migrations.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

Создать `src/db/schema/cmdb.test.ts`:

```ts
import { createTestDb, type TestDb } from "../../../test/db";
import { cmdbItems, deskCmdbRequests, devices } from "./index";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const CARD = "00000000-0000-4000-8000-000000000512";
const NOW = new Date("2026-12-21T10:00:00Z");

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(cmdbItems).values({ id: CARD, companyId: COMPANY, name: "БУХ-03", cardNo: 512, syncedAt: NOW });
});
afterAll(async () => t.close());

test("карточка: необязательные поля пустые", async () => {
  const [row] = await t.db.select().from(cmdbItems);
  expect(row).toMatchObject({ id: CARD, companyId: COMPANY, name: "БУХ-03", cardNo: 512, serialNumber: null, model: null, typeName: null, contactName: null });
});

test("одна карточка — только у одного ПК", async () => {
  await t.db.insert(devices).values({ engineId: "100000001", name: "А", cmdbItemId: CARD });
  await expect(t.db.insert(devices).values({ engineId: "100000002", name: "Б", cmdbItemId: CARD })).rejects.toThrow();
  // Непривязанных ПК — сколько угодно.
  await t.db.insert(devices).values([{ engineId: "100000003", name: "В" }, { engineId: "100000004", name: "Г" }]);
});

test("ПК нельзя привязать к несуществующей карточке", async () => {
  await expect(
    t.db.insert(devices).values({ engineId: "100000005", name: "Д", cmdbItemId: "00000000-0000-4000-8000-000000000999" }),
  ).rejects.toThrow();
});

test("номер карточки — только положительный", async () => {
  await expect(
    t.db.insert(cmdbItems).values({ id: "00000000-0000-4000-8000-000000000001", companyId: COMPANY, name: "Х", cardNo: 0, syncedAt: NOW }),
  ).rejects.toThrow();
});

test("запрос привязки из деска — один на requestId", async () => {
  const requestId = "00000000-0000-4000-8000-0000000000aa";
  await t.db.insert(deskCmdbRequests).values({ requestId, deviceId: "00000000-0000-4000-8000-0000000000bb", cmdbItemId: null });
  await expect(t.db.insert(deskCmdbRequests).values({ requestId, deviceId: "00000000-0000-4000-8000-0000000000bb" })).rejects.toThrow();
});
```

В `test/migrations.test.ts` в первом тесте перед `} finally {` добавить:

```ts
    // 0009: копия карточек оборудования из деска, привязка ПК — одна карточка у одного ПК.
    const [card] = await db
      .insert(schema.cmdbItems)
      .values({ id: "00000000-0000-4000-8000-000000000512", companyId: "11111111-2222-4333-8444-555555555555", name: "БУХ-03", syncedAt: new Date() })
      .returning();
    expect(device.cmdbItemId).toBeNull();
    await db.update(schema.devices).set({ cmdbItemId: card.id });
    await expect(db.insert(schema.devices).values({ engineId: "2", name: "ПК 2", cmdbItemId: card.id })).rejects.toThrow();
    await expect(db.select().from(schema.deskCmdbRequests)).resolves.toEqual([]);
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run src/db/schema/cmdb.test.ts test/migrations.test.ts`
Expected: FAIL — нет `cmdbItems`, `deskCmdbRequests`, `cmdbItemId`.

- [ ] **Шаг 3: схема**

Создать `src/db/schema/cmdb.ts`:

```ts
import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Копия активных карточек оборудования клиентов из Service Desk. Правится только полной заменой
 * от переходника деска (PUT /integration/desk/cmdb/snapshot); главная копия — в деске.
 */
export const cmdbItems = pgTable(
  "cmdb_items",
  {
    /** uuid карточки в деске. */
    id: uuid("id").primaryKey(),
    /** uuid клиента в деске — то же, что organizations.external_id клиента из деска. */
    companyId: uuid("company_id").notNull(),
    name: text("name").notNull(),
    /** Номер карточки в деске («№512»), может не быть. */
    cardNo: integer("card_no"),
    serialNumber: text("serial_number"),
    model: text("model"),
    typeName: text("type_name"),
    contactName: text("contact_name"),
    /** Когда карточка последний раз пришла из деска с изменениями. */
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("cmdb_items_company_idx").on(table.companyId),
    check("cmdb_items_card_no_positive", sql`${table.cardNo} IS NULL OR ${table.cardNo} > 0`),
  ],
);

/** Привязки из деска, уже применённые: повтор запроса с тем же requestId ничего не меняет. */
export const deskCmdbRequests = pgTable("desk_cmdb_requests", {
  requestId: uuid("request_id").primaryKey(),
  deviceId: uuid("device_id").notNull(),
  cmdbItemId: uuid("cmdb_item_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
```

В `src/db/schema/devices.ts`:
- в начало добавить `import { cmdbItems } from "./cmdb";`;
- в таблицу `devices` после `consentOverride: …` добавить:

```ts
    /** Карточка оборудования в деске (uuid); одна карточка — только у одного ПК. Главный по привязкам — Remote. */
    cmdbItemId: uuid("cmdb_item_id").references(() => cmdbItems.id),
```

- в список ограничений таблицы `devices` после `index("devices_group_idx")…` добавить:

```ts
    uniqueIndex("devices_cmdb_item_uq").on(table.cmdbItemId).where(sql`${table.cmdbItemId} IS NOT NULL`),
```

В `src/db/schema/index.ts` добавить строку `export * from "./cmdb";`.

- [ ] **Шаг 4: сгенерировать миграцию**

Run: `cd services/remote-service && npx drizzle-kit generate --name desk_cmdb`
Expected: создан `drizzle/0009_desk_cmdb.sql` примерно такого вида:

```sql
CREATE TABLE "cmdb_items" ( "id" uuid PRIMARY KEY NOT NULL, "company_id" uuid NOT NULL, "name" text NOT NULL, "card_no" integer, "serial_number" text, "model" text, "type_name" text, "contact_name" text, "synced_at" timestamp with time zone NOT NULL, CONSTRAINT "cmdb_items_card_no_positive" CHECK (...) );--> statement-breakpoint
CREATE TABLE "desk_cmdb_requests" ( ... );--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "cmdb_item_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_cmdb_item_id_cmdb_items_id_fk" FOREIGN KEY ("cmdb_item_id") REFERENCES "public"."cmdb_items"("id") ...;--> statement-breakpoint
CREATE INDEX "cmdb_items_company_idx" ON "cmdb_items" USING btree ("company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_cmdb_item_uq" ON "devices" USING btree ("cmdb_item_id") WHERE "devices"."cmdb_item_id" IS NOT NULL;
```

Проверить в `drizzle/meta/_journal.json`: у записи `0009_desk_cmdb` поле `when` строго больше `1797851529076` (запись `0008`), иначе мигратор молча её пропустит (conventions.md, §10). Если меньше — поправить вручную на `1797851529077` или больше.

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/db/schema/cmdb.test.ts test/migrations.test.ts`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/db/schema services/remote-service/drizzle services/remote-service/test/migrations.test.ts
git commit -m "feat: копия карточек оборудования и привязка ПК (миграция 0009)"
```

---

### Задача 3: привязка ПК к карточке — проверки и «последнее побеждает»

**Files:**
- Modify: `services/remote-service/src/journal/journal.ts`
- Create: `services/remote-service/src/devices/cmdb-links.ts`
- Test: `services/remote-service/src/devices/cmdb-links.test.ts` (новый)

- [ ] **Шаг 1: написать падающие тесты**

Создать `src/devices/cmdb-links.test.ts`:

```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice, addEngineer, addOrganization } from "../../test/fixtures";
import { cmdbItems, devices, journal } from "../db/schema";
import { CMDB_NOT_FOUND, type CmdbActor, NOT_DESK_DEVICE, OTHER_CLIENT_CARD, setDeviceCmdb, unlinkDevices } from "./cmdb-links";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const OTHER_COMPANY = "22222222-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");
const DESK_EMP = "33333333-3333-4333-8333-333333333333";
const REQUEST = "44444444-4444-4444-8444-444444444444";
const card = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let t: TestDb;
let deskOrg: string;
let engineer: CmdbActor;
const desk: CmdbActor = { kind: "desk", deskEngineerId: DESK_EMP, requestId: REQUEST };
let seq = 0;

async function pc(organizationId: string | null = deskOrg): Promise<string> {
  seq += 1;
  return addDevice(t.db, String(200000000 + seq), `ПК-${seq}`, organizationId);
}
const set = (deviceId: string, cmdbItemId: string | null, actor: CmdbActor = engineer) =>
  t.db.transaction((tx) => setDeviceCmdb(tx, deviceId, cmdbItemId, actor));
const cardOf = async (deviceId: string) => (await t.db.select({ id: devices.cmdbItemId }).from(devices).where(eq(devices.id, deviceId)))[0].id;
const journalFor = (deviceId: string) =>
  t.db.select().from(journal).where(and(eq(journal.targetType, "device"), eq(journal.targetId, deviceId))).orderBy(desc(journal.id));

beforeAll(async () => {
  t = await createTestDb();
  // В деске id клиента может прийти в любом регистре — сравнение без учёта регистра.
  deskOrg = await addDeskOrganization(t.db, "Клиент", COMPANY.toUpperCase());
  await addDeskOrganization(t.db, "Другой клиент", OTHER_COMPANY);
  // В журнале у инженера — настоящий id учётки (внешний ключ).
  const worker = await addEngineer(t.db, "worker", "Инженер");
  engineer = { kind: "engineer", engineerId: worker.id, ip: "192.0.2.5" };
  await t.db.insert(cmdbItems).values([
    { id: card(1), companyId: COMPANY, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", syncedAt: NOW },
    { id: card(2), companyId: COMPANY, name: "БУХ-04", cardNo: 513, syncedAt: NOW },
    { id: card(3), companyId: OTHER_COMPANY, name: "Чужой", cardNo: 7, syncedAt: NOW },
  ]);
});
afterAll(() => t.close());

describe("привязка инженером", () => {
  test("ПК получает карточку, в журнале device.cmdb_linked", async () => {
    const id = await pc();
    await expect(set(id, card(1))).resolves.toEqual({ changed: true, cmdbItemId: card(1) });
    expect(await cardOf(id)).toBe(card(1));
    const [entry] = await journalFor(id);
    expect(entry).toMatchObject({ action: "device.cmdb_linked", ip: "192.0.2.5", details: { cmdbItemId: card(1), name: "БУХ-03", cardNo: 512, previous: null } });
    await set(id, null);
  });

  test("та же карточка повторно — без изменений и без записи в журнале", async () => {
    const id = await pc();
    await set(id, card(1));
    const before = (await journalFor(id)).length;
    await expect(set(id, card(1))).resolves.toEqual({ changed: false, cmdbItemId: card(1) });
    expect(await journalFor(id)).toHaveLength(before);
    await set(id, null);
  });

  test("последнее побеждает: карточку другого ПК снимают с него", async () => {
    const first = await pc();
    const second = await pc();
    await set(first, card(1));
    await set(second, card(1));
    expect(await cardOf(first)).toBeNull();
    expect(await cardOf(second)).toBe(card(1));
    const [entry] = await journalFor(first);
    expect(entry).toMatchObject({ action: "device.cmdb_unlinked", details: { cmdbItemId: card(1), reason: "moved_to_other_device", toDeviceId: second } });
    await set(second, null);
  });

  test("смена карточки у ПК: прежняя — в журнале", async () => {
    const id = await pc();
    await set(id, card(1));
    await set(id, card(2));
    expect((await journalFor(id))[0].details).toMatchObject({ cmdbItemId: card(2), previous: card(1) });
    await set(id, null);
  });

  test("отвязка — карточки нет, журнал device.cmdb_unlinked; повторная отвязка ничего не пишет", async () => {
    const id = await pc();
    await set(id, card(1));
    await expect(set(id, null)).resolves.toEqual({ changed: true, cmdbItemId: null });
    expect((await journalFor(id))[0]).toMatchObject({ action: "device.cmdb_unlinked", details: { cmdbItemId: card(1) } });
    const before = (await journalFor(id)).length;
    await expect(set(id, null)).resolves.toEqual({ changed: false, cmdbItemId: null });
    expect(await journalFor(id)).toHaveLength(before);
  });
});

describe("отказы", () => {
  test("карточки нет — 404", async () => {
    const id = await pc();
    await expect(set(id, card(99))).rejects.toThrow(new NotFoundException(CMDB_NOT_FOUND));
  });

  test("ПК нет или удалён — 404", async () => {
    await expect(set("00000000-0000-4000-8000-0000000000ff", card(1))).rejects.toThrow(NotFoundException);
    const id = await pc();
    await t.db.update(devices).set({ deletedAt: NOW }).where(eq(devices.id, id));
    await expect(set(id, card(1))).rejects.toThrow(NotFoundException);
  });

  test("ПК в «Неразобранных» или в своей организации — 409 «Сначала отнесите ПК к клиенту из Service Desk»", async () => {
    await expect(set(await pc(null), card(1))).rejects.toThrow(new ConflictException(NOT_DESK_DEVICE));
    await expect(set(await pc(await addOrganization(t.db, "Своя")), card(1))).rejects.toThrow(new ConflictException(NOT_DESK_DEVICE));
  });

  test("карточка другого клиента — 409", async () => {
    await expect(set(await pc(), card(3))).rejects.toThrow(new ConflictException(OTHER_CLIENT_CARD));
  });
});

test("из деска: в журнале нет инженера, есть by, deskEngineerId и requestId", async () => {
  const id = await pc();
  await set(id, card(2), desk);
  expect((await journalFor(id))[0]).toMatchObject({
    engineerId: null,
    action: "device.cmdb_linked",
    details: { cmdbItemId: card(2), by: "service-desk", deskEngineerId: DESK_EMP, requestId: REQUEST },
  });
  await set(id, null);
});

test("снятие системой: все привязки по условию, причина в журнале, by service-desk без инженера", async () => {
  const a = await pc();
  const b = await pc();
  await set(a, card(1));
  await set(b, card(2));
  const removed = await t.db.transaction((tx) => unlinkDevices(tx, eq(devices.organizationId, deskOrg), "card_removed", { engineerId: null, ip: null }));
  expect(removed).toBe(2);
  expect(await cardOf(a)).toBeNull();
  expect((await journalFor(b))[0]).toMatchObject({ engineerId: null, action: "device.cmdb_unlinked", details: { cmdbItemId: card(2), reason: "card_removed", by: "service-desk" } });
  await expect(t.db.transaction((tx) => unlinkDevices(tx, eq(devices.organizationId, deskOrg), "card_removed", { engineerId: null, ip: null }))).resolves.toBe(0);
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/devices/cmdb-links.test.ts`
Expected: FAIL — нет модуля `./cmdb-links`.

- [ ] **Шаг 3: события журнала**

В `src/journal/journal.ts` после `| "device.restored"` добавить:

```ts
  // Привязка ПК к карточке оборудования в Service Desk (из консоли или из деска).
  | "device.cmdb_linked"
  | "device.cmdb_unlinked"
```

- [ ] **Шаг 4: логика привязки**

Создать `src/devices/cmdb-links.ts`:

```ts
import { ConflictException, NotFoundException } from "@nestjs/common";
import { and, eq, inArray, isNotNull, isNull, ne, type SQL } from "drizzle-orm";
import { cmdbItems, devices, organizations } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";

/** Кто меняет привязку: инженер в консоли или сотрудник деска через переходник. */
export type CmdbActor =
  | { readonly kind: "engineer"; readonly engineerId: string; readonly ip: string | null }
  | { readonly kind: "desk"; readonly deskEngineerId: string; readonly requestId: string };

/** Кто снимает привязку без явной команды (перенос, удаление): инженер или деск (engineerId null). */
export interface SystemActor {
  readonly engineerId: string | null;
  readonly ip: string | null;
}

/** Почему привязку сняли без явной команды «Отвязать». */
export type UnlinkReason = "moved_to_other_device" | "card_removed" | "card_other_client" | "device_moved" | "device_deleted";

export interface CmdbChange {
  readonly changed: boolean;
  readonly cmdbItemId: string | null;
}

export const DEVICE_NOT_FOUND = "Устройство не найдено";
export const CMDB_NOT_FOUND = "Карточка оборудования не найдена";
export const NOT_DESK_DEVICE = "Сначала отнесите ПК к клиенту из Service Desk";
export const OTHER_CLIENT_CARD = "Карточка оборудования относится к другому клиенту";

type CmdbItem = typeof cmdbItems.$inferSelect;

/**
 * Привязывает ПК к карточке (cmdbItemId) или отвязывает (null) внутри транзакции.
 * Карточка уже у другого ПК — снимается с того («последнее побеждает»). Блокировки: сначала карточка,
 * потом ПК — две привязки одной карточки идут по очереди, без взаимной блокировки.
 */
export async function setDeviceCmdb(tx: DbOrTx, deviceId: string, cmdbItemId: string | null, actor: CmdbActor): Promise<CmdbChange> {
  const item = cmdbItemId === null ? null : await lockItem(tx, cmdbItemId);
  const [device] = await tx
    .select({ id: devices.id, organizationId: devices.organizationId, cmdbItemId: devices.cmdbItemId })
    .from(devices)
    .where(and(eq(devices.id, deviceId), isNull(devices.deletedAt)))
    .for("update");
  if (device === undefined) throw new NotFoundException(DEVICE_NOT_FOUND);
  if (item === null) return unlinkOne(tx, device, actor);

  await requireSameClient(tx, device.organizationId, item.companyId);
  if (device.cmdbItemId === item.id) return { changed: false, cmdbItemId: item.id };
  const taken = await tx
    .update(devices)
    .set({ cmdbItemId: null })
    .where(and(eq(devices.cmdbItemId, item.id), ne(devices.id, deviceId)))
    .returning({ id: devices.id });
  for (const other of taken) {
    await journal(tx, "device.cmdb_unlinked", other.id, actor, { cmdbItemId: item.id, reason: "moved_to_other_device", toDeviceId: deviceId });
  }
  await tx.update(devices).set({ cmdbItemId: item.id }).where(eq(devices.id, deviceId));
  await journal(tx, "device.cmdb_linked", deviceId, actor, { cmdbItemId: item.id, name: item.name, cardNo: item.cardNo, previous: device.cmdbItemId });
  return { changed: true, cmdbItemId: item.id };
}

/**
 * Снимает привязки у ПК по условию (перенос, удаление ПК или клиента, карточка ушла из деска).
 * Каждое снятие — запись в журнале с причиной. Возвращает, у скольких ПК сняли.
 */
export async function unlinkDevices(tx: DbOrTx, where: SQL, reason: UnlinkReason, actor: SystemActor): Promise<number> {
  const linked = await tx
    .select({ id: devices.id, cmdbItemId: devices.cmdbItemId })
    .from(devices)
    .where(and(where, isNotNull(devices.cmdbItemId)))
    .for("update");
  if (linked.length === 0) return 0;
  await tx.update(devices).set({ cmdbItemId: null }).where(inArray(devices.id, linked.map((row) => row.id)));
  for (const row of linked) {
    await appendJournal(tx, {
      engineerId: actor.engineerId,
      action: "device.cmdb_unlinked",
      targetType: "device",
      targetId: row.id,
      details: { cmdbItemId: row.cmdbItemId, reason, ...(actor.engineerId === null ? { by: "service-desk" } : {}) },
      ip: actor.ip,
    });
  }
  return linked.length;
}

async function lockItem(tx: DbOrTx, cmdbItemId: string): Promise<CmdbItem> {
  const [item] = await tx.select().from(cmdbItems).where(eq(cmdbItems.id, cmdbItemId)).for("update");
  if (item === undefined) throw new NotFoundException(CMDB_NOT_FOUND);
  return item;
}

/** ПК — у клиента из деска, и это клиент карточки. */
async function requireSameClient(tx: DbOrTx, organizationId: string | null, companyId: string): Promise<void> {
  if (organizationId === null) throw new ConflictException(NOT_DESK_DEVICE);
  const [org] = await tx
    .select({ source: organizations.source, externalId: organizations.externalId })
    .from(organizations)
    .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)));
  if (org === undefined || org.source !== "service-desk" || org.externalId === null) throw new ConflictException(NOT_DESK_DEVICE);
  // uuid из базы — в нижнем регистре, id клиента из деска — как пришёл.
  if (org.externalId.toLowerCase() !== companyId.toLowerCase()) throw new ConflictException(OTHER_CLIENT_CARD);
}

async function unlinkOne(tx: DbOrTx, device: { id: string; cmdbItemId: string | null }, actor: CmdbActor): Promise<CmdbChange> {
  if (device.cmdbItemId === null) return { changed: false, cmdbItemId: null };
  await tx.update(devices).set({ cmdbItemId: null }).where(eq(devices.id, device.id));
  await journal(tx, "device.cmdb_unlinked", device.id, actor, { cmdbItemId: device.cmdbItemId });
  return { changed: true, cmdbItemId: null };
}

async function journal(
  tx: DbOrTx,
  action: "device.cmdb_linked" | "device.cmdb_unlinked",
  deviceId: string,
  actor: CmdbActor,
  details: Record<string, unknown>,
): Promise<void> {
  await appendJournal(
    tx,
    actor.kind === "engineer"
      ? { engineerId: actor.engineerId, action, targetType: "device", targetId: deviceId, details, ip: actor.ip }
      : {
          engineerId: null,
          action,
          targetType: "device",
          targetId: deviceId,
          details: { ...details, by: "service-desk", deskEngineerId: actor.deskEngineerId, requestId: actor.requestId },
        },
  );
}
```

- [ ] **Шаг 5: убедиться, что тест проходит**

Run: `cd services/remote-service && npx vitest run src/devices/cmdb-links.test.ts && npx tsc --noEmit`
Expected: PASS, ошибок типов нет.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/journal/journal.ts services/remote-service/src/devices/cmdb-links.ts services/remote-service/src/devices/cmdb-links.test.ts
git commit -m "feat: привязка ПК к карточке оборудования — проверки и «последнее побеждает»"
```

---

### Задача 4: привязка снимается при переносе и удалении ПК и клиента

**Files:**
- Modify: `services/remote-service/src/devices/devices.service.ts`, `services/remote-service/src/devices/organization-removal.ts`
- Test: `services/remote-service/src/devices/cmdb-unlink.test.ts` (новый)

- [ ] **Шаг 1: написать падающий тест**

Создать `src/devices/cmdb-unlink.test.ts`:

```ts
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice, addEngineer, testClock } from "../../test/fixtures";
import { cmdbItems, devices, journal, organizations } from "../db/schema";
import { DevicesService } from "./devices.service";
import { removeOrganization } from "./organization-removal";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");

let t: TestDb;
let service: DevicesService;
let actor: { engineerId: string; ip: string | null };
let deskOrg: string;
let otherOrg: string;
let seq = 0;

/** ПК клиента из деска, сразу с карточкой. */
async function linkedPc(organizationId = deskOrg): Promise<string> {
  seq += 1;
  const id = await addDevice(t.db, String(300000000 + seq), `ПК-${seq}`, organizationId);
  const [card] = await t.db.insert(cmdbItems).values({ id: randomUUID(), companyId: COMPANY, name: `К-${seq}`, syncedAt: NOW }).returning();
  await t.db.update(devices).set({ cmdbItemId: card.id }).where(eq(devices.id, id));
  return id;
}
const cardOf = async (id: string) => (await t.db.select({ c: devices.cmdbItemId }).from(devices).where(eq(devices.id, id)))[0].c;
const lastUnlink = async (id: string) =>
  (await t.db.select().from(journal).where(and(eq(journal.action, "device.cmdb_unlinked"), eq(journal.targetId, id))).orderBy(desc(journal.id)))[0];

beforeAll(async () => {
  t = await createTestDb();
  service = new DevicesService(t.db, testClock(NOW));
  actor = { engineerId: (await addEngineer(t.db, "worker", "Инженер")).id, ip: "192.0.2.5" };
  deskOrg = await addDeskOrganization(t.db, "Клиент", COMPANY);
  otherOrg = await addDeskOrganization(t.db, "Другой", "22222222-2222-4333-8444-555555555555");
});
afterAll(() => t.close());

test("перенос ПК к другому клиенту снимает привязку", async () => {
  const id = await linkedPc();
  await service.update(id, { organizationId: otherOrg }, actor);
  expect(await cardOf(id)).toBeNull();
  expect(await lastUnlink(id)).toMatchObject({ engineerId: actor.engineerId, details: { reason: "device_moved" } });
});

test("перенос в «Неразобранные» тоже снимает", async () => {
  const id = await linkedPc();
  await service.update(id, { organizationId: null }, actor);
  expect(await cardOf(id)).toBeNull();
});

test("правка имени без переноса привязку не трогает", async () => {
  const id = await linkedPc();
  await service.update(id, { name: "Новое имя" }, actor);
  expect(await cardOf(id)).not.toBeNull();
  expect(await lastUnlink(id)).toBeUndefined();
});

test("удаление ПК снимает привязку", async () => {
  const id = await linkedPc();
  await service.remove(id, actor);
  expect(await cardOf(id)).toBeNull();
  expect(await lastUnlink(id)).toMatchObject({ details: { reason: "device_deleted" } });
});

test("удаление клиента из деска снимает привязки его ПК (by: service-desk)", async () => {
  const org = await addDeskOrganization(t.db, "Уходящий", "33333333-2222-4333-8444-555555555555");
  const id = await linkedPc(org);
  const [row] = await t.db.select().from(organizations).where(eq(organizations.id, org));
  await t.db.transaction((tx) => removeOrganization(tx, row, NOW, { engineerId: null, ip: null }));
  expect(await cardOf(id)).toBeNull();
  expect(await lastUnlink(id)).toMatchObject({ engineerId: null, details: { reason: "device_moved", by: "service-desk" } });
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/devices/cmdb-unlink.test.ts`
Expected: FAIL — привязка остаётся (кроме теста «правка имени»).

- [ ] **Шаг 3: снятие в `DevicesService`**

В `src/devices/devices.service.ts`:
- импорт: `import { unlinkDevices } from "./cmdb-links";`;
- в `update` сразу после `await tx.update(devices).set({ name: changes.name, … }).where(eq(devices.id, id));` добавить:

```ts
      // Карточка оборудования принадлежит клиенту: у ПК другого клиента (или без клиента) её быть не может.
      if (moved) await unlinkDevices(tx, eq(devices.id, id), "device_moved", actor);
```

- в `remove` после проверки `if (removed === undefined) throw …` добавить:

```ts
      await unlinkDevices(tx, eq(devices.id, id), "device_deleted", actor);
```

- [ ] **Шаг 4: снятие при удалении клиента**

В `src/devices/organization-removal.ts`:
- импорт: `import { unlinkDevices } from "./cmdb-links";`;
- в начало `removeOrganization` (до `const moved = …`) добавить:

```ts
  // ПК уходят в «Неразобранные» — без клиента карточки оборудования у них быть не может.
  await unlinkDevices(tx, and(eq(devices.organizationId, org.id), isNull(devices.deletedAt)) as SQL, "device_moved", actor);
```

- в импорт из `drizzle-orm` добавить `type SQL`.

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/devices test/devices.e2e.test.ts test/desk-integration.e2e.test.ts test/desk-snapshot-guard.e2e.test.ts`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/devices/devices.service.ts services/remote-service/src/devices/organization-removal.ts services/remote-service/src/devices/cmdb-unlink.test.ts
git commit -m "feat: привязка к карточке снимается при переносе и удалении ПК и клиента"
```

---

### Задача 5: карточка в ответе ПК, список карточек клиента, `PUT /api/devices/:id/cmdb`

**Files:**
- Modify: `services/remote-service/src/devices/views.ts`, `services/remote-service/src/devices/devices.service.ts`
- Create: `services/remote-service/src/devices/cmdb.service.ts`
- Modify: `services/remote-service/src/devices/devices.controller.ts`, `services/remote-service/src/devices/devices.module.ts`
- Test: `services/remote-service/test/cmdb.e2e.test.ts` (новый), `services/remote-service/test/devices.e2e.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `test/devices.e2e.test.ts`, тест «ручное добавление → 201, в журнале; занятый ID — 409», в `toEqual` после `askConsent: false,` добавить `cmdb: null,`.

Создать `test/cmdb.e2e.test.ts`:

```ts
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { cmdbItems, engineers, journal } from "../src/db/schema";
import { enableDirectly, type Harness, NOW, startApp } from "./desk-harness";
import { addDeskOrganization, addDevice, addOrganization } from "./fixtures";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const OTHER = "22222222-2222-4333-8444-555555555555";
const CARD = "00000000-0000-4000-8000-000000000512";
const CARD_2 = "00000000-0000-4000-8000-000000000513";
const CARD_OTHER = "00000000-0000-4000-8000-000000000777";

let h: Harness;
let cookie: string;
let deskOrg: string;
let ownOrg: string;
let pcA: string;
let pcB: string;
let ownPc: string;

const server = () => h.app.getHttpServer();
const put = (deviceId: string, body: object) => request(server()).put(`/api/devices/${deviceId}/cmdb`).set("Cookie", cookie).send(body);
const get = (url: string) => request(server()).get(url).set("Cookie", cookie);

beforeAll(async () => {
  h = await startApp();
  await enableDirectly(h.t.db);
  await h.t.db.insert(engineers).values({ login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") });
  const res = await request(server()).post("/api/auth/login").send({ login: "worker", password: "пароль-рабочий" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  deskOrg = await addDeskOrganization(h.t.db, "Клиент", COMPANY);
  ownOrg = await addOrganization(h.t.db, "Своя");
  pcA = await addDevice(h.t.db, "100000001", "БУХ-ПК-1", deskOrg);
  pcB = await addDevice(h.t.db, "100000002", "БУХ-ПК-2", deskOrg);
  ownPc = await addDevice(h.t.db, "100000003", "Свой ПК", ownOrg);
  await h.t.db.insert(cmdbItems).values([
    { id: CARD, companyId: COMPANY, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: "ThinkCentre", typeName: "Рабочая станция", contactName: "Анна К.", syncedAt: NOW },
    { id: CARD_2, companyId: COMPANY, name: "БУХ-04", cardNo: null, syncedAt: NOW },
    { id: CARD_OTHER, companyId: OTHER, name: "Чужой", cardNo: 7, syncedAt: NOW },
  ]);
});
afterAll(async () => {
  await h.close();
});

test("без входа — 401", async () => {
  await request(server()).put(`/api/devices/${pcA}/cmdb`).send({ cmdbItemId: CARD }).expect(401);
});

test("привязка: карточка в ответе, в списке ПК и в журнале", async () => {
  const res = await put(pcA, { cmdbItemId: CARD }).expect(200);
  expect(res.body.data).toMatchObject({ id: pcA, cmdb: { id: CARD, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1" } });
  const list = await get("/api/devices").expect(200);
  expect(list.body.data.find((d: { id: string }) => d.id === pcA).cmdb).toEqual({ id: CARD, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1" });
  expect(list.body.data.find((d: { id: string }) => d.id === pcB).cmdb).toBeNull();
  const entries = await h.t.db.select().from(journal).where(and(eq(journal.action, "device.cmdb_linked"), eq(journal.targetId, pcA)));
  expect(entries).toHaveLength(1);
});

test("последнее побеждает: та же карточка у другого ПК снимается с первого", async () => {
  await put(pcB, { cmdbItemId: CARD }).expect(200);
  expect((await get(`/api/devices/${pcA}`).expect(200)).body.data.cmdb).toBeNull();
  expect((await get(`/api/devices/${pcB}`).expect(200)).body.data.cmdb).toMatchObject({ id: CARD });
});

test("отказы: карточки нет — 404, чужой клиент и своя организация — 409, неверное тело — 400", async () => {
  const missing = await put(pcA, { cmdbItemId: "00000000-0000-4000-8000-000000000999" }).expect(404);
  expect(missing.body.error).toBe("Карточка оборудования не найдена");
  await put(pcA, { cmdbItemId: CARD_OTHER }).expect(409);
  const own = await put(ownPc, { cmdbItemId: CARD_2 }).expect(409);
  expect(own.body.error).toBe("Сначала отнесите ПК к клиенту из Service Desk");
  await put(pcA, { cmdbItemId: "не-uuid" }).expect(400);
  await put(pcA, {}).expect(400);
  await request(server()).put("/api/devices/не-uuid/cmdb").set("Cookie", cookie).send({ cmdbItemId: null }).expect(400);
});

test("отвязка — cmdb: null", async () => {
  const res = await put(pcB, { cmdbItemId: null }).expect(200);
  expect(res.body.data.cmdb).toBeNull();
});

test("карточки клиента — с отметкой, к какому ПК привязана; своя организация — пусто; нет клиента — 404", async () => {
  await put(pcA, { cmdbItemId: CARD }).expect(200);
  const res = await get(`/api/organizations/${deskOrg}/cmdb-items`).expect(200);
  expect(res.body.data).toEqual([
    { id: CARD, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: "ThinkCentre", typeName: "Рабочая станция", contactName: "Анна К.", linkedDevice: { id: pcA, name: "БУХ-ПК-1" } },
    { id: CARD_2, name: "БУХ-04", cardNo: null, serialNumber: null, model: null, typeName: null, contactName: null, linkedDevice: null },
  ]);
  expect((await get(`/api/organizations/${ownOrg}/cmdb-items`).expect(200)).body.data).toEqual([]);
  await get("/api/organizations/00000000-0000-4000-8000-0000000000ff/cmdb-items").expect(404);
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run test/cmdb.e2e.test.ts test/devices.e2e.test.ts`
Expected: FAIL — маршрутов нет, поля `cmdb` нет.

- [ ] **Шаг 3: вид ответа**

В `src/devices/views.ts`:
- в импорт типов добавить `cmdbItems`: `import type { cmdbItems, ConsentOverride, devices, organizations } from "../db/schema";`;
- перед `export interface DeviceView` добавить:

```ts
/** Карточка оборудования в деске, к которой привязан ПК (коротко — для списков и окна сеанса). */
export interface DeviceCmdbView {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
}

type CmdbItemRow = typeof cmdbItems.$inferSelect;

/** Карточка клиента для окна выбора: к какому ПК уже привязана (null — свободна). */
export interface CmdbItemView {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
  readonly linkedDevice: { readonly id: string; readonly name: string } | null;
}

export function toCmdbItemView(item: CmdbItemRow, linked: { id: string | null; name: string | null }): CmdbItemView {
  return {
    id: item.id,
    name: item.name,
    cardNo: item.cardNo,
    serialNumber: item.serialNumber,
    model: item.model,
    typeName: item.typeName,
    contactName: item.contactName,
    linkedDevice: linked.id !== null && linked.name !== null ? { id: linked.id, name: linked.name } : null,
  };
}
```

- в `interface DeviceView` после `readonly askConsent: boolean;` добавить:

```ts
  /** Карточка оборудования в деске; null — не привязан. */
  readonly cmdb: DeviceCmdbView | null;
```

- в `interface DeviceWithNames` добавить:

```ts
  readonly cmdbName: string | null;
  readonly cmdbCardNo: number | null;
  readonly cmdbSerial: string | null;
```

- в `toDeviceView` после `askConsent: …,` добавить:

```ts
    cmdb:
      d.cmdbItemId !== null && row.cmdbName !== null
        ? { id: d.cmdbItemId, name: row.cmdbName, cardNo: row.cmdbCardNo, serialNumber: row.cmdbSerial }
        : null,
```

В `src/devices/devices.service.ts`:
- в импорт схемы добавить `cmdbItems`;
- `selectWithNames` заменить:

```ts
  private selectWithNames(db: DbOrTx) {
    return db
      .select({
        device: devices,
        organizationName: organizations.name,
        organizationAskConsent: organizations.askConsent,
        groupName: deviceGroups.name,
        cmdbName: cmdbItems.name,
        cmdbCardNo: cmdbItems.cardNo,
        cmdbSerial: cmdbItems.serialNumber,
      })
      .from(devices)
      .leftJoin(organizations, eq(organizations.id, devices.organizationId))
      .leftJoin(deviceGroups, eq(deviceGroups.id, devices.groupId))
      .leftJoin(cmdbItems, eq(cmdbItems.id, devices.cmdbItemId));
  }
```

- [ ] **Шаг 4: служба карточек для консоли**

Создать `src/devices/cmdb.service.ts`:

```ts
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { cmdbItems, devices, organizations } from "../db/schema";
import { DB, type Db } from "../db/types";
import { setDeviceCmdb } from "./cmdb-links";
import { isUniqueViolation } from "./db-errors";
import { DevicesService } from "./devices.service";
import type { Actor } from "./organizations.service";
import { type CmdbItemView, type DeviceView, toCmdbItemView } from "./views";

const ORG_NOT_FOUND = "Организация не найдена";
const CMDB_RACE = "Карточку только что привязали к другому ПК — обновите и попробуйте снова";
const isUuid = (value: string) => z.string().uuid().safeParse(value).success;

/** Карточки оборудования из деска в консоли: список карточек клиента и привязка ПК инженером. */
@Injectable()
export class CmdbService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(DevicesService) private readonly devicesService: DevicesService,
  ) {}

  /** Карточки клиента из деска (с отметкой привязки); у своей организации карточек нет. */
  async listForOrganization(organizationId: string): Promise<CmdbItemView[]> {
    const [org] = await this.db
      .select({ source: organizations.source, externalId: organizations.externalId })
      .from(organizations)
      .where(and(eq(organizations.id, organizationId), isNull(organizations.deletedAt)));
    if (org === undefined) throw new NotFoundException(ORG_NOT_FOUND);
    if (org.source !== "service-desk" || org.externalId === null || !isUuid(org.externalId)) return [];
    const rows = await this.db
      .select({ item: cmdbItems, deviceId: devices.id, deviceName: devices.name })
      .from(cmdbItems)
      .leftJoin(devices, and(eq(devices.cmdbItemId, cmdbItems.id), isNull(devices.deletedAt)))
      .where(eq(cmdbItems.companyId, org.externalId.toLowerCase()))
      // По возрастанию номера; без номера — в конце (так PostgreSQL сортирует NULL по умолчанию).
      .orderBy(asc(cmdbItems.cardNo), asc(cmdbItems.name));
    return rows.map((row) => toCmdbItemView(row.item, { id: row.deviceId, name: row.deviceName }));
  }

  async setForDevice(deviceId: string, cmdbItemId: string | null, actor: Actor): Promise<DeviceView> {
    try {
      await this.db.transaction((tx) => setDeviceCmdb(tx, deviceId, cmdbItemId, { kind: "engineer", engineerId: actor.engineerId, ip: actor.ip }));
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(CMDB_RACE);
      throw error;
    }
    return this.devicesService.get(deviceId);
  }
}
```

(Если `Actor` в `organizations.service.ts` объявлен с `engineerId: string` и `ip: string | null` — так и есть; иначе поправить поля в вызове.)

- [ ] **Шаг 5: маршруты**

В `src/devices/devices.controller.ts`:
- в импорт из `@nestjs/common` добавить `Put`;
- импорт: `import { CmdbService } from "./cmdb.service";`;
- после `const devicePatch = …;` добавить:

```ts
const cmdbBody = z.object({ cmdbItemId: id.nullable() });
```

- в `OrganizationsController` конструктор:

```ts
  constructor(
    @Inject(OrganizationsService) private readonly organizations: OrganizationsService,
    @Inject(CmdbService) private readonly cmdb: CmdbService,
  ) {}
```

и после метода `groups` добавить:

```ts
  /** Карточки оборудования клиента из деска — для окна «Привязать» в карточке ПК. */
  @Get("organizations/:id/cmdb-items")
  @Requires("view")
  async cmdbItems(@Param("id", idPipe) orgId: string) {
    return ok(await this.cmdb.listForOrganization(orgId));
  }
```

- в `DevicesController` конструктор:

```ts
  constructor(
    @Inject(DevicesService) private readonly devices: DevicesService,
    @Inject(CmdbService) private readonly cmdb: CmdbService,
  ) {}
```

и после метода `update` добавить:

```ts
  /** Привязать ПК к карточке оборудования в деске (null — отвязать). Право — как у правки ПК. */
  @Put(":id/cmdb")
  @Requires("manage-devices")
  async setCmdb(
    @Param("id", idPipe) deviceId: string,
    @Body(new ZodPipe(cmdbBody)) body: z.infer<typeof cmdbBody>,
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.cmdb.setForDevice(deviceId, body.cmdbItemId, actorOf(engineer, request)));
  }
```

В `src/devices/devices.module.ts`: `import { CmdbService } from "./cmdb.service";` и в `providers` после `DevicesService,` добавить `CmdbService,`.

- [ ] **Шаг 6: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run test/cmdb.e2e.test.ts test/devices.e2e.test.ts test/direct-connect.e2e.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Шаг 7: коммит**

```bash
git add services/remote-service/src/devices services/remote-service/test/cmdb.e2e.test.ts services/remote-service/test/devices.e2e.test.ts
git commit -m "feat: привязка ПК к карточке оборудования из консоли"
```

---

### Задача 6: снимок карточек от переходника `PUT /api/integration/desk/cmdb/snapshot`

**Files:**
- Create: `services/remote-service/src/desk-integration/exchange.ts`, `services/remote-service/src/desk-integration/cmdb-snapshot.ts`, `services/remote-service/src/desk-integration/desk-cmdb.service.ts`
- Modify: `services/remote-service/src/desk-integration/desk-sync.service.ts`, `services/remote-service/src/desk-integration/desk-integration.controller.ts`, `services/remote-service/src/desk-integration/desk-integration.module.ts`
- Test: `services/remote-service/src/desk-integration/cmdb-snapshot.test.ts` (новый), `services/remote-service/test/desk-cmdb.e2e.test.ts` (новый)

- [ ] **Шаг 1: написать падающие тесты замены копии**

Создать `src/desk-integration/cmdb-snapshot.test.ts`:

```ts
import { BadRequestException } from "@nestjs/common";
import { and, desc, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { addDeskOrganization, addDevice } from "../../test/fixtures";
import { cmdbItems, devices, journal } from "../db/schema";
import { applyCmdbSnapshot, type CmdbCard, EMPTY_CMDB_SNAPSHOT } from "./cmdb-snapshot";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const OTHER = "22222222-2222-4333-8444-555555555555";
const NOW = new Date("2026-12-21T10:00:00Z");
const LATER = new Date("2026-12-21T10:01:00Z");
const cardId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const card = (n: number, over: Partial<CmdbCard> = {}): CmdbCard => ({
  id: cardId(n),
  companyId: COMPANY,
  name: `ПК-${n}`,
  cardNo: n,
  serialNumber: `SN${n}`,
  model: null,
  typeName: "Рабочая станция",
  contactName: null,
  ...over,
});

let t: TestDb;
let device: string;
const apply = (cards: readonly CmdbCard[], now = NOW) => t.db.transaction((tx) => applyCmdbSnapshot(tx, cards, now));
const copy = () => t.db.select().from(cmdbItems).orderBy(cmdbItems.cardNo);
const link = (id: string | null) => t.db.update(devices).set({ cmdbItemId: id }).where(eq(devices.id, device));
const cardOfDevice = async () => (await t.db.select({ c: devices.cmdbItemId }).from(devices).where(eq(devices.id, device)))[0].c;

beforeAll(async () => {
  t = await createTestDb();
  device = await addDevice(t.db, "400000001", "БУХ-03", await addDeskOrganization(t.db, "Клиент", COMPANY));
});
beforeEach(async () => {
  await link(null);
  await t.db.delete(cmdbItems);
});
afterAll(() => t.close());

test("первая копия: все карточки новые, время — время обмена", async () => {
  await expect(apply([card(1), card(2)])).resolves.toEqual({ created: 2, updated: 0, removed: 0, unlinked: 0 });
  expect(await copy()).toEqual([
    { ...card(1), syncedAt: NOW },
    { ...card(2), syncedAt: NOW },
  ]);
});

test("тот же список ещё раз — ничего не меняется, время прежнее", async () => {
  await apply([card(1)]);
  await expect(apply([card(1)], LATER)).resolves.toEqual({ created: 0, updated: 0, removed: 0, unlinked: 0 });
  expect((await copy())[0].syncedAt).toEqual(NOW);
});

test("изменённая карточка обновляется вместе со временем", async () => {
  await apply([card(1)]);
  await expect(apply([card(1, { name: "БУХ-03", contactName: "Анна К." })], LATER)).resolves.toMatchObject({ updated: 1 });
  expect((await copy())[0]).toMatchObject({ name: "БУХ-03", contactName: "Анна К.", syncedAt: LATER });
});

test("карточки, которой нет в списке, больше нет; привязка ПК к ней снята и записана в журнал", async () => {
  await apply([card(1), card(2)]);
  await link(cardId(1));
  await expect(apply([card(2)])).resolves.toEqual({ created: 0, updated: 0, removed: 1, unlinked: 1 });
  expect((await copy()).map((c) => c.id)).toEqual([cardId(2)]);
  expect(await cardOfDevice()).toBeNull();
  const [entry] = await t.db
    .select()
    .from(journal)
    .where(and(eq(journal.action, "device.cmdb_unlinked"), eq(journal.targetId, device)))
    .orderBy(desc(journal.id));
  expect(entry).toMatchObject({ engineerId: null, details: { cmdbItemId: cardId(1), reason: "card_removed", by: "service-desk" } });
});

test("карточка перешла к другому клиенту — привязка снята", async () => {
  await apply([card(1)]);
  await link(cardId(1));
  await expect(apply([card(1, { companyId: OTHER })])).resolves.toMatchObject({ updated: 1, unlinked: 1 });
  expect(await cardOfDevice()).toBeNull();
});

test("пустой список при непустой копии — 400, копия цела", async () => {
  await apply([card(1)]);
  await expect(apply([])).rejects.toThrow(new BadRequestException(EMPTY_CMDB_SNAPSHOT));
  expect(await copy()).toHaveLength(1);
});

test("пустой список при пустой копии — ничего не делает", async () => {
  await expect(apply([])).resolves.toEqual({ created: 0, updated: 0, removed: 0, unlinked: 0 });
});

test("одна карточка дважды в списке — берётся последняя", async () => {
  await expect(apply([card(1, { name: "Старое" }), card(1, { name: "Новое" })])).resolves.toMatchObject({ created: 1 });
  expect((await copy())[0].name).toBe("Новое");
});

test("больше одной пачки (1200 карточек) — добавляются и удаляются целиком", async () => {
  const many = Array.from({ length: 1200 }, (_, i) => card(i + 1));
  await expect(apply(many)).resolves.toMatchObject({ created: 1200 });
  await expect(apply([card(1)])).resolves.toMatchObject({ removed: 1199 });
  expect(await copy()).toHaveLength(1);
}, 30_000);
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run src/desk-integration/cmdb-snapshot.test.ts`
Expected: FAIL — нет модуля `./cmdb-snapshot`.

- [ ] **Шаг 3: замена копии**

Создать `src/desk-integration/cmdb-snapshot.ts`:

```ts
import { BadRequestException } from "@nestjs/common";
import { inArray, sql } from "drizzle-orm";
import { cmdbItems, devices } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { unlinkDevices } from "../devices/cmdb-links";

/** Карточка оборудования из деска (id и companyId — uuid в нижнем регистре). */
export interface CmdbCard {
  readonly id: string;
  readonly companyId: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
}

export interface CmdbSnapshotResult {
  readonly created: number;
  readonly updated: number;
  readonly removed: number;
  /** У скольких ПК сняли привязку (карточка исчезла или ушла к другому клиенту). */
  readonly unlinked: number;
}

export const EMPTY_CMDB_SNAPSHOT = "Пустой список карточек из Service Desk — замена копии отменена";

/** Столько строк в одном запросе: 9 полей × 500 — далеко от предела параметров PostgreSQL. */
const CHUNK = 500;
const FROM_DESK = { engineerId: null, ip: null } as const;

type Row = typeof cmdbItems.$inferSelect;

function chunks<T>(list: readonly T[]): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) parts.push(list.slice(i, i + CHUNK));
  return parts;
}

function differs(row: Row, card: CmdbCard): boolean {
  return (
    row.companyId !== card.companyId ||
    row.name !== card.name ||
    row.cardNo !== card.cardNo ||
    row.serialNumber !== card.serialNumber ||
    row.model !== card.model ||
    row.typeName !== card.typeName ||
    row.contactName !== card.contactName
  );
}

/**
 * Заменяет копию карточек полным списком из деска внутри транзакции: новых добавляет, изменённые
 * обновляет, отсутствующих удаляет. Привязки ПК к удалённым карточкам и к карточкам, ушедшим к другому
 * клиенту, снимаются (журнал, by: service-desk). Пустой список при непустой копии — 400: сбой деска
 * не должен разом отвязать все ПК.
 */
export async function applyCmdbSnapshot(tx: DbOrTx, cards: readonly CmdbCard[], now: Date): Promise<CmdbSnapshotResult> {
  const current = await tx.select().from(cmdbItems);
  if (cards.length === 0 && current.length > 0) throw new BadRequestException(EMPTY_CMDB_SNAPSHOT);
  const known = new Map(current.map((row) => [row.id, row]));
  // Одна карточка дважды — берём последнюю.
  const incoming = [...new Map(cards.map((card) => [card.id, card])).values()];
  const fresh = incoming.filter((card) => !known.has(card.id));
  const changed = incoming.filter((card) => {
    const row = known.get(card.id);
    return row !== undefined && differs(row, card);
  });
  const keep = new Set(incoming.map((card) => card.id));
  const gone = current.filter((row) => !keep.has(row.id)).map((row) => row.id);
  const otherClient = changed.filter((card) => known.get(card.id)?.companyId !== card.companyId).map((card) => card.id);

  let unlinked = 0;
  for (const ids of chunks(gone)) {
    // Блокируем уходящие карточки: идущая сейчас привязка инженера закончится раньше, и мы её снимем.
    await tx.select({ id: cmdbItems.id }).from(cmdbItems).where(inArray(cmdbItems.id, ids)).for("update");
    unlinked += await unlinkDevices(tx, inArray(devices.cmdbItemId, ids), "card_removed", FROM_DESK);
    await tx.delete(cmdbItems).where(inArray(cmdbItems.id, ids));
  }
  for (const ids of chunks(otherClient)) {
    unlinked += await unlinkDevices(tx, inArray(devices.cmdbItemId, ids), "card_other_client", FROM_DESK);
  }
  for (const part of chunks([...fresh, ...changed])) {
    await tx
      .insert(cmdbItems)
      .values(part.map((card) => ({ ...card, syncedAt: now })))
      .onConflictDoUpdate({
        target: cmdbItems.id,
        set: {
          companyId: sql`excluded.company_id`,
          name: sql`excluded.name`,
          cardNo: sql`excluded.card_no`,
          serialNumber: sql`excluded.serial_number`,
          model: sql`excluded.model`,
          typeName: sql`excluded.type_name`,
          contactName: sql`excluded.contact_name`,
          syncedAt: sql`excluded.synced_at`,
        },
      });
  }
  return { created: fresh.length, updated: changed.length, removed: gone.length, unlinked };
}
```

- [ ] **Шаг 4: убедиться, что тест замены проходит**

Run: `cd services/remote-service && npx vitest run src/desk-integration/cmdb-snapshot.test.ts`
Expected: PASS.

- [ ] **Шаг 5: написать падающий сквозной тест маршрута**

Создать `test/desk-cmdb.e2e.test.ts`:

```ts
import request from "supertest";
import { integrationState } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, NOW, startApp } from "./desk-harness";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const SNAPSHOT = "/api/integration/desk/cmdb/snapshot";
const item = (n: number, over: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  companyId: COMPANY,
  name: `ПК-${n}`,
  cardNo: n,
  serialNumber: `SN${n}`,
  model: "ThinkCentre",
  typeName: "Рабочая станция",
  contactName: "Анна К.",
  ...over,
});

let h: Harness;
const desk = deskClient(() => h.app);

beforeAll(async () => {
  h = await startApp();
});
afterAll(async () => {
  await h.close();
});

describe("снимок карточек оборудования", () => {
  test("без ключа — 401", async () => {
    await request(h.app.getHttpServer()).put(SNAPSHOT).send({ items: [] }).expect(401);
  });

  test("связка не включена — 409", async () => {
    await desk.put(SNAPSHOT, { items: [item(1)] }).expect(409);
  });

  test("после включения — копия, счётчики и время обмена", async () => {
    await enableDirectly(h.t.db);
    const res = await desk.put(SNAPSHOT, { items: [item(1), item(2, { cardNo: null, serialNumber: "  ", model: null })] }).expect(200);
    expect(res.body.data).toEqual({ created: 2, updated: 0, removed: 0, unlinked: 0 });
    const [state] = await h.t.db.select().from(integrationState);
    expect(state.lastExchangeAt).toEqual(NOW);
  });

  test("uuid в верхнем регистре приводится к нижнему", async () => {
    const res = await desk.put(SNAPSHOT, { items: [item(1, { id: item(1).id.toUpperCase(), companyId: COMPANY.toUpperCase() }), item(2, { cardNo: null, serialNumber: null, model: null })] }).expect(200);
    expect(res.body.data).toEqual({ created: 0, updated: 0, removed: 0, unlinked: 0 });
  });

  test("пустой список при непустой копии — 400", async () => {
    const res = await desk.put(SNAPSHOT, { items: [] }).expect(400);
    expect(res.body.error).toMatch(/Пустой список карточек/);
  });

  test.each([
    ["нет имени", { name: "" }],
    ["номер не положительный", { cardNo: 0 }],
    ["номер дробный", { cardNo: 1.5 }],
    ["клиент не uuid", { companyId: "не-uuid" }],
    ["карточка не uuid", { id: "512" }],
    ["слишком длинное имя", { name: "я".repeat(301) }],
  ])("неверная карточка (%s) — 400, копия не тронута", async (_title, over) => {
    await desk.put(SNAPSHOT, { items: [item(1, over)] }).expect(400);
  });
});
```

- [ ] **Шаг 6: убедиться, что тест падает**

Run: `cd services/remote-service && npx vitest run test/desk-cmdb.e2e.test.ts`
Expected: FAIL — маршрута нет (404).

- [ ] **Шаг 7: общие помощники обмена**

Создать `src/desk-integration/exchange.ts`:

```ts
import { ConflictException } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { integrationState } from "../db/schema";
import type { DbOrTx } from "../db/types";

export const NOT_ENABLED = "Связка с Service Desk не включена в Remote";

/** Отметка «связь была» — до транзакции, чтобы её не откатил отказ. */
export async function markExchange(db: DbOrTx, now: Date): Promise<void> {
  await db.update(integrationState).set({ lastExchangeAt: now }).where(eq(integrationState.id, 1));
}

/**
 * Блокирует строку состояния связки (FOR UPDATE): все записи из деска и включение связки
 * идут по очереди. Связка выключена — 409.
 */
export async function lockEnabled(tx: DbOrTx): Promise<void> {
  const [state] = await tx.select().from(integrationState).where(eq(integrationState.id, 1)).for("update");
  if (!state.enabled) throw new ConflictException(NOT_ENABLED);
}
```

В `src/desk-integration/desk-sync.service.ts`:
- удалить `const NOT_ENABLED = …;`;
- импорт: `import { lockEnabled, markExchange } from "./exchange";`;
- тело `requireEnabled` заменить на `await lockEnabled(tx);`, тело `touch` — на `await markExchange(this.db, this.clock.now());` (комментарии методов оставить).

- [ ] **Шаг 8: служба и маршрут**

Создать `src/desk-integration/desk-cmdb.service.ts`:

```ts
import { Inject, Injectable } from "@nestjs/common";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { applyCmdbSnapshot, type CmdbCard, type CmdbSnapshotResult } from "./cmdb-snapshot";
import { lockEnabled, markExchange } from "./exchange";

/** Оборудование из деска: копия карточек, список ПК для деска и привязки, сделанные в деске. */
@Injectable()
export class DeskCmdbService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async applySnapshot(cards: readonly CmdbCard[]): Promise<CmdbSnapshotResult> {
    const now = this.clock.now();
    await markExchange(this.db, now);
    return this.db.transaction(async (tx) => {
      await lockEnabled(tx);
      return applyCmdbSnapshot(tx, cards, now);
    });
  }
}
```

В `src/desk-integration/desk-integration.controller.ts`:
- импорт: `import { DeskCmdbService } from "./desk-cmdb.service";`;
- после `const sessionResult = …;` добавить:

```ts
/** До 20 000 карточек за раз; тело — до DESK_CMDB_BODY_LIMIT (8 МБ, см. body-guards). */
const MAX_CMDB = 20_000;
const lowerUuid = (message: string) => z.string().uuid(message).transform((value) => value.toLowerCase());
/** Необязательный текст карточки: пустое и одни пробелы — null. */
const cardText = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => {
      const trimmed = (value ?? "").trim();
      return trimmed === "" ? null : trimmed;
    });
const cmdbSnapshot = z.object({
  items: z
    .array(
      z.object({
        id: lowerUuid("неверный идентификатор карточки"),
        companyId: lowerUuid("неверный идентификатор клиента"),
        name: z.string().trim().min(1, "не может быть пустым").max(300),
        cardNo: z.number().int().min(1).max(2_147_483_647).nullable(),
        serialNumber: cardText(200),
        model: cardText(300),
        typeName: cardText(200),
        contactName: cardText(300),
      }),
    )
    .max(MAX_CMDB),
});
```

- конструктор:

```ts
  constructor(
    @Inject(DeskSyncService) private readonly sync: DeskSyncService,
    @Inject(DeskCmdbService) private readonly cmdb: DeskCmdbService,
  ) {}
```

- после метода `engineers` добавить:

```ts
  /** Полный список активных карточек оборудования клиентов: заменяет копию в Remote. */
  @Put("cmdb/snapshot")
  async cmdbSnapshot(@Body(new ZodPipe(cmdbSnapshot)) body: z.infer<typeof cmdbSnapshot>) {
    return ok(await this.cmdb.applySnapshot(body.items));
  }
```

В `src/desk-integration/desk-integration.module.ts`: `import { DeskCmdbService } from "./desk-cmdb.service";`, в `providers` добавить `DeskCmdbService`.

- [ ] **Шаг 9: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run src/desk-integration test/desk-cmdb.e2e.test.ts test/desk-integration.e2e.test.ts test/desk-snapshot-guard.e2e.test.ts test/desk-engineers.e2e.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Шаг 10: коммит**

```bash
git add services/remote-service/src/desk-integration services/remote-service/test/desk-cmdb.e2e.test.ts
git commit -m "feat: копия карточек оборудования из деска (снимок от переходника)"
```

---

### Задача 7: снимок карточек — тело до 8 МБ (сервис и nginx)

**Files:**
- Modify: `services/remote-service/src/common/body-guards.ts`, `services/remote-service/src/create-app.ts`, `engine/public/console.conf.template`
- Test: `services/remote-service/test/desk-body-limit.e2e.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В конец `test/desk-body-limit.e2e.test.ts` добавить:

```ts
describe("снимок карточек оборудования — до 8 МБ", () => {
  const CMDB = "/api/integration/desk/cmdb/snapshot";
  const COMPANY = "11111111-2222-4333-8444-555555555555";
  const typical = (i: number) => ({
    id: randomUUID(),
    companyId: COMPANY,
    name: `Рабочее место бухгалтерии ${i}`,
    cardNo: i + 1,
    serialNumber: `PF${String(i).padStart(8, "0")}`,
    model: "ThinkCentre M70q Gen 3",
    typeName: "Рабочая станция",
    contactName: "Иванова Анна Сергеевна",
  });

  test("2000 карточек (больше 1 МБ) проходят", async () => {
    const items = Array.from({ length: 2000 }, (_, i) => typical(i));
    expect(Buffer.byteLength(JSON.stringify({ items }))).toBeGreaterThan(64 * 1024);
    const res = await request(h.app.getHttpServer()).put(CMDB).set("Authorization", `Bearer ${KEY}`).send({ items }).expect(200);
    expect(res.body.data).toMatchObject({ created: 2000 });
  }, 30_000);

  test("20 000 карточек обычной длины укладываются в 8 МБ (без ключа — 401, не 413)", async () => {
    const items = Array.from({ length: 20_000 }, (_, i) => typical(i));
    const size = Buffer.byteLength(JSON.stringify({ items }));
    expect(size).toBeGreaterThan(1024 * 1024);
    expect(size).toBeLessThan(8 * 1024 * 1024);
    await request(h.app.getHttpServer()).put(CMDB).send({ items }).expect(401);
  }, 30_000);

  test("больше 8 МБ — 413 в формате API", async () => {
    const res = await request(h.app.getHttpServer())
      .put(CMDB)
      .set("Authorization", `Bearer ${KEY}`)
      .send({ items: [{ ...typical(0), name: "x".repeat(8 * 1024 * 1024 + 1) }] })
      .expect(413);
    expect(res.body).toEqual(TOO_LARGE);
  });
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run test/desk-body-limit.e2e.test.ts`
Expected: FAIL — 2000 карточек получают 413 (лимит 64 КБ).

- [ ] **Шаг 3: лимит в сервисе**

В `src/common/body-guards.ts` после `DESK_ROSTER_BODY_LIMIT` добавить:

```ts
/**
 * Полный список карточек оборудования из деска — до 20 000 (MAX_CMDB) одним запросом, до 8 МБ
 * (в nginx — так же). Карточка обычной длины — около 330 байт, 20 000 — около 6,6 МБ.
 */
export const DESK_CMDB_PATH = "/api/integration/desk/cmdb/snapshot";
export const DESK_CMDB_BODY_LIMIT = "8mb";
```

В `src/create-app.ts` добавить `DESK_CMDB_BODY_LIMIT, DESK_CMDB_PATH` в импорт из `./common/body-guards` и после строки `app.use(DESK_ROSTER_PATH, …)` добавить:

```ts
  app.use(DESK_CMDB_PATH, json({ limit: DESK_CMDB_BODY_LIMIT }));
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run test/desk-body-limit.e2e.test.ts src/common`
Expected: PASS.

- [ ] **Шаг 5: nginx консоли**

В `engine/public/console.conf.template`:
- строку 10 заменить (переходник теперь делает в минуту ещё снимок карточек, список ПК и привязки):

```nginx
limit_req_zone $binary_remote_addr zone=vo_desk:1m rate=60r/m;
```

- в `location /api/integration/desk/` строку `limit_req zone=vo_desk burst=10 nodelay;` заменить на `limit_req zone=vo_desk burst=20 nodelay;`;
- обновить комментарий над вложенными `location` и после `location = /api/integration/desk/engineers/snapshot { … }` добавить:

```nginx
            # Карточки оборудования клиентов (до 20 000) — до 8 МБ, как у сервиса.
            location = /api/integration/desk/cmdb/snapshot {
                client_max_body_size 8m;
                proxy_read_timeout 60s;
                proxy_pass $remote_service_upstream;
            }
```

Проверка синтаксиса (на машине с docker): `docker run --rm -v "$PWD/engine/public/console.conf.template:/etc/nginx/templates/default.conf.template:ro" nginx:1.27-alpine nginx -t` — если шаблон требует переменных окружения, проверить через тот же способ, каким его проверяет `scripts/deploy.sh` (поиск: `grep -n "nginx -t" scripts/deploy.sh`). Expected: `syntax is ok`.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/common/body-guards.ts services/remote-service/src/create-app.ts services/remote-service/test/desk-body-limit.e2e.test.ts engine/public/console.conf.template
git commit -m "feat: снимок карточек оборудования до 8 МБ (сервис и nginx)"
```

---

### Задача 8: список ПК для деска и привязка из деска

**Files:**
- Modify: `services/remote-service/src/desk-integration/desk-cmdb.service.ts`, `services/remote-service/src/desk-integration/desk-integration.controller.ts`
- Test: `services/remote-service/test/desk-cmdb.e2e.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `test/desk-cmdb.e2e.test.ts`:
- импорты дополнить:

```ts
import { and, eq } from "drizzle-orm";
import { devices, journal } from "../src/db/schema";
import { addDeskOrganization, addDevice, addOrganization } from "./fixtures";
```

- в конец файла добавить:

```ts
describe("ПК для деска и привязка из деска", () => {
  const OTHER = "22222222-2222-4333-8444-555555555555";
  const CARD = item(1).id;
  const OTHER_CARD = "00000000-0000-4000-8000-000000000777";
  const DESK_EMP = "33333333-3333-4333-8333-333333333333";
  const linkUrl = (id: string) => `/api/integration/desk/devices/${id}/cmdb`;
  const requestId = (n: number) => `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`;
  let pcA: string;
  let pcB: string;
  let ownPc: string;

  beforeAll(async () => {
    const org = await addDeskOrganization(h.t.db, "Клиент", COMPANY.toUpperCase());
    await addDeskOrganization(h.t.db, "Другой", OTHER);
    pcA = await addDevice(h.t.db, "500000001", "Б-ПК-1", org);
    pcB = await addDevice(h.t.db, "500000002", "А-ПК-2", org);
    ownPc = await addDevice(h.t.db, "500000003", "Свой", await addOrganization(h.t.db, "Своя"));
    await addDevice(h.t.db, "500000004", "Неразобранный", null);
    const gone = await addDevice(h.t.db, "500000005", "Удалённый", org);
    await h.t.db.update(devices).set({ deletedAt: NOW }).where(eq(devices.id, gone));
    await h.t.db.update(devices).set({ lastSeenAt: NOW, os: "Windows 11" }).where(eq(devices.id, pcA));
    await desk.put(SNAPSHOT, { items: [item(1), item(2), item(7, { id: OTHER_CARD, companyId: OTHER })] }).expect(200);
  });

  test("список ПК: только живые ПК клиентов из деска, клиент — в нижнем регистре", async () => {
    const res = await desk.get("/api/integration/desk/devices").expect(200);
    expect(res.body.data).toEqual([
      { id: pcB, name: "А-ПК-2", companyId: COMPANY, online: false, lastSeenAt: null, os: null, cmdbItemId: null },
      { id: pcA, name: "Б-ПК-1", companyId: COMPANY, online: true, lastSeenAt: NOW.toISOString(), os: "Windows 11", cmdbItemId: null },
    ]);
    expect(res.body.data.map((d: { id: string }) => d.id)).not.toContain(ownPc);
  });

  test("привязка из деска: { ok: true }, видна в списке, журнал с by и deskEngineerId", async () => {
    const res = await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: requestId(1), by: DESK_EMP }).expect(200);
    expect(res.body.data).toEqual({ ok: true });
    const list = (await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[];
    expect(list.find((d) => d.id === pcA)?.cmdbItemId).toBe(CARD);
    const entries = await h.t.db.select().from(journal).where(and(eq(journal.action, "device.cmdb_linked"), eq(journal.targetId, pcA)));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ engineerId: null, details: { by: "service-desk", deskEngineerId: DESK_EMP, requestId: requestId(1) } });
  });

  test("повтор с тем же requestId — 200 без изменений, даже если с тех пор привязку меняли", async () => {
    await desk.post(linkUrl(pcB), { cmdbItemId: CARD, requestId: requestId(2), by: DESK_EMP }).expect(200);
    // Карточка ушла к pcB («последнее побеждает»); старый запрос для pcA её не возвращает.
    await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: requestId(1), by: DESK_EMP }).expect(200);
    const list = (await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[];
    expect(list.find((d) => d.id === pcA)?.cmdbItemId).toBeNull();
    expect(list.find((d) => d.id === pcB)?.cmdbItemId).toBe(CARD);
  });

  test("отвязка из деска", async () => {
    await desk.post(linkUrl(pcB), { cmdbItemId: null, requestId: requestId(3), by: DESK_EMP }).expect(200);
    const list = (await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[];
    expect(list.find((d) => d.id === pcB)?.cmdbItemId).toBeNull();
  });

  test("отказы с текстом: карточки или ПК нет — 404, другой клиент или ПК не из деска — 409; отказ не запоминается", async () => {
    const missing = await desk.post(linkUrl(pcA), { cmdbItemId: "00000000-0000-4000-8000-000000000999", requestId: requestId(4), by: DESK_EMP }).expect(404);
    expect(missing.body.error).toBe("Карточка оборудования не найдена");
    await desk.post(linkUrl("00000000-0000-4000-8000-0000000000ff"), { cmdbItemId: CARD, requestId: requestId(5), by: DESK_EMP }).expect(404);
    await desk.post(linkUrl(pcA), { cmdbItemId: OTHER_CARD, requestId: requestId(6), by: DESK_EMP }).expect(409);
    const own = await desk.post(linkUrl(ownPc), { cmdbItemId: CARD, requestId: requestId(7), by: DESK_EMP }).expect(409);
    expect(own.body.error).toBe("Сначала отнесите ПК к клиенту из Service Desk");
    // Тот же requestId после отказа проверяется заново.
    await desk.post(linkUrl(pcA), { cmdbItemId: "00000000-0000-4000-8000-000000000999", requestId: requestId(4), by: DESK_EMP }).expect(404);
  });

  test("неверное тело — 400", async () => {
    await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: "нет", by: DESK_EMP }).expect(400);
    await desk.post(linkUrl(pcA), { cmdbItemId: CARD, requestId: requestId(8), by: "desk-emp-1" }).expect(400);
    await desk.post(linkUrl(pcA), { requestId: requestId(9), by: DESK_EMP }).expect(400);
  });

  test("без ключа — 401", async () => {
    await request(h.app.getHttpServer()).get("/api/integration/desk/devices").expect(401);
  });
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd services/remote-service && npx vitest run test/desk-cmdb.e2e.test.ts`
Expected: FAIL — маршрутов нет.

- [ ] **Шаг 3: служба**

В `src/desk-integration/desk-cmdb.service.ts`:
- импорты заменить на:

```ts
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { deskCmdbRequests, devices, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { setDeviceCmdb } from "../devices/cmdb-links";
import { isUniqueViolation } from "../devices/db-errors";
import { isOnline } from "../devices/views";
import { applyCmdbSnapshot, type CmdbCard, type CmdbSnapshotResult } from "./cmdb-snapshot";
import { lockEnabled, markExchange } from "./exchange";
```

- перед классом добавить:

```ts
/** ПК клиента из деска — для копии в деске. */
export interface DeskDeviceView {
  readonly id: string;
  readonly name: string;
  readonly companyId: string;
  readonly online: boolean;
  readonly lastSeenAt: string | null;
  readonly os: string | null;
  readonly cmdbItemId: string | null;
}

export interface DeskLink {
  readonly cmdbItemId: string | null;
  readonly requestId: string;
  /** uuid сотрудника деска, сделавшего привязку. */
  readonly by: string;
}

const CMDB_RACE = "Карточку только что привязали к другому ПК — повторите";
```

- в класс добавить методы:

```ts
  /** ПК в живых организациях из деска (без удалённых) — полный список для копии в деске. */
  async devices(): Promise<DeskDeviceView[]> {
    const now = this.clock.now();
    await markExchange(this.db, now);
    const rows = await this.db
      .select({ device: devices, companyId: organizations.externalId })
      .from(devices)
      .innerJoin(organizations, eq(organizations.id, devices.organizationId))
      .where(and(isNull(devices.deletedAt), eq(organizations.source, "service-desk"), isNull(organizations.deletedAt)))
      .orderBy(asc(devices.name), asc(devices.id));
    return rows.flatMap(({ device, companyId }) =>
      companyId === null
        ? []
        : [
            {
              id: device.id,
              name: device.name,
              companyId: companyId.toLowerCase(),
              online: isOnline(device.lastSeenAt, now),
              lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
              os: device.os,
              cmdbItemId: device.cmdbItemId,
            },
          ],
    );
  }

  /**
   * Привязка, сделанная в деске: те же проверки и «последнее побеждает», что у инженера.
   * Повтор с тем же requestId — без изменений. Отказ (404/409) откатывает и запись о запросе.
   */
  async link(deviceId: string, link: DeskLink): Promise<{ ok: true }> {
    await markExchange(this.db, this.clock.now());
    try {
      await this.db.transaction(async (tx) => {
        await lockEnabled(tx);
        const [fresh] = await tx
          .insert(deskCmdbRequests)
          .values({ requestId: link.requestId, deviceId, cmdbItemId: link.cmdbItemId })
          .onConflictDoNothing()
          .returning({ requestId: deskCmdbRequests.requestId });
        if (fresh === undefined) return;
        await setDeviceCmdb(tx, deviceId, link.cmdbItemId, { kind: "desk", deskEngineerId: link.by, requestId: link.requestId });
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(CMDB_RACE);
      throw error;
    }
    return { ok: true };
  }
```

- [ ] **Шаг 4: маршруты**

В `src/desk-integration/desk-integration.controller.ts`:
- после `const cmdbSnapshot = …;` добавить:

```ts
const deskLink = z.object({
  cmdbItemId: lowerUuid("неверный идентификатор карточки").nullable(),
  requestId: z.string().uuid("неверный идентификатор запроса"),
  by: z.string().uuid("неверный идентификатор сотрудника"),
});
```

- после метода `cmdbSnapshot` добавить:

```ts
  /** ПК клиентов из деска с «в сети» и привязкой — полный список для копии в деске. */
  @Get("devices")
  async devices() {
    return ok(await this.cmdb.devices());
  }

  /** Привязка ПК к карточке, сделанная в деске (null — отвязать). */
  @Post("devices/:id/cmdb")
  @HttpCode(200)
  async deviceCmdb(@Param("id", new ZodPipe(uuidParam)) id: string, @Body(new ZodPipe(deskLink)) body: z.infer<typeof deskLink>) {
    return ok(await this.cmdb.link(id, body));
  }
```

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd services/remote-service && npx vitest run test/desk-cmdb.e2e.test.ts && npx tsc --noEmit`
Expected: PASS.

- [ ] **Шаг 6: коммит**

```bash
git add services/remote-service/src/desk-integration services/remote-service/test/desk-cmdb.e2e.test.ts
git commit -m "feat: список ПК для деска и привязка к карточке из деска"
```

---

### Задача 9: сквозной сценарий «Remote ↔ деск»

**Files:**
- Test: `services/remote-service/test/desk-cmdb-flow.e2e.test.ts` (новый)

- [ ] **Шаг 1: написать сквозной тест**

Создать `test/desk-cmdb-flow.e2e.test.ts`:

```ts
import { asc, eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { engineers, journal } from "../src/db/schema";
import { deskClient, enableDirectly, type Harness, startApp } from "./desk-harness";
import { addDeskOrganization, addDevice } from "./fixtures";

const COMPANY = "11111111-2222-4333-8444-555555555555";
const CARD = "00000000-0000-4000-8000-000000000512";
const CARD_2 = "00000000-0000-4000-8000-000000000513";
const DESK_EMP = "33333333-3333-4333-8333-333333333333";
const cards = (...ids: string[]) => ({
  items: ids.map((id, i) => ({ id, companyId: COMPANY, name: `БУХ-0${i + 3}`, cardNo: 512 + i, serialNumber: `PF2XK9L${i + 1}` })),
});

let h: Harness;
let cookie: string;
let pcA: string;
let pcB: string;
const desk = deskClient(() => h.app);
const asEngineer = (url: string, body: object) => request(h.app.getHttpServer()).put(url).set("Cookie", cookie).send(body);
const deskView = async () =>
  Object.fromEntries(((await desk.get("/api/integration/desk/devices").expect(200)).body.data as { id: string; cmdbItemId: string | null }[]).map((d) => [d.id, d.cmdbItemId]));

beforeAll(async () => {
  h = await startApp();
  await enableDirectly(h.t.db);
  await h.t.db.insert(engineers).values({ login: "worker", name: "Инженер", passwordHash: await hashPassword("пароль-рабочий") });
  const res = await request(h.app.getHttpServer()).post("/api/auth/login").send({ login: "worker", password: "пароль-рабочий" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  const org = await addDeskOrganization(h.t.db, "Клиент", COMPANY);
  pcA = await addDevice(h.t.db, "600000001", "ПК-1", org);
  pcB = await addDevice(h.t.db, "600000002", "ПК-2", org);
});
afterAll(async () => {
  await h.close();
});

test("карточки из деска → привязка в Remote → деск видит → привязка в деске перебивает → карточка исчезла", async () => {
  await desk.put("/api/integration/desk/cmdb/snapshot", cards(CARD, CARD_2)).expect(200);

  // Инженер Remote привязывает ПК-1 к №512 — деск видит это в следующем обмене.
  await asEngineer(`/api/devices/${pcA}/cmdb`, { cmdbItemId: CARD }).expect(200);
  expect(await deskView()).toEqual({ [pcA]: CARD, [pcB]: null });

  // В деске ту же карточку привязали к ПК-2 — последнее побеждает, у ПК-1 снято.
  await desk.post(`/api/integration/desk/devices/${pcB}/cmdb`, { cmdbItemId: CARD, requestId: "44444444-4444-4444-8444-000000000001", by: DESK_EMP }).expect(200);
  expect(await deskView()).toEqual({ [pcA]: null, [pcB]: CARD });

  // Карточку списали в деске — привязка снята, у ПК в Remote карточки нет.
  const res = await desk.put("/api/integration/desk/cmdb/snapshot", cards(CARD_2)).expect(200);
  expect(res.body.data).toMatchObject({ removed: 1, unlinked: 1 });
  expect(await deskView()).toEqual({ [pcA]: null, [pcB]: null });

  const history = await h.t.db
    .select({ action: journal.action, targetId: journal.targetId, details: journal.details })
    .from(journal)
    .where(eq(journal.targetType, "device"))
    .orderBy(asc(journal.id));
  expect(history.map((e) => [e.action, e.targetId, (e.details as { reason?: string }).reason ?? null])).toEqual([
    ["device.cmdb_linked", pcA, null],
    ["device.cmdb_unlinked", pcA, "moved_to_other_device"],
    ["device.cmdb_linked", pcB, null],
    ["device.cmdb_unlinked", pcB, "card_removed"],
  ]);
});
```

- [ ] **Шаг 2: запустить**

Run: `cd services/remote-service && npx vitest run test/desk-cmdb-flow.e2e.test.ts`
Expected: PASS (логика уже есть; если падает — искать причину в задачах 3–8, тест не подгонять).

- [ ] **Шаг 3: коммит**

```bash
git add services/remote-service/test/desk-cmdb-flow.e2e.test.ts
git commit -m "test: сквозной сценарий привязки оборудования Remote ↔ деск"
```

---

## Консоль

### Задача 10: переход после входа на `/connect/<uuid>` и адрес страницы подключения

**Files:**
- Modify: `apps/web/src/domain/auth.ts`
- Create: `apps/web/src/domain/connectLink.ts`
- Test: `apps/web/src/domain/auth.test.ts`, `apps/web/src/domain/connectLink.test.ts` (новый)

- [ ] **Шаг 1: написать падающие тесты**

В `src/domain/auth.test.ts` в `describe("deskNextPath: …")` добавить:

```ts
  const DEVICE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
  it("окно сеанса ПК из деска — как есть, с номером заявки и без", () => {
    expect(deskNextPath(`/connect/${DEVICE}`)).toBe(`/connect/${DEVICE}`);
    expect(deskNextPath(`/connect/${DEVICE}?ticket=1024`)).toBe(`/connect/${DEVICE}?ticket=1024`);
  });
  it.each([["/connect/184220517"], [`/connect/${DEVICE}?ticket=0`], [`/connect/${DEVICE}?ticket=1024&x=1`], [`//evil.example.test/connect/${DEVICE}`]])(
    "кривой адрес подключения — на главную (%s)",
    (value) => {
      expect(deskNextPath(value)).toBe("/");
    },
  );
```

Создать `src/domain/connectLink.test.ts`:

```ts
import { connectTargetUrl, readConnectLink } from "./connectLink";

const DEVICE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("ссылка «Подключиться» из Service Desk", () => {
  it("uuid ПК и номер заявки", () => {
    expect(readConnectLink(DEVICE, "1024")).toEqual({ deviceId: DEVICE, ticket: 1024 });
    expect(readConnectLink(DEVICE.toUpperCase(), null)).toEqual({ deviceId: DEVICE, ticket: null });
  });

  it.each([["184220517"], [""], [`${DEVICE}x`]])("не uuid — null (%s)", (value) => {
    expect(readConnectLink(value, null)).toBeNull();
  });

  it("кривой номер заявки — без заявки", () => {
    expect(readConnectLink(DEVICE, "abc")).toEqual({ deviceId: DEVICE, ticket: null });
  });

  it("адрес окна сеанса — по ID ПК, с заявкой или без", () => {
    expect(connectTargetUrl("730 118 442", 1024)).toBe("/session/730%20118%20442?ticket=1024");
    expect(connectTargetUrl("730 118 442", null)).toBe("/session/730%20118%20442");
  });
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/domain/auth.test.ts src/domain/connectLink.test.ts`
Expected: FAIL.

- [ ] **Шаг 3: реализация**

В `src/domain/auth.ts` заменить комментарий и объявление `DESK_NEXT`:

```ts
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/** Куда можно перейти после входа через Service Desk (как проверяет сервис): «Подключение по заявке» или окно сеанса ПК. */
const DESK_NEXT = new RegExp(
  `^(?:/from-ticket\\?ticket=${TICKET_NUMBER}(?:&company=${UUID})?|/connect/${UUID}(?:\\?ticket=${TICKET_NUMBER})?)$`,
  "i",
);
```

Создать `src/domain/connectLink.ts`:

```ts
import { sessionWindowUrl, ticketFromSearch, ticketSessionUrl } from "./connect";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** «Подключиться» из Service Desk: ПК по id в Remote и, если есть, номер заявки. */
export interface ConnectLink {
  readonly deviceId: string;
  readonly ticket: number | null;
}

export function readConnectLink(deviceId: string, ticket: string | null): ConnectLink | null {
  if (!UUID.test(deviceId)) return null;
  return { deviceId: deviceId.toLowerCase(), ticket: ticketFromSearch(ticket) };
}

/** Окно сеанса консоли открывается по ID ПК в движке; с заявкой — сеанс сразу привязан к ней. */
export function connectTargetUrl(engineId: string, ticket: number | null): string {
  return ticket === null ? sessionWindowUrl(engineId) : ticketSessionUrl(engineId, ticket);
}
```

- [ ] **Шаг 4: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run src/domain/auth.test.ts src/domain/connectLink.test.ts`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/domain/auth.ts apps/web/src/domain/auth.test.ts apps/web/src/domain/connectLink.ts apps/web/src/domain/connectLink.test.ts
git commit -m "feat(web): переход после входа на окно сеанса ПК из деска"
```

---

### Задача 11: подписи и поиск карточек оборудования

**Files:**
- Create: `apps/web/src/domain/cmdb.ts`
- Test: `apps/web/src/domain/cmdb.test.ts` (новый)

- [ ] **Шаг 1: написать падающий тест**

Создать `src/domain/cmdb.test.ts`:

```ts
import { type CmdbItem, cmdbLabel, cmdbShortLabel, filterCmdbItems, linkedNote } from "./cmdb";

const item = (over: Partial<CmdbItem> = {}): CmdbItem => ({
  id: "c1",
  name: "БУХ-03",
  cardNo: 512,
  serialNumber: "PF2XK9L1",
  model: "ThinkCentre",
  typeName: "Рабочая станция",
  contactName: "Анна К.",
  linkedTo: null,
  ...over,
});

describe("подписи карточки", () => {
  it("полная: номер, имя, серийный номер", () => {
    expect(cmdbLabel(item())).toBe("№512 · БУХ-03 · PF2XK9L1");
  });
  it("короткая: номер и имя", () => {
    expect(cmdbShortLabel(item())).toBe("№512 · БУХ-03");
  });
  it("без номера и серийного — только имя", () => {
    expect(cmdbLabel(item({ cardNo: null, serialNumber: null }))).toBe("БУХ-03");
    expect(cmdbShortLabel(item({ cardNo: null }))).toBe("БУХ-03");
  });
});

describe("поиск в окне выбора", () => {
  const list = [item(), item({ id: "c2", name: "Касса зал 2", cardNo: 77, serialNumber: "KS-0002" }), item({ id: "c3", name: "Сервер", cardNo: null, serialNumber: null })];
  it("пустой запрос — все", () => {
    expect(filterCmdbItems(list, "  ")).toHaveLength(3);
  });
  it("по имени без учёта регистра и пробелов", () => {
    expect(filterCmdbItems(list, "кассазал").map((i) => i.id)).toEqual(["c2"]);
  });
  it("по номеру карточки, с № и без", () => {
    expect(filterCmdbItems(list, "512").map((i) => i.id)).toEqual(["c1"]);
    expect(filterCmdbItems(list, "№77").map((i) => i.id)).toEqual(["c2"]);
  });
  it("по серийному номеру", () => {
    expect(filterCmdbItems(list, "ks-0002").map((i) => i.id)).toEqual(["c2"]);
  });
});

describe("отметка «привязана к …»", () => {
  it("свободная — нет отметки", () => {
    expect(linkedNote(item(), null)).toBeNull();
  });
  it("у другого ПК — его имя", () => {
    expect(linkedNote(item({ linkedTo: "ACC-PC01" }), null)).toBe("привязана к ACC-PC01");
  });
  it("у этого же ПК — нет отметки", () => {
    expect(linkedNote(item({ linkedTo: "ACC-PC01" }), "c1")).toBeNull();
  });
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd apps/web && npx vitest run src/domain/cmdb.test.ts`
Expected: FAIL — нет модуля.

- [ ] **Шаг 3: реализация**

Создать `src/domain/cmdb.ts`:

```ts
/** Карточка оборудования в Service Desk, к которой привязан ПК. */
export interface CmdbCard {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
}

/** Карточка клиента в окне выбора; linkedTo — имя ПК, к которому она уже привязана. */
export interface CmdbItem extends CmdbCard {
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
  readonly linkedTo: string | null;
}

/** Почему кнопка «Привязать» недоступна. */
export const NEEDS_DESK_CLIENT = "Сначала отнесите ПК к клиенту из Service Desk";

const parts = (...values: (string | null)[]) => values.filter((value): value is string => Boolean(value)).join(" · ");

/** «№512 · БУХ-03» — для списка ПК и окна сеанса. */
export function cmdbShortLabel(card: CmdbCard): string {
  return parts(card.cardNo !== null ? `№${card.cardNo}` : null, card.name);
}

/** «№512 · БУХ-03 · PF2XK9L1» — для карточки ПК. */
export function cmdbLabel(card: CmdbCard): string {
  return parts(cmdbShortLabel(card), card.serialNumber);
}

const compact = (text: string) => text.toLowerCase().replace(/[\s№]+/g, "");

/** Поиск по имени, номеру карточки и серийному номеру; без учёта регистра, пробелов и «№». */
export function filterCmdbItems(items: readonly CmdbItem[], query: string): CmdbItem[] {
  const wanted = compact(query);
  if (!wanted) return [...items];
  return items.filter((item) => [item.name, item.cardNo === null ? "" : String(item.cardNo), item.serialNumber ?? ""].some((field) => compact(field).includes(wanted)));
}

/** «привязана к …», если карточка у другого ПК (не у того, который сейчас привязываем). */
export function linkedNote(item: CmdbItem, currentCardId: string | null): string | null {
  return item.linkedTo && item.id !== currentCardId ? `привязана к ${item.linkedTo}` : null;
}
```

- [ ] **Шаг 4: убедиться, что тест проходит**

Run: `cd apps/web && npx vitest run src/domain/cmdb.test.ts`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/domain/cmdb.ts apps/web/src/domain/cmdb.test.ts
git commit -m "feat(web): подписи и поиск карточек оборудования"
```

---

### Задача 12: данные консоли — карточка у ПК, список карточек, привязка

**Files:**
- Modify: `apps/web/src/domain/devices.ts`, `apps/web/src/api/types.ts`, `apps/web/src/api/serverTypes.ts`, `apps/web/src/api/http.ts`, `apps/web/src/api/httpMappers.ts`, `apps/web/src/api/httpApi.ts`
- Create: `apps/web/src/api/mock/cmdb.ts`
- Modify: `apps/web/src/api/mock/devices.ts`, `apps/web/src/api/mock/activity.ts`, `apps/web/src/api/mockApi.ts`
- Test: `apps/web/src/api/http.test.ts`, `apps/web/src/api/httpApi.test.ts`, `apps/web/src/api/httpMappers.test.ts`, `apps/web/src/api/mockApi.test.ts`

- [ ] **Шаг 1: написать падающие тесты**

В `src/api/http.test.ts` в `describe("http client")` добавить:

```ts
  it("отправляет PUT с телом", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { ok: 1 }, error: null }), { status: 200 }));
    const http = createHttp({ fetch: fetchMock as unknown as typeof fetch });
    await expect(http.put("/devices/d1/cmdb", { cmdbItemId: null })).resolves.toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledWith("/api/devices/d1/cmdb", expect.objectContaining({ method: "PUT", body: JSON.stringify({ cmdbItemId: null }) }));
  });
```

(если в файле `createHttp` импортирован под другим именем — использовать его.)

В `src/api/httpApi.test.ts` в конец добавить:

```ts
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
```

В `src/api/httpMappers.test.ts` добавить:

```ts
describe("карточка оборудования в данных ПК", () => {
  it("toDevice переносит карточку, без неё — поля нет", () => {
    const card = { id: "c-512", name: "БУХ-03", cardNo: 512, serialNumber: null };
    expect(toDevice({ ...PC, cmdb: card }, ORG, false).cmdb).toEqual(card);
    expect(toDevice({ ...PC, cmdb: null }, ORG, false)).not.toHaveProperty("cmdb");
    expect(toDevice(PC, ORG, false)).not.toHaveProperty("cmdb");
  });
});
```

(импорт `toDevice`, `PC`, `ORG` — если их ещё нет в файле, добавить из `./httpMappers` и `../test/serverFixtures`.)

В `src/api/mockApi.test.ts` добавить:

```ts
describe("тестовая реализация: оборудование в деске", () => {
  it("привязка, «последнее побеждает» и отвязка", async () => {
    const api = createMockApi(() => FIXED_NOW);
    const before = await api.listCmdbItems("184 220 902");
    expect(before.find((i) => i.name === "БУХ-03")?.linkedTo).toBe("ACC-PC01");
    await api.setDeviceCmdb("184 220 902", MOCK_CMDB[0].id);
    expect((await api.getDevice("184 220 902")).cmdb).toMatchObject({ name: "БУХ-03", cardNo: 512 });
    expect((await api.getDevice("184 220 517")).cmdb).toBeUndefined();
    await api.setDeviceCmdb("184 220 902", null);
    expect((await api.getDevice("184 220 902")).cmdb).toBeUndefined();
  });

  it("карточка чужого клиента — 409, карточки нет — 404", async () => {
    const api = createMockApi(() => FIXED_NOW);
    await expect(api.setDeviceCmdb("184 220 902", MOCK_CMDB[3].id)).rejects.toMatchObject({ status: 409 });
    await expect(api.setDeviceCmdb("184 220 902", "нет")).rejects.toMatchObject({ status: 404 });
  });

  it("ПК по id в сервисе", async () => {
    const api = createMockApi(() => FIXED_NOW);
    await expect(api.findDeviceById(MOCK_SERVICE_DEVICE)).resolves.toBe("730 118 442");
    await expect(api.findDeviceById("00000000-0000-4000-8000-000000000999")).resolves.toBeNull();
  });
});
```

(импорт: `import { MOCK_CMDB, MOCK_SERVICE_DEVICE } from "./mock/cmdb";`; `FIXED_NOW` — из `../test/render`, если в файле своего значения времени нет.)

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/api`
Expected: FAIL — нет `put`, `listCmdbItems`, `setDeviceCmdb`, `findDeviceById`, `cmdb`.

- [ ] **Шаг 3: типы**

`src/domain/devices.ts`: добавить `import type { CmdbCard } from "./cmdb";` и в `interface Device` после `readonly lastSeen: number;`:

```ts
  /** Карточка оборудования в Service Desk; нет — ПК не привязан. */
  readonly cmdb?: CmdbCard;
```

`src/api/types.ts`:
- добавить `import type { CmdbItem } from "../domain/cmdb";`;
- в `DeviceDetails` строку `readonly cmdb?: string;` и комментарий над ней заменить на:

```ts
  /** Можно ли привязать к карточке оборудования: только ПК клиента из Service Desk. */
  readonly cmdbLinkable?: boolean;
```

- в `SessionWindow` после `readonly org: string;`:

```ts
  /** Карточка оборудования в деске коротко («№512 · БУХ-03»), если ПК привязан. */
  readonly cmdb?: string;
```

- в `RemoteApi` после `deleteDevice(…)`:

```ts
  /** Карточки оборудования клиента этого ПК (deviceId — ID компьютера в движке). */
  listCmdbItems(deviceId: string): Promise<CmdbItem[]>;
  /** Привязать ПК к карточке оборудования (null — отвязать). */
  setDeviceCmdb(deviceId: string, cmdbItemId: string | null): Promise<void>;
  /** ID компьютера в движке по id ПК в сервисе (ссылка из деска); нет такого — null. */
  findDeviceById(serviceId: string): Promise<string | null>;
```

`src/api/serverTypes.ts`: перед `export interface ServerDevice` добавить:

```ts
export interface ServerCmdbCard {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
}

export interface ServerCmdbItem extends ServerCmdbCard {
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
  readonly linkedDevice: { readonly id: string; readonly name: string } | null;
}
```

и в `ServerDevice` после `readonly askConsent: boolean;`:

```ts
  /** Карточка оборудования в деске; у старого сервиса поля нет. */
  readonly cmdb?: ServerCmdbCard | null;
```

- [ ] **Шаг 4: `put` в клиенте HTTP**

В `src/api/http.ts` в `interface Http` после `patch…` добавить `put<T>(path: string, body: unknown): Promise<T>;`, в возвращаемый объект `createHttp` после `patch:` — `put: (path, body) => request("PUT", path, body),`.

- [ ] **Шаг 5: преобразования**

В `src/api/httpMappers.ts`:
- импорт: `import { cmdbShortLabel, type CmdbItem } from "../domain/cmdb";` и `ServerCmdbItem` в импорт из `./serverTypes`;
- в `toDevice` после `lastSeen: time(device.lastSeenAt),` добавить:

```ts
    ...(device.cmdb ? { cmdb: device.cmdb } : {}),
```

- в `toDetails` после `kind: device.kind,` добавить:

```ts
    cmdbLinkable: organization?.source === "service-desk",
```

- в `sessionWindowOf` после `org: device.organizationName ?? UNASSIGNED_ORG,` добавить:

```ts
    ...(device.cmdb ? { cmdb: cmdbShortLabel(device.cmdb) } : {}),
```

- в конец файла:

```ts
export function toCmdbItem(item: ServerCmdbItem): CmdbItem {
  return {
    id: item.id,
    name: item.name,
    cardNo: item.cardNo,
    serialNumber: item.serialNumber,
    model: item.model,
    typeName: item.typeName,
    contactName: item.contactName,
    linkedTo: item.linkedDevice?.name ?? null,
  };
}
```

- [ ] **Шаг 6: методы `httpApi`**

В `src/api/httpApi.ts`:
- `toCmdbItem` — в импорт из `./httpMappers`, `ServerCmdbItem` — в импорт типов из `./serverTypes`, `formatEngineId` — `import { formatEngineId, normalizeEngineId, sameEngineId } from "../domain/engineId";`;
- в возвращаемый объект после `deleteDevice: …` добавить:

```ts
    listCmdbItems: async (deviceId) => {
      const { device } = await locate(deviceId);
      if (!device.organizationId) return [];
      return (await http.get<ServerCmdbItem[]>(`/organizations/${seg(device.organizationId)}/cmdb-items`)).map(toCmdbItem);
    },
    setDeviceCmdb: async (deviceId, cmdbItemId) => {
      const { device } = await locate(deviceId);
      await http.put(`/devices/${seg(device.id)}/cmdb`, { cmdbItemId });
    },
    findDeviceById: async (serviceId) => {
      try {
        return formatEngineId((await http.get<ServerDevice>(`/devices/${seg(serviceId)}`)).engineId);
      } catch (error) {
        // Нет такого ПК (или id не того вида) — «Компьютер не найден в Remote».
        if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
        throw error;
      }
    },
```

- [ ] **Шаг 7: тестовая реализация**

Создать `src/api/mock/cmdb.ts`:

```ts
import type { CmdbItem } from "../../domain/cmdb";
import { ORGS } from "./devices";

// Карточки оборудования — придуманные (репозиторий публичный).

/** Карточка в тестовых данных: org — имя клиента, как у тестовых ПК. */
export interface MockCmdbItem extends Omit<CmdbItem, "linkedTo"> {
  readonly org: string;
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const MOCK_CMDB: readonly MockCmdbItem[] = [
  { id: id(512), org: ORGS.example, name: "БУХ-03", cardNo: 512, serialNumber: "PF2XK9L1", model: "ThinkCentre M70q", typeName: "Рабочая станция", contactName: "Анна К." },
  { id: id(513), org: ORGS.example, name: "БУХ-04", cardNo: 513, serialNumber: "PF2XK9L2", model: "ThinkCentre M70q", typeName: "Рабочая станция", contactName: null },
  { id: id(398), org: ORGS.example, name: "Сервер 1С", cardNo: 398, serialNumber: "SRV0398X", model: "PowerEdge T150", typeName: "Сервер", contactName: null },
  { id: id(1120), org: ORGS.clinic, name: "Регистратура 1", cardNo: 1120, serialNumber: "RG1120A", model: null, typeName: "Рабочая станция", contactName: null },
];

/** Привязки в начале: ID ПК → id карточки. */
export const MOCK_CMDB_LINKS: readonly (readonly [string, string])[] = [
  ["184 220 517", id(512)],
  ["730 118 442", id(398)],
];

/** id тестового ПК «в сервисе» для ссылки «Подключиться» из деска: это SRV-1C. */
export const MOCK_SERVICE_DEVICE = "00000000-0000-4000-8000-000000000101";
export const MOCK_SERVICE_DEVICES: ReadonlyMap<string, string> = new Map([[MOCK_SERVICE_DEVICE, "730 118 442"]]);
```

В `src/api/mock/devices.ts`:
- у всех элементов `SEEDS` убрать поле `cmdb: "…"` из `extra` (8 строк, вида `cmdb: "КЕ-0412 · Рабочая станция",`);
- `toDevice` заменить:

```ts
/** Убирает подробности: в списке устройств их нет. */
export function toDevice({ id, name, org, user, os, online, busy, access, team, lastSeen, cmdb }: DeviceDetails): Device {
  return { id, name, org, user, os, online, busy, access, team, lastSeen, ...(cmdb ? { cmdb } : {}) };
}
```

В `src/api/mock/activity.ts` в `sessionWindowFor` после `org: device.org,` добавить `...(device.cmdb ? { cmdb: cmdbShortLabel(device.cmdb) } : {}),` и импорт `import { cmdbShortLabel } from "../../domain/cmdb";`.

В `src/api/mockApi.ts`:
- импорты: `import { MOCK_CMDB, MOCK_CMDB_LINKS, MOCK_SERVICE_DEVICES } from "./mock/cmdb";`;
- после `let edits …` добавить:

```ts
  /** Привязки ПК к карточкам оборудования: ID ПК → id карточки. */
  let cmdbLinks: ReadonlyMap<string, string> = new Map(MOCK_CMDB_LINKS);
```

- `withEdit` заменить, чтобы к ПК добавлялись карточка и признак «можно привязать»:

```ts
  const withCmdb = (device: DeviceDetails): DeviceDetails => {
    // Карточка чужого клиента (ПК перенесли) не показывается — как сервис снимает такую привязку.
    const card = MOCK_CMDB.find((item) => item.id === cmdbLinks.get(device.id) && item.org === device.org);
    return {
      ...device,
      cmdbLinkable: device.organizationId !== undefined,
      ...(card ? { cmdb: { id: card.id, name: card.name, cardNo: card.cardNo, serialNumber: card.serialNumber } } : {}),
    };
  };
  const withEdit = (device: DeviceDetails): DeviceDetails => {
    const seedOrg = SEED_ORGS.find((o) => o.name === device.org);
    const base = { ...device, organizationId: seedOrg?.id, kind: device.access === "unattended" ? ("server" as const) : ("workstation" as const) };
    const edit = edits.get(device.id);
    if (!edit) return withCmdb(base);
    const org = SEED_ORGS.find((o) => o.id === edit.organizationId);
    return withCmdb({ ...base, name: edit.name, kind: edit.kind, organizationId: org?.id, org: org?.name ?? "Неразобранные" });
  };
```

- в возвращаемый объект после `deleteDevice: …` добавить:

```ts
    listCmdbItems: async (deviceId) => {
      const device = devicesNow().find((d) => d.id === deviceId);
      if (!device) throw new ApiError(404, "Компьютер не найден");
      const holder = (itemId: string) => devicesNow().find((d) => cmdbLinks.get(d.id) === itemId)?.name ?? null;
      return MOCK_CMDB.filter((item) => item.org === device.org).map(({ org: _org, ...item }) => ({ ...item, linkedTo: holder(item.id) }));
    },
    setDeviceCmdb: async (deviceId, cmdbItemId) => {
      const device = devicesNow().find((d) => d.id === deviceId);
      if (!device) throw new ApiError(404, "Компьютер не найден");
      const rest = [...cmdbLinks].filter(([pc, item]) => pc !== deviceId && item !== cmdbItemId);
      if (cmdbItemId === null) {
        cmdbLinks = new Map(rest);
        return;
      }
      const item = MOCK_CMDB.find((i) => i.id === cmdbItemId);
      if (!item) throw new ApiError(404, "Карточка оборудования не найдена");
      if (!device.cmdbLinkable) throw new ApiError(409, "Сначала отнесите ПК к клиенту из Service Desk");
      if (item.org !== device.org) throw new ApiError(409, "Карточка оборудования относится к другому клиенту");
      // «Последнее побеждает»: у прежнего ПК карточка снимается.
      cmdbLinks = new Map([...rest, [deviceId, cmdbItemId]]);
    },
    findDeviceById: async (serviceId) => MOCK_SERVICE_DEVICES.get(serviceId.toLowerCase()) ?? null,
```

- [ ] **Шаг 8: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run && npx tsc -b --noEmit`
Expected: PASS. Если старый тест смотрел на строку «В CMDB» или на `cmdb` строкой — он переписывается в задаче 14 (на этом шаге такой тест можно временно пометить, но не удалять; по поиску `grep -rn "CMDB\|КЕ-0" src` таких тестов нет).

- [ ] **Шаг 9: коммит**

```bash
git add apps/web/src/domain/devices.ts apps/web/src/api
git commit -m "feat(web): данные о карточке оборудования у ПК, список карточек, привязка"
```

---

### Задача 13: страница `/connect/:serviceId` — окно сеанса ПК из деска

**Files:**
- Create: `apps/web/src/pages/ConnectFromDeskPage.tsx`
- Modify: `apps/web/src/App.tsx`
- Test: `apps/web/src/pages/connectFromDesk.test.tsx` (новый)

- [ ] **Шаг 1: написать падающий тест**

Создать `src/pages/connectFromDesk.test.tsx`:

```tsx
import { screen } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { App } from "../App";
import { MOCK_SERVICE_DEVICE } from "../api/mock/cmdb";
import { renderWithApi } from "../test/render";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

const open = (path: string) =>
  renderWithApi(
    <>
      <App />
      <LocationProbe />
    </>,
    { route: path },
  );

describe("«Подключиться» из Service Desk", () => {
  it("с номером заявки — сразу окно сеанса этого ПК, привязанное к заявке", async () => {
    open(`/connect/${MOCK_SERVICE_DEVICE}?ticket=1024`);
    expect(await screen.findByTestId("location")).toHaveTextContent("/session/730%20118%20442?ticket=1024");
  });

  it("без заявки — окно сеанса без номера", async () => {
    open(`/connect/${MOCK_SERVICE_DEVICE}`);
    await screen.findByRole("heading", { name: /SRV-1C/ });
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/session\/730%20118%20442$/);
  });

  it("ПК нет в Remote — понятный текст и ссылка на список", async () => {
    open("/connect/00000000-0000-4000-8000-000000000999?ticket=1024");
    expect(await screen.findByText("Компьютер не найден в Remote")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Все компьютеры" })).toHaveAttribute("href", "/devices");
  });

  it("в адресе не uuid — тот же текст, сервис не спрашиваем", async () => {
    open("/connect/184220517");
    expect(await screen.findByText("Компьютер не найден в Remote")).toBeInTheDocument();
  });
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd apps/web && npx vitest run src/pages/connectFromDesk.test.tsx`
Expected: FAIL — маршрута нет («Страница не найдена»).

- [ ] **Шаг 3: страница**

Создать `src/pages/ConnectFromDeskPage.tsx`:

```tsx
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { connectTargetUrl, type ConnectLink, readConnectLink } from "../domain/connectLink";
import { PageTitle } from "../layout/PageTitle";
import { Card } from "../ui/Card";
import { StateView } from "../ui/StateView";

const TITLE = "Подключение из Service Desk";

/** Из кнопки «Подключиться» в деске: /connect/<id ПК в Remote>[?ticket=N] → окно сеанса этого ПК. */
export function ConnectFromDeskPage() {
  const { serviceId = "" } = useParams();
  const [params] = useSearchParams();
  const link = readConnectLink(serviceId, params.get("ticket"));
  return (
    <>
      <PageTitle title={TITLE} subtitle="Открываем окно сеанса компьютера из карточки оборудования или заявки." />
      {link ? <Resolve link={link} /> : <NotFound />}
    </>
  );
}

function Resolve({ link }: { link: ConnectLink }) {
  const state = useLoad((api) => api.findDeviceById(link.deviceId), [link.deviceId]);
  return (
    <StateView state={state}>{(engineId) => (engineId ? <Navigate replace to={connectTargetUrl(engineId, link.ticket)} /> : <NotFound />)}</StateView>
  );
}

function NotFound() {
  return (
    <Card>
      <p role="alert" className="rounded-control bg-red-50 px-3 py-2.5 text-sm text-red-800">
        Компьютер не найден в Remote
      </p>
      <p className="text-[13px] text-ink-muted">Возможно, его удалили или он ещё не появился. Найдите его в списке компьютеров.</p>
      <Link to="/devices" className="self-start text-sm font-semibold text-brand-darker hover:underline">
        Все компьютеры
      </Link>
    </Card>
  );
}
```

В `src/App.tsx`: `import { ConnectFromDeskPage } from "./pages/ConnectFromDeskPage";` и после маршрута `from-ticket` добавить:

```tsx
              {/* Из кнопки «Подключиться» в карточке оборудования или заявке деска: /connect/<uuid>[?ticket=…] */}
              <Route path="connect/:serviceId" element={<ConnectFromDeskPage />} />
```

- [ ] **Шаг 4: убедиться, что тест проходит**

Run: `cd apps/web && npx vitest run src/pages/connectFromDesk.test.tsx src/auth`
Expected: PASS.

- [ ] **Шаг 5: коммит**

```bash
git add apps/web/src/pages/ConnectFromDeskPage.tsx apps/web/src/pages/connectFromDesk.test.tsx apps/web/src/App.tsx
git commit -m "feat(web): страница «Подключиться» из Service Desk — окно сеанса ПК по ссылке"
```

---

### Задача 14: блок «Оборудование в деске» и окно выбора карточки в карточке ПК

**Files:**
- Create: `apps/web/src/pages/devices/DeviceCmdbBlock.tsx`, `apps/web/src/pages/devices/CmdbPickerModal.tsx`
- Modify: `apps/web/src/pages/DevicesPage.tsx`
- Test: `apps/web/src/pages/devices/cmdb.test.tsx` (новый)

- [ ] **Шаг 1: написать падающий тест**

Создать `src/pages/devices/cmdb.test.tsx`:

```tsx
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../../App";
import { createMockApi } from "../../api/mockApi";
import type { RemoteApi } from "../../api/types";
import { FIXED_NOW, renderWithApi } from "../../test/render";

async function openCard(name: RegExp, api: RemoteApi = createMockApi(() => FIXED_NOW)) {
  renderWithApi(<App />, { api, route: "/devices" });
  const list = await screen.findByRole("region", { name: "Список устройств" });
  await userEvent.click(await within(list).findByRole("button", { name }));
  const card = await screen.findByRole("complementary", { name: "Карточка устройства" });
  return within(card).findByRole("group", { name: "Оборудование в деске" });
}

describe("оборудование в деске в карточке ПК", () => {
  it("привязанный ПК: номер, имя и серийный номер; кнопки «Изменить» и «Отвязать»", async () => {
    const block = await openCard(/^ACC-PC01 ID/);
    expect(block).toHaveTextContent("№512 · БУХ-03 · PF2XK9L1");
    expect(within(block).getByRole("button", { name: "Изменить" })).toBeEnabled();
    expect(within(block).getByRole("button", { name: "Отвязать" })).toBeEnabled();
  });

  it("непривязанный: «не привязано» → окно выбора с поиском и отметкой чужой привязки → выбор", async () => {
    const user = userEvent.setup();
    const block = await openCard(/^ACC-PC02 ID/);
    expect(block).toHaveTextContent("не привязано");
    await user.click(within(block).getByRole("button", { name: "Привязать" }));
    const dialog = await screen.findByRole("dialog", { name: "Оборудование для ACC-PC02" });
    expect(await within(dialog).findByText("привязана к ACC-PC01")).toBeInTheDocument();
    await user.type(within(dialog).getByRole("searchbox"), "PF2XK9L2");
    expect(within(dialog).queryByRole("button", { name: "Выбрать: №512 · БУХ-03" })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Выбрать: №513 · БУХ-04" }));
    const updated = await screen.findByRole("group", { name: "Оборудование в деске" });
    expect(await within(updated).findByText("№513 · БУХ-04 · PF2XK9L2")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("последнее побеждает: карточку другого ПК можно забрать", async () => {
    const user = userEvent.setup();
    const api = createMockApi(() => FIXED_NOW);
    const block = await openCard(/^ACC-PC02 ID/, api);
    await user.click(within(block).getByRole("button", { name: "Привязать" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Выбрать: №512 · БУХ-03" }));
    await screen.findByText("№512 · БУХ-03 · PF2XK9L1");
    expect((await api.getDevice("184 220 517")).cmdb).toBeUndefined();
  });

  it("«Отвязать» — снова «не привязано»", async () => {
    const user = userEvent.setup();
    const block = await openCard(/^ACC-PC01 ID/);
    await user.click(within(block).getByRole("button", { name: "Отвязать" }));
    const updated = await screen.findByRole("group", { name: "Оборудование в деске" });
    expect(await within(updated).findByText("не привязано")).toBeInTheDocument();
  });

  it("ПК не у клиента из деска — «Привязать» недоступна, с подсказкой", async () => {
    const base = createMockApi(() => FIXED_NOW);
    const api: RemoteApi = { ...base, getDevice: async (id) => ({ ...(await base.getDevice(id)), cmdbLinkable: false, cmdb: undefined }) };
    const block = await openCard(/^ACC-PC02 ID/, api);
    const button = within(block).getByRole("button", { name: "Привязать" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Сначала отнесите ПК к клиенту из Service Desk");
    expect(block).toHaveTextContent("Сначала отнесите ПК к клиенту из Service Desk");
  });

  it("ошибка сервиса при привязке — текст в блоке, окно остаётся", async () => {
    const user = userEvent.setup();
    const base = createMockApi(() => FIXED_NOW);
    const api: RemoteApi = { ...base, setDeviceCmdb: () => Promise.reject(new Error("сервис недоступен")) };
    const block = await openCard(/^ACC-PC02 ID/, api);
    await user.click(within(block).getByRole("button", { name: "Привязать" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(await within(dialog).findByRole("button", { name: "Выбрать: №513 · БУХ-04" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Не удалось сохранить: сервис недоступен");
  });
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Run: `cd apps/web && npx vitest run src/pages/devices/cmdb.test.tsx`
Expected: FAIL — блока нет.

- [ ] **Шаг 3: окно выбора**

Создать `src/pages/devices/CmdbPickerModal.tsx`:

```tsx
import { useState } from "react";
import { useLoad } from "../../api/ApiContext";
import type { DeviceDetails } from "../../api/types";
import { cmdbShortLabel, type CmdbItem, filterCmdbItems, linkedNote } from "../../domain/cmdb";
import { Button } from "../../ui/Button";
import { TextField } from "../../ui/Field";
import { Modal } from "../../ui/Modal";
import { StateView } from "../../ui/StateView";

interface CmdbPickerModalProps {
  readonly device: DeviceDetails;
  readonly busy: boolean;
  /** Ошибка последней попытки сохранить (пусто — нет). */
  readonly error: string;
  readonly onPick: (cmdbItemId: string) => void;
  readonly onClose: () => void;
}

/** Окно «Привязать»: карточки оборудования клиента этого ПК с поиском. */
export function CmdbPickerModal({ device, busy, error, onPick, onClose }: CmdbPickerModalProps) {
  const state = useLoad((api) => api.listCmdbItems(device.id), [device.id]);
  const [query, setQuery] = useState("");
  return (
    <Modal
      title={`Оборудование для ${device.name}`}
      onClose={busy ? () => undefined : onClose}
      footer={
        <Button onClick={onClose} disabled={busy}>
          Отмена
        </Button>
      }
    >
      <TextField
        label="Поиск по имени, номеру карточки или серийному номеру"
        type="search"
        autoComplete="off"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {error && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      <StateView state={state}>
        {(items) => <CmdbList items={filterCmdbItems(items, query)} currentId={device.cmdb?.id ?? null} busy={busy} onPick={onPick} />}
      </StateView>
    </Modal>
  );
}

function CmdbList({ items, currentId, busy, onPick }: { items: readonly CmdbItem[]; currentId: string | null; busy: boolean; onPick: (id: string) => void }) {
  if (items.length === 0) return <p className="text-[13px] text-ink-muted">Карточек не найдено</p>;
  return (
    <ul aria-label="Карточки оборудования" className="flex max-h-80 flex-col divide-y divide-line-soft overflow-y-auto">
      {items.map((item) => {
        const note = linkedNote(item, currentId);
        const current = item.id === currentId;
        const label = cmdbShortLabel(item);
        const details = [item.serialNumber, item.typeName, item.contactName].filter(Boolean).join(" · ");
        return (
          <li key={item.id} className="flex items-center gap-2.5 py-2 text-[13px]">
            <span className="min-w-0 flex-1">
              <b className="font-semibold">{label}</b>
              {details && <span className="block truncate text-xs text-ink-muted">{details}</span>}
              {note && <span className="block text-xs text-amber-700">{note}</span>}
            </span>
            <Button variant="primary" className="min-h-[30px] px-2.5 text-xs" disabled={busy || current} aria-label={`Выбрать: ${label}`} onClick={() => onPick(item.id)}>
              {current ? "Выбрана" : "Выбрать"}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
```

- [ ] **Шаг 4: блок в карточке ПК**

Создать `src/pages/devices/DeviceCmdbBlock.tsx`:

```tsx
import { useState } from "react";
import { useApi } from "../../api/ApiContext";
import type { DeviceDetails } from "../../api/types";
import { cmdbLabel, NEEDS_DESK_CLIENT } from "../../domain/cmdb";
import { announceDevicesChanged } from "../../layout/devicesChanged";
import { Button } from "../../ui/Button";
import { errorMessage } from "../../ui/Field";
import { CmdbPickerModal } from "./CmdbPickerModal";

const TITLE = "Оборудование в деске";

/** Привязка ПК к карточке оборудования в Service Desk: показать, привязать, изменить, отвязать. */
export function DeviceCmdbBlock({ device }: { device: DeviceDetails }) {
  const api = useApi();
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const card = device.cmdb;
  const blocked = device.cmdbLinkable ? undefined : NEEDS_DESK_CLIENT;

  const save = async (cmdbItemId: string | null) => {
    setBusy(true);
    setError("");
    try {
      await api.setDeviceCmdb(device.id, cmdbItemId);
      setPicking(false);
      // Список и карточка перечитываются: новая привязка видна везде.
      announceDevicesChanged();
    } catch (failure) {
      setError(`Не удалось сохранить: ${errorMessage(failure)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="group" aria-label={TITLE} className="flex flex-col gap-2 border-t border-gray-100 pt-3.5">
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="flex-none text-ink-muted">{TITLE}</span>
        <span className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{card ? cmdbLabel(card) : "не привязано"}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-8" disabled={Boolean(blocked) || busy} title={blocked} onClick={() => setPicking(true)}>
          {card ? "Изменить" : "Привязать"}
        </Button>
        {card && (
          <Button className="min-h-8 text-red-700" disabled={busy} onClick={() => void save(null)}>
            Отвязать
          </Button>
        )}
      </div>
      {blocked && <p className="text-xs text-ink-muted">{blocked}</p>}
      {error && !picking && (
        <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}
      {picking && (
        <CmdbPickerModal
          device={device}
          busy={busy}
          error={error}
          onPick={(id) => void save(id)}
          onClose={() => {
            setPicking(false);
            setError("");
          }}
        />
      )}
    </div>
  );
}
```

- [ ] **Шаг 5: подключить блок в карточку**

В `src/pages/DevicesPage.tsx`:
- импорт: `import { DeviceCmdbBlock } from "./devices/DeviceCmdbBlock";`;
- в `DeviceDetailsTab` удалить строку `<PanelRow label="В CMDB">{device.cmdb ?? "не связан"}</PanelRow>`;
- перед `{device.consent && <DeviceConsentBlock … />}` добавить `<DeviceCmdbBlock device={device} />`.

- [ ] **Шаг 6: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run src/pages && npx tsc -b --noEmit`
Expected: PASS.

- [ ] **Шаг 7: коммит**

```bash
git add apps/web/src/pages/devices/DeviceCmdbBlock.tsx apps/web/src/pages/devices/CmdbPickerModal.tsx apps/web/src/pages/devices/cmdb.test.tsx apps/web/src/pages/DevicesPage.tsx
git commit -m "feat(web): блок «Оборудование в деске» и окно выбора карточки"
```

---

### Задача 15: имя и номер карточки в списке ПК и в окне сеанса

**Files:**
- Modify: `apps/web/src/pages/DevicesPage.tsx`, `apps/web/src/pages/session/SessionToolbar.tsx`
- Test: `apps/web/src/pages/devices/cmdb.test.tsx`, `apps/web/src/pages/screens.test.tsx`

- [ ] **Шаг 1: написать падающие тесты**

В `src/pages/devices/cmdb.test.tsx` добавить:

```tsx
describe("карточка оборудования в списке ПК", () => {
  it("у привязанного ПК под именем — номер и имя карточки, у непривязанного — нет", async () => {
    renderWithApi(<App />, { route: "/devices" });
    const list = await screen.findByRole("region", { name: "Список устройств" });
    expect(await within(list).findByRole("button", { name: /^ACC-PC01 ID 184 220 517 №512 · БУХ-03$/ })).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: /^ACC-PC02 ID 184 220 902$/ })).toBeInTheDocument();
  });
});
```

В `src/pages/screens.test.tsx` в `describe("session toolbar as in the mockup")` добавить:

```tsx
  it("показывает номер и имя карточки оборудования рядом с клиентом", async () => {
    renderSession("/session/730%20118%20442");
    await screen.findByRole("heading", { name: /SRV-1C — / });
    expect(screen.getByTitle("Оборудование в Service Desk")).toHaveTextContent("№398 · Сервер 1С");
  });
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Run: `cd apps/web && npx vitest run src/pages/devices/cmdb.test.tsx src/pages/screens.test.tsx`
Expected: FAIL.

- [ ] **Шаг 3: список ПК**

В `src/pages/DevicesPage.tsx`:
- импорт `cmdbShortLabel` добавить: `import { cmdbShortLabel } from "../domain/cmdb";`;
- в `DeviceRow` строку

```tsx
            <span className="block text-xs tabular-nums text-ink-muted">ID {device.id}</span>
```

заменить на:

```tsx
            <span className="block text-xs tabular-nums text-ink-muted">ID {device.id}</span>
            {device.cmdb && <span className="block text-xs text-ink-muted">{cmdbShortLabel(device.cmdb)}</span>}
```

(Доступное имя кнопки строки — «ACC-PC01 ID 184 220 517 №512 · БУХ-03»: старые тесты ищут `/^ACC-PC01 ID/` и продолжают работать.)

- [ ] **Шаг 4: окно сеанса**

В `src/pages/session/SessionToolbar.tsx` после `<span>{data.org}</span>` добавить:

```tsx
          {data.cmdb && (
            <>
              <span aria-hidden="true">·</span>
              <span title="Оборудование в Service Desk">{data.cmdb}</span>
            </>
          )}
```

- [ ] **Шаг 5: убедиться, что тесты проходят**

Run: `cd apps/web && npx vitest run && npx tsc -b --noEmit`
Expected: PASS (весь набор консоли).

- [ ] **Шаг 6: коммит**

```bash
git add apps/web/src/pages/DevicesPage.tsx apps/web/src/pages/session/SessionToolbar.tsx apps/web/src/pages/devices/cmdb.test.tsx apps/web/src/pages/screens.test.tsx
git commit -m "feat(web): номер и имя карточки оборудования в списке ПК и окне сеанса"
```

---

### Задача 16: договор API, общая проверка и ревью

**Files:**
- Modify: `docs/specs/2026-12-14-remote-service-api.md`

- [ ] **Шаг 1: договор API**

В `docs/specs/2026-12-14-remote-service-api.md`:
- в описание `Device` добавить поле `cmdb: { id, name, cardNo: number | null, serialNumber: string | null } | null` — карточка оборудования в деске;
- в таблицу устройств добавить строки:
  - `PUT /devices/:id/cmdb` — тело `{ cmdbItemId: uuid | null }`; ответ `Device`; карточка уже у другого ПК — снимается с того (последнее побеждает); 404 — нет ПК или карточки; 409 — ПК не у клиента из деска («Сначала отнесите ПК к клиенту из Service Desk») или карточка другого клиента; журнал `device.cmdb_linked` / `device.cmdb_unlinked` (`cmdbItemId`, при снятии с другого ПК — `reason: "moved_to_other_device"`, `toDeviceId`); право manage-devices;
  - `GET /organizations/:id/cmdb-items` — `{ id, name, cardNo, serialNumber, model, typeName, contactName, linkedDevice: { id, name } | null }[]` (по номеру карточки, без номера — в конце); у своей организации — `[]`; 404 — нет организации; право view;
- в раздел о переносе и удалении ПК и клиента: привязка к карточке снимается сама (`device.cmdb_unlinked`, `reason: device_moved | device_deleted`);
- в раздел входа: `next` — также `/connect/<uuid ПК>` с необязательным `?ticket=N`;
- в раздел интеграции добавить строки:
  - `PUT /integration/desk/cmdb/snapshot` — `{ items: [{ id, companyId, name, cardNo, serialNumber?, model?, typeName?, contactName? }] }`, до 20 000, тело до 8 МБ; ответ `{ created, updated, removed, unlinked }`; заменяет копию; привязки к исчезнувшим карточкам и карточкам, перешедшим к другому клиенту, снимаются (`reason: card_removed | card_other_client`, `by: "service-desk"`); пустой список при непустой копии — 400; связка выключена — 409;
  - `GET /integration/desk/devices` — `[{ id, name, companyId, online, lastSeenAt, os, cmdbItemId }]` — живые ПК клиентов из деска;
  - `POST /integration/desk/devices/:id/cmdb` — `{ cmdbItemId: uuid | null, requestId: uuid, by: uuid }`; ответ `{ ok: true }`; те же проверки и правило; повтор с тем же `requestId` (после успеха) — 200 без изменений; 404 / 409 с текстом; журнал с `by: "service-desk"`, `deskEngineerId`, `requestId`.

- [ ] **Шаг 2: полная проверка**

Run: `cd services/remote-service && npx vitest run --coverage && npx tsc --noEmit`
Run: `cd apps/web && npx vitest run --coverage && npx tsc -b --noEmit`
Expected: всё PASS; покрытие бизнес-логики (`src/devices/cmdb-links.ts`, `src/devices/cmdb.service.ts`, `src/desk-integration/cmdb-snapshot.ts`, `src/desk-integration/desk-cmdb.service.ts`, `src/auth/desk-ticket.ts`, домен консоли `src/domain/*`) — не ниже 80%.

- [ ] **Шаг 3: проверка на секреты и название ядра**

Run: `git diff main --stat` и `git diff main | grep -nE "([0-9]{1,3}\.){3}[0-9]{1,3}|password=|BEGIN (PRIVATE|OPENSSH)|token=" || true`
Expected: только адреса из документационных диапазонов (`192.0.2.x`, `198.51.100.x`) в тестах, никаких ключей. Название исходного ядра в изменениях не встречается (проверить поиском по его имени без учёта регистра).

- [ ] **Шаг 4: ревью**

Запустить ревью кода и безопасности изменений ветки (агенты code-reviewer и security-reviewer; затронуты вход по пропуску (`next`), права на привязку, раздел переходника, лимит тела). Важное и критичное — исправить до коммита.

- [ ] **Шаг 5: коммит**

```bash
git add docs/specs/2026-12-14-remote-service-api.md
git commit -m "docs: договор API — оборудование из деска, привязка ПК, next=/connect"
```

**Выкладка (не в этом плане):** сначала деск (cmdb-service, worklog-service, engineer-service, web, remote-bridge), потом Remote: remote-service (миграция `0009` применяется сервисом при старте), консоль, edge (nginx: лимит 8 МБ для снимка карточек, зона `vo_desk`). При выкладке Remote — запись в `ЖУРНАЛ.md` до публикации (правило AGENTS.md), например «Компьютер можно связать с карточкой оборудования в Service Desk; из деска — «Подключиться» в один щелчок».
