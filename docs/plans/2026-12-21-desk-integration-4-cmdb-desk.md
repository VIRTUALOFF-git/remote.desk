# Связка с деском, часть 4: оборудование — план работ на стороне Service Desk

> **Для агентов-исполнителей:** обязательный навык — superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги — чек-боксы `- [ ]`.

**Цель:** компьютер из Remote привязывается к карточке оборудования в деске (и в Remote, и в деске — одна привязка на двоих), а из карточки оборудования и из заявки «Подключиться» одним нажатием открывает окно сеанса нужного ПК; деск видит «в сети» не позже чем через 2 минуты.

**Устройство:** cmdb-service хранит копию ПК из Remote (`remote_devices`) и очередь привязок, сделанных в деске (`remote_link_requests`); копию пишет только служебная учётка переходника (`sub = REMOTE_BRIDGE_ACTOR_ID`), читать и привязывать могут сотрудники с любым правом `remote.*`. Переходник раз в минуту: отдаёт в Remote все активные карточки, отправляет ждущие привязки из деска, забирает из Remote список ПК и кладёт его в cmdb-service. engineer-service выдаёт пропуск с `next=/connect/<uuid>[?ticket=N]`. Веб получает блок «Удалённое подключение» в карточке оборудования и в заявке (кнопка в шапке заявки убирается); worklog-service помечает записи из Remote признаком `fromRemote`.

**Стек:** pnpm-монорепо, NestJS 10, Drizzle (миграции SQL пишутся вручную + запись в `drizzle/meta/_journal.json`), Postgres с RLS, Jest (`ts-jest`) в сервисах, Vitest + Testing Library в `apps/web`.

**Документ с решениями:** [`../specs/2026-12-21-desk-cmdb.md`](../specs/2026-12-21-desk-cmdb.md) — разделы «Обмен» и «Деск». Контракт Remote, которым пользуется переходник:
- `PUT /api/integration/desk/cmdb/snapshot` `{ items: [{ id, companyId, name, cardNo, serialNumber, model, typeName, contactName }] }` — до 20 000 записей; пустой список при непустой копии — 400.
- `GET /api/integration/desk/devices` → `[{ id, name, companyId, online, lastSeenAt, os, cmdbItemId }]`.
- `POST /api/integration/desk/devices/:id/cmdb` `{ cmdbItemId: uuid | null, requestId: uuid, by: uuid }` → `{ ok: true }` или 404/409 с текстом; повтор с тем же `requestId` — 200 без изменений.
- Сторона Remote — [`2026-12-21-desk-integration-4-cmdb-remote.md`](2026-12-21-desk-integration-4-cmdb-remote.md): uuid в ответах — в нижнем регистре; `next` пропуска — `/connect/<uuid ПК в Remote>[?ticket=N]`; nginx Remote пускает в `/api/integration/desk` 60 запросов в минуту (запас 20), снимок карточек — до 8 МБ.
- Все ответы — в обёртке `{ data }` / `{ error }`, как у остальных адресов `/api/integration/desk` (это уже разбирает `RemoteClient.call`).

**Правила:** TDD — сначала тест, убедиться, что он падает, потом код. Коммиты — только по слову владельца: шаги «Коммит» выполнять, когда владелец разрешил коммитить эту работу; иначе копить изменения в ветке. Ветка в репозитории деска — `feat/remote-cmdb` (создана от `57b07803`). Название ядра нигде не писать. Никаких адресов, ключей, uuid учёток и имён клиентов в репозитории — только заглушки (`example.test`, `CHANGE_ME`). Тексты тестов и коммитов — по-русски.

**Команды** (все — из корня репозитория деска `service.desk-remote-bridge`):
- Один тест сервиса: `cd services/<сервис> && pnpm exec jest <путь от src>`; все тесты: `pnpm --filter @service-desk/<пакет> test`; типы: `pnpm --filter @service-desk/<пакет> typecheck`.
- Пакеты: `@service-desk/cmdb-service`, `@service-desk/worklog-service`, `@service-desk/engineer-service`, `@service-desk/remote-bridge`.
- Веб: `cd apps/web && pnpm exec vitest run <путь от apps/web>`; все: `pnpm --dir apps/web test`; типы: `pnpm --dir apps/web typecheck`.

## Файлы

**cmdb-service (`services/cmdb`):**
- Изменить `src/common/permissions.ts` (`RequireAnyPermission`, `actorHasAnyPermission`), `src/common/permissions.spec.ts` (проверка «любое право» и сторож изменяющих адресов), `src/config.ts` (`REMOTE_BRIDGE_ACTOR_ID`), `src/db/rls.ts` (две таблицы), `src/db/schema/index.ts`, `src/app.module.ts`, `src/main.ts` (тело JSON до 8 МБ).
- Создать `src/db/schema/remote_devices.ts`, `drizzle/0017_remote_devices.sql`, дописать `drizzle/meta/_journal.json`.
- Создать модуль `src/remote-devices/`: `remote-permissions.ts`, `bridge-actor.ts`, `dto.ts`, `remote-devices.repository.ts`, `remote-devices.service.ts`, `remote-devices.controller.ts`, `remote-devices.module.ts`.
- Тесты: новые `src/db/rls.spec.ts`, `src/remote-devices/bridge-actor.spec.ts`, `src/remote-devices/dto.spec.ts`, `src/remote-devices/remote-devices.service.spec.ts`, `src/remote-devices/remote-devices.controller.spec.ts`.

**engineer-service (`services/engineer`):** изменить `src/remote/remote-ticket.ts` (`connectPath`), `src/remote/dto/remote-ticket.dto.ts` (`deviceId`), `src/remote/remote-login.service.ts` (`nextFor`), `src/remote/remote-login.controller.ts` (описание). Тесты: дописать `src/remote/remote-ticket.spec.ts`, `src/remote/remote-login.service.spec.ts`; новый `src/remote/dto/remote-ticket.dto.spec.ts`.

**worklog-service (`services/worklog`):** создать `src/time-entries/remote-flag.ts`; изменить `src/time-entries/time-entries.service.ts`. Тесты: новый `src/time-entries/remote-flag.spec.ts`, дописать `src/time-entries/time-entries.service.spec.ts`.

**Веб (`apps/web/src`):**
- Создать `lib/api/remoteDevices.ts`, `lib/remoteDevices.ts`, каталог `components/remote/`: `openRemote.ts`, `useCiRemote.ts`, `RemoteParts.tsx`, `RemoteDevicePicker.tsx`, `EquipmentRemoteBlock.tsx`, `TicketRemoteBlock.tsx`.
- Изменить `lib/api.ts` (экспорт), `lib/api/remote.ts` (`requestRemoteDeviceTicket`), `lib/api/worklog.ts` (`fromRemote`), `pages/EquipmentDetailPage.tsx` (правая колонка «Обзора», ~1836), `pages/TicketPage.tsx` (импорт ~65, шапка ~1145, блок под «Информацией о заявке» ~1313).
- Удалить `components/RemoteConnectButton.tsx` и `components/RemoteConnectButton.test.tsx` (их проверки переезжают в тест блока заявки).
- Тесты: новые `lib/api/remoteDevices.test.ts`, `lib/remoteDevices.test.ts`, `components/remote/RemoteDevicePicker.test.tsx`, `components/remote/EquipmentRemoteBlock.test.tsx`, `components/remote/TicketRemoteBlock.test.tsx`; дописать `lib/api/remote.test.ts`.
- Изменить `apps/web/nginx.conf` — `remote-devices` в адреса cmdb-service.

**remote-bridge (`services/remote-bridge`):**
- Изменить `src/config.ts` (`CMDB_SERVICE_URL`, `CMDB_EVERY_MS`), `src/remote-client.ts` (три адреса), `src/bridge.service.ts` (цикл CMDB), `src/app.module.ts`.
- Создать `src/cmdb-api.ts` (запросы в cmdb-service), `src/contact-names.ts` (имена контактов из client-service), `src/cmdb-sync.ts` (один обмен из трёх шагов).
- Тесты: дописать `src/config.spec.ts`, `src/remote-client.spec.ts`, `src/bridge.service.spec.ts`; новые `src/cmdb-api.spec.ts`, `src/contact-names.spec.ts`, `src/cmdb-sync.spec.ts`.
- Изменить `.env.example`, `README.md`, `infra/remote-bridge.env.example`, `infra/docker-compose.prod.yml` (переходнику — адрес cmdb-service; cmdb-service — комментарий про `REMOTE_BRIDGE_ACTOR_ID`).

**Журнал:** `ЖУРНАЛ.md` — запись к выкладке.

**Адреса сервисов** (из `infra/docker-compose.prod.yml`): cmdb-service — `http://cmdb-service:3006`, client-service — `http://client-service:3003`. Переходник получает `CMDB_SERVICE_URL` с этим значением по умолчанию — так же, как `TICKET_SERVICE_URL`.

**Порядок шагов обмена.** В документе с решениями шаги перечислены как «карточки → ПК → привязки». Переходник делает **карточки → привязки → ПК**: так копия ПК, пришедшая из Remote, уже содержит только что отправленные привязки, и в деске привязка не «мигает». Дополнительно cmdb-service при записи копии накладывает поверх ещё не отправленные привязки из очереди. Шаги по-прежнему независимы: ошибка одного не отменяет остальные.

---

## cmdb-service

### Задача 1: право «любое `remote.*`» в PermissionsGuard

**Файлы:** изменить `services/cmdb/src/common/permissions.ts`, `services/cmdb/src/common/permissions.spec.ts`; создать `services/cmdb/src/remote-devices/remote-permissions.ts`.

Сейчас `@RequirePermissions(...)` требует **все** права. Блоки «Удалённое подключение» доступны при **любом** из `remote.connect`, `remote.unattended`, `remote.admin` (как `remoteRole` в engineer-service). Права берутся одним запросом `GET /engineers/:id/permissions` с cookie сотрудника.

- [ ] **Шаг 1. Тест.** В `services/cmdb/src/common/permissions.spec.ts` поменять импорт и дописать после `describe('PermissionsGuard (cmdb)')`:

```ts
import { PermissionsGuard, RequireAnyPermission, RequirePermissions, SERVICE_ACTOR_IDS } from './permissions.js';
import { REMOTE_PERMISSION_KEYS } from '../remote-devices/remote-permissions.js';
```

```ts
class AnyProbe {
  @RequireAnyPermission(...REMOTE_PERMISSION_KEYS)
  act() {}
}

function anyCtx(actorId: string) {
  const req = { headers: { cookie: `${SESSION_COOKIE}=tok` }, __tenantCtx__: { tenantId: 'T', actorId } };
  return {
    getHandler: () => AnyProbe.prototype.act,
    getClass: () => AnyProbe,
    switchToHttp: () => ({ getRequest: () => req }),
  } as never;
}

describe('PermissionsGuard — любое из прав', () => {
  const fetchMock = jest.fn();
  const guard = new PermissionsGuard(new Reflector());
  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as never;
  });

  it.each(REMOTE_PERMISSION_KEYS)('хватает одного права %s, права спрашиваются один раз', async (key) => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ['cmdb.view', key] });
    await expect(guard.canActivate(anyCtx('E'))).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ни одного remote.* — 403', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ['cmdb.view', 'cmdb.manage'] });
    await expect(guard.canActivate(anyCtx('E'))).rejects.toThrow(ForbiddenException);
  });

  it('engineer-service ответил не списком — 403', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ keys: ['remote.admin'] }) });
    await expect(guard.canActivate(anyCtx('E'))).rejects.toThrow(ForbiddenException);
  });
});
```

И в `describe('все изменяющие эндпоинты cmdb-service требуют права')` проверку заменить на «одно из двух»:

```ts
  it.each(routes.map((r) => [r.id, r] as const))('%s', (id, r) => {
    if (OPEN_MUTATIONS.has(id)) return;
    const all = reflector.getAllAndOverride<string[] | undefined>('requiredPermissions', [r.handler, r.klass]) ?? [];
    const any = reflector.getAllAndOverride<string[] | undefined>('anyPermissions', [r.handler, r.klass]) ?? [];
    expect(all.length + any.length).toBeGreaterThan(0);
  });
```

`services/cmdb/src/remote-devices/remote-permissions.ts`:

```ts
/** Галочки «Удалённый доступ»: любая открывает блоки Remote (как remoteRole в engineer-service). */
export const REMOTE_PERMISSION_KEYS = ['remote.connect', 'remote.unattended', 'remote.admin'] as const;
```

- [ ] **Шаг 2. Убедиться, что падает:** `cd services/cmdb && pnpm exec jest common/permissions.spec.ts` — FAIL: `RequireAnyPermission` не экспортируется.

- [ ] **Шаг 3. Код.** В `services/cmdb/src/common/permissions.ts`:

после `const PERMISSIONS_KEY = 'requiredPermissions';` добавить

```ts
const ANY_PERMISSIONS_KEY = 'anyPermissions';
```

после `RequirePermissions` добавить

```ts
/**
 * Хватает ЛЮБОГО из перечисленных прав (например, любой галочки «Удалённый доступ»).
 * Сочетается с `@UseGuards(TenantGuard, PermissionsGuard)`, как и RequirePermissions.
 */
export const RequireAnyPermission = (...permissions: string[]) =>
  SetMetadata(ANY_PERMISSIONS_KEY, permissions);
```

функцию `actorHasPermission` заменить на три:

```ts
/** Действующие права сотрудника из engineer-service; null — узнать не удалось (значит «нет»). */
async function fetchPermissions(actorId: string, sessionToken: string): Promise<readonly string[] | null> {
  const baseUrl = process.env.ENGINEER_SERVICE_URL ?? DEFAULT_ENGINEER_URL;
  try {
    const res = await fetch(`${baseUrl}/engineers/${encodeURIComponent(actorId)}/permissions`, {
      headers: { Cookie: `${SESSION_COOKIE}=${sessionToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const keys = (await res.json()) as unknown;
    return Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : null;
  } catch {
    return null;
  }
}

/**
 * True, если у сотрудника есть ХОТЯ БЫ ОДНО из прав. Служебные субъекты проходят всегда.
 * Закрыто при сбое: нет сессии, не-OK ответ или ошибка сети — «нет».
 */
export async function actorHasAnyPermission(
  ctx: TenantContext | undefined,
  sessionToken: string | null,
  permissions: readonly string[],
): Promise<boolean> {
  if (!ctx?.actorId || !sessionToken) return false;
  if (SERVICE_ACTOR_IDS.has(ctx.actorId)) return true;
  const keys = await fetchPermissions(ctx.actorId, sessionToken);
  return keys !== null && permissions.some((p) => keys.includes(p));
}

/** True, если у сотрудника есть право `permission` (см. actorHasAnyPermission). */
export function actorHasPermission(
  ctx: TenantContext | undefined,
  sessionToken: string | null,
  permission: string,
): Promise<boolean> {
  return actorHasAnyPermission(ctx, sessionToken, [permission]);
}
```

`canActivate` в `PermissionsGuard` заменить:

```ts
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const required = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS_KEY, targets) ?? [];
    const anyOf = this.reflector.getAllAndOverride<string[] | undefined>(ANY_PERMISSIONS_KEY, targets) ?? [];
    if (required.length === 0 && anyOf.length === 0) return true;

    const req = context.switchToHttp().getRequest<Request & Record<string, unknown>>();
    const ctx = req[TENANT_CTX_KEY] as TenantContext | undefined;
    const token = readSessionCookie(req);
    if (!ctx || !token) throw new UnauthorizedException('Требуется вход');

    for (const permission of required) {
      if (!(await actorHasPermission(ctx, token, permission))) {
        throw new ForbiddenException('Недостаточно прав');
      }
    }
    if (anyOf.length > 0 && !(await actorHasAnyPermission(ctx, token, anyOf))) {
      throw new ForbiddenException('Недостаточно прав');
    }
    return true;
  }
```

- [ ] **Шаг 4.** `cd services/cmdb && pnpm exec jest common/permissions.spec.ts` — PASS (старые проверки тоже зелёные).
- [ ] **Шаг 5. Коммит:** `git add services/cmdb/src/common/permissions.ts services/cmdb/src/common/permissions.spec.ts services/cmdb/src/remote-devices/remote-permissions.ts && git commit -m "feat(cmdb): право «любое из» для блоков удалённого доступа"`.

---

### Задача 2: служебная учётка переходника

**Файлы:** создать `services/cmdb/src/remote-devices/bridge-actor.ts`, тест `bridge-actor.spec.ts`; изменить `services/cmdb/src/config.ts`.

Как в engineer-service (`RemoteLoginService.roster`): адреса для переходника отвечают только сессии с `sub = REMOTE_BRIDGE_ACTOR_ID`; без настройки — 503, не uuid — 503 и запись в журнал, чужая сессия — 403. Сравнение без учёта регистра.

- [ ] **Шаг 1. Тест** `services/cmdb/src/remote-devices/bridge-actor.spec.ts`:

```ts
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { assertBridgeActor, parseBridgeActorId } from './bridge-actor.js';

const BRIDGE = 'abcdef33-3333-4333-8333-33333333abcd';

describe('служебная учётка переходника', () => {
  it('uuid — в нижнем регистре; пусто или не uuid — выключено', () => {
    expect(parseBridgeActorId(BRIDGE.toUpperCase())).toBe(BRIDGE);
    expect(parseBridgeActorId(undefined)).toBeNull();
    expect(parseBridgeActorId('')).toBeNull();
    expect(parseBridgeActorId('bridge')).toBeNull();
  });
  it('своя учётка проходит, регистр не важен', () => {
    expect(() => assertBridgeActor(BRIDGE.toUpperCase(), BRIDGE)).not.toThrow();
  });
  it('чужая учётка или без учётки — 403', () => {
    expect(() => assertBridgeActor('11111111-1111-4111-8111-111111111111', BRIDGE)).toThrow(ForbiddenException);
    expect(() => assertBridgeActor(undefined, BRIDGE)).toThrow(ForbiddenException);
  });
  it('не настроено — 503 даже для «правильной» учётки', () => {
    expect(() => assertBridgeActor(BRIDGE, null)).toThrow(ServiceUnavailableException);
  });
});
```

- [ ] **Шаг 2.** `cd services/cmdb && pnpm exec jest remote-devices/bridge-actor.spec.ts` — FAIL: модуля нет.

- [ ] **Шаг 3. Код** `services/cmdb/src/remote-devices/bridge-actor.ts`:

```ts
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `REMOTE_BRIDGE_ACTOR_ID` в нижнем регистре; пусто или не uuid — адреса переходника выключены. */
export function parseBridgeActorId(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value || !UUID.test(value)) return null;
  return value.toLowerCase();
}

/** Только служебная учётка переходника. Не настроено — 503, чужая сессия — 403. */
export function assertBridgeActor(actorId: string | undefined, bridgeActorId: string | null): void {
  if (!bridgeActorId) throw new ServiceUnavailableException('Связка с Remote не настроена');
  if (actorId?.toLowerCase() !== bridgeActorId) throw new ForbiddenException('Недостаточно прав');
}
```

В `services/cmdb/src/config.ts` в `configSchema` перед `OTEL_EXPORTER_OTLP_ENDPOINT` добавить:

```ts
  /**
   * Служебная учётка переходника в Remote (= BRIDGE_ACTOR_ID у remote-bridge и
   * REMOTE_BRIDGE_ACTOR_ID у engineer-service). Без неё копия ПК и очередь привязок
   * отвечают 503; остальной CMDB работает как раньше.
   */
  REMOTE_BRIDGE_ACTOR_ID: z.string().optional(),
```

- [ ] **Шаг 4.** `cd services/cmdb && pnpm exec jest remote-devices/bridge-actor.spec.ts` — PASS; `pnpm --filter @service-desk/cmdb-service typecheck` — без ошибок.
- [ ] **Шаг 5. Коммит:** `git add services/cmdb/src/remote-devices/bridge-actor.ts services/cmdb/src/remote-devices/bridge-actor.spec.ts services/cmdb/src/config.ts && git commit -m "feat(cmdb): проверка служебной учётки переходника"`.

---

### Задача 3: таблицы `remote_devices` и `remote_link_requests`

**Файлы:** создать `services/cmdb/src/db/schema/remote_devices.ts`, `services/cmdb/drizzle/0017_remote_devices.sql`, `services/cmdb/src/db/rls.spec.ts`; изменить `services/cmdb/src/db/schema/index.ts`, `services/cmdb/src/db/rls.ts`, `services/cmdb/drizzle/meta/_journal.json`.

- [ ] **Шаг 1. Тест** `services/cmdb/src/db/rls.spec.ts`:

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RLS_SQL } from './rls.js';

describe('RLS для копии ПК из Remote', () => {
  it.each(['remote_devices', 'remote_link_requests'])('%s — только свой арендатор', (table) => {
    expect(RLS_SQL).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY;`);
    expect(RLS_SQL).toContain(`CREATE POLICY tenant_isolation ON "${table}"`);
  });

  it('миграция 0017 записана в журнал миграций', () => {
    const journal = JSON.parse(
      readFileSync(join(__dirname, '../../drizzle/meta/_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    expect(journal.entries.find((e) => e.tag === '0017_remote_devices')?.idx).toBe(17);
  });
});
```

- [ ] **Шаг 2.** `cd services/cmdb && pnpm exec jest db/rls.spec.ts` — FAIL.

- [ ] **Шаг 3. Код.** `services/cmdb/src/db/schema/remote_devices.ts`:

```ts
import { boolean, index, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * Копия ПК из VIRTUALOFF Remote (только ПК в организациях из деска). Пишет её только
 * переходник — полной заменой раз в минуту; правка привязки из деска сразу отражается
 * здесь и уходит в Remote через remote_link_requests. Главный по привязкам — Remote.
 */
export const remoteDevices = pgTable(
  'remote_devices',
  {
    tenantId: uuid('tenant_id').notNull(),
    /** id ПК в Remote. */
    deviceId: uuid('device_id').notNull(),
    /** Клиент деска (client-service), к которому ПК отнесён в Remote. */
    companyId: uuid('company_id').notNull(),
    name: text('name').notNull(),
    os: text('os'),
    online: boolean('online').notNull().default(false),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    /** Карточка оборудования (configuration_items.id); одна карточка — один ПК. */
    ciId: uuid('ci_id'),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.deviceId], name: 'remote_devices_pk' }),
    index('remote_devices_tenant_company_idx').on(t.tenantId, t.companyId),
    uniqueIndex('remote_devices_tenant_ci_uq').on(t.tenantId, t.ciId).where(sql`${t.ciId} is not null`),
  ],
);

/** Привязки, сделанные в деске: переходник отправляет их в Remote и сообщает итог. */
export const remoteLinkRequests = pgTable(
  'remote_link_requests',
  {
    /** Он же requestId для Remote: повтор с тем же id Remote не применяет дважды. */
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull(),
    deviceId: uuid('device_id').notNull(),
    /** null — отвязать. */
    ciId: uuid('ci_id'),
    /** Сотрудник деска, сделавший привязку. */
    requestedBy: uuid('requested_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Когда Remote ответил (успехом или отказом); null — ждёт отправки. */
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** Текст отказа Remote; null — принято. */
    error: text('error'),
  },
  (t) => [
    index('remote_link_requests_pending_idx').on(t.tenantId, t.createdAt).where(sql`${t.sentAt} is null`),
  ],
);
```

В `services/cmdb/src/db/schema/index.ts` дописать `export * from './remote_devices';`.

`services/cmdb/drizzle/0017_remote_devices.sql`:

```sql
-- Связка с Remote, часть 4: копия ПК из Remote и очередь привязок из деска.
-- Только новые таблицы; существующие не трогаем. RLS включает db/migrate.ts
-- (RLS_SQL из db/rls.ts) сразу после миграций.
CREATE TABLE IF NOT EXISTS "remote_devices" (
  "tenant_id" uuid NOT NULL,
  "device_id" uuid NOT NULL,
  "company_id" uuid NOT NULL,
  "name" text NOT NULL,
  "os" text,
  "online" boolean DEFAULT false NOT NULL,
  "last_seen_at" timestamp with time zone,
  "ci_id" uuid,
  "synced_at" timestamp with time zone NOT NULL,
  CONSTRAINT "remote_devices_pk" PRIMARY KEY ("tenant_id", "device_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "remote_devices_tenant_company_idx" ON "remote_devices" ("tenant_id", "company_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "remote_devices_tenant_ci_uq" ON "remote_devices" ("tenant_id", "ci_id") WHERE "ci_id" is not null;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "remote_link_requests" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL,
  "device_id" uuid NOT NULL,
  "ci_id" uuid,
  "requested_by" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "sent_at" timestamp with time zone,
  "error" text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "remote_link_requests_pending_idx" ON "remote_link_requests" ("tenant_id", "created_at") WHERE "sent_at" is null;
```

В `services/cmdb/drizzle/meta/_journal.json` в конец `entries` (после `0016_ci_card_no`, не забыть запятую):

```json
    {
      "idx": 17,
      "version": "7",
      "when": 1794216000006,
      "tag": "0017_remote_devices",
      "breakpoints": true
    }
```

В `services/cmdb/src/db/rls.ts` в `TENANT_TABLES` после `'attribute_definitions',` добавить `'remote_devices',` и `'remote_link_requests',`.

- [ ] **Шаг 4.** `cd services/cmdb && pnpm exec jest db/rls.spec.ts` — PASS; `pnpm --filter @service-desk/cmdb-service typecheck` — без ошибок.
- [ ] **Шаг 5. Коммит:** `git add services/cmdb/src/db services/cmdb/drizzle && git commit -m "feat(cmdb): таблицы копии ПК из Remote и очереди привязок"`.

---

### Задача 4: проверка тел и запросов

**Файлы:** создать `services/cmdb/src/remote-devices/dto.ts`, тест `dto.spec.ts`.

- [ ] **Шаг 1. Тест** `services/cmdb/src/remote-devices/dto.spec.ts`:

```ts
import { exportQuerySchema, linkSchema, listQuerySchema, pendingQuerySchema, resultSchema, snapshotSchema } from './dto.js';

const D1 = '0f8fad5b-d9cb-469f-a165-70867728950e';
const D2 = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const COMPANY = '22222222-2222-4222-8222-222222222222';
const CI = '33333333-3333-4333-8333-333333333333';

const device = (id: string, cmdbItemId: string | null = null) => ({
  id, name: 'БУХ-03', companyId: COMPANY, online: true, lastSeenAt: '2026-12-21T10:00:00.000Z', os: 'Windows 11', cmdbItemId,
});

describe('снимок ПК из Remote', () => {
  it('принимает список; пустое имя — «Без имени»', () => {
    const parsed = snapshotSchema.parse({ devices: [device(D1, CI), { ...device(D2), name: '  ', lastSeenAt: null, os: null }] });
    expect(parsed.devices).toHaveLength(2);
    expect(parsed.devices[1]?.name).toBe('Без имени');
  });
  it('пустой список допустим: у клиентов деска может не быть ПК', () => {
    expect(snapshotSchema.parse({ devices: [] }).devices).toEqual([]);
  });
  it('повтор ПК или одна карточка у двух ПК — отказ', () => {
    expect(() => snapshotSchema.parse({ devices: [device(D1), device(D1)] })).toThrow(/повтор/);
    expect(() => snapshotSchema.parse({ devices: [device(D1, CI), device(D2, CI)] })).toThrow(/двум компьютерам/);
  });
  it('мусор в полях — отказ', () => {
    expect(() => snapshotSchema.parse({ devices: [{ ...device(D1), id: 'x' }] })).toThrow();
    expect(() => snapshotSchema.parse({ devices: [{ ...device(D1), lastSeenAt: 'вчера' }] })).toThrow();
    expect(() => snapshotSchema.parse({ devices: [{ ...device(D1), online: 'yes' }] })).toThrow();
  });
});

describe('запросы сотрудников и переходника', () => {
  it('список — только с клиентом', () => {
    expect(listQuerySchema.parse({ companyId: COMPANY }).companyId).toBe(COMPANY);
    expect(() => listQuerySchema.parse({})).toThrow();
  });
  it('привязка: uuid карточки или null, лишних полей нет', () => {
    expect(linkSchema.parse({ ciId: CI }).ciId).toBe(CI);
    expect(linkSchema.parse({ ciId: null }).ciId).toBeNull();
    expect(() => linkSchema.parse({ ciId: 'x' })).toThrow();
    expect(() => linkSchema.parse({ ciId: CI, deviceId: D1 })).toThrow();
  });
  it('итог: ok и текст до 500 знаков', () => {
    expect(resultSchema.parse({ ok: false, error: 'Карточка другого клиента' }).ok).toBe(false);
    expect(() => resultSchema.parse({ ok: false, error: 'x'.repeat(501) })).toThrow();
    expect(() => resultSchema.parse({})).toThrow();
  });
  it('очередь — только ?pending=1', () => {
    expect(pendingQuerySchema.parse({ pending: '1' }).pending).toBe('1');
    expect(() => pendingQuerySchema.parse({})).toThrow();
  });
  it('выгрузка карточек: страница до 1000, по умолчанию 500, after — uuid', () => {
    expect(exportQuerySchema.parse({})).toEqual({ limit: 500 });
    expect(exportQuerySchema.parse({ after: CI, limit: '1000' })).toEqual({ after: CI, limit: 1000 });
    expect(() => exportQuerySchema.parse({ limit: '1001' })).toThrow();
    expect(() => exportQuerySchema.parse({ after: 'x' })).toThrow();
  });
});
```

- [ ] **Шаг 2.** `cd services/cmdb && pnpm exec jest remote-devices/dto.spec.ts` — FAIL.

- [ ] **Шаг 3. Код** `services/cmdb/src/remote-devices/dto.ts`:

```ts
import { z } from 'zod';

/** Столько ПК принимает копия за один снимок. */
export const MAX_REMOTE_DEVICES = 20_000;
const MAX_NAME = 200;

const uuid = z.string().uuid();

const deviceSchema = z.object({
  id: uuid,
  name: z
    .string()
    .max(1000)
    .transform((v) => v.trim().slice(0, MAX_NAME).trim() || 'Без имени'),
  companyId: uuid,
  online: z.boolean(),
  lastSeenAt: z.string().datetime({ offset: true }).nullable(),
  os: z.string().max(MAX_NAME).nullable(),
  cmdbItemId: uuid.nullable(),
});

/** Тело `PUT /remote-devices/snapshot` (только переходник). */
export const snapshotSchema = z
  .object({ devices: z.array(deviceSchema).max(MAX_REMOTE_DEVICES) })
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    const cis = new Set<string>();
    value.devices.forEach((d, i) => {
      const id = d.id.toLowerCase();
      if (ids.has(id)) ctx.addIssue({ code: 'custom', path: ['devices', i, 'id'], message: 'повтор компьютера' });
      ids.add(id);
      if (d.cmdbItemId === null) return;
      const ci = d.cmdbItemId.toLowerCase();
      if (cis.has(ci)) {
        ctx.addIssue({ code: 'custom', path: ['devices', i, 'cmdbItemId'], message: 'карточка привязана к двум компьютерам' });
      }
      cis.add(ci);
    });
  });
export type SnapshotDto = z.infer<typeof snapshotSchema>;

/** `GET /remote-devices?companyId=`. */
export const listQuerySchema = z.object({ companyId: uuid });

/** Тело `POST /remote-devices/:deviceId/link`. */
export const linkSchema = z.object({ ciId: uuid.nullable() }).strict();
export type LinkDto = z.infer<typeof linkSchema>;

/** Тело `POST /remote-link-requests/:id/result` (только переходник). */
export const resultSchema = z.object({ ok: z.boolean(), error: z.string().max(500).optional() }).strict();
export type ResultDto = z.infer<typeof resultSchema>;

/** `GET /remote-link-requests?pending=1` (только переходник). */
export const pendingQuerySchema = z.object({ pending: z.literal('1') });

/** `GET /remote-devices/cmdb-items?after=&limit=` — карточки для Remote страницами по id (только переходник). */
export const exportQuerySchema = z.object({
  after: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
export type ExportQueryDto = z.infer<typeof exportQuerySchema>;
```

- [ ] **Шаг 4.** `cd services/cmdb && pnpm exec jest remote-devices/dto.spec.ts` — PASS.
- [ ] **Шаг 5. Коммит:** `git add services/cmdb/src/remote-devices/dto.ts services/cmdb/src/remote-devices/dto.spec.ts && git commit -m "feat(cmdb): проверка тел копии ПК и привязок"`.

---

### Задача 5: хранилище и правила копии ПК

**Файлы:** создать `services/cmdb/src/remote-devices/remote-devices.repository.ts`, `services/cmdb/src/remote-devices/remote-devices.service.ts`, тест `remote-devices.service.spec.ts`.

Правила:
- Снимок — полная замена копии арендатора в одной транзакции; поверх снимка накладываются ещё не отправленные привязки из очереди (по порядку создания), чтобы привязка, сделанная в деске за секунды до снимка, не пропала.
- Привязка (`applyLink`): если карточка уже у другого ПК — снимается с него («последнее побеждает»), затем ставится выбранному ПК.
- Привязать из деска: ПК должен быть в копии (иначе 404 «Компьютер не найден в Remote»); карточка должна существовать (404 «Карточка не найдена»), быть активной (409 «Карточка в архиве») и принадлежать тому же клиенту, что ПК (409 «Карточка другого клиента»). Отвязать (`ciId: null`) можно всегда, если ПК есть.
- Привязка сразу пишется в копию и в очередь — одной транзакцией.
- Время обновления (`syncedAt`) — самое позднее `synced_at` копии арендатора; копии нет — null.
- Выгрузка карточек для Remote: активные карточки, страница по возрастанию `id` после `after`; `next` — id последней, если страница полная, иначе null.

- [ ] **Шаг 1. Тест** `services/cmdb/src/remote-devices/remote-devices.service.spec.ts`:

```ts
import { ConflictException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config.js';
import type { ConfigurationItemsRepository } from '../configuration-items/configuration-items.repository.js';
import type { RemoteDevicesRepository } from './remote-devices.repository.js';
import { RemoteDevicesService } from './remote-devices.service.js';

const TENANT = '22222222-2222-4222-8222-222222222222';
const BRIDGE = 'abcdef33-3333-4333-8333-33333333abcd';
const ME = '11111111-1111-4111-8111-111111111111';
const COMPANY = '44444444-4444-4444-8444-444444444444';
const OTHER_COMPANY = '55555555-5555-4555-8555-555555555555';
const DEVICE = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CI = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-21T10:00:00.000Z');

const bridge = { tenantId: TENANT, actorId: BRIDGE };
const staff = { tenantId: TENANT, actorId: ME };

const row = (over: Record<string, unknown> = {}) => ({
  tenantId: TENANT, deviceId: DEVICE, companyId: COMPANY, name: 'БУХ-03', os: 'Windows 11', online: true,
  lastSeenAt: new Date('2026-12-21T09:59:00.000Z'), ciId: null as string | null, syncedAt: NOW, ...over,
});

function setup(env: Record<string, string | undefined> = { REMOTE_BRIDGE_ACTOR_ID: BRIDGE }) {
  const repo = {
    replaceSnapshot: jest.fn().mockResolvedValue(undefined),
    listByCompany: jest.fn().mockResolvedValue([row()]),
    findByCi: jest.fn().mockResolvedValue(undefined),
    findDevice: jest.fn().mockResolvedValue(row()),
    lastSyncedAt: jest.fn().mockResolvedValue(NOW),
    exportCards: jest.fn().mockResolvedValue([]),
    link: jest.fn().mockResolvedValue('req-1'),
    pendingRequests: jest.fn().mockResolvedValue([]),
    setResult: jest.fn().mockResolvedValue(true),
  };
  const cis = { findById: jest.fn().mockResolvedValue({ id: CI, companyId: COMPANY, isActive: true }) };
  const config = { get: jest.fn((k: string) => env[k]) };
  const service = new RemoteDevicesService(
    repo as unknown as RemoteDevicesRepository,
    cis as unknown as ConfigurationItemsRepository,
    config as unknown as ConfigService<AppConfig, true>,
    () => NOW,
  );
  return { service, repo, cis };
}

const snapshotDevice = {
  id: DEVICE, name: 'БУХ-03', companyId: COMPANY, online: true,
  lastSeenAt: '2026-12-21T09:59:00.000Z', os: 'Windows 11', cmdbItemId: CI,
};

describe('снимок ПК из Remote', () => {
  it('только переходник; пишет полную копию со временем обмена', async () => {
    const { service, repo } = setup();
    await expect(service.snapshot(bridge, { devices: [snapshotDevice] })).resolves.toEqual({ devices: 1 });
    expect(repo.replaceSnapshot).toHaveBeenCalledWith(
      TENANT,
      [{ deviceId: DEVICE, companyId: COMPANY, name: 'БУХ-03', os: 'Windows 11', online: true,
         lastSeenAt: new Date('2026-12-21T09:59:00.000Z'), ciId: CI }],
      NOW,
    );
  });
  it('сотруднику — 403, без настройки — 503; копия не трогается', async () => {
    const { service, repo } = setup();
    await expect(service.snapshot(staff, { devices: [] })).rejects.toThrow(ForbiddenException);
    const off = setup({});
    await expect(off.service.snapshot(bridge, { devices: [] })).rejects.toThrow(ServiceUnavailableException);
    expect(repo.replaceSnapshot).not.toHaveBeenCalled();
    expect(off.repo.replaceSnapshot).not.toHaveBeenCalled();
  });
});

describe('чтение копии сотрудником', () => {
  it('ПК клиента и время обновления', async () => {
    const { service, repo } = setup();
    repo.listByCompany.mockResolvedValue([row({ ciId: CI, online: false, lastSeenAt: null, os: null })]);
    await expect(service.listForCompany(staff, COMPANY)).resolves.toEqual({
      devices: [{ id: DEVICE, name: 'БУХ-03', online: false, lastSeenAt: null, os: null, ciId: CI }],
      syncedAt: NOW.toISOString(),
    });
    expect(repo.listByCompany).toHaveBeenCalledWith(TENANT, COMPANY);
  });
  it('ПК карточки; не привязан или копии нет — device: null, syncedAt: null', async () => {
    const { service, repo } = setup();
    repo.findByCi.mockResolvedValueOnce(row({ ciId: CI }));
    await expect(service.forCi(staff, CI)).resolves.toEqual({
      device: { id: DEVICE, name: 'БУХ-03', online: true, lastSeenAt: '2026-12-21T09:59:00.000Z', os: 'Windows 11' },
      syncedAt: NOW.toISOString(),
    });
    repo.lastSyncedAt.mockResolvedValueOnce(null);
    await expect(service.forCi(staff, CI)).resolves.toEqual({ device: null, syncedAt: null });
  });
});

describe('привязка из деска', () => {
  it('кладёт запрос и сразу отражает в копии', async () => {
    const { service, repo } = setup();
    await expect(service.link(staff, DEVICE, CI)).resolves.toEqual({ ok: true, requestId: 'req-1' });
    expect(repo.link).toHaveBeenCalledWith(TENANT, DEVICE, CI, ME);
  });
  it('ПК нет в копии — 404', async () => {
    const { service, repo } = setup();
    repo.findDevice.mockResolvedValue(undefined);
    await expect(service.link(staff, DEVICE, CI)).rejects.toThrow(NotFoundException);
    expect(repo.link).not.toHaveBeenCalled();
  });
  it('карточки нет — 404; в архиве или другого клиента — 409', async () => {
    const { service, repo, cis } = setup();
    cis.findById.mockResolvedValueOnce(undefined);
    await expect(service.link(staff, DEVICE, CI)).rejects.toThrow(NotFoundException);
    cis.findById.mockResolvedValueOnce({ id: CI, companyId: COMPANY, isActive: false });
    await expect(service.link(staff, DEVICE, CI)).rejects.toThrow('Карточка в архиве');
    cis.findById.mockResolvedValueOnce({ id: CI, companyId: OTHER_COMPANY, isActive: true });
    await expect(service.link(staff, DEVICE, CI)).rejects.toThrow(ConflictException);
    expect(repo.link).not.toHaveBeenCalled();
  });
  it('отвязать — без проверки карточки', async () => {
    const { service, repo, cis } = setup();
    await service.link(staff, DEVICE, null);
    expect(cis.findById).not.toHaveBeenCalled();
    expect(repo.link).toHaveBeenCalledWith(TENANT, DEVICE, null, ME);
  });
});

describe('очередь привязок для переходника', () => {
  it('ждущие запросы — только переходнику', async () => {
    const { service, repo } = setup();
    repo.pendingRequests.mockResolvedValue([
      { id: 'req-1', deviceId: DEVICE, ciId: CI, requestedBy: ME, createdAt: NOW },
    ]);
    await expect(service.pending(bridge)).resolves.toEqual([
      { id: 'req-1', deviceId: DEVICE, ciId: CI, requestedBy: ME, createdAt: NOW.toISOString() },
    ]);
    await expect(service.pending(staff)).rejects.toThrow(ForbiddenException);
  });
  it('итог записывается; неизвестный запрос — 404; отказ — с текстом', async () => {
    const { service, repo } = setup();
    await expect(service.result(bridge, 'req-1', { ok: false, error: 'Карточка другого клиента' })).resolves.toEqual({ ok: true });
    expect(repo.setResult).toHaveBeenCalledWith(TENANT, 'req-1', 'Карточка другого клиента', NOW);
    await service.result(bridge, 'req-1', { ok: true });
    expect(repo.setResult).toHaveBeenLastCalledWith(TENANT, 'req-1', null, NOW);
    repo.setResult.mockResolvedValueOnce(false);
    await expect(service.result(bridge, 'req-x', { ok: true })).rejects.toThrow(NotFoundException);
    await expect(service.result(staff, 'req-1', { ok: true })).rejects.toThrow(ForbiddenException);
  });
  it('отказ без текста — «Remote отказал»', async () => {
    const { service, repo } = setup();
    await service.result(bridge, 'req-1', { ok: false });
    expect(repo.setResult).toHaveBeenCalledWith(TENANT, 'req-1', 'Remote отказал', NOW);
  });
});

describe('выгрузка карточек для Remote', () => {
  const card = (id: string) => ({
    id, companyId: COMPANY, name: 'БУХ-03', cardNo: 512, serialNumber: 'PF2XK9L1', model: 'ThinkPad', typeName: 'Ноутбук', contactId: null,
  });
  it('полная страница — next = последний id; неполная — next: null', async () => {
    const { service, repo } = setup();
    repo.exportCards.mockResolvedValueOnce([card('a'), card('b')]);
    await expect(service.exportCards(bridge, { limit: 2 })).resolves.toEqual({ items: [card('a'), card('b')], next: 'b' });
    expect(repo.exportCards).toHaveBeenCalledWith(TENANT, null, 2);
    repo.exportCards.mockResolvedValueOnce([card('c')]);
    await expect(service.exportCards(bridge, { after: 'b', limit: 2 })).resolves.toEqual({ items: [card('c')], next: null });
    expect(repo.exportCards).toHaveBeenLastCalledWith(TENANT, 'b', 2);
  });
  it('только переходнику', async () => {
    const { service } = setup();
    await expect(service.exportCards(staff, { limit: 10 })).rejects.toThrow(ForbiddenException);
  });
});
```

- [ ] **Шаг 2.** `cd services/cmdb && pnpm exec jest remote-devices/remote-devices.service.spec.ts` — FAIL: модулей нет.

- [ ] **Шаг 3. Хранилище** `services/cmdb/src/remote-devices/remote-devices.repository.ts`:

```ts
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, isNull, max, ne, sql } from 'drizzle-orm';
import { DB } from '../db/db.module.js';
import type { DbHandle } from '../db/client.js';
import { withTenant, type TenantTx } from '../db/tenant.js';
import { ciTypes, configurationItems, remoteDevices, remoteLinkRequests } from '../db/schema/index.js';

export type RemoteDeviceRow = typeof remoteDevices.$inferSelect;

/** ПК из снимка Remote без арендатора и времени обмена. */
export interface DeviceSnapshotRow {
  deviceId: string;
  companyId: string;
  name: string;
  os: string | null;
  online: boolean;
  lastSeenAt: Date | null;
  ciId: string | null;
}

export interface CmdbExportRow {
  id: string;
  companyId: string;
  name: string;
  cardNo: number | null;
  serialNumber: string | null;
  model: string | null;
  typeName: string | null;
  contactId: string | null;
}

export interface LinkRequestRow {
  id: string;
  deviceId: string;
  ciId: string | null;
  requestedBy: string;
  createdAt: Date;
}

const INSERT_CHUNK = 1000;
const PENDING_LIMIT = 100;

/**
 * Одна карточка — один ПК: карточку снимаем с прежнего ПК («последнее побеждает»),
 * затем ставим выбранному. Порядок важен для уникального индекса (tenant_id, ci_id).
 */
async function applyLink(tx: TenantTx, tenantId: string, deviceId: string, ciId: string | null): Promise<void> {
  if (ciId !== null) {
    await tx
      .update(remoteDevices)
      .set({ ciId: null })
      .where(and(eq(remoteDevices.tenantId, tenantId), eq(remoteDevices.ciId, ciId), ne(remoteDevices.deviceId, deviceId)));
  }
  await tx
    .update(remoteDevices)
    .set({ ciId })
    .where(and(eq(remoteDevices.tenantId, tenantId), eq(remoteDevices.deviceId, deviceId)));
}

@Injectable()
export class RemoteDevicesRepository {
  constructor(@Inject(DB) private readonly handle: DbHandle) {}

  /** Полная замена копии; поверх — ещё не отправленные в Remote привязки из деска. */
  async replaceSnapshot(tenantId: string, rows: readonly DeviceSnapshotRow[], syncedAt: Date): Promise<void> {
    await withTenant(this.handle.db, tenantId, async (tx) => {
      await tx.delete(remoteDevices).where(eq(remoteDevices.tenantId, tenantId));
      for (let i = 0; i < rows.length; i += INSERT_CHUNK) {
        await tx
          .insert(remoteDevices)
          .values(rows.slice(i, i + INSERT_CHUNK).map((r) => ({ ...r, tenantId, syncedAt })));
      }
      const pending = await tx
        .select({ deviceId: remoteLinkRequests.deviceId, ciId: remoteLinkRequests.ciId })
        .from(remoteLinkRequests)
        .where(and(eq(remoteLinkRequests.tenantId, tenantId), isNull(remoteLinkRequests.sentAt)))
        .orderBy(asc(remoteLinkRequests.createdAt));
      for (const p of pending) await applyLink(tx, tenantId, p.deviceId, p.ciId);
    });
  }

  listByCompany(tenantId: string, companyId: string): Promise<RemoteDeviceRow[]> {
    return withTenant(this.handle.db, tenantId, (tx) =>
      tx
        .select()
        .from(remoteDevices)
        .where(and(eq(remoteDevices.tenantId, tenantId), eq(remoteDevices.companyId, companyId)))
        .orderBy(asc(remoteDevices.name)),
    );
  }

  async findByCi(tenantId: string, ciId: string): Promise<RemoteDeviceRow | undefined> {
    const [row] = await withTenant(this.handle.db, tenantId, (tx) =>
      tx.select().from(remoteDevices).where(and(eq(remoteDevices.tenantId, tenantId), eq(remoteDevices.ciId, ciId))),
    );
    return row;
  }

  async findDevice(tenantId: string, deviceId: string): Promise<RemoteDeviceRow | undefined> {
    const [row] = await withTenant(this.handle.db, tenantId, (tx) =>
      tx
        .select()
        .from(remoteDevices)
        .where(and(eq(remoteDevices.tenantId, tenantId), eq(remoteDevices.deviceId, deviceId))),
    );
    return row;
  }

  async lastSyncedAt(tenantId: string): Promise<Date | null> {
    const [row] = await withTenant(this.handle.db, tenantId, (tx) =>
      tx.select({ at: max(remoteDevices.syncedAt) }).from(remoteDevices).where(eq(remoteDevices.tenantId, tenantId)),
    );
    return row?.at ?? null;
  }

  /** Активные карточки по возрастанию id — устойчивые страницы, правка карточек их не сдвигает. */
  exportCards(tenantId: string, after: string | null, limit: number): Promise<CmdbExportRow[]> {
    return withTenant(this.handle.db, tenantId, (tx) =>
      tx
        .select({
          id: configurationItems.id,
          companyId: configurationItems.companyId,
          name: configurationItems.name,
          cardNo: configurationItems.cardNo,
          serialNumber: configurationItems.serialNumber,
          model: configurationItems.model,
          typeName: ciTypes.name,
          contactId: configurationItems.contactId,
        })
        .from(configurationItems)
        .leftJoin(ciTypes, eq(ciTypes.id, configurationItems.typeId))
        .where(
          and(
            eq(configurationItems.tenantId, tenantId),
            eq(configurationItems.isActive, true),
            after === null ? sql`true` : gt(configurationItems.id, after),
          ),
        )
        .orderBy(asc(configurationItems.id))
        .limit(limit),
    );
  }

  /** Привязка из деска: сразу в копию и в очередь — одной транзакцией. Возвращает id запроса. */
  link(tenantId: string, deviceId: string, ciId: string | null, requestedBy: string): Promise<string> {
    return withTenant(this.handle.db, tenantId, async (tx) => {
      await applyLink(tx, tenantId, deviceId, ciId);
      const [created] = await tx
        .insert(remoteLinkRequests)
        .values({ tenantId, deviceId, ciId, requestedBy })
        .returning({ id: remoteLinkRequests.id });
      if (!created) throw new Error('Запрос привязки не записан');
      return created.id;
    });
  }

  pendingRequests(tenantId: string): Promise<LinkRequestRow[]> {
    return withTenant(this.handle.db, tenantId, (tx) =>
      tx
        .select({
          id: remoteLinkRequests.id,
          deviceId: remoteLinkRequests.deviceId,
          ciId: remoteLinkRequests.ciId,
          requestedBy: remoteLinkRequests.requestedBy,
          createdAt: remoteLinkRequests.createdAt,
        })
        .from(remoteLinkRequests)
        .where(and(eq(remoteLinkRequests.tenantId, tenantId), isNull(remoteLinkRequests.sentAt)))
        .orderBy(asc(remoteLinkRequests.createdAt))
        .limit(PENDING_LIMIT),
    );
  }

  /** Итог от Remote; повтор того же итога безвреден. false — запроса нет. */
  async setResult(tenantId: string, id: string, error: string | null, at: Date): Promise<boolean> {
    const rows = await withTenant(this.handle.db, tenantId, (tx) =>
      tx
        .update(remoteLinkRequests)
        .set({ sentAt: at, error })
        .where(and(eq(remoteLinkRequests.tenantId, tenantId), eq(remoteLinkRequests.id, id)))
        .returning({ id: remoteLinkRequests.id }),
    );
    return rows.length > 0;
  }
}
```

- [ ] **Шаг 4. Правила** `services/cmdb/src/remote-devices/remote-devices.service.ts`:

```ts
import { ConflictException, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TenantContext } from '../common/tenant-context.js';
import type { AppConfig } from '../config.js';
import { ConfigurationItemsRepository } from '../configuration-items/configuration-items.repository.js';
import { assertBridgeActor, parseBridgeActorId } from './bridge-actor.js';
import type { ExportQueryDto, ResultDto, SnapshotDto } from './dto.js';
import { type CmdbExportRow, RemoteDevicesRepository, type RemoteDeviceRow } from './remote-devices.repository.js';

export const REMOTE_NOW = Symbol('REMOTE_NOW');

export interface RemoteDeviceView {
  id: string;
  name: string;
  online: boolean;
  lastSeenAt: string | null;
  os: string | null;
}

function view(row: RemoteDeviceRow): RemoteDeviceView {
  return {
    id: row.deviceId,
    name: row.name,
    online: row.online,
    lastSeenAt: row.lastSeenAt?.toISOString() ?? null,
    os: row.os,
  };
}

/**
 * Копия ПК из Remote и привязки к карточкам оборудования. Копию и очередь пишет и
 * читает только переходник; сотрудники с правом remote.* читают копию и привязывают.
 */
@Injectable()
export class RemoteDevicesService {
  private readonly logger = new Logger(RemoteDevicesService.name);
  private readonly bridgeActorId: string | null;
  private readonly now: () => Date;

  constructor(
    private readonly repo: RemoteDevicesRepository,
    private readonly cis: ConfigurationItemsRepository,
    config: ConfigService<AppConfig, true>,
    @Optional() @Inject(REMOTE_NOW) now?: () => Date,
  ) {
    const raw = config.get('REMOTE_BRIDGE_ACTOR_ID', { infer: true });
    this.bridgeActorId = parseBridgeActorId(raw);
    if (raw && !this.bridgeActorId) {
      this.logger.error('Копия ПК из Remote выключена: REMOTE_BRIDGE_ACTOR_ID — не uuid');
    }
    this.now = now ?? (() => new Date());
  }

  async snapshot(ctx: TenantContext, dto: SnapshotDto): Promise<{ devices: number }> {
    assertBridgeActor(ctx.actorId, this.bridgeActorId);
    const rows = dto.devices.map((d) => ({
      deviceId: d.id,
      companyId: d.companyId,
      name: d.name,
      os: d.os,
      online: d.online,
      lastSeenAt: d.lastSeenAt === null ? null : new Date(d.lastSeenAt),
      ciId: d.cmdbItemId,
    }));
    await this.repo.replaceSnapshot(ctx.tenantId, rows, this.now());
    return { devices: rows.length };
  }

  async listForCompany(
    ctx: TenantContext,
    companyId: string,
  ): Promise<{ devices: (RemoteDeviceView & { ciId: string | null })[]; syncedAt: string | null }> {
    const [rows, syncedAt] = await Promise.all([
      this.repo.listByCompany(ctx.tenantId, companyId),
      this.repo.lastSyncedAt(ctx.tenantId),
    ]);
    return { devices: rows.map((r) => ({ ...view(r), ciId: r.ciId })), syncedAt: syncedAt?.toISOString() ?? null };
  }

  async forCi(ctx: TenantContext, ciId: string): Promise<{ device: RemoteDeviceView | null; syncedAt: string | null }> {
    const [row, syncedAt] = await Promise.all([
      this.repo.findByCi(ctx.tenantId, ciId),
      this.repo.lastSyncedAt(ctx.tenantId),
    ]);
    return { device: row ? view(row) : null, syncedAt: syncedAt?.toISOString() ?? null };
  }

  async link(ctx: TenantContext, deviceId: string, ciId: string | null): Promise<{ ok: true; requestId: string }> {
    const device = await this.repo.findDevice(ctx.tenantId, deviceId);
    if (!device) throw new NotFoundException('Компьютер не найден в Remote');
    if (ciId !== null) {
      const ci = await this.cis.findById(ctx.tenantId, ciId);
      if (!ci) throw new NotFoundException('Карточка не найдена');
      if (!ci.isActive) throw new ConflictException('Карточка в архиве');
      if (ci.companyId !== device.companyId) throw new ConflictException('Карточка другого клиента');
    }
    const requestId = await this.repo.link(ctx.tenantId, deviceId, ciId, ctx.actorId as string);
    return { ok: true, requestId };
  }

  async pending(ctx: TenantContext): Promise<
    { id: string; deviceId: string; ciId: string | null; requestedBy: string; createdAt: string }[]
  > {
    assertBridgeActor(ctx.actorId, this.bridgeActorId);
    const rows = await this.repo.pendingRequests(ctx.tenantId);
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
  }

  async result(ctx: TenantContext, id: string, dto: ResultDto): Promise<{ ok: true }> {
    assertBridgeActor(ctx.actorId, this.bridgeActorId);
    const error = dto.ok ? null : dto.error?.trim() || 'Remote отказал';
    if (!(await this.repo.setResult(ctx.tenantId, id, error, this.now()))) {
      throw new NotFoundException('Запрос привязки не найден');
    }
    if (error) this.logger.warn(`Remote не принял привязку ${id}: ${error}`);
    return { ok: true };
  }

  async exportCards(ctx: TenantContext, q: ExportQueryDto): Promise<{ items: CmdbExportRow[]; next: string | null }> {
    assertBridgeActor(ctx.actorId, this.bridgeActorId);
    const items = await this.repo.exportCards(ctx.tenantId, q.after ?? null, q.limit);
    const last = items[items.length - 1];
    return { items, next: items.length === q.limit && last ? last.id : null };
  }
}
```

`ctx.actorId` в `link` всегда есть: TenantGuard пускает только с подписанной сессией, а `PermissionsGuard` без `actorId` отказывает.

- [ ] **Шаг 5.** `cd services/cmdb && pnpm exec jest remote-devices/remote-devices.service.spec.ts` — PASS; `pnpm --filter @service-desk/cmdb-service typecheck` — без ошибок.
- [ ] **Шаг 6. Коммит:** `git add services/cmdb/src/remote-devices && git commit -m "feat(cmdb): копия ПК из Remote и привязка к карточкам"`.

---

### Задача 6: адреса, модуль, размер тела, nginx

**Файлы:** создать `services/cmdb/src/remote-devices/remote-devices.controller.ts`, `remote-devices.module.ts`, тест `remote-devices.controller.spec.ts`; изменить `services/cmdb/src/app.module.ts`, `services/cmdb/src/main.ts`, `services/cmdb/src/common/permissions.spec.ts` (список контроллеров и открытых адресов), `apps/web/nginx.conf`.

Адреса (все под `TenantGuard, PermissionsGuard`):

| Метод и путь | Кто |
|---|---|
| `PUT /remote-devices/snapshot` | только переходник (проверка в сервисе) |
| `GET /remote-devices/cmdb-items?after=&limit=` | только переходник |
| `GET /remote-devices?companyId=` | любое `remote.*` |
| `POST /remote-devices/:deviceId/link` | любое `remote.*` |
| `GET /configuration-items/:id/remote` | любое `remote.*` |
| `GET /remote-link-requests?pending=1` | только переходник |
| `POST /remote-link-requests/:id/result` | только переходник |

`remote-link-requests` в nginx не публикуется: переходник ходит в cmdb-service напрямую по сети docker. `remote-devices` публикуется (его зовёт веб); адреса переходника под ним закрыты проверкой учётки.

- [ ] **Шаг 1. Тест** `services/cmdb/src/remote-devices/remote-devices.controller.spec.ts`:

```ts
import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { RemoteDevicesController } from './remote-devices.controller.js';
import { REMOTE_PERMISSION_KEYS } from './remote-permissions.js';

const reflector = new Reflector();
const proto = RemoteDevicesController.prototype as unknown as Record<string, () => unknown>;
const any = (name: string) => reflector.get<string[] | undefined>('anyPermissions', proto[name] as never);
const all = (name: string) => reflector.get<string[] | undefined>('requiredPermissions', proto[name] as never);

describe('адреса копии ПК', () => {
  it.each(['list', 'link', 'forCi'])('%s — любому сотруднику с remote.*', (name) => {
    expect(any(name)).toEqual([...REMOTE_PERMISSION_KEYS]);
  });
  it.each(['snapshot', 'cmdbItems', 'pending', 'result'])('%s — без прав сотрудника: проверяет учётку переходника', (name) => {
    expect(any(name)).toBeUndefined();
    expect(all(name)).toBeUndefined();
  });
  it('обработчики передают арендатора и тело в сервис', async () => {
    const service = { link: jest.fn().mockResolvedValue({ ok: true }), forCi: jest.fn().mockResolvedValue({}) };
    const controller = new RemoteDevicesController(service as never);
    const ctx = { tenantId: 'T', actorId: 'E' };
    await controller.link(ctx, 'dev', { ciId: null });
    await controller.forCi(ctx, 'ci');
    expect(service.link).toHaveBeenCalledWith(ctx, 'dev', null);
    expect(service.forCi).toHaveBeenCalledWith(ctx, 'ci');
  });
});
```

В `services/cmdb/src/common/permissions.spec.ts`: импортировать `RemoteDevicesController` из `'../remote-devices/remote-devices.controller.js'`, добавить его в `controllers`, а `OPEN_MUTATIONS` заменить на:

```ts
const OPEN_MUTATIONS = new Set<string>([
  // Только служебная учётка переходника — проверяется в RemoteDevicesService (assertBridgeActor).
  'RemoteDevicesController.snapshot',
  'RemoteDevicesController.result',
]);
```

- [ ] **Шаг 2.** `cd services/cmdb && pnpm exec jest remote-devices/remote-devices.controller.spec.ts common/permissions.spec.ts` — FAIL: контроллера нет.

- [ ] **Шаг 3. Код** `services/cmdb/src/remote-devices/remote-devices.controller.ts`:

```ts
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionsGuard, RequireAnyPermission } from '../common/permissions.js';
import { TenantCtx, TenantGuard, type TenantContext } from '../common/tenant-context.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  exportQuerySchema,
  linkSchema,
  listQuerySchema,
  pendingQuerySchema,
  resultSchema,
  snapshotSchema,
  type ExportQueryDto,
  type LinkDto,
  type ResultDto,
  type SnapshotDto,
} from './dto.js';
import { RemoteDevicesService } from './remote-devices.service.js';
import { REMOTE_PERMISSION_KEYS } from './remote-permissions.js';

/** Копия ПК из VIRTUALOFF Remote и привязка к карточкам оборудования. */
@ApiTags('remote-devices')
@Controller()
@UseGuards(TenantGuard, PermissionsGuard)
export class RemoteDevicesController {
  constructor(private readonly service: RemoteDevicesService) {}

  @Put('remote-devices/snapshot')
  @HttpCode(200)
  @ApiOperation({ summary: 'Полная копия ПК из Remote — только переходник' })
  snapshot(@TenantCtx() ctx: TenantContext, @Body(new ZodValidationPipe(snapshotSchema)) dto: SnapshotDto) {
    return this.service.snapshot(ctx, dto);
  }

  @Get('remote-devices/cmdb-items')
  @ApiOperation({ summary: 'Активные карточки для Remote страницами — только переходник' })
  cmdbItems(@TenantCtx() ctx: TenantContext, @Query(new ZodValidationPipe(exportQuerySchema)) q: ExportQueryDto) {
    return this.service.exportCards(ctx, q);
  }

  @Get('remote-devices')
  @RequireAnyPermission(...REMOTE_PERMISSION_KEYS)
  @ApiOperation({ summary: 'ПК клиента из Remote и время обновления' })
  list(@TenantCtx() ctx: TenantContext, @Query(new ZodValidationPipe(listQuerySchema)) q: { companyId: string }) {
    return this.service.listForCompany(ctx, q.companyId);
  }

  @Post('remote-devices/:deviceId/link')
  @HttpCode(200)
  @RequireAnyPermission(...REMOTE_PERMISSION_KEYS)
  @ApiOperation({ summary: 'Привязать ПК к карточке (ciId: null — отвязать)' })
  link(
    @TenantCtx() ctx: TenantContext,
    @Param('deviceId', new ParseUUIDPipe()) deviceId: string,
    @Body(new ZodValidationPipe(linkSchema)) dto: LinkDto,
  ) {
    return this.service.link(ctx, deviceId, dto.ciId);
  }

  @Get('configuration-items/:id/remote')
  @RequireAnyPermission(...REMOTE_PERMISSION_KEYS)
  @ApiOperation({ summary: 'ПК из Remote, привязанный к карточке' })
  forCi(@TenantCtx() ctx: TenantContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.forCi(ctx, id);
  }

  @Get('remote-link-requests')
  @ApiOperation({ summary: 'Ждущие привязки из деска — только переходник' })
  pending(@TenantCtx() ctx: TenantContext, @Query(new ZodValidationPipe(pendingQuerySchema)) _q: { pending: '1' }) {
    return this.service.pending(ctx);
  }

  @Post('remote-link-requests/:id/result')
  @HttpCode(200)
  @ApiOperation({ summary: 'Итог привязки от Remote — только переходник' })
  result(
    @TenantCtx() ctx: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ZodValidationPipe(resultSchema)) dto: ResultDto,
  ) {
    return this.service.result(ctx, id, dto);
  }
}
```

`ParseUUIDPipe` в тесте не участвует: обработчик вызывается напрямую (`controller.link(ctx, 'dev', …)`).

`services/cmdb/src/remote-devices/remote-devices.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { ConfigurationItemsModule } from '../configuration-items/configuration-items.module.js';
import { RemoteDevicesController } from './remote-devices.controller.js';
import { RemoteDevicesRepository } from './remote-devices.repository.js';
import { RemoteDevicesService } from './remote-devices.service.js';

@Module({
  imports: [ConfigurationItemsModule],
  controllers: [RemoteDevicesController],
  providers: [RemoteDevicesService, RemoteDevicesRepository],
})
export class RemoteDevicesModule {}
```

В `services/cmdb/src/app.module.ts` импортировать `RemoteDevicesModule` из `'./remote-devices/remote-devices.module.js'` и добавить последним в `imports`.

В `services/cmdb/src/main.ts`: импорт `import type { NestExpressApplication } from '@nestjs/platform-express';`, создание приложения и лимит тела:

```ts
/** Снимок ПК из Remote (до 20 000 записей) не помещается в стандартные 100 КБ. */
const JSON_BODY_LIMIT = '8mb';
```

```ts
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.useLogger(app.get(Logger));
```

В `apps/web/nginx.conf` в блоке cmdb-service (строка ~293) добавить `remote-devices` в список:

```nginx
    location ~ ^/api/(ci-types|configuration-items|ci-relationships|meter-readings|maintenance-plans|attribute-definitions|remote-devices)(/.*)?$ {
```

- [ ] **Шаг 4.** `cd services/cmdb && pnpm exec jest` — все PASS; `pnpm --filter @service-desk/cmdb-service typecheck` — без ошибок.
- [ ] **Шаг 5. Миграция на чистой базе** (локальный стенд деска): поднять Postgres (`docker compose -f infra/docker-compose.yml up -d postgres`), `pnpm --filter @service-desk/cmdb-service build && DATABASE_URL=<локальная строка из .env стенда> pnpm --filter @service-desk/cmdb-service db:migrate` — таблицы `remote_devices`, `remote_link_requests` созданы, `\d remote_devices` показывает `remote_devices_tenant_ci_uq`, у обеих таблиц `relforcerowsecurity = true` (`select relname, relforcerowsecurity from pg_class where relname like 'remote_%';`).
- [ ] **Шаг 6. Коммит:** `git add services/cmdb apps/web/nginx.conf && git commit -m "feat(cmdb): адреса копии ПК и привязок для веба и переходника"`.

---

## engineer-service

### Задача 7: пропуск с `deviceId` → `next=/connect/<uuid>[?ticket=N]`

**Файлы:** изменить `services/engineer/src/remote/remote-ticket.ts`, `src/remote/dto/remote-ticket.dto.ts`, `src/remote/remote-login.service.ts`, `src/remote/remote-login.controller.ts`; тесты — дописать `src/remote/remote-ticket.spec.ts`, `src/remote/remote-login.service.spec.ts`, новый `src/remote/dto/remote-ticket.dto.spec.ts`.

Правила: `deviceId` без номера — `next=/connect/<uuid>`, заявка не проверяется; с номером — заявка проверяется в ticket-service как в части 2 (нет — 404), `next=/connect/<uuid>?ticket=<n>`; без `deviceId` — как раньше. Проверка права на Remote — раньше всего остального (как сейчас).

- [ ] **Шаг 1. Тесты.** В `services/engineer/src/remote/remote-ticket.spec.ts` (импорт `connectPath` из `./remote-ticket.js`):

```ts
describe('connectPath', () => {
  const DEVICE = '0F8FAD5B-D9CB-469F-A165-70867728950E';
  it('окно сеанса ПК, id — в нижнем регистре', () => {
    expect(connectPath(DEVICE)).toBe('/connect/0f8fad5b-d9cb-469f-a165-70867728950e');
  });
  it('с номером заявки — ?ticket=<n>', () => {
    expect(connectPath(DEVICE, 1024)).toBe('/connect/0f8fad5b-d9cb-469f-a165-70867728950e?ticket=1024');
  });
  it('мусор — исключение, а не адрес', () => {
    expect(() => connectPath('../admin')).toThrow();
    expect(() => connectPath(DEVICE, 0)).toThrow();
    expect(() => connectPath(DEVICE, 1.5)).toThrow();
  });
});
```

`services/engineer/src/remote/dto/remote-ticket.dto.spec.ts`:

```ts
import { remoteTicketRequestSchema } from './remote-ticket.dto.js';

const DEVICE = '0f8fad5b-d9cb-469f-a165-70867728950e';

describe('тело POST /auth/remote-ticket', () => {
  it('пусто — вход из меню', () => {
    expect(remoteTicketRequestSchema.parse(undefined)).toEqual({});
  });
  it('компьютер, заявка или оба', () => {
    expect(remoteTicketRequestSchema.parse({ deviceId: DEVICE })).toEqual({ deviceId: DEVICE });
    expect(remoteTicketRequestSchema.parse({ deviceId: DEVICE, ticketNumber: 1024 })).toEqual({ deviceId: DEVICE, ticketNumber: 1024 });
  });
  it('не uuid или лишнее поле — отказ', () => {
    expect(() => remoteTicketRequestSchema.parse({ deviceId: 'pc-1' })).toThrow();
    expect(() => remoteTicketRequestSchema.parse({ deviceId: DEVICE, next: '/admin' })).toThrow();
  });
});
```

В конец `services/engineer/src/remote/remote-login.service.spec.ts`:

```ts
describe('RemoteLoginService.issueTicket — к компьютеру', () => {
  const DEVICE = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const claimsOf = (url: string) =>
    JSON.parse(Buffer.from(ticketFrom(url).split('.')[0] as string, 'base64url').toString('utf8'));

  it('только компьютер — next на окно сеанса, заявка не проверяется', async () => {
    const { service, tickets } = setup();
    const { url } = await service.issueTicket({ tenantId: TENANT, actorId: ME }, { deviceId: DEVICE }, 'tok');
    expect(claimsOf(url).next).toBe(`/connect/${DEVICE}`);
    expect(tickets.byNumber).not.toHaveBeenCalled();
  });

  it('компьютер и заявка — заявка проверяется от имени сотрудника, next с номером', async () => {
    const { service, tickets } = setup();
    const { url } = await service.issueTicket({ tenantId: TENANT, actorId: ME }, { deviceId: DEVICE, ticketNumber: 1024 }, 'tok');
    expect(tickets.byNumber).toHaveBeenCalledWith(1024, 'tok');
    expect(claimsOf(url).next).toBe(`/connect/${DEVICE}?ticket=1024`);
  });

  it('заявки нет — 404, пропуска нет', async () => {
    const { service, tickets } = setup();
    tickets.byNumber.mockRejectedValueOnce(new NotFoundException('Заявка №1024 не найдена'));
    await expect(
      service.issueTicket({ tenantId: TENANT, actorId: ME }, { deviceId: DEVICE, ticketNumber: 1024 }, 'tok'),
    ).rejects.toThrow(NotFoundException);
  });

  it('без права на Remote — 403 раньше любых проверок', async () => {
    const { service, tickets } = setup(fullEnv, []);
    await expect(
      service.issueTicket({ tenantId: TENANT, actorId: ME }, { deviceId: DEVICE, ticketNumber: 1024 }, 'tok'),
    ).rejects.toThrow(ForbiddenException);
    expect(tickets.byNumber).not.toHaveBeenCalled();
  });
});
```

- [ ] **Шаг 2.** `cd services/engineer && pnpm exec jest remote/` — FAIL: нет `connectPath`, `deviceId` отвергается.

- [ ] **Шаг 3. Код.** В `services/engineer/src/remote/remote-ticket.ts`: комментарий у `next` в `RemoteTicketSubject` — «Куда перейти в Remote после входа — только `/from-ticket?…` (fromTicketPath) или `/connect/<uuid>[?ticket=N]` (connectPath).»; в конец файла:

```ts
/**
 * Окно сеанса ПК в Remote: `/connect/<uuid>`, с номером заявки — `?ticket=<n>`
 * (сеанс сразу привязан к заявке). Бросает на неверном id или номере.
 */
export function connectPath(deviceId: string, ticketNumber?: number): string {
  if (!UUID.test(deviceId)) throw new Error('Неверный id компьютера');
  const base = `/connect/${deviceId.toLowerCase()}`;
  if (ticketNumber === undefined) return base;
  if (!Number.isSafeInteger(ticketNumber) || ticketNumber <= 0) throw new Error('Неверный номер заявки');
  return `${base}?ticket=${ticketNumber}`;
}
```

`services/engineer/src/remote/dto/remote-ticket.dto.ts`:

```ts
import { z } from 'zod';

/**
 * Тело `POST /auth/remote-ticket`. Без тела — обычный вход из меню; с номером
 * заявки — страница заявки в Remote; с компьютером — окно сеанса этого ПК.
 */
export const remoteTicketRequestSchema = z.preprocess(
  (v) => v ?? {},
  z
    .object({
      ticketNumber: z.number().int().positive().max(2_147_483_647).optional(),
      deviceId: z.string().uuid().optional(),
    })
    .strict(),
);

export type RemoteTicketRequest = z.infer<typeof remoteTicketRequestSchema>;
```

В `services/engineer/src/remote/remote-login.service.ts`: импорт `connectPath` рядом с `fromTicketPath`; вызов `const next = await this.nextFor(request, sessionToken);`; метод `nextFor` заменить:

```ts
  /**
   * Куда перейти в Remote: окно сеанса ПК (с заявкой — привязанное к ней) или страница
   * заявки. Номер заявки проверяется в ticket-service от имени сотрудника; нет — 404.
   */
  private async nextFor(
    { ticketNumber, deviceId }: RemoteTicketRequest,
    sessionToken: string | null,
  ): Promise<string | undefined> {
    if (ticketNumber === undefined) return deviceId === undefined ? undefined : connectPath(deviceId);
    if (!sessionToken) throw new UnauthorizedException('Требуется вход');
    const ticket = await this.tickets.byNumber(ticketNumber, sessionToken);
    return deviceId === undefined
      ? fromTicketPath(ticket.number, ticket.clientCompanyId)
      : connectPath(deviceId, ticket.number);
  }
```

Комментарий у `issueTicket`: «Пропуск на минуту для текущего сотрудника; с номером заявки — на её страницу в Remote, с компьютером — в окно сеанса ПК.» В `remote-login.controller.ts` в `summary` добавить «; с deviceId — в окно сеанса компьютера».

- [ ] **Шаг 4.** `pnpm --filter @service-desk/engineer-service test` и `pnpm --filter @service-desk/engineer-service typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `git add services/engineer/src/remote && git commit -m "feat(engineer): пропуск в окно сеанса компьютера (deviceId)"`.

---

## worklog-service

### Задача 8: признак `fromRemote` в списке записей времени

**Файлы:** создать `services/worklog/src/time-entries/remote-flag.ts`, тест `remote-flag.spec.ts`; изменить `services/worklog/src/time-entries/time-entries.service.ts`, дописать `time-entries.service.spec.ts`.

- [ ] **Шаг 1. Тесты** `services/worklog/src/time-entries/remote-flag.spec.ts`:

```ts
import { withFromRemote } from './remote-flag.js';

describe('признак «из Remote»', () => {
  it('ключ remote:… — fromRemote: true; другой или пустой — false; остальные поля не меняются', () => {
    const rows = [
      { id: '1', idempotencyKey: 'remote:0f8fad5b-d9cb-469f-a165-70867728950e' },
      { id: '2', idempotencyKey: null },
      { id: '3', idempotencyKey: 'telegram:-100500:7' },
    ];
    expect(withFromRemote(rows)).toEqual([
      { id: '1', idempotencyKey: 'remote:0f8fad5b-d9cb-469f-a165-70867728950e', fromRemote: true },
      { id: '2', idempotencyKey: null, fromRemote: false },
      { id: '3', idempotencyKey: 'telegram:-100500:7', fromRemote: false },
    ]);
    expect(rows[0]).not.toHaveProperty('fromRemote');
  });
});
```

В `services/worklog/src/time-entries/time-entries.service.spec.ts`, в `describe('TimeEntriesService')`:

```ts
  it('списки помечают записи из Remote признаком fromRemote', async () => {
    const entries = [
      { id: 'e1', ticketId: TICKET, idempotencyKey: 'remote:0f8fad5b-d9cb-469f-a165-70867728950e' },
      { id: 'e2', ticketId: TICKET, idempotencyKey: null },
    ];
    const repo = makeRepo({
      listByTicket: jest.fn().mockResolvedValue(entries),
      listByRange: jest.fn().mockResolvedValue(entries),
      listByEngineer: jest.fn().mockResolvedValue(entries),
    });
    const svc = new TimeEntriesService(repo);
    const from = new Date('2026-12-01');
    const to = new Date('2026-12-31');
    for (const list of [
      await svc.listByTicket(TENANT, TICKET),
      await svc.listByRange(TENANT, from, to),
      await svc.listByEngineer(TENANT, ENG, from, to),
    ]) {
      expect(list.map((e) => e.fromRemote)).toEqual([true, false]);
    }
  });
```

- [ ] **Шаг 2.** `cd services/worklog && pnpm exec jest time-entries/remote-flag.spec.ts time-entries/time-entries.service.spec.ts` — FAIL.

- [ ] **Шаг 3. Код** `services/worklog/src/time-entries/remote-flag.ts`:

```ts
/** Ключ повтора списаний из VIRTUALOFF Remote (часть 2 связки). */
export const REMOTE_KEY_PREFIX = 'remote:';

/** Копии записей с признаком «из сеанса Remote» — для блока «Сеансы по заявке». */
export function withFromRemote<T extends { idempotencyKey: string | null }>(
  rows: readonly T[],
): (T & { fromRemote: boolean })[] {
  return rows.map((r) => ({ ...r, fromRemote: r.idempotencyKey?.startsWith(REMOTE_KEY_PREFIX) ?? false }));
}
```

В `services/worklog/src/time-entries/time-entries.service.ts`: импорт `import { withFromRemote } from './remote-flag.js';`, после импорта — тип, и три списка:

```ts
/** Запись в списке: с признаком «из сеанса Remote». */
export type ListedEntry = EntrySelect & { fromRemote: boolean };
```

```ts
  async listByTicket(tenantId: string, ticketId: string): Promise<ListedEntry[]> {
    return withFromRemote(await this.repo.listByTicket(tenantId, ticketId));
  }

  async listByEngineer(tenantId: string, engineerId: string, from: Date, to: Date): Promise<ListedEntry[]> {
    return withFromRemote(await this.repo.listByEngineer(tenantId, engineerId, from, to));
  }

  async listByRange(tenantId: string, from: Date, to: Date): Promise<ListedEntry[]> {
    return withFromRemote(await this.repo.listByRange(tenantId, from, to));
  }
```

Других вызовов этих методов нет (проверено: только `time-entries.controller.ts`).

- [ ] **Шаг 4.** `pnpm --filter @service-desk/worklog-service test` и `pnpm --filter @service-desk/worklog-service typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `git add services/worklog/src/time-entries && git commit -m "feat(worklog): признак fromRemote в списке записей времени"`.

---

## Веб

### Задача 9: запросы к API

**Файлы:** создать `apps/web/src/lib/api/remoteDevices.ts`, тест `remoteDevices.test.ts`; изменить `apps/web/src/lib/api.ts`, `apps/web/src/lib/api/remote.ts`, `apps/web/src/lib/api/remote.test.ts`, `apps/web/src/lib/api/worklog.ts`.

- [ ] **Шаг 1. Тесты** `apps/web/src/lib/api/remoteDevices.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get, send } from './http.js';
import { getCiRemote, linkRemoteDevice, listRemoteDevices } from './remoteDevices.js';

vi.mock('./http.js', () => ({ get: vi.fn().mockResolvedValue({}), send: vi.fn().mockResolvedValue({ ok: true }) }));

describe('копия ПК из Remote', () => {
  beforeEach(() => {
    vi.mocked(get).mockClear();
    vi.mocked(send).mockClear();
  });
  it('ПК клиента', async () => {
    await listRemoteDevices('c1');
    expect(get).toHaveBeenCalledWith('/remote-devices?companyId=c1', undefined);
  });
  it('ПК карточки', async () => {
    await getCiRemote('ci-1');
    expect(get).toHaveBeenCalledWith('/configuration-items/ci-1/remote', undefined);
  });
  it('привязать и отвязать', async () => {
    await linkRemoteDevice('dev-1', 'ci-1');
    await linkRemoteDevice('dev-1', null);
    expect(send).toHaveBeenNthCalledWith(1, 'POST', '/remote-devices/dev-1/link', { ciId: 'ci-1' });
    expect(send).toHaveBeenNthCalledWith(2, 'POST', '/remote-devices/dev-1/link', { ciId: null });
  });
});
```

В `apps/web/src/lib/api/remote.test.ts` импорт `requestRemoteDeviceTicket` и в `describe`:

```ts
  it('к компьютеру — с deviceId; из заявки — ещё и с номером', async () => {
    await requestRemoteDeviceTicket('dev-1');
    await requestRemoteDeviceTicket('dev-1', 1024);
    expect(send).toHaveBeenNthCalledWith(1, 'POST', '/auth/remote-ticket', { deviceId: 'dev-1' }, undefined);
    expect(send).toHaveBeenNthCalledWith(2, 'POST', '/auth/remote-ticket', { deviceId: 'dev-1', ticketNumber: 1024 }, undefined);
  });
```

- [ ] **Шаг 2.** `cd apps/web && pnpm exec vitest run src/lib/api/remoteDevices.test.ts src/lib/api/remote.test.ts` — FAIL.

- [ ] **Шаг 3. Код** `apps/web/src/lib/api/remoteDevices.ts`:

```ts
import { get, send } from './http.js';

/** ПК из копии Remote в cmdb-service (обновляется раз в минуту). */
export interface ApiRemoteDevice {
  id: string;
  name: string;
  online: boolean;
  lastSeenAt: string | null;
  os: string | null;
}

export interface ApiRemoteDeviceListItem extends ApiRemoteDevice {
  /** Карточка оборудования, к которой привязан ПК; null — не привязан. */
  ciId: string | null;
}

export interface ApiRemoteDeviceList {
  devices: ApiRemoteDeviceListItem[];
  /** Когда копия последний раз пришла из Remote; null — ещё не приходила. */
  syncedAt: string | null;
}

export interface ApiCiRemote {
  device: ApiRemoteDevice | null;
  syncedAt: string | null;
}

/** ПК клиента из Remote. */
export function listRemoteDevices(companyId: string, signal?: AbortSignal): Promise<ApiRemoteDeviceList> {
  return get<ApiRemoteDeviceList>(`/remote-devices?companyId=${encodeURIComponent(companyId)}`, signal);
}

/** ПК, привязанный к карточке оборудования. */
export function getCiRemote(ciId: string, signal?: AbortSignal): Promise<ApiCiRemote> {
  return get<ApiCiRemote>(`/configuration-items/${encodeURIComponent(ciId)}/remote`, signal);
}

/** Привязать ПК к карточке (null — отвязать). В Remote уйдёт с ближайшим обменом. */
export function linkRemoteDevice(deviceId: string, ciId: string | null): Promise<{ ok: true; requestId: string }> {
  return send<{ ok: true; requestId: string }>('POST', `/remote-devices/${encodeURIComponent(deviceId)}/link`, { ciId });
}
```

В `apps/web/src/lib/api/remote.ts` дописать:

```ts
/** Пропуск сразу в окно сеанса компьютера; с номером заявки сеанс будет привязан к ней. */
export function requestRemoteDeviceTicket(
  deviceId: string,
  ticketNumber?: number,
  signal?: AbortSignal,
): Promise<RemoteTicket> {
  return send<RemoteTicket>(
    'POST',
    '/auth/remote-ticket',
    ticketNumber === undefined ? { deviceId } : { deviceId, ticketNumber },
    signal,
  );
}
```

В `apps/web/src/lib/api.ts` после `export * from './api/remote.js';` — `export * from './api/remoteDevices.js';`.

В `apps/web/src/lib/api/worklog.ts` в `ApiTimeEntry` после `createdAt`:

```ts
  /** Списано по итогу сеанса Remote (ключ повтора `remote:…`). Нет у старого API — false. */
  fromRemote?: boolean;
```

- [ ] **Шаг 4.** `cd apps/web && pnpm exec vitest run src/lib/api/remoteDevices.test.ts src/lib/api/remote.test.ts` — PASS.
- [ ] **Шаг 5. Коммит:** `git add apps/web/src/lib && git commit -m "feat(web): запросы копии ПК из Remote и пропуска к компьютеру"`.

---

### Задача 10: правила показа (без React)

**Файлы:** создать `apps/web/src/lib/remoteDevices.ts`, тест `apps/web/src/lib/remoteDevices.test.ts`.

- [ ] **Шаг 1. Тест** `apps/web/src/lib/remoteDevices.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { ApiError } from './apiError.js';
import type { ApiTimeEntry } from './api/worklog.js';
import { filterDevices, isStale, lastSeenText, linkErrorText, pickerOrder, remoteSessions, STALE_AFTER_MS } from './remoteDevices.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const dev = (id: string, name: string, online: boolean, ciId: string | null, os: string | null = null) => ({
  id, name, online, ciId, os, lastSeenAt: null,
});

describe('окно выбора ПК', () => {
  it('сначала непривязанные, затем привязанный к этой карточке, затем к другим; внутри — в сети и по имени', () => {
    const list = [
      dev('a', 'Яна-ПК', false, null),
      dev('b', 'БУХ-02', false, 'other'),
      dev('c', 'Касса', true, null),
      dev('d', 'Склад', false, 'this'),
      dev('e', 'Архив', false, null),
    ];
    expect(pickerOrder(list, 'this').map((d) => d.id)).toEqual(['c', 'e', 'a', 'd', 'b']);
  });
  it('поиск по имени и системе без учёта регистра', () => {
    const list = [dev('a', 'БУХ-03', true, null, 'Windows 11'), dev('b', 'Касса', true, null, 'Ubuntu')];
    expect(filterDevices(list, ' бух ').map((d) => d.id)).toEqual(['a']);
    expect(filterDevices(list, 'ubuntu').map((d) => d.id)).toEqual(['b']);
    expect(filterDevices(list, '')).toHaveLength(2);
  });
});

describe('«был в сети» и свежесть', () => {
  it('минуты, часы, дата', () => {
    expect(lastSeenText(null, NOW)).toBe('ещё не был в сети');
    expect(lastSeenText('2026-12-21T11:59:40.000Z', NOW)).toBe('был в сети только что');
    expect(lastSeenText('2026-12-21T11:55:00.000Z', NOW)).toBe('был в сети 5 мин назад');
    expect(lastSeenText('2026-12-21T09:00:00.000Z', NOW)).toBe('был в сети 3 ч назад');
    expect(lastSeenText('2026-12-01T09:00:00.000Z', NOW)).toMatch(/^был в сети \d{2}\.\d{2}\.2026$/);
  });
  it('данные старше 3 минут или без времени — устарели', () => {
    expect(isStale(new Date(NOW - STALE_AFTER_MS + 1000).toISOString(), NOW)).toBe(false);
    expect(isStale(new Date(NOW - STALE_AFTER_MS - 1000).toISOString(), NOW)).toBe(true);
    expect(isStale(null, NOW)).toBe(true);
  });
});

describe('ошибки привязки', () => {
  it('понятный текст по коду ответа', () => {
    expect(linkErrorText(new ApiError('HTTP 404', 404, {}))).toMatch(/не найден/);
    expect(linkErrorText(new ApiError('HTTP 409', 409, {}))).toMatch(/другому клиенту/);
    expect(linkErrorText(new ApiError('HTTP 403', 403, {}))).toMatch(/Нет доступа/);
    expect(linkErrorText(new Error('сеть'))).toMatch(/попробуйте ещё раз/);
  });
});

describe('сеансы по заявке', () => {
  const entry = (id: string, fromRemote: boolean, minutes: number, startedAt: string): ApiTimeEntry => ({
    id, ticketId: 't', engineerId: 'e', typeId: null, startedAt, endedAt: startedAt, durationMinutes: minutes,
    description: null, source: 'manual', isBillable: true, createdAt: startedAt, fromRemote,
  });
  it('только записи из Remote, новые сверху, сумма минут', () => {
    const result = remoteSessions([
      entry('1', true, 15, '2026-12-20T10:00:00.000Z'),
      entry('2', false, 60, '2026-12-20T11:00:00.000Z'),
      entry('3', true, 5, '2026-12-21T09:00:00.000Z'),
    ]);
    expect(result.entries.map((e) => e.id)).toEqual(['3', '1']);
    expect(result.totalMinutes).toBe(20);
  });
});
```

- [ ] **Шаг 2.** `cd apps/web && pnpm exec vitest run src/lib/remoteDevices.test.ts` — FAIL.

- [ ] **Шаг 3. Код** `apps/web/src/lib/remoteDevices.ts`:

```ts
/**
 * Правила показа копии ПК из Remote в деске: порядок в окне выбора, «был в сети»,
 * свежесть данных, тексты ошибок привязки и список сеансов по заявке.
 */
import { ApiError } from './apiError.js';
import type { ApiRemoteDeviceListItem } from './api/remoteDevices.js';
import type { ApiTimeEntry } from './api/worklog.js';

/** Обмен раз в минуту; старше трёх минут — показываем время обновления. */
export const STALE_AFTER_MS = 3 * 60_000;
const MINUTE_MS = 60_000;

/** Сначала свободные ПК, затем привязанный к этой карточке, затем занятые другими; внутри — «в сети» и имя. */
export function pickerOrder<T extends ApiRemoteDeviceListItem>(devices: readonly T[], ciId: string): T[] {
  const rank = (d: T): number => (d.ciId === null ? 0 : d.ciId === ciId ? 1 : 2);
  return [...devices].sort(
    (a, b) => rank(a) - rank(b) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, 'ru'),
  );
}

export function filterDevices<T extends ApiRemoteDeviceListItem>(devices: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...devices];
  return devices.filter((d) => d.name.toLowerCase().includes(q) || (d.os ?? '').toLowerCase().includes(q));
}

export function lastSeenText(lastSeenAt: string | null, now: number): string {
  const at = lastSeenAt ? Date.parse(lastSeenAt) : Number.NaN;
  if (Number.isNaN(at)) return 'ещё не был в сети';
  const minutes = Math.floor((now - at) / MINUTE_MS);
  if (minutes < 1) return 'был в сети только что';
  if (minutes < 60) return `был в сети ${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `был в сети ${hours} ч назад`;
  return `был в сети ${new Date(at).toLocaleDateString('ru-RU')}`;
}

export function isStale(syncedAt: string | null, now: number): boolean {
  if (!syncedAt) return true;
  const at = Date.parse(syncedAt);
  return Number.isNaN(at) || now - at > STALE_AFTER_MS;
}

export function syncedText(syncedAt: string | null): string {
  if (!syncedAt) return 'Данных из Remote ещё нет';
  const time = new Date(syncedAt).toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  return `Remote недоступен, данные на ${time}`;
}

export function linkErrorText(err: unknown): string {
  if (err instanceof ApiError && err.status === 404) return 'Компьютер или карточка не найдены — обновите страницу';
  if (err instanceof ApiError && err.status === 409) return 'Карточка относится к другому клиенту или в архиве';
  if (err instanceof ApiError && err.status === 403) return 'Нет доступа к удалённому доступу. Обратитесь к администратору';
  return 'Не удалось сохранить привязку, попробуйте ещё раз';
}

/** Записи времени из сеансов Remote: новые сверху и сумма минут. */
export function remoteSessions(worklog: readonly ApiTimeEntry[]): { entries: ApiTimeEntry[]; totalMinutes: number } {
  const at = (e: ApiTimeEntry): number => Date.parse(e.startedAt ?? e.createdAt);
  const entries = worklog.filter((e) => e.fromRemote === true).sort((a, b) => at(b) - at(a));
  return { entries, totalMinutes: entries.reduce((sum, e) => sum + (e.durationMinutes ?? 0), 0) };
}
```

- [ ] **Шаг 4.** `cd apps/web && pnpm exec vitest run src/lib/remoteDevices.test.ts` — PASS.
- [ ] **Шаг 5. Коммит:** `git add apps/web/src/lib/remoteDevices.ts apps/web/src/lib/remoteDevices.test.ts && git commit -m "feat(web): правила показа ПК из Remote"`.

---

### Задача 11: общие части и окно выбора ПК

**Файлы:** создать `apps/web/src/components/remote/openRemote.ts`, `useCiRemote.ts`, `RemoteParts.tsx`, `RemoteDevicePicker.tsx`, тест `RemoteDevicePicker.test.tsx`.

Дизайн — по `AGENTS.md` деска: существующие `TitledModal`, `modalFieldCls`, токены `brand`, `line`, `muted`, `ink`, `canvas`; заголовок блока — как у `SectionCard` в карточке оборудования. Перед вёрсткой — скилл ui-ux-pro-max (сверить цвета с AGENTS.md Remote).

- [ ] **Шаг 1. Тест** `apps/web/src/components/remote/RemoteDevicePicker.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ listRemoteDevices: vi.fn(), linkRemoteDevice: vi.fn(), toast: vi.fn() }));
vi.mock('../../lib/api.js', () => ({
  listRemoteDevices: mocks.listRemoteDevices,
  linkRemoteDevice: mocks.linkRemoteDevice,
}));
vi.mock('../../lib/toast.js', () => ({ toast: mocks.toast }));

import { RemoteDevicePicker } from './RemoteDevicePicker.js';

const dev = (id: string, name: string, online: boolean, ciId: string | null) => ({
  id, name, online, ciId, os: 'Windows 11', lastSeenAt: null,
});

describe('RemoteDevicePicker', () => {
  beforeEach(() => {
    mocks.listRemoteDevices.mockResolvedValue({
      devices: [dev('d1', 'Занятый', true, 'other'), dev('d2', 'Свободный', false, null), dev('d3', 'Этот', true, 'ci-1')],
      syncedAt: new Date().toISOString(),
    });
    mocks.linkRemoteDevice.mockResolvedValue({ ok: true, requestId: 'r1' });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('ПК клиента: свободные сверху, занятые помечены', async () => {
    render(<RemoteDevicePicker companyId="c1" ciId="ci-1" onClose={vi.fn()} onLinked={vi.fn()} />);
    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((r) => within(r).getByTestId('remote-device-name').textContent)).toEqual(['Свободный', 'Этот', 'Занятый']);
    expect(within(rows[2] as HTMLElement).getByText('привязан к другой карточке')).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByRole('button')).toHaveProperty('disabled', true);
    expect(mocks.listRemoteDevices).toHaveBeenCalledWith('c1', expect.anything());
  });

  it('поиск по имени', async () => {
    render(<RemoteDevicePicker companyId="c1" ciId="ci-1" onClose={vi.fn()} onLinked={vi.fn()} />);
    await screen.findAllByRole('listitem');
    fireEvent.change(screen.getByLabelText('Поиск компьютера'), { target: { value: 'своб' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('выбор — привязка к карточке и onLinked', async () => {
    const onLinked = vi.fn();
    render(<RemoteDevicePicker companyId="c1" ciId="ci-1" onClose={vi.fn()} onLinked={onLinked} />);
    fireEvent.click(await screen.findByRole('button', { name: /Свободный/ }));
    await waitFor(() => expect(onLinked).toHaveBeenCalled());
    expect(mocks.linkRemoteDevice).toHaveBeenCalledWith('d2', 'ci-1');
  });

  it('у клиента нет ПК — подсказка', async () => {
    mocks.listRemoteDevices.mockResolvedValue({ devices: [], syncedAt: null });
    render(<RemoteDevicePicker companyId="c1" ciId="ci-1" onClose={vi.fn()} onLinked={vi.fn()} />);
    expect(await screen.findByText(/нет компьютеров в Remote/)).toBeTruthy();
  });
});
```

- [ ] **Шаг 2.** `cd apps/web && pnpm exec vitest run src/components/remote/RemoteDevicePicker.test.tsx` — FAIL.

- [ ] **Шаг 3. Код.** `apps/web/src/components/remote/openRemote.ts`:

```ts
import { openRemoteInNewTab } from '../../lib/remoteLogin.js';
import { toast } from '../../lib/toast.js';

/** Remote в новой вкладке по пропуску (вкладка открывается сразу — иначе браузер её заблокирует). */
export function openRemote(request: () => Promise<{ url: unknown }>): void {
  void openRemoteInNewTab({
    open: (url, target) => window.open(url, target),
    request,
    notify: (message) => toast(message, 'error'),
  });
}
```

`apps/web/src/components/remote/useCiRemote.ts`:

```ts
import { useCallback, useEffect, useState } from 'react';
import { getCiRemote, type ApiRemoteDevice } from '../../lib/api.js';

export interface CiRemoteState {
  loading: boolean;
  failed: boolean;
  device: ApiRemoteDevice | null;
  syncedAt: string | null;
}

const IDLE: CiRemoteState = { loading: false, failed: false, device: null, syncedAt: null };

/** ПК из Remote, привязанный к карточке. Без карточки или без права — ничего не запрашивает. */
export function useCiRemote(ciId: string | null, enabled: boolean): CiRemoteState & { reload: () => void } {
  const [state, setState] = useState<CiRemoteState>(IDLE);
  const [token, setToken] = useState(0);

  useEffect(() => {
    if (!ciId || !enabled) {
      setState(IDLE);
      return;
    }
    const ctrl = new AbortController();
    setState((s) => ({ ...s, loading: true, failed: false }));
    getCiRemote(ciId, ctrl.signal)
      .then((r) => setState({ loading: false, failed: false, device: r?.device ?? null, syncedAt: r?.syncedAt ?? null }))
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ ...IDLE, failed: true });
      });
    return () => ctrl.abort();
  }, [ciId, enabled, token]);

  const reload = useCallback(() => setToken((t) => t + 1), []);
  return { ...state, reload };
}
```

`apps/web/src/components/remote/RemoteParts.tsx`:

```tsx
import type { ReactElement, ReactNode } from 'react';
import type { ApiRemoteDevice } from '../../lib/api.js';
import { isStale, lastSeenText, syncedText } from '../../lib/remoteDevices.js';

export const REMOTE_BTN_PRIMARY =
  'inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-[13px] font-medium text-white hover:bg-brand-700 disabled:opacity-50';
export const REMOTE_BTN_GHOST =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-line px-3 text-[13px] text-ink hover:bg-canvas disabled:opacity-50';

export function OnlineDot({ online }: { online: boolean }): ReactElement {
  return (
    <span aria-hidden className={`inline-block h-2 w-2 shrink-0 rounded-full ${online ? 'bg-brand' : 'bg-muted/40'}`} />
  );
}

/** «в сети» или «не в сети · был в сети 5 мин назад». */
export function RemoteDeviceStatus({ device, now }: { device: ApiRemoteDevice; now: number }): ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
      <OnlineDot online={device.online} />
      {device.online ? 'в сети' : `не в сети · ${lastSeenText(device.lastSeenAt, now)}`}
    </span>
  );
}

interface SectionProps {
  /** undefined — время не показывать (данных о ПК не запрашивали). */
  syncedAt?: string | null;
  children: ReactNode;
}

/** Карточка «Удалённое подключение» в стиле SectionCard; устаревшие данные — с временем обновления. */
export function RemoteSection({ syncedAt, children }: SectionProps): ReactElement {
  const stale = syncedAt !== undefined && isStale(syncedAt, Date.now());
  return (
    <section className="rounded-xl border border-line bg-surface p-5 shadow-card" aria-label="Удалённое подключение">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Удалённое подключение</span>
        {stale && <span className="text-[11px] text-muted">{syncedText(syncedAt ?? null)}</span>}
      </div>
      {children}
    </section>
  );
}
```

`apps/web/src/components/remote/RemoteDevicePicker.tsx`:

```tsx
import { MonitorSmartphone } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { linkRemoteDevice, listRemoteDevices, type ApiRemoteDeviceListItem } from '../../lib/api.js';
import { filterDevices, linkErrorText, pickerOrder } from '../../lib/remoteDevices.js';
import { toast } from '../../lib/toast.js';
import { TitledModal, modalFieldCls } from '../Modal.js';
import { RemoteDeviceStatus } from './RemoteParts.js';

interface Props {
  companyId: string;
  ciId: string;
  onClose: () => void;
  onLinked: () => void;
}

/** Окно «Привязать компьютер»: ПК клиента из Remote, свободные сверху, с поиском. */
export function RemoteDevicePicker({ companyId, ciId, onClose, onLinked }: Props): ReactElement {
  const [devices, setDevices] = useState<ApiRemoteDeviceListItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    listRemoteDevices(companyId, ctrl.signal)
      .then((r) => setDevices(r?.devices ?? []))
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [companyId]);

  const shown = useMemo(() => pickerOrder(filterDevices(devices ?? [], query), ciId), [devices, query, ciId]);
  const now = Date.now();

  const pick = async (deviceId: string): Promise<void> => {
    setBusyId(deviceId);
    try {
      await linkRemoteDevice(deviceId, ciId);
      toast('Компьютер привязан');
      onLinked();
    } catch (err) {
      toast(linkErrorText(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <TitledModal
      title="Привязать компьютер"
      subtitle="Компьютеры клиента из VIRTUALOFF Remote"
      icon={<MonitorSmartphone />}
      onClose={onClose}
    >
      <input
        type="search"
        aria-label="Поиск компьютера"
        placeholder="Имя компьютера или система"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={modalFieldCls}
      />
      <div className="mt-3">
        {failed ? (
          <p className="text-sm text-muted">Не удалось загрузить компьютеры из Remote, попробуйте позже</p>
        ) : devices === null ? (
          <p className="text-sm text-muted">Загрузка…</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted">
            {query
              ? 'Ничего не найдено'
              : 'У клиента нет компьютеров в Remote. Компьютер появится здесь примерно через минуту после того, как в Remote его отнесут к этому клиенту'}
          </p>
        ) : (
          <ul className="-mx-2 flex flex-col">
            {shown.map((d) => {
              const isThis = d.ciId === ciId;
              const taken = d.ciId !== null && !isThis;
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    disabled={isThis || busyId !== null}
                    onClick={() => void pick(d.id)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-canvas disabled:cursor-default disabled:opacity-60"
                  >
                    <span className="min-w-0 flex-1">
                      <span data-testid="remote-device-name" className="block truncate text-[13px] font-medium text-ink">
                        {d.name}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-muted">
                        <RemoteDeviceStatus device={d} now={now} />
                        {d.os && <span>{d.os}</span>}
                      </span>
                    </span>
                    {isThis && <span className="shrink-0 text-[12px] text-muted">уже привязан</span>}
                    {taken && <span className="shrink-0 text-[12px] text-muted">привязан к другой карточке</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </TitledModal>
  );
}
```

- [ ] **Шаг 4.** `cd apps/web && pnpm exec vitest run src/components/remote/RemoteDevicePicker.test.tsx` — PASS.
- [ ] **Шаг 5. Коммит:** `git add apps/web/src/components/remote && git commit -m "feat(web): окно выбора компьютера из Remote"`.

---

### Задача 12: блок в карточке оборудования

**Файлы:** создать `apps/web/src/components/remote/EquipmentRemoteBlock.tsx`, тест `EquipmentRemoteBlock.test.tsx`; изменить `apps/web/src/pages/EquipmentDetailPage.tsx`.

- [ ] **Шаг 1. Тест** `apps/web/src/components/remote/EquipmentRemoteBlock.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getCiRemote: vi.fn(),
  listRemoteDevices: vi.fn(),
  linkRemoteDevice: vi.fn(),
  requestRemoteDeviceTicket: vi.fn(),
  confirmAction: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('../../lib/api.js', () => ({
  getCiRemote: mocks.getCiRemote,
  listRemoteDevices: mocks.listRemoteDevices,
  linkRemoteDevice: mocks.linkRemoteDevice,
  requestRemoteDeviceTicket: mocks.requestRemoteDeviceTicket,
}));
vi.mock('../../lib/toast.js', () => ({ toast: mocks.toast }));
vi.mock('../ConfirmDialog.js', () => ({ confirmAction: mocks.confirmAction }));

import { EquipmentRemoteBlock } from './EquipmentRemoteBlock.js';

const remoteOnly = (k: string) => k === 'remote.connect';
const device = (over: Record<string, unknown> = {}) => ({
  id: 'dev-1', name: 'БУХ-03', online: false, os: 'Windows 11',
  lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(), ...over,
});

describe('EquipmentRemoteBlock', () => {
  let tab: { opener: unknown; location: { href: string }; close: () => void };
  beforeEach(() => {
    tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockImplementation(() => tab as never);
    mocks.getCiRemote.mockResolvedValue({ device: device(), syncedAt: new Date().toISOString() });
    mocks.requestRemoteDeviceTicket.mockResolvedValue({ url: 'https://remote.example.test/login/desk#ticket=x' });
    mocks.linkRemoteDevice.mockResolvedValue({ ok: true, requestId: 'r1' });
    mocks.confirmAction.mockResolvedValue(true);
    mocks.listRemoteDevices.mockResolvedValue({ devices: [], syncedAt: null });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('без прав remote.* — блока нет и запросов нет', () => {
    render(<EquipmentRemoteBlock ciId="ci-1" companyId="c1" can={() => false} />);
    expect(screen.queryByLabelText('Удалённое подключение')).toBeNull();
    expect(mocks.getCiRemote).not.toHaveBeenCalled();
  });

  it('привязан: имя, «не в сети · был в сети 5 мин назад», «Подключиться» — пропуск к компьютеру', async () => {
    render(<EquipmentRemoteBlock ciId="ci-1" companyId="c1" can={remoteOnly} />);
    expect(await screen.findByText('БУХ-03')).toBeTruthy();
    expect(screen.getByText(/не в сети · был в сети 5 мин назад/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Подключиться' }));
    await waitFor(() => expect(tab.location.href).toBe('https://remote.example.test/login/desk#ticket=x'));
    expect(mocks.requestRemoteDeviceTicket).toHaveBeenCalledWith('dev-1');
  });

  it('«Отвязать» — после подтверждения, затем данные перечитываются', async () => {
    render(<EquipmentRemoteBlock ciId="ci-1" companyId="c1" can={remoteOnly} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Отвязать' }));
    await waitFor(() => expect(mocks.linkRemoteDevice).toHaveBeenCalledWith('dev-1', null));
    await waitFor(() => expect(mocks.getCiRemote).toHaveBeenCalledTimes(2));
  });

  it('не привязан — «Привязать компьютер» открывает выбор ПК клиента', async () => {
    mocks.getCiRemote.mockResolvedValue({ device: null, syncedAt: new Date().toISOString() });
    render(<EquipmentRemoteBlock ciId="ci-1" companyId="c1" can={remoteOnly} />);
    expect(await screen.findByText('Компьютер не привязан')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Привязать компьютер' }));
    await waitFor(() => expect(mocks.listRemoteDevices).toHaveBeenCalledWith('c1', expect.anything()));
  });

  it('Remote давно не отвечал — время обновления', async () => {
    mocks.getCiRemote.mockResolvedValue({ device: device(), syncedAt: new Date(Date.now() - 10 * 60_000).toISOString() });
    render(<EquipmentRemoteBlock ciId="ci-1" companyId="c1" can={remoteOnly} />);
    expect(await screen.findByText(/данные на/)).toBeTruthy();
  });
});
```

- [ ] **Шаг 2.** `cd apps/web && pnpm exec vitest run src/components/remote/EquipmentRemoteBlock.test.tsx` — FAIL.

- [ ] **Шаг 3. Код** `apps/web/src/components/remote/EquipmentRemoteBlock.tsx`:

```tsx
import { useState, type ReactElement } from 'react';
import { linkRemoteDevice, requestRemoteDeviceTicket } from '../../lib/api.js';
import { linkErrorText } from '../../lib/remoteDevices.js';
import { canUseRemote } from '../../lib/remoteLogin.js';
import { toast } from '../../lib/toast.js';
import { confirmAction } from '../ConfirmDialog.js';
import { openRemote } from './openRemote.js';
import { RemoteDevicePicker } from './RemoteDevicePicker.js';
import { REMOTE_BTN_GHOST, REMOTE_BTN_PRIMARY, RemoteDeviceStatus, RemoteSection } from './RemoteParts.js';
import { useCiRemote } from './useCiRemote.js';

interface Props {
  ciId: string;
  companyId: string;
  can: (key: string) => boolean;
}

/** «Удалённое подключение» в карточке оборудования: привязанный ПК, подключение, привязка. */
export function EquipmentRemoteBlock({ ciId, companyId, can }: Props): ReactElement | null {
  const allowed = canUseRemote(can);
  const remote = useCiRemote(ciId, allowed);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!allowed) return null;

  const unlink = async (deviceId: string): Promise<void> => {
    if (!(await confirmAction('Отвязать компьютер от карточки? Привязка снимется и в Remote.'))) return;
    setBusy(true);
    try {
      await linkRemoteDevice(deviceId, null);
      toast('Компьютер отвязан');
      remote.reload();
    } catch (err) {
      toast(linkErrorText(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const { device } = remote;
  return (
    <RemoteSection syncedAt={remote.loading || remote.failed ? undefined : remote.syncedAt}>
      {remote.loading ? (
        <p className="text-sm text-muted">Загрузка…</p>
      ) : remote.failed ? (
        <div className="flex items-center gap-2 text-sm text-muted">
          Не удалось загрузить данные Remote
          <button type="button" onClick={remote.reload} className="font-medium text-brand-700 hover:underline">
            Повторить
          </button>
        </div>
      ) : device ? (
        <div className="flex flex-col gap-2.5">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-ink">{device.name}</div>
            <RemoteDeviceStatus device={device} now={Date.now()} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={REMOTE_BTN_PRIMARY} onClick={() => openRemote(() => requestRemoteDeviceTicket(device.id))}>
              Подключиться
            </button>
            <button type="button" className={REMOTE_BTN_GHOST} disabled={busy} onClick={() => void unlink(device.id)}>
              Отвязать
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2.5">
          <p className="text-sm text-muted">Компьютер не привязан</p>
          <button type="button" className={REMOTE_BTN_GHOST} onClick={() => setPicking(true)}>
            Привязать компьютер
          </button>
        </div>
      )}
      {picking && (
        <RemoteDevicePicker
          companyId={companyId}
          ciId={ciId}
          onClose={() => setPicking(false)}
          onLinked={() => {
            setPicking(false);
            remote.reload();
          }}
        />
      )}
    </RemoteSection>
  );
}
```

В `apps/web/src/pages/EquipmentDetailPage.tsx`: импорт `import { EquipmentRemoteBlock } from '../components/remote/EquipmentRemoteBlock.js';`; в «Обзоре» правая колонка (строка ~1836) — первым элементом:

```tsx
          <div className="flex min-w-0 flex-col gap-4">
            <EquipmentRemoteBlock ciId={safeCI.id} companyId={safeCI.companyId} can={can} />
            <SectionCard title="Расположение">
```

- [ ] **Шаг 4.** `cd apps/web && pnpm exec vitest run src/components/remote/EquipmentRemoteBlock.test.tsx src/pages/EquipmentPages.test.tsx` — PASS (заглушки в `EquipmentPages.test.tsx` отдают `[]` вместо `{ device, syncedAt }` — `useCiRemote` это переносит: `r?.device ?? null`).
- [ ] **Шаг 5. Коммит:** `git add apps/web/src/components/remote apps/web/src/pages/EquipmentDetailPage.tsx && git commit -m "feat(web): блок «Удалённое подключение» в карточке оборудования"`.

---

### Задача 13: блок в заявке, кнопка из шапки убирается

**Файлы:** создать `apps/web/src/components/remote/TicketRemoteBlock.tsx`, тест `TicketRemoteBlock.test.tsx`; изменить `apps/web/src/pages/TicketPage.tsx`; удалить `apps/web/src/components/RemoteConnectButton.tsx`, `apps/web/src/components/RemoteConnectButton.test.tsx`.

Три состояния (документ с решениями, макет «оборудование указано / не указано»):
- оборудование указано и привязано — имя карточки, контакт, серийный номер; ПК и «в сети»; «Подключиться» → пропуск с `deviceId` и `ticketNumber`;
- указано, но не привязано — «Компьютер не привязан», «Привязать компьютер» (окно выбора ПК клиента карточки);
- не указано — «Компьютер не указан», «Выбрать и подключиться» → пропуск с `ticketNumber` (как кнопка части 2).
Внизу — «Сеансы по заявке»: записи времени с `fromRemote`, время и автор, сумма минут.

- [ ] **Шаг 1. Тест** `apps/web/src/components/remote/TicketRemoteBlock.test.tsx`:

```tsx
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/apiError.js';
import type { ApiTimeEntry } from '../../lib/api/worklog.js';

const mocks = vi.hoisted(() => ({
  getCiRemote: vi.fn(),
  listRemoteDevices: vi.fn(),
  linkRemoteDevice: vi.fn(),
  requestRemoteTicket: vi.fn(),
  requestRemoteDeviceTicket: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('../../lib/api.js', () => ({
  getCiRemote: mocks.getCiRemote,
  listRemoteDevices: mocks.listRemoteDevices,
  linkRemoteDevice: mocks.linkRemoteDevice,
  requestRemoteTicket: mocks.requestRemoteTicket,
  requestRemoteDeviceTicket: mocks.requestRemoteDeviceTicket,
}));
vi.mock('../../lib/toast.js', () => ({ toast: mocks.toast }));

import { TicketRemoteBlock } from './TicketRemoteBlock.js';

const CI = { id: 'ci-1', companyId: 'c1', name: 'Ноутбук бухгалтера', serialNumber: 'PF2XK9L1' };
const entry = (id: string, fromRemote: boolean, minutes: number): ApiTimeEntry => ({
  id, ticketId: 't', engineerId: 'e1', typeId: null, startedAt: '2026-12-21T09:00:00.000Z', endedAt: '2026-12-21T09:15:00.000Z',
  durationMinutes: minutes, description: null, source: 'manual', isBillable: true, createdAt: '2026-12-21T09:15:00.000Z', fromRemote,
});

function renderBlock(over: Partial<Parameters<typeof TicketRemoteBlock>[0]> = {}) {
  return render(
    <TicketRemoteBlock
      ticketNumber={1024}
      assetId="ci-1"
      ci={CI}
      contactName="Петрова Анна"
      worklog={[]}
      engineerName={(id) => (id === 'e1' ? 'Иванов Иван' : id)}
      can={(k) => k === 'remote.connect'}
      {...over}
    />,
  );
}

describe('TicketRemoteBlock', () => {
  let tab: { opener: unknown; location: { href: string }; close: ReturnType<typeof vi.fn> };
  beforeEach(() => {
    tab = { opener: {}, location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockImplementation(() => tab as never);
    mocks.getCiRemote.mockResolvedValue({
      device: { id: 'dev-1', name: 'БУХ-03', online: true, os: 'Windows 11', lastSeenAt: null },
      syncedAt: new Date().toISOString(),
    });
    mocks.listRemoteDevices.mockResolvedValue({ devices: [], syncedAt: null });
    mocks.requestRemoteTicket.mockResolvedValue({ url: 'https://remote.example.test/login/desk#ticket=a' });
    mocks.requestRemoteDeviceTicket.mockResolvedValue({ url: 'https://remote.example.test/login/desk#ticket=b' });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('без прав remote.* — блока нет', () => {
    renderBlock({ can: () => false });
    expect(screen.queryByLabelText('Удалённое подключение')).toBeNull();
    expect(mocks.getCiRemote).not.toHaveBeenCalled();
  });

  it('оборудование привязано: карточка, контакт, серийный номер, «в сети»; подключение — к ПК по заявке', async () => {
    renderBlock();
    expect(await screen.findByText('БУХ-03')).toBeTruthy();
    expect(screen.getByText('Ноутбук бухгалтера')).toBeTruthy();
    expect(screen.getByText(/Петрова Анна/)).toBeTruthy();
    expect(screen.getByText(/PF2XK9L1/)).toBeTruthy();
    expect(screen.getByText('в сети')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Подключиться' }));
    await waitFor(() => expect(tab.location.href).toBe('https://remote.example.test/login/desk#ticket=b'));
    expect(mocks.requestRemoteDeviceTicket).toHaveBeenCalledWith('dev-1', 1024);
    expect(tab.opener).toBeNull();
  });

  it('оборудование указано, но не привязано — «Привязать компьютер» открывает ПК клиента карточки', async () => {
    mocks.getCiRemote.mockResolvedValue({ device: null, syncedAt: new Date().toISOString() });
    renderBlock();
    expect(await screen.findByText('Компьютер не привязан')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Привязать компьютер' }));
    await waitFor(() => expect(mocks.listRemoteDevices).toHaveBeenCalledWith('c1', expect.anything()));
  });

  it('оборудование не указано — «Выбрать и подключиться» с номером заявки, как раньше', async () => {
    renderBlock({ assetId: null, ci: null });
    expect(screen.getByText('Компьютер не указан')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать и подключиться' }));
    await waitFor(() => expect(tab.location.href).toBe('https://remote.example.test/login/desk#ticket=a'));
    expect(mocks.requestRemoteTicket).toHaveBeenCalledWith(undefined, 1024);
    expect(mocks.getCiRemote).not.toHaveBeenCalled();
  });

  it('ошибка пропуска — вкладка закрывается, уведомление', async () => {
    mocks.requestRemoteTicket.mockRejectedValue(new ApiError('HTTP 403', 403, {}));
    renderBlock({ assetId: null, ci: null });
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать и подключиться' }));
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    expect(mocks.toast).toHaveBeenCalledWith('Нет доступа к удалённому доступу. Обратитесь к администратору', 'error');
  });

  it('«Сеансы по заявке» — только записи из Remote, автор и сумма', async () => {
    renderBlock({ worklog: [entry('1', true, 15), entry('2', false, 60), entry('3', true, 5)] });
    await screen.findByText('БУХ-03');
    expect(screen.getAllByText('Иванов Иван')).toHaveLength(2);
    expect(screen.getByText('Итого: 20 мин')).toBeTruthy();
  });

  it('сеансов не было — так и написано', async () => {
    renderBlock({ worklog: [entry('2', false, 60)] });
    expect(await screen.findByText('Сеансов из Remote ещё не было')).toBeTruthy();
  });
});
```

- [ ] **Шаг 2.** `cd apps/web && pnpm exec vitest run src/components/remote/TicketRemoteBlock.test.tsx` — FAIL.

- [ ] **Шаг 3. Код** `apps/web/src/components/remote/TicketRemoteBlock.tsx`:

```tsx
import { useMemo, useState, type ReactElement } from 'react';
import { requestRemoteDeviceTicket, requestRemoteTicket, type ApiTimeEntry } from '../../lib/api.js';
import { remoteSessions } from '../../lib/remoteDevices.js';
import { canUseRemote } from '../../lib/remoteLogin.js';
import { fmtDateTime } from '../ui.js';
import { openRemote } from './openRemote.js';
import { RemoteDevicePicker } from './RemoteDevicePicker.js';
import { REMOTE_BTN_GHOST, REMOTE_BTN_PRIMARY, RemoteDeviceStatus, RemoteSection } from './RemoteParts.js';
import { useCiRemote } from './useCiRemote.js';

interface TicketCi {
  id: string;
  companyId: string;
  name: string;
  serialNumber: string | null;
}

interface Props {
  ticketNumber: number;
  /** Оборудование заявки; null — не указано. */
  assetId: string | null;
  /** Карточка оборудования из списка клиента; null — не загружена или не указана. */
  ci: TicketCi | null;
  contactName: string | null;
  worklog: readonly ApiTimeEntry[];
  engineerName: (id: string) => string;
  can: (key: string) => boolean;
}

/** «Удалённое подключение» в заявке: компьютер оборудования заявки и сеансы по ней. */
export function TicketRemoteBlock(props: Props): ReactElement | null {
  const { ticketNumber, assetId, ci, contactName, worklog, engineerName, can } = props;
  const allowed = canUseRemote(can);
  const remote = useCiRemote(assetId, allowed);
  const [picking, setPicking] = useState(false);
  const sessions = useMemo(() => remoteSessions(worklog), [worklog]);
  if (!allowed) return null;

  const showSynced = assetId !== null && !remote.loading && !remote.failed;
  return (
    <RemoteSection syncedAt={showSynced ? remote.syncedAt : undefined}>
      {assetId === null ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">Компьютер не указан</p>
          <button
            type="button"
            className={REMOTE_BTN_PRIMARY}
            onClick={() => openRemote(() => requestRemoteTicket(undefined, ticketNumber))}
          >
            Выбрать и подключиться
          </button>
        </div>
      ) : remote.loading ? (
        <p className="text-sm text-muted">Загрузка…</p>
      ) : remote.failed ? (
        <div className="flex items-center gap-2 text-sm text-muted">
          Не удалось загрузить данные Remote
          <button type="button" onClick={remote.reload} className="font-medium text-brand-700 hover:underline">
            Повторить
          </button>
        </div>
      ) : remote.device ? (
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 text-[13px]">
            {ci && <div className="truncate font-medium text-ink">{ci.name}</div>}
            <div className="text-muted">
              {[contactName, ci?.serialNumber ? `S/N ${ci.serialNumber}` : null].filter(Boolean).join(' · ')}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2">
              <span className="text-ink">{remote.device.name}</span>
              <RemoteDeviceStatus device={remote.device} now={Date.now()} />
            </div>
          </div>
          <button
            type="button"
            className={REMOTE_BTN_PRIMARY}
            onClick={() => {
              const deviceId = remote.device?.id;
              if (deviceId) openRemote(() => requestRemoteDeviceTicket(deviceId, ticketNumber));
            }}
          >
            Подключиться
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">Компьютер не привязан</p>
          <button type="button" className={REMOTE_BTN_GHOST} disabled={!ci} onClick={() => setPicking(true)}>
            Привязать компьютер
          </button>
        </div>
      )}

      <div className="mt-4 border-t border-dashed border-line pt-3">
        <div className="mb-1.5 text-[12px] font-medium text-muted">Сеансы по заявке</div>
        {sessions.entries.length === 0 ? (
          <p className="text-[13px] text-muted">Сеансов из Remote ещё не было</p>
        ) : (
          <>
            <ul className="flex flex-col gap-1 text-[13px]">
              {sessions.entries.map((e) => (
                <li key={e.id} className="flex items-center gap-3">
                  <span className="w-32 shrink-0 text-muted">{fmtDateTime(e.startedAt ?? e.createdAt)}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{e.engineerId ? engineerName(e.engineerId) : '—'}</span>
                  <span className="shrink-0 text-muted">{e.durationMinutes} мин</span>
                </li>
              ))}
            </ul>
            <div className="mt-1.5 text-right text-[12px] font-medium text-ink">Итого: {sessions.totalMinutes} мин</div>
          </>
        )}
      </div>

      {picking && ci && (
        <RemoteDevicePicker
          companyId={ci.companyId}
          ciId={ci.id}
          onClose={() => setPicking(false)}
          onLinked={() => {
            setPicking(false);
            remote.reload();
          }}
        />
      )}
    </RemoteSection>
  );
}
```

В `apps/web/src/pages/TicketPage.tsx`:
1. Удалить импорт `RemoteConnectButton` (строка ~65) и строку `<RemoteConnectButton ticketNumber={ticket.number} can={can} />` в шапке (~1145).
2. Импорт `import { TicketRemoteBlock } from '../components/remote/TicketRemoteBlock.js';`.
3. Рядом с другими производными значениями (после деструктуризации `d`) добавить:

```tsx
  const ticketCi = ticket?.assetId ? clientCis.find((c) => c.id === ticket.assetId) ?? null : null;
  const ticketCiContact = ticketCi?.contactId
    ? clientContacts.find((c) => c.id === ticketCi.contactId)?.displayName ?? null
    : null;
```

4. Сразу после закрывающего `</section>` блока «Информация о заявке» (перед `{/* Чек-листы */}`, строка ~1314):

```tsx
          {/* Удалённое подключение — компьютер оборудования заявки и сеансы Remote */}
          <TicketRemoteBlock
            ticketNumber={ticket.number}
            assetId={ticket.assetId ?? null}
            ci={ticketCi}
            contactName={ticketCiContact}
            worklog={worklog}
            engineerName={(id) => directories.engineers.get(id) ?? '—'}
            can={can}
          />
```

Если `ticket` в месте объявления `ticketCi` может быть `null` (страница рендерит заглушку до загрузки) — объявить его там же, где уже используется `ticket.assetId` без `?.`, т. е. после проверки загрузки; хуки внутри не используются, поэтому порядок хуков не ломается.

5. Удалить файлы: `git rm apps/web/src/components/RemoteConnectButton.tsx apps/web/src/components/RemoteConnectButton.test.tsx`. Проверить, что других ссылок нет: `grep -rn "RemoteConnectButton" apps/web/src` — пусто.

- [ ] **Шаг 4.** `cd apps/web && pnpm exec vitest run src/components/remote` — PASS; `pnpm --dir apps/web test` и `pnpm --dir apps/web typecheck` — зелёные.
- [ ] **Шаг 5. Проверка глазами** (локальный стенд, скилл `run`): заявка с оборудованием и без — блок под «Информацией о заявке», в шапке кнопки «Подключиться» нет; карточка оборудования — блок вверху правой колонки; ширина 375 px — без горизонтальной прокрутки.
- [ ] **Шаг 6. Коммит:** `git add -A apps/web/src && git commit -m "feat(web): блок «Удалённое подключение» в заявке вместо кнопки в шапке"`.

---

## remote-bridge

### Задача 14: настройки и адреса Remote

**Файлы:** изменить `services/remote-bridge/src/config.ts`, `src/config.spec.ts`, `src/remote-client.ts`, `src/remote-client.spec.ts`, `src/bridge.service.spec.ts` (константа `config`).

- [ ] **Шаг 1. Тесты.** В `services/remote-bridge/src/config.spec.ts`:

```ts
  it('CMDB: адрес по умолчанию из compose, раз в минуту; чаще 30 секунд нельзя', () => {
    const c = loadBridgeConfig(OK);
    expect(c.cmdbServiceUrl).toBe('http://cmdb-service:3006');
    expect(c.cmdbEveryMs).toBe(60_000);
    expect(loadBridgeConfig({ ...OK, CMDB_SERVICE_URL: 'http://localhost:3006/', CMDB_EVERY_MS: '45000' })).toMatchObject({
      cmdbServiceUrl: 'http://localhost:3006',
      cmdbEveryMs: 45_000,
    });
    expect(() => loadBridgeConfig({ ...OK, CMDB_EVERY_MS: '1000' })).toThrow();
  });
```

В `services/remote-bridge/src/remote-client.spec.ts`:

```ts
it('CMDB: снимок карточек, список ПК, привязка из деска', async () => {
  const calls: [string, RequestInit][] = [];
  const fetchFn = async (url: string, init: RequestInit): Promise<Response> => {
    calls.push([url, init]);
    return ok(url.endsWith('/devices') ? [] : { ok: true });
  };
  const client = new RemoteClient('https://r.test', 'KEY', fetchFn as unknown as typeof fetch);
  const item = { id: 'ci', companyId: 'c', name: 'БУХ-03', cardNo: 512, serialNumber: null, model: null, typeName: null, contactName: null };
  await client.pushCmdbSnapshot([item]);
  await expect(client.listDevices()).resolves.toEqual([]);
  await client.linkDeviceCmdb('dev/1', { cmdbItemId: null, requestId: 'r', by: 'e' });
  expect(calls.map(([u, i]) => `${i.method} ${u}`)).toEqual([
    'PUT https://r.test/api/integration/desk/cmdb/snapshot',
    'GET https://r.test/api/integration/desk/devices',
    'POST https://r.test/api/integration/desk/devices/dev%2F1/cmdb',
  ]);
  expect(JSON.parse(String(calls[0]?.[1].body))).toEqual({ items: [item] });
  expect(JSON.parse(String(calls[2]?.[1].body))).toEqual({ cmdbItemId: null, requestId: 'r', by: 'e' });
});
```

В `services/remote-bridge/src/bridge.service.spec.ts` в константу `config` добавить `cmdbServiceUrl: 'http://cmdb-service:3006', cmdbEveryMs: 60_000,`.

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest config.spec.ts remote-client.spec.ts` — FAIL.

- [ ] **Шаг 3. Код.** `services/remote-bridge/src/config.ts`: в `schema` после `WORKLOG_SERVICE_URL`:

```ts
  /** cmdb-service: карточки оборудования для Remote, копия ПК и очередь привязок. */
  CMDB_SERVICE_URL: url.default('http://cmdb-service:3006'),
```

после `ROSTER_EVERY_MS`:

```ts
  /** Обмен оборудованием с Remote; «в сети» в деске отстаёт не больше чем на два периода. */
  CMDB_EVERY_MS: z.coerce.number().int().min(30_000).default(60_000),
```

в `BridgeConfig` — `readonly cmdbServiceUrl: string;` и `readonly cmdbEveryMs: number;`; в `loadBridgeConfig` — `cmdbServiceUrl: e.CMDB_SERVICE_URL, cmdbEveryMs: e.CMDB_EVERY_MS,`.

`services/remote-bridge/src/remote-client.ts`: после `SessionResult` добавить типы:

```ts
/** Карточка оборудования деска для копии в Remote. */
export interface CmdbItem {
  readonly id: string;
  readonly companyId: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
}

/** ПК из Remote (только в организациях из деска). */
export interface RemoteDevice {
  readonly id: string;
  readonly name: string;
  readonly companyId: string;
  readonly online: boolean;
  readonly lastSeenAt: string | null;
  readonly os: string | null;
  readonly cmdbItemId: string | null;
}

/** Привязка, сделанная в деске: requestId — для повтора без дублей, by — сотрудник деска. */
export interface DeskLink {
  readonly cmdbItemId: string | null;
  readonly requestId: string;
  readonly by: string;
}
```

в класс после `sessionResult`:

```ts
  /** Полный список активных карточек оборудования (заменяет копию в Remote). */
  pushCmdbSnapshot(items: readonly CmdbItem[]): Promise<unknown> {
    return this.call('PUT', '/cmdb/snapshot', { items });
  }
  /** ПК в организациях из деска. Ответ не проверен — его проверяет CmdbSync. */
  listDevices(): Promise<unknown> {
    return this.call('GET', '/devices');
  }
  /** Привязка из деска; повтор с тем же requestId Remote не применяет дважды. */
  linkDeviceCmdb(deviceId: string, link: DeskLink): Promise<unknown> {
    return this.call('POST', `/devices/${encodeURIComponent(deviceId)}/cmdb`, link);
  }
```

- [ ] **Шаг 4.** `cd services/remote-bridge && pnpm exec jest config.spec.ts remote-client.spec.ts` — PASS; `pnpm --filter @service-desk/remote-bridge typecheck` — без ошибок (в `bridge.service.spec.ts` поля уже добавлены).
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src && git commit -m "feat(remote-bridge): настройки и адреса Remote для оборудования"`.

---

### Задача 15: запросы в cmdb-service и имена контактов

**Файлы:** создать `services/remote-bridge/src/cmdb-api.ts`, `src/contact-names.ts`, тесты `cmdb-api.spec.ts`, `contact-names.spec.ts`.

- [ ] **Шаг 1. Тесты** `services/remote-bridge/src/cmdb-api.spec.ts`:

```ts
import { CmdbApi, CmdbError, MAX_CMDB_ITEMS } from './cmdb-api.js';

const WHO = { actorId: '55555555-5555-4555-8555-555555555555', tenantId: '44444444-4444-4444-8444-444444444444', secret: 's'.repeat(32) };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const card = (n: number) => ({
  id: id(n), companyId: id(9000), name: `ПК ${n}`, cardNo: n, serialNumber: null, model: null, typeName: 'Компьютер', contactId: null,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function api(handler: (url: string, init: RequestInit) => Response) {
  const calls: [string, RequestInit][] = [];
  const fetchFn = async (url: string, init: RequestInit) => {
    calls.push([url, init]);
    return handler(url, init);
  };
  return { cmdb: new CmdbApi('http://cmdb-service:3006', WHO, fetchFn as unknown as typeof fetch, () => 1_000), calls };
}

describe('CmdbApi', () => {
  it('карточки — страницами по next, с пропуском служебной учётки и без перенаправлений', async () => {
    const { cmdb, calls } = api((url) =>
      url.includes('after=') ? json({ items: [card(3)], next: null }) : json({ items: [card(1), card(2)], next: id(2) }),
    );
    await expect(cmdb.exportItems()).resolves.toHaveLength(3);
    expect(calls[0]?.[0]).toBe('http://cmdb-service:3006/remote-devices/cmdb-items?limit=1000');
    expect(calls[1]?.[0]).toBe(`http://cmdb-service:3006/remote-devices/cmdb-items?limit=1000&after=${id(2)}`);
    expect(String((calls[0]?.[1].headers as Record<string, string>).cookie)).toMatch(/^sd_session=/);
    expect(calls[0]?.[1].redirect).toBe('error');
  });

  it('пустая страница с next — конец, а не вечный цикл', async () => {
    const { cmdb, calls } = api(() => json({ items: [], next: id(1) }));
    await expect(cmdb.exportItems()).resolves.toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it(`больше ${MAX_CMDB_ITEMS} карточек — ошибка`, async () => {
    let n = 0;
    const { cmdb } = api(() => {
      const items = Array.from({ length: 1000 }, () => card((n += 1)));
      return json({ items, next: id(n) });
    });
    await expect(cmdb.exportItems()).rejects.toThrow(/больше/);
  });

  it('ответ не 2xx — CmdbError со статусом; неверный ответ — ошибка разбора', async () => {
    await expect(api(() => json({}, 503)).cmdb.pendingLinks()).rejects.toBeInstanceOf(CmdbError);
    await expect(api(() => json([{ id: 'x' }])).cmdb.pendingLinks()).rejects.toThrow();
  });

  it('копия ПК, очередь и итог', async () => {
    const { cmdb, calls } = api((url) =>
      url.includes('pending=1')
        ? json([{ id: id(1), deviceId: id(2), ciId: null, requestedBy: id(3), createdAt: '2026-12-21T10:00:00.000Z' }])
        : json({ ok: true }),
    );
    await cmdb.pushDevices([]);
    await expect(cmdb.pendingLinks()).resolves.toHaveLength(1);
    await cmdb.linkResult(id(1), { ok: false, error: 'Карточка другого клиента' });
    expect(calls.map(([u, i]) => `${i.method} ${u}`)).toEqual([
      'PUT http://cmdb-service:3006/remote-devices/snapshot',
      'GET http://cmdb-service:3006/remote-link-requests?pending=1',
      `POST http://cmdb-service:3006/remote-link-requests/${id(1)}/result`,
    ]);
    expect(JSON.parse(String(calls[2]?.[1].body))).toEqual({ ok: false, error: 'Карточка другого клиента' });
  });
});
```

`services/remote-bridge/src/contact-names.spec.ts`:

```ts
import { ContactNames } from './contact-names.js';

const WHO = { actorId: '55555555-5555-4555-8555-555555555555', tenantId: '44444444-4444-4444-8444-444444444444', secret: 's'.repeat(32) };

describe('ContactNames', () => {
  it('читает все страницы и держит список 10 минут', async () => {
    const clock = { t: 0 };
    const fetchFn = jest.fn(async (url: string) => {
      const offset = Number(new URL(url).searchParams.get('offset'));
      const rows = offset === 0
        ? Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, displayName: `Контакт ${i}` }))
        : [{ id: 'last', displayName: 'Петрова Анна' }];
      return new Response(JSON.stringify(rows), { status: 200 });
    });
    const names = new ContactNames('http://client-service:3003', WHO, fetchFn as unknown as typeof fetch, () => clock.t);
    const first = await names.names();
    expect(first.get('last')).toBe('Петрова Анна');
    expect(first.size).toBe(201);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    clock.t = 9 * 60_000;
    await names.names();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    clock.t = 11 * 60_000;
    await names.names();
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  it('сбой — прежний список или пустой, без исключения', async () => {
    let fail = false;
    const fetchFn = jest.fn(async () =>
      fail ? new Response('{}', { status: 500 }) : new Response(JSON.stringify([{ id: 'c1', displayName: 'Иванов' }]), { status: 200 }),
    );
    const clock = { t: 0 };
    const names = new ContactNames('http://client-service:3003', WHO, fetchFn as unknown as typeof fetch, () => clock.t);
    expect((await names.names()).get('c1')).toBe('Иванов');
    fail = true;
    clock.t = 20 * 60_000;
    expect((await names.names()).get('c1')).toBe('Иванов');
    const empty = new ContactNames('http://client-service:3003', WHO, (async () => { throw new Error('сеть'); }) as unknown as typeof fetch);
    expect((await empty.names()).size).toBe(0);
  });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest cmdb-api.spec.ts contact-names.spec.ts` — FAIL.

- [ ] **Шаг 3. Код** `services/remote-bridge/src/cmdb-api.ts`:

```ts
import { z } from 'zod';
import type { RemoteDevice } from './remote-client.js';
import { serviceToken } from './service-token.js';

const TIMEOUT_MS = 15_000;
const PAGE = 1000;
/** Столько карточек принимает Remote в одном снимке. */
export const MAX_CMDB_ITEMS = 20_000;

const uuid = z.string().uuid();
const exportPage = z.object({
  items: z.array(
    z.object({
      id: uuid,
      companyId: uuid,
      name: z.string(),
      cardNo: z.number().int().nullable(),
      serialNumber: z.string().nullable(),
      model: z.string().nullable(),
      typeName: z.string().nullable(),
      contactId: uuid.nullable(),
    }),
  ),
  next: uuid.nullable(),
});
export type CmdbExportItem = z.infer<typeof exportPage>['items'][number];

const linkRequest = z.object({
  id: uuid,
  deviceId: uuid,
  ciId: uuid.nullable(),
  requestedBy: uuid,
  createdAt: z.string(),
});
export type LinkRequest = z.infer<typeof linkRequest>;

export type LinkResult = { ok: true } | { ok: false; error: string };

export class CmdbError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** cmdb-service от имени служебной учётки: карточки для Remote, копия ПК, очередь привязок. */
export class CmdbApi {
  constructor(
    private readonly baseUrl: string,
    private readonly who: { actorId: string; tenantId: string; secret: string },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly nowSeconds: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  /** Все активные карточки, страницами по id. Сбой или слишком много — исключение (неполный список удалил бы карточки в Remote). */
  async exportItems(): Promise<CmdbExportItem[]> {
    const all: CmdbExportItem[] = [];
    let after: string | null = null;
    for (;;) {
      const q = new URLSearchParams({ limit: String(PAGE) });
      if (after) q.set('after', after);
      const page = exportPage.parse(await this.call('GET', `/remote-devices/cmdb-items?${q.toString()}`));
      all.push(...page.items);
      if (all.length > MAX_CMDB_ITEMS) throw new Error(`карточек больше ${MAX_CMDB_ITEMS} — отправка не поддерживается`);
      if (page.next === null || page.items.length === 0) return all;
      after = page.next;
    }
  }

  pushDevices(devices: readonly RemoteDevice[]): Promise<unknown> {
    return this.call('PUT', '/remote-devices/snapshot', { devices });
  }

  async pendingLinks(): Promise<LinkRequest[]> {
    return z.array(linkRequest).parse(await this.call('GET', '/remote-link-requests?pending=1'));
  }

  linkResult(id: string, result: LinkResult): Promise<unknown> {
    return this.call('POST', `/remote-link-requests/${encodeURIComponent(id)}/result`, result);
  }

  private async call(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method,
      headers: {
        cookie: `sd_session=${serviceToken(this.who, this.nowSeconds())}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Пропуск служебной учётки не должен уйти по перенаправлению на другой адрес.
      redirect: 'error',
    });
    if (!res.ok) throw new CmdbError(res.status, `cmdb-service ответил ${res.status}`);
    return res.json().catch(() => null);
  }
}
```

`services/remote-bridge/src/contact-names.ts`:

```ts
import { serviceToken } from './service-token.js';

const PAGE = 200;
const MAX_PAGES = 100;
const TTL_MS = 10 * 60_000;
const TIMEOUT_MS = 15_000;

/**
 * Имена контактов клиентов (client-service `GET /contacts`) для поля «контакт» у карточек
 * в Remote. Список держится 10 минут; сбой — прежний список (или пустой): имя контакта —
 * не повод не отправлять карточки.
 */
export class ContactNames {
  private cache: { names: ReadonlyMap<string, string>; at: number } | null = null;

  constructor(
    private readonly clientServiceUrl: string,
    private readonly who: { actorId: string; tenantId: string; secret: string },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly nowMs: () => number = () => Date.now(),
  ) {}

  async names(): Promise<ReadonlyMap<string, string>> {
    const now = this.nowMs();
    if (this.cache && now - this.cache.at < TTL_MS) return this.cache.names;
    try {
      const names = await this.readAll();
      this.cache = { names, at: now };
      return names;
    } catch {
      return this.cache?.names ?? new Map();
    }
  }

  private async readAll(): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const q = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE) });
      const res = await this.fetchFn(`${this.clientServiceUrl}/contacts?${q.toString()}`, {
        headers: { cookie: `sd_session=${serviceToken(this.who, Math.floor(this.nowMs() / 1000))}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'error',
      });
      if (!res.ok) throw new Error(`client-service ответил ${res.status}`);
      const rows = (await res.json()) as unknown;
      if (!Array.isArray(rows)) throw new Error('client-service вернул не список контактов');
      for (const r of rows as { id?: unknown; displayName?: unknown }[]) {
        if (typeof r.id === 'string' && typeof r.displayName === 'string') names.set(r.id, r.displayName);
      }
      if (rows.length < PAGE) return names;
    }
    return names;
  }
}
```

- [ ] **Шаг 4.** `cd services/remote-bridge && pnpm exec jest cmdb-api.spec.ts contact-names.spec.ts` — PASS.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src && git commit -m "feat(remote-bridge): запросы в cmdb-service и имена контактов"`.

---

### Задача 16: один обмен оборудованием (`CmdbSync`)

**Файлы:** создать `services/remote-bridge/src/cmdb-sync.ts`, тест `cmdb-sync.spec.ts`.

Шаги по порядку, каждый в своём `try`: (1) карточки → `PUT …/cmdb/snapshot`; (2) ждущие привязки → `POST …/devices/:id/cmdb` → итог в cmdb-service; (3) `GET …/devices` → `PUT /remote-devices/snapshot`. Правила:
- пустой список карточек в Remote не отправляется (Remote ответил бы 400 и не стёр бы копию — но и проверять это незачем);
- привязки отправляются, только когда Remote хотя бы раз принял снимок карточек: если Remote ещё без части 4, его 404 «нет такого адреса» не должен закрыть запросы деска как отказ;
- ответ Remote 400/404/409/422 — запрос закрывается с текстом ошибки; сеть, 5xx, 401/403, 429 — запрос остаётся, остальные ждущие — до следующего обмена;
- за один обмен — не больше `MAX_LINKS_PER_RUN = 20` привязок: nginx Remote пускает 60 запросов в минуту на весь раздел `/api/integration/desk` (запас 20), а отметки и очередь итогов уже дают ~12 в минуту; остальные привязки уйдут со следующим обменом;
- неверный список ПК от Remote в деск не пишется.

- [ ] **Шаг 1. Тест** `services/remote-bridge/src/cmdb-sync.spec.ts`:

```ts
import type { CmdbApi, CmdbExportItem } from './cmdb-api.js';
import { CmdbSync, MAX_LINKS_PER_RUN } from './cmdb-sync.js';
import type { ContactNames } from './contact-names.js';
import { type RemoteClient, RemoteError } from './remote-client.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const CARD: CmdbExportItem = {
  id: id(1), companyId: id(2), name: '  БУХ-03  ', cardNo: 512, serialNumber: 'PF2XK9L1', model: 'ThinkPad', typeName: 'Ноутбук', contactId: id(3),
};
const DEVICE = { id: id(10), name: 'БУХ-03', companyId: id(2), online: true, lastSeenAt: '2026-12-21T10:00:00.000Z', os: 'Windows 11', cmdbItemId: id(1) };
const req = (n: number) => ({ id: id(100 + n), deviceId: id(10), ciId: id(1), requestedBy: id(4), createdAt: '2026-12-21T10:00:00.000Z' });

function setup() {
  const cmdb = {
    exportItems: jest.fn().mockResolvedValue([CARD]),
    pushDevices: jest.fn().mockResolvedValue({}),
    pendingLinks: jest.fn().mockResolvedValue([]),
    linkResult: jest.fn().mockResolvedValue({}),
  };
  const remote = {
    pushCmdbSnapshot: jest.fn().mockResolvedValue({}),
    listDevices: jest.fn().mockResolvedValue([DEVICE]),
    linkDeviceCmdb: jest.fn().mockResolvedValue({ ok: true }),
  };
  const contacts = { names: jest.fn().mockResolvedValue(new Map([[id(3), 'Петрова Анна']])) };
  const sync = new CmdbSync(cmdb as unknown as CmdbApi, remote as unknown as RemoteClient, contacts as unknown as ContactNames);
  return { sync, cmdb, remote, contacts };
}

describe('обмен оборудованием', () => {
  it('карточки — в Remote с именем контакта; ПК — в деск; ошибок нет', async () => {
    const { sync, remote, cmdb } = setup();
    await expect(sync.run()).resolves.toEqual([]);
    expect(remote.pushCmdbSnapshot).toHaveBeenCalledWith([
      { id: id(1), companyId: id(2), name: 'БУХ-03', cardNo: 512, serialNumber: 'PF2XK9L1', model: 'ThinkPad', typeName: 'Ноутбук', contactName: 'Петрова Анна' },
    ]);
    expect(cmdb.pushDevices).toHaveBeenCalledWith([DEVICE]);
  });

  it('порядок: карточки → привязки → ПК', async () => {
    const { sync, remote, cmdb } = setup();
    const order: string[] = [];
    remote.pushCmdbSnapshot.mockImplementation(async () => order.push('cards'));
    cmdb.pendingLinks.mockImplementation(async () => (order.push('links'), []));
    remote.listDevices.mockImplementation(async () => (order.push('devices'), []));
    await sync.run();
    expect(order).toEqual(['cards', 'links', 'devices']);
  });

  it('ошибка шага не отменяет остальные; тексты ошибок возвращаются', async () => {
    const { sync, remote, cmdb } = setup();
    cmdb.exportItems.mockRejectedValue(new Error('cmdb-service ответил 503'));
    const errors = await sync.run();
    expect(errors).toEqual(['карточки: cmdb-service ответил 503']);
    expect(remote.pushCmdbSnapshot).not.toHaveBeenCalled();
    expect(cmdb.pushDevices).toHaveBeenCalled();
  });

  it('пустой список карточек в Remote не уходит', async () => {
    const { sync, remote, cmdb } = setup();
    cmdb.exportItems.mockResolvedValue([]);
    const errors = await sync.run();
    expect(remote.pushCmdbSnapshot).not.toHaveBeenCalled();
    expect(errors[0]).toMatch(/пустой список карточек/);
  });

  it('привязки ждут, пока Remote ни разу не принял карточки', async () => {
    const { sync, remote, cmdb } = setup();
    remote.pushCmdbSnapshot.mockRejectedValueOnce(new RemoteError(404, 'Not found'));
    cmdb.pendingLinks.mockResolvedValue([req(1)]);
    await sync.run();
    expect(remote.linkDeviceCmdb).not.toHaveBeenCalled();
    expect(cmdb.linkResult).not.toHaveBeenCalled();
    await sync.run();
    expect(remote.linkDeviceCmdb).toHaveBeenCalledWith(id(10), { cmdbItemId: id(1), requestId: id(101), by: id(4) });
    expect(cmdb.linkResult).toHaveBeenCalledWith(id(101), { ok: true });
  });

  it('404/409 от Remote — запрос закрыт с текстом, следующий отправляется', async () => {
    const { sync, remote, cmdb } = setup();
    cmdb.pendingLinks.mockResolvedValue([req(1), req(2)]);
    remote.linkDeviceCmdb.mockRejectedValueOnce(new RemoteError(409, 'Карточка другого клиента'));
    await expect(sync.run()).resolves.toEqual([]);
    expect(cmdb.linkResult).toHaveBeenNthCalledWith(1, id(101), { ok: false, error: 'Карточка другого клиента' });
    expect(cmdb.linkResult).toHaveBeenNthCalledWith(2, id(102), { ok: true });
  });

  it('сеть или 5xx — запрос остаётся, остальные ждут следующего обмена', async () => {
    const { sync, remote, cmdb } = setup();
    cmdb.pendingLinks.mockResolvedValue([req(1), req(2)]);
    remote.linkDeviceCmdb.mockRejectedValueOnce(new RemoteError(502, 'Bad gateway'));
    const errors = await sync.run();
    expect(errors).toEqual(['привязки: Bad gateway']);
    expect(remote.linkDeviceCmdb).toHaveBeenCalledTimes(1);
    expect(cmdb.linkResult).not.toHaveBeenCalled();
  });

  it(`за обмен — не больше ${MAX_LINKS_PER_RUN} привязок (лимит запросов Remote)`, async () => {
    const { sync, remote, cmdb } = setup();
    cmdb.pendingLinks.mockResolvedValue(Array.from({ length: MAX_LINKS_PER_RUN + 5 }, (_, i) => req(i)));
    await sync.run();
    expect(remote.linkDeviceCmdb).toHaveBeenCalledTimes(MAX_LINKS_PER_RUN);
    expect(cmdb.linkResult).toHaveBeenCalledTimes(MAX_LINKS_PER_RUN);
  });

  it('неверный список ПК от Remote в деск не пишется', async () => {
    const { sync, remote, cmdb } = setup();
    remote.listDevices.mockResolvedValue([{ id: 'x' }]);
    const errors = await sync.run();
    expect(cmdb.pushDevices).not.toHaveBeenCalled();
    expect(errors).toEqual(['компьютеры: Remote вернул неверный список компьютеров']);
  });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest cmdb-sync.spec.ts` — FAIL.

- [ ] **Шаг 3. Код** `services/remote-bridge/src/cmdb-sync.ts`:

```ts
import { z } from 'zod';
import { normalizeName } from './bridge.service.js';
import type { CmdbApi, CmdbExportItem } from './cmdb-api.js';
import type { ContactNames } from './contact-names.js';
import { type CmdbItem, type RemoteClient, RemoteError } from './remote-client.js';

/** Ответы Remote, которые повтор не исправит: запрос привязки закрывается с текстом. */
const FINAL_STATUSES: ReadonlySet<number> = new Set([400, 404, 409, 422]);
const MAX_ERROR_LENGTH = 500;
/**
 * Привязок за один обмен. nginx Remote: 60 запросов в минуту на /api/integration/desk
 * (запас 20); отметки и очередь итогов — ~12 в минуту, снимок и список ПК — ещё 2.
 */
export const MAX_LINKS_PER_RUN = 20;

const uuid = z.string().uuid();
const devicesSchema = z.array(
  z.object({
    id: uuid,
    name: z.string(),
    companyId: uuid,
    online: z.boolean(),
    lastSeenAt: z.string().nullable(),
    os: z.string().nullable(),
    cmdbItemId: uuid.nullable(),
  }),
);

function message(err: unknown): string {
  return String(err instanceof Error ? err.message : err).slice(0, MAX_ERROR_LENGTH);
}

export function toRemoteItem(item: CmdbExportItem, contacts: ReadonlyMap<string, string>): CmdbItem {
  return {
    id: item.id,
    companyId: item.companyId,
    name: normalizeName(item.name),
    cardNo: item.cardNo,
    serialNumber: item.serialNumber,
    model: item.model,
    typeName: item.typeName,
    contactName: item.contactId ? (contacts.get(item.contactId) ?? null) : null,
  };
}

/**
 * Обмен оборудованием с Remote: карточки → привязки из деска → ПК. Шаги независимы:
 * ошибка одного не отменяет остальные, следующий обмен повторяет.
 */
export class CmdbSync {
  /** Remote хотя бы раз принял снимок карточек — значит, умеет и привязки (часть 4). */
  private remoteReady = false;

  constructor(
    private readonly cmdb: CmdbApi,
    private readonly remote: RemoteClient,
    private readonly contacts: ContactNames,
  ) {}

  /** Один обмен. Не бросает; возвращает тексты ошибок шагов. */
  async run(): Promise<string[]> {
    const steps: [string, () => Promise<void>][] = [
      ['карточки', () => this.pushCards()],
      ['привязки', () => this.sendLinks()],
      ['компьютеры', () => this.pullDevices()],
    ];
    const errors: string[] = [];
    for (const [name, step] of steps) {
      try {
        await step();
      } catch (err) {
        errors.push(`${name}: ${message(err)}`);
      }
    }
    return errors;
  }

  private async pushCards(): Promise<void> {
    const [items, contacts] = await Promise.all([this.cmdb.exportItems(), this.contacts.names()]);
    if (items.length === 0) throw new Error('cmdb-service вернул пустой список карточек — отправка пропущена');
    await this.remote.pushCmdbSnapshot(items.map((i) => toRemoteItem(i, contacts)));
    this.remoteReady = true;
  }

  private async sendLinks(): Promise<void> {
    if (!this.remoteReady) return;
    for (const req of (await this.cmdb.pendingLinks()).slice(0, MAX_LINKS_PER_RUN)) {
      try {
        await this.remote.linkDeviceCmdb(req.deviceId, { cmdbItemId: req.ciId, requestId: req.id, by: req.requestedBy });
      } catch (err) {
        // Сеть, 5xx, отказ в доступе — повтор на следующем обмене, по порядку.
        if (!(err instanceof RemoteError) || !FINAL_STATUSES.has(err.status)) throw err;
        await this.cmdb.linkResult(req.id, { ok: false, error: message(err) });
        continue;
      }
      await this.cmdb.linkResult(req.id, { ok: true });
    }
  }

  private async pullDevices(): Promise<void> {
    const parsed = devicesSchema.safeParse(await this.remote.listDevices());
    if (!parsed.success) throw new Error('Remote вернул неверный список компьютеров');
    await this.cmdb.pushDevices(parsed.data);
  }
}
```

`bridge.service.ts` импортирует `CmdbSync` только как тип — круговой зависимости при запуске нет.

- [ ] **Шаг 4.** `cd services/remote-bridge && pnpm exec jest cmdb-sync.spec.ts` — PASS.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge/src && git commit -m "feat(remote-bridge): обмен оборудованием с Remote"`.

---

### Задача 17: цикл раз в минуту, сборка, compose, README

**Файлы:** изменить `services/remote-bridge/src/bridge.service.ts`, `src/bridge.service.spec.ts`, `src/app.module.ts`, `services/remote-bridge/.env.example`, `services/remote-bridge/README.md`, `infra/remote-bridge.env.example`, `infra/docker-compose.prod.yml`.

- [ ] **Шаг 1. Тест.** В `services/remote-bridge/src/bridge.service.spec.ts`: импорт `import type { CmdbSync } from './cmdb-sync.js';`; в `setup` добавить `const cmdb = { run: jest.fn().mockResolvedValue([]) };`, передать `cmdb as unknown as CmdbSync` в конструктор **перед** часами, вернуть `cmdb` из `setup` (и в тип возврата `cmdb: { run: jest.fn }`). Новый `describe`:

```ts
describe('обмен оборудованием', () => {
  it('сразу после старта и потом раз в CMDB_EVERY_MS', async () => {
    const { svc, cmdb, clock } = setup();
    await svc.tick();
    expect(cmdb.run).toHaveBeenCalledTimes(1);
    clock.t += 10_000;
    await svc.tick();
    expect(cmdb.run).toHaveBeenCalledTimes(1);
    clock.t += 60_000;
    await svc.tick();
    expect(cmdb.run).toHaveBeenCalledTimes(2);
  });

  it('связка выключена — не обмениваемся', async () => {
    const { svc, cmdb } = setup(false);
    await svc.tick();
    expect(cmdb.run).not.toHaveBeenCalled();
  });

  it('ошибки обмена уходят в Remote со следующей отметкой и не мешают очереди', async () => {
    const { svc, cmdb, remote, clock } = setup();
    cmdb.run.mockResolvedValueOnce(['карточки: cmdb-service ответил 503']);
    await svc.tick();
    expect(remote.pullOutbox).toHaveBeenCalled();
    clock.t += 10_000;
    await svc.tick();
    expect(remote.heartbeat).toHaveBeenLastCalledWith('карточки: cmdb-service ответил 503');
    expect(svc.state().lastError).toBe('карточки: cmdb-service ответил 503');
  });
});
```

- [ ] **Шаг 2.** `cd services/remote-bridge && pnpm exec jest bridge.service.spec.ts` — FAIL.

- [ ] **Шаг 3. Код** `services/remote-bridge/src/bridge.service.ts`:
- импорт `import type { CmdbSync } from './cmdb-sync.js';`, символ `export const CMDB_SYNC = Symbol('CMDB_SYNC');`;
- поля `private nextCmdbAt = Number.NEGATIVE_INFINITY;` и `/** Ошибки последнего обмена оборудованием; держатся до удачного обмена. */ private cmdbError: string | null = null;`;
- в конструктор перед `@Optional() @Inject(BRIDGE_NOW) now?` — `@Inject(CMDB_SYNC) private readonly cmdb: CmdbSync,`;
- в `state()` и в `tick()` вместо `this.lastError ?? this.snapshotError` — `this.lastError ?? this.snapshotError ?? this.cmdbError`;
- в `tick()` после строки с `tryRoster`: `if (this.now() >= this.nextCmdbAt) await this.trySyncCmdb();`;
- комментарий класса дополнить: «…, оборудование (карточки, привязки, ПК) — раз в минуту»;
- метод:

```ts
  /** Обмен оборудованием; CmdbSync сам не бросает, но проход защищаем и от неожиданного. */
  private async trySyncCmdb(): Promise<void> {
    this.nextCmdbAt = this.now() + this.config.cmdbEveryMs;
    try {
      const errors = await this.cmdb.run();
      this.cmdbError = errors.length === 0 ? null : errors.join('; ').slice(0, 500);
    } catch (err) {
      this.cmdbError = String(err instanceof Error ? err.message : err).slice(0, 500);
    }
    if (this.cmdbError) this.logger.warn(`Обмен оборудованием с Remote: ${this.cmdbError}`);
  }
```

`services/remote-bridge/src/app.module.ts`: импорт `CMDB_SYNC` из `./bridge.service.js`, `CmdbApi` из `./cmdb-api.js`, `CmdbSync` из `./cmdb-sync.js`, `ContactNames` из `./contact-names.js`; провайдер перед `companyConsumerProvider`:

```ts
    {
      provide: CMDB_SYNC,
      inject: [BRIDGE_CONFIG, REMOTE_CLIENT],
      useFactory: (c: BridgeConfig, remote: RemoteClient) => {
        const who = { actorId: c.actorId, tenantId: c.tenantId, secret: c.sessionSecret };
        return new CmdbSync(new CmdbApi(c.cmdbServiceUrl, who), remote, new ContactNames(c.clientServiceUrl, who));
      },
    },
```

`services/remote-bridge/.env.example` после `WORKLOG_SERVICE_URL`:

```
# cmdb-service — оборудование для Remote, копия ПК и привязки (по умолчанию http://cmdb-service:3006).
CMDB_SERVICE_URL=http://localhost:3006
# CMDB_EVERY_MS=60000
```

`infra/remote-bridge.env.example` в конец:

```
# Необязательно: обмен оборудованием с Remote (мс, не реже 30000, по умолчанию 60000).
# CMDB_EVERY_MS=60000
```

`infra/docker-compose.prod.yml`:
- у `remote-bridge` в `environment` — `CMDB_SERVICE_URL: http://cmdb-service:3006`; в `depends_on` — `cmdb-service: { condition: service_started }` (в том же стиле, что `engineer-service`);
- у `cmdb-service` над `environment` комментарий:

```yaml
    # REMOTE_BRIDGE_ACTOR_ID (uuid служебной учётки переходника, тот же, что BRIDGE_ACTOR_ID)
    # берётся из общего /opt/service-desk/.env. Без него копия ПК из Remote отвечает 503,
    # остальной CMDB работает. Это не секрет; закрытый ключ из remote-login.env сюда не нужен.
```

`services/remote-bridge/README.md`:
- в таблицу переменных: строка `| `CMDB_EVERY_MS` | `remote-bridge.env` | необязательно: обмен оборудованием, мс (по умолчанию 60000, не реже 30000) |`; в строку «compose» дописать `CMDB_SERVICE_URL`; новая строка `| `REMOTE_BRIDGE_ACTOR_ID` | общий `.env` | для cmdb-service: тот же uuid, что `BRIDGE_ACTOR_ID` — иначе копия ПК отвечает 503 |`;
- новый раздел перед «Как переходник ходит в деск»:

```md
## Оборудование

Раз в минуту (`CMDB_EVERY_MS`) три независимых шага:

1. Все активные карточки оборудования из cmdb-service (`GET /remote-devices/cmdb-items`,
   страницами по id) с именами контактов из client-service — в Remote (`PUT …/cmdb/snapshot`).
   Пустой список не отправляется.
2. Привязки, сделанные в деске (`GET /remote-link-requests?pending=1`), — в Remote
   (`POST …/devices/:id/cmdb` с `requestId`), итог — в cmdb-service. Ответ 400/404/409/422 закрывает
   запрос с текстом; сеть и 5xx — повтор на следующем обмене. Пока Remote ни разу не принял
   снимок карточек, привязки ждут.
3. ПК из Remote (`GET …/devices`) — полной копией в cmdb-service (`PUT /remote-devices/snapshot`).

Ошибка любого шага не отменяет остальные и уходит в Remote со следующей отметкой.
```

- в «Как переходник ходит в деск» дописать: «cmdb-service (`CMDB_SERVICE_URL`) — тем же пропуском служебной учётки; адреса копии ПК и очереди cmdb-service отдаёт только ей (`REMOTE_BRIDGE_ACTOR_ID`)».

- [ ] **Шаг 4.** `pnpm --filter @service-desk/remote-bridge test` и `pnpm --filter @service-desk/remote-bridge typecheck` — зелёные; `docker compose -f infra/docker-compose.prod.yml config -q` — без ошибок.
- [ ] **Шаг 5. Коммит:** `git add services/remote-bridge infra && git commit -m "feat(remote-bridge): обмен оборудованием раз в минуту"`.

---

## Завершение

### Задача 18: полная проверка, ревью, журнал

**Файлы:** `ЖУРНАЛ.md`.

- [ ] **Шаг 1. Тесты и типы всех затронутых частей:**

```
pnpm --filter @service-desk/cmdb-service test && pnpm --filter @service-desk/cmdb-service typecheck
pnpm --filter @service-desk/worklog-service test && pnpm --filter @service-desk/worklog-service typecheck
pnpm --filter @service-desk/engineer-service test && pnpm --filter @service-desk/engineer-service typecheck
pnpm --filter @service-desk/remote-bridge test && pnpm --filter @service-desk/remote-bridge typecheck
pnpm --dir apps/web test && pnpm --dir apps/web typecheck
```

Все зелёные. Покрытие: `cd services/cmdb && pnpm exec jest --coverage --collectCoverageFrom='remote-devices/**/*.ts'` — `remote-devices.service.ts`, `bridge-actor.ts`, `dto.ts` ≥ 80% (хранилище проверяется на базе в задаче 6, шаг 5); `cd services/remote-bridge && pnpm exec jest --coverage` — `cmdb-api.ts`, `contact-names.ts`, `cmdb-sync.ts`, `bridge.service.ts` ≥ 80%. Каталоги `coverage/` не коммитить.

- [ ] **Шаг 2. Сквозная проверка на стенде** (деск локально + Remote со стороны части 4, `REMOTE_URL=http://localhost:…`): привязать ПК в карточке оборудования — через минуту привязка видна в Remote; привязать в Remote — через минуту видна в деске; привязать ту же карточку к другому ПК — у первого снялась; «Подключиться» из карточки и из заявки открывает окно сеанса нужного ПК, из заявки — с номером заявки; остановить Remote — блоки показывают «Remote недоступен, данные на …».

- [ ] **Шаг 3. Ревью** — агенты code-reviewer и security-reviewer по `git diff 57b07803...HEAD`. Особое внимание: копию ПК и очередь пишет и читает только служебная учётка (`assertBridgeActor` во всех четырёх методах); сотрудник без `remote.*` не видит ни копию, ни привязку (403); RLS у обеих таблиц; привязка проверяет клиента карточки; `next` строится только из uuid и числа; пропуск служебной учётки не уходит по перенаправлению; лимит тела 8 МБ только у cmdb-service. Критичное и важное исправить.

- [ ] **Шаг 4. Проверка на секреты:** `git diff 57b07803...HEAD | grep -nE "[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|password|BEGIN .*PRIVATE"` — ничего, кроме заглушек; в diff нет настоящих uuid учёток (только тестовые `1111…`, `abcdef33-…`, `00000000-…`).

- [ ] **Шаг 5. Журнал** (к выкладке; формат, который понимает `journal_announce.py`). В `ЖУРНАЛ.md` под датой выкладки:

```md
### Компьютеры клиентов в карточках оборудования

В карточке оборудования появился блок «Удалённое подключение». Компьютер из VIRTUALOFF Remote можно привязать к карточке — тут или в самом Remote, привязка видна с обеих сторон через минуту. У привязанного компьютера видно, в сети ли он и когда был в сети, а кнопка «Подключиться» сразу открывает его сеанс. В заявке блок «Удалённое подключение» теперь стоит под информацией о заявке вместо кнопки в шапке: если в заявке указано оборудование, подключение идёт сразу к его компьютеру и привязывается к заявке; там же — список сеансов по заявке и сколько минут списано. Блок видят те, у кого есть удалённый доступ; сейчас это администраторы.
```

- [ ] **Шаг 6. Коммит:** `git add ЖУРНАЛ.md && git commit -m "docs: журнал — компьютеры клиентов в карточках оборудования"`.

**Порядок выкладки.** В документе с решениями — сначала деск, потом Remote. Для деска: cmdb-service (миграция 0017) → worklog-service → engineer-service → web → remote-bridge. До выкладки Remote: шаг «карточки» отвечает 404 и пишется в отметку, привязки из деска ждут в очереди (не закрываются — см. задачу 16), блоки показывают «Данных из Remote ещё нет». Кнопка «Подключиться» к конкретному ПК до выкладки Remote не появится (ПК в копии нет), а «Выбрать и подключиться» работает как в части 2. Владельцу перед выкладкой cmdb-service — добавить в общий `.env` строку (готовой командой, значение — uuid служебной учётки из `remote-bridge.env`):

```
sudo sh -c 'grep -q "^REMOTE_BRIDGE_ACTOR_ID=" /opt/service-desk/.env || grep "^BRIDGE_ACTOR_ID=" /opt/service-desk/remote-bridge.env | sed "s/^/REMOTE_/" >> /opt/service-desk/.env'
```

Перед выкладкой — сверка Git и PROD по `AGENTS.md` деска.

---

## Самопроверка по документу с решениями

| Требование (разделы «Обмен» и «Деск») | Задача |
|---|---|
| cmdb: таблица `remote_devices` (поля, уникальность `(tenant_id, device_id)`) | 3 |
| cmdb: `PUT /remote-devices/snapshot` — только переходник, полная замена | 2, 5, 6 |
| cmdb: `GET /remote-devices?companyId=`, `GET /configuration-items/:id/remote` → `{ device, syncedAt }`, любое `remote.*`, иначе 403 | 1, 5, 6 |
| cmdb: `POST /remote-devices/:deviceId/link` — очередь `remote_link_requests` + сразу в копии, снимая с прежнего ПК | 3, 5, 6 |
| cmdb: `GET /remote-link-requests?pending=1`, `POST …/:id/result` — только переходник | 2, 5, 6 |
| engineer: `deviceId` → `next=/connect/<uuid>`, `?ticket=<n>` с проверкой заявки | 7 |
| web: карточка оборудования — привязан (имя, в сети, был в сети, «Подключиться», «Отвязать») / не привязан («Привязать компьютер», непривязанные сверху, «в сети») | 10, 11, 12 |
| web: заявка — блок под информацией, три состояния, кнопка из шапки убрана, «Сеансы по заявке» с суммой | 10, 13 |
| worklog: `fromRemote` в списке | 8 |
| bridge: раз в минуту (`CMDB_EVERY_MS`), карточки постранично → Remote, ПК → cmdb, привязки → Remote → итог; 404/409 — закрыть с текстом, сеть/5xx — повтор | 14–17 |
| Обмен: ошибка шага не отменяет остальные | 16, 17 |
| Remote недоступен — последнее известное с временем обновления | 10, 11 |
| Тесты деска: копия ПК, запросы привязки, блоки, переходник | 1–17 |

## Неясности и принятые решения

1. **Порядок шагов обмена** — в документе «карточки → ПК → привязки», в плане «карточки → привязки → ПК» плюс наложение ждущих привязок при записи копии: иначе привязка из деска на минуту «откатывалась» бы. Смысл решения владельца (независимые шаги, раз в минуту) не меняется.
2. **`contactName` для Remote** — в CMDB есть только `contactId`; имена берутся переходником из client-service (`GET /contacts`, кэш 10 минут; сбой — без имени, карточки всё равно уходят).
3. **Выгрузка карточек для переходника** — отдельный адрес `GET /remote-devices/cmdb-items` (только переходник) со страницами по id и названием типа, а не общий `GET /configuration-items`: страницы по offset сдвигаются при правке, а типа там нет. В выгрузку идут все активные карточки, включая «места» (этажи, помещения) — как сказано «все активные»; если владелец захочет только оборудование, это одно условие `ci_types.is_location = false`.
4. **`REMOTE_BRIDGE_ACTOR_ID` для cmdb-service** — кладётся в общий `/opt/service-desk/.env` (uuid — не секрет), а не в `remote-login.env`, где лежит закрытый ключ пропусков. Владельцу — готовая команда в «Порядке выкладки».
5. **Деск раньше Remote** — чтобы 404 «нет такого адреса» от старого Remote не закрыл привязки из деска как отказ, переходник шлёт привязки только после первого принятого Remote снимка карточек.
6. **Пустой снимок ПК** в деске допустим (у клиентов деска может не быть ни одного ПК в Remote), а пустой список карточек в Remote не отправляется.
7. **Отказ Remote по привязке** сотруднику сейчас не показывается: копия через минуту вернётся к состоянию Remote, а текст ошибки остаётся в `remote_link_requests.error` и в журнале cmdb-service. Если нужно показывать — отдельная доработка блока.
8. **Лимит запросов Remote** (план Remote, коммит `7cc8a56`: зона `vo_desk` 60 в минуту, запас 20) — переходник шлёт не больше 20 привязок за обмен; 429 — повтор, а не отказ. Если сотрудники массово привязывают десятки ПК, очередь разойдётся за несколько минут.
9. **Регистр uuid** — Remote отдаёт uuid в нижнем регистре; деск хранит их в Postgres (тип `uuid`, тоже нижний регистр), поэтому сравнение клиента ПК и карточки в cmdb-service (`ci.companyId === device.companyId`) корректно без приведения. `connectPath` в engineer-service приводит id ПК к нижнему регистру.
10. **Проверка клиента ПК и заявки** при «Подключиться» из заявки не делается: ПК берётся из привязки оборудования заявки, а Remote сам проверяет `next` и права инженера.
