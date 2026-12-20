# Связка с деском, часть 1: мост и клиенты из деска — план работ

> **Для агентов-исполнителей:** обязательный навык — superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги — чек-боксы `- [ ]`.

**Цель:** клиенты Service Desk сами появляются в Remote и правятся только в деске; между деском и Remote работает защищённый мост с очередью итогов (пока пустой).

**Устройство:** в Remote — модуль `desk-integration`: раздел `/api/integration/desk/*` по ключу интеграции, состояние связки, очередь `desk_outbox`, запреты на правку клиентов деска. В деске — сервис `remote-bridge`: слушает `client.company_created`, раз в 10 минут шлёт полный список клиентов, раз в 10 секунд отмечается и забирает очередь. Соединение всегда начинает деск.

**Стек:** Remote — NestJS 10, Drizzle, PostgreSQL (в тестах PGlite), Vitest, React + Vite. Деск — NestJS 10, Jest (подробности — в README сервиса `remote-bridge` в репозитории Service Desk).

**Документ с решениями:** [`../specs/2026-12-20-desk-integration.md`](../specs/2026-12-20-desk-integration.md).

**Правила:** TDD — сначала тест, убедиться, что он падает, потом код. Коммиты — только по слову владельца: шаги «Коммит» выполнять, когда владелец разрешил коммитить эту работу; иначе копить изменения в ветке. Ветки: в Remote — `feat/desk-bridge` от `main`; в деске — `feat/remote-bridge` от `main` его репозитория. Название ядра нигде не писать. Никаких адресов, ключей и имён клиентов в репозиториях — только заглушки.

**Команды:**
- Remote, тесты сервиса: `pnpm --dir services/remote-service test` (один файл: `pnpm --dir services/remote-service exec vitest run <путь>`).
- Remote, типы: `pnpm --dir services/remote-service typecheck`; консоль: `pnpm --dir apps/web test`, `pnpm --dir apps/web typecheck`.
- Деск: `pnpm --filter @service-desk/remote-bridge test` (из корня репозитория деска).

## Файлы

**Remote (`services/remote-service`):**
- Изменить `src/config.ts` — хеш ключа интеграции (`DESK_INTEGRATION_KEY_HASH`).
- Создать `src/db/schema/integration.ts` — таблицы `integration_state` и `desk_outbox`; изменить `src/db/schema/index.ts` и `src/db/schema/devices.ts` (уникальность `external_id` у клиентов деска).
- Создать миграцию `drizzle/0005_desk_integration.sql` (генерируется).
- Создать `src/devices/organization-removal.ts` — одно мягкое удаление клиента для консоли и для деска; изменить `src/devices/organizations.service.ts`.
- Создать в `src/desk-integration/`: `desk-key.ts` (проверка ключа), `desk-key.guard.ts`, `desk-sync.service.ts` (клиенты, сверка, очередь, отметки), `integration.service.ts` (состояние и включение), `desk-integration.controller.ts`, `integration.controller.ts`, `desk-integration.module.ts`.
- Изменить `src/journal/journal.ts` (событие `integration.enabled`), `src/app.module.ts`, `.env.example`.
- Тесты: `src/desk-integration/desk-key.test.ts`, `src/db/schema/integration.test.ts`, `test/desk-integration.e2e.test.ts`, `test/desk-organizations.e2e.test.ts`; дополнить `src/config.test.ts`.

**Консоль (`apps/web/src`):**
- Изменить `api/types.ts`, `api/httpApi.ts`, `api/mockApi.ts`, `pages/organizations/OrganizationsPage.tsx`, `pages/settings/SettingsPage.tsx`, `layout/Sidebar.tsx`.
- Тесты: `api/httpApi.test.ts`, `pages/organizations/manage.test.tsx`, новый `pages/settings/integrations.test.tsx`, тест меню.

**Деск (`services/remote-bridge` в репозитории Service Desk, новый сервис):** состав файлов — в README этого сервиса. Плюс запись в `ЖУРНАЛ.md` деска.

---

## Remote

### Задача 1: ключ интеграции в настройках

**Файлы:** изменить `src/config.ts`; тест — `src/config.test.ts`.

В `.env` Remote лежит не сам ключ, а его SHA-256 (64 шестнадцатеричных знака). Даже если `.env` Remote утечёт, ключа, которым можно войти в раздел интеграции, в нём нет.

- [ ] **Шаг 1. Тест.** Дописать в `src/config.test.ts`:

```ts
import { deskKeyHash, loadConfig } from "./config";

const BASE = {
  DATABASE_URL: "postgres://u:u@localhost:5432/u",
  QUICK_CODE_SECRET: "test-quick-code-secret-0123456789abcdef",
};

describe("ключ интеграции с деском", () => {
  test("не задан — связка выключена", () => {
    expect(deskKeyHash(loadConfig(BASE))).toBeNull();
  });
  test("пустая строка из compose — то же, что не задан", () => {
    expect(deskKeyHash(loadConfig({ ...BASE, DESK_INTEGRATION_KEY_HASH: "" }))).toBeNull();
  });
  test("хеш приводится к нижнему регистру", () => {
    expect(deskKeyHash(loadConfig({ ...BASE, DESK_INTEGRATION_KEY_HASH: "A".repeat(64) }))).toBe("a".repeat(64));
  });
  test("не 64 hex-знака — сервис не стартует", () => {
    expect(() => loadConfig({ ...BASE, DESK_INTEGRATION_KEY_HASH: "abc" })).toThrow(/DESK_INTEGRATION_KEY_HASH/);
  });
});
```

- [ ] **Шаг 2.** `pnpm --dir services/remote-service exec vitest run src/config.test.ts` — тест падает: нет `deskKeyHash`.
- [ ] **Шаг 3. Код.** В `configSchema` после `QUICK_CODE_SECRET`:

```ts
  /**
   * SHA-256 ключа интеграции с Service Desk (64 hex). Сам ключ лежит только у переходника деска.
   * Не задан — раздел /api/integration/desk выключен.
   */
  DESK_INTEGRATION_KEY_HASH: optional(
    z.string().regex(/^[0-9a-fA-F]{64}$/, "DESK_INTEGRATION_KEY_HASH: нужен SHA-256 ключа, 64 hex-знака"),
  ),
```

В конец файла:

```ts
/** Хеш ключа интеграции с деском (нижний регистр); null — связка не настроена. */
export function deskKeyHash(config: AppConfig): string | null {
  return config.DESK_INTEGRATION_KEY_HASH?.toLowerCase() ?? null;
}
```

- [ ] **Шаг 4.** Тот же запуск — тест проходит.
- [ ] **Шаг 5. Коммит:** `git add services/remote-service/src/config.ts services/remote-service/src/config.test.ts && git commit -m "feat: настройка ключа интеграции с Service Desk"`.

### Задача 2: таблицы связки и уникальность клиентов деска

**Файлы:** создать `src/db/schema/integration.ts`; изменить `src/db/schema/index.ts`, `src/db/schema/devices.ts`; сгенерировать `drizzle/0005_desk_integration.sql`; тест — `src/db/schema/integration.test.ts`.

- [ ] **Шаг 1. Тест** `src/db/schema/integration.test.ts`:

```ts
import { createTestDb, type TestDb } from "../../../test/db";
import { deskOutbox, integrationState, organizations } from "./index";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => t.close());

test("состояние связки — ровно одна строка, по умолчанию выключено", async () => {
  const rows = await t.db.select().from(integrationState);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: 1, enabled: false, lastExchangeAt: null });
  await expect(t.db.insert(integrationState).values({ id: 2 })).rejects.toThrow();
});

test("очередь итогов: номер растёт, подтверждения нет", async () => {
  const [a] = await t.db.insert(deskOutbox).values({ kind: "test", payload: { n: 1 } }).returning();
  const [b] = await t.db.insert(deskOutbox).values({ kind: "test", payload: { n: 2 } }).returning();
  expect(b.id).toBeGreaterThan(a.id);
  expect(a.ackedAt).toBeNull();
});

test("клиент деска с одним external_id — только один; свои организации не мешают", async () => {
  await t.db.insert(organizations).values({ name: "А", source: "service-desk", externalId: "c-1" });
  await expect(
    t.db.insert(organizations).values({ name: "Б", source: "service-desk", externalId: "c-1" }),
  ).rejects.toThrow();
  await t.db.insert(organizations).values({ name: "В", source: "own", externalId: "c-1" });
});
```

- [ ] **Шаг 2.** Запуск файла — тест падает: нет таблиц.
- [ ] **Шаг 3. Код.** `src/db/schema/integration.ts`:

```ts
import { sql } from "drizzle-orm";
import { bigserial, boolean, check, index, jsonb, pgTable, smallint, text, timestamp } from "drizzle-orm/pg-core";

/** Состояние связки с Service Desk — одна строка (id = 1), создаётся миграцией. */
export const integrationState = pgTable(
  "integration_state",
  {
    id: smallint("id").primaryKey().default(1),
    enabled: boolean("enabled").notNull().default(false),
    enabledAt: timestamp("enabled_at", { withTimezone: true }),
    /** Когда переходник деска последний раз приходил с верным ключом. */
    lastExchangeAt: timestamp("last_exchange_at", { withTimezone: true }),
    /** Последняя ошибка, о которой сообщил переходник (null — всё хорошо). */
    lastError: text("last_error"),
  },
  (table) => [check("integration_state_single_row", sql`${table.id} = 1`)],
);

/** Итоги для деска. Переходник забирает неподтверждённые и подтверждает; строки не удаляются. */
export const deskOutbox = pgTable(
  "desk_outbox",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    ackedAt: timestamp("acked_at", { withTimezone: true }),
  },
  (table) => [index("desk_outbox_pending_idx").on(table.id).where(sql`${table.ackedAt} IS NULL`)],
);
```

В `src/db/schema/index.ts` добавить `export * from "./integration";`.

В `src/db/schema/devices.ts` дать таблице `organizations` третий аргумент. Если `uniqueIndex` из `drizzle-orm/pg-core` и `sql` из `drizzle-orm` ещё не импортированы — добавить импорт.

```ts
  (table) => [
    // Клиент деска приходит по своему id. Удалённый тоже держит id: если клиент вернётся в деске, запись восстановится.
    uniqueIndex("organizations_desk_external_uq")
      .on(table.externalId)
      .where(sql`${table.source} = 'service-desk'`),
  ],
```

- [ ] **Шаг 4. Миграция.** `pnpm --dir services/remote-service db:generate --name desk_integration`. В конец получившегося `drizzle/0005_desk_integration.sql` дописать создание единственной строки состояния:

```sql
--> statement-breakpoint
INSERT INTO "integration_state" ("id") VALUES (1) ON CONFLICT DO NOTHING;
```

Проверить, что в `drizzle/meta/_journal.json` появилась запись `0005_desk_integration`.
- [ ] **Шаг 5.** Запуск файла и `test/migrations.test.ts` — тесты проходят.
- [ ] **Шаг 6. Коммит:** `feat: таблицы связки с Service Desk`.

### Задача 3: одно мягкое удаление клиента

Консоль и деск удаляют клиента одинаково: ПК уходят в «Неразобранные», клиент получает `deleted_at`, в журнал идёт запись. Поэтому выносим это действие из `OrganizationsService.remove` в общую функцию. Поведение не меняется: `test/delete.e2e.test.ts` и `test/devices.e2e.test.ts` должны остаться зелёными.

**Файлы:** создать `src/devices/organization-removal.ts`; изменить `src/devices/organizations.service.ts`.

- [ ] **Шаг 1.** Запустить `test/delete.e2e.test.ts` и `test/devices.e2e.test.ts` — оба зелёные (точка отсчёта).
- [ ] **Шаг 2. Код.** `src/devices/organization-removal.ts`:

```ts
import { and, eq, isNull } from "drizzle-orm";
import { devices, organizations } from "../db/schema";
import type { DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";

export interface RemovalActor {
  /** null — изменение пришло из Service Desk. */
  readonly engineerId: string | null;
  readonly ip: string | null;
}

/**
 * Мягко удаляет живого клиента внутри транзакции: его ПК — в «Неразобранные» (без группы),
 * клиенту — deleted_at, запись в журнал. Строку клиента вызывающий уже заблокировал (FOR UPDATE).
 * Возвращает, сколько ПК ушло в «Неразобранные».
 */
export async function removeOrganization(
  tx: DbOrTx,
  org: { readonly id: string; readonly name: string },
  now: Date,
  actor: RemovalActor,
): Promise<number> {
  const moved = await tx
    .update(devices)
    .set({ organizationId: null, groupId: null })
    .where(and(eq(devices.organizationId, org.id), isNull(devices.deletedAt)))
    .returning({ id: devices.id });
  await tx.update(organizations).set({ deletedAt: now }).where(eq(organizations.id, org.id));
  await appendJournal(tx, {
    engineerId: actor.engineerId,
    action: "organization.deleted",
    targetType: "organization",
    targetId: org.id,
    details: {
      name: org.name,
      devices: moved.length,
      deviceIds: moved.map((d) => d.id),
      ...(actor.engineerId === null ? { by: "service-desk" } : {}),
    },
    ip: actor.ip,
  });
  return moved.length;
}
```

В `OrganizationsService.remove` тело транзакции заменить на:

```ts
      const [current] = await tx.select().from(organizations).where(liveOrganization(id)).for("update").limit(1);
      if (current === undefined) throw new NotFoundException(ORG_NOT_FOUND);
      const moved = await removeOrganization(tx, current, this.clock.now(), actor);
      return { id, devices: moved };
```

Добавить импорт `removeOrganization`. Импорт `devices` оставить: он нужен в `listGroups` и `organizationCounts`.
- [ ] **Шаг 3.** Те же тесты и `pnpm --dir services/remote-service typecheck` — всё зелёное.
- [ ] **Шаг 4. Коммит:** `refactor: общее мягкое удаление клиента`.

### Задача 4: проверка ключа интеграции

**Файлы:** создать `src/desk-integration/desk-key.ts` и `src/desk-integration/desk-key.guard.ts`; тест — `src/desk-integration/desk-key.test.ts`.

- [ ] **Шаг 1. Тест** `src/desk-integration/desk-key.test.ts`:

```ts
import { createHash } from "node:crypto";
import { bearerKey, keyMatches } from "./desk-key";

const KEY = "k".repeat(48);
const HASH = createHash("sha256").update(KEY).digest("hex");

describe("ключ интеграции", () => {
  test("достаётся из Authorization: Bearer", () => {
    expect(bearerKey(`Bearer ${KEY}`)).toBe(KEY);
    expect(bearerKey(`bearer ${KEY}`)).toBe(KEY);
  });
  test("нет заголовка, другая схема или пусто — ключа нет", () => {
    expect(bearerKey(undefined)).toBeNull();
    expect(bearerKey(`Basic ${KEY}`)).toBeNull();
    expect(bearerKey("Bearer ")).toBeNull();
  });
  test("слишком длинный — ключа нет (мусор не хешируем)", () => {
    expect(bearerKey(`Bearer ${"x".repeat(300)}`)).toBeNull();
  });
  test("сверяется по хешу", () => {
    expect(keyMatches(KEY, HASH)).toBe(true);
    expect(keyMatches(`${KEY}x`, HASH)).toBe(false);
  });
});
```

- [ ] **Шаг 2.** Запуск — тест падает: нет модуля.
- [ ] **Шаг 3. Код.** `src/desk-integration/desk-key.ts`:

```ts
import { createHash, timingSafeEqual } from "node:crypto";

const MAX_KEY_LENGTH = 256;

/** Ключ из заголовка Authorization: Bearer <ключ>; null — нет или не похоже на ключ. */
export function bearerKey(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  if (match === null || match[1].length > MAX_KEY_LENGTH) return null;
  return match[1];
}

/** Сравнение SHA-256 ключа с хешем из настроек за постоянное время. */
export function keyMatches(key: string, expectedHash: string): boolean {
  const actual = createHash("sha256").update(key).digest();
  const expected = Buffer.from(expectedHash, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
```

`src/desk-integration/desk-key.guard.ts`:

```ts
import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { LoginLimiter } from "../auth/login-limiter";
import { APP_CONFIG, type AppConfig, deskKeyHash } from "../config";
import { CLOCK, type Clock } from "../db/types";
import { bearerKey, keyMatches } from "./desk-key";

export const DESK_KEY_LIMITER = Symbol("DESK_KEY_LIMITER");

/**
 * Раздел /api/integration/desk — только с ключом переходника деска.
 * Связка не настроена — 503; после 5 неверных ключей с одного адреса за 15 минут — 429.
 */
@Injectable()
export class DeskKeyGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(DESK_KEY_LIMITER) private readonly limiter: LoginLimiter,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const hash = deskKeyHash(this.config);
    if (hash === null) throw new ServiceUnavailableException("Связка с Service Desk не настроена");
    const request = context.switchToHttp().getRequest<Request>();
    const keys = [`desk-key:${request.ip ?? "?"}`];
    const ticket = this.limiter.attempt(keys);
    if (ticket === null) throw new HttpException("Слишком много попыток, попробуйте позже", HttpStatus.TOO_MANY_REQUESTS);
    const key = bearerKey(request.headers.authorization);
    if (key === null || !keyMatches(key, hash)) throw new UnauthorizedException("Неверный ключ интеграции");
    this.limiter.forgive(keys, ticket);
    return true;
  }
}

/** Ограничитель попыток ключа — на часах сервиса, чтобы тесты могли их двигать. */
export const deskKeyLimiterProvider = {
  provide: DESK_KEY_LIMITER,
  inject: [CLOCK],
  useFactory: (clock: Clock) => new LoginLimiter(() => clock.now().getTime()),
};
```

- [ ] **Шаг 4.** Запуск — тест проходит.
- [ ] **Шаг 5. Коммит:** `feat: проверка ключа интеграции с Service Desk`.

### Задача 5: состояние связки и её включение

**Файлы:** создать `src/desk-integration/integration.service.ts`; изменить `src/journal/journal.ts`. Тесты — в задаче 7 (сквозные).

- [ ] **Шаг 1.** В `JournalAction` (`src/journal/journal.ts`) после `organization.deleted` добавить строку `| "integration.enabled"`.
- [ ] **Шаг 2. Код** `src/desk-integration/integration.service.ts`:

```ts
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, count, eq, isNull } from "drizzle-orm";
import { deskOutbox, integrationState, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { removeOrganization } from "../devices/organization-removal";
import { appendJournal } from "../journal/journal";

export interface IntegrationStatus {
  readonly enabled: boolean;
  readonly enabledAt: string | null;
  readonly lastExchangeAt: string | null;
  readonly lastError: string | null;
  readonly pendingOutbox: number;
}

/** Состояние связки (для консоли) и её включение администратором. */
@Injectable()
export class IntegrationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async status(): Promise<IntegrationStatus> {
    const state = await readState(this.db);
    const [{ value }] = await this.db.select({ value: count() }).from(deskOutbox).where(isNull(deskOutbox.ackedAt));
    return {
      enabled: state.enabled,
      enabledAt: state.enabledAt?.toISOString() ?? null,
      lastExchangeAt: state.lastExchangeAt?.toISOString() ?? null,
      lastError: state.lastError,
      pendingOutbox: value,
    };
  }

  /**
   * Включает связку: ручные организации мягко удаляются (их ПК — в «Неразобранные»),
   * дальше клиенты приходят только из деска. Выключить связку можно только на сервере.
   */
  async enable(actor: { engineerId: string; ip: string | null }): Promise<{ removedOrganizations: number; movedDevices: number }> {
    return this.db.transaction(async (tx) => {
      const [state] = await tx.select().from(integrationState).where(eq(integrationState.id, 1)).for("update");
      if (state.enabled) throw new ConflictException("Связка с Service Desk уже включена");
      const own = await tx
        .select()
        .from(organizations)
        .where(and(eq(organizations.source, "own"), isNull(organizations.deletedAt)))
        .for("update");
      const now = this.clock.now();
      let movedDevices = 0;
      for (const org of own) movedDevices += await removeOrganization(tx, org, now, actor);
      await tx.update(integrationState).set({ enabled: true, enabledAt: now }).where(eq(integrationState.id, 1));
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "integration.enabled",
        targetType: "integration",
        targetId: "service-desk",
        details: { removedOrganizations: own.length, movedDevices },
        ip: actor.ip,
      });
      return { removedOrganizations: own.length, movedDevices };
    });
  }
}

/** Строка состояния связки (её создаёт миграция, она есть всегда). */
export async function readState(db: DbOrTx): Promise<typeof integrationState.$inferSelect> {
  const [state] = await db.select().from(integrationState).where(eq(integrationState.id, 1));
  return state;
}

/** Включена ли связка: от этого зависят запреты на правку клиентов в консоли. */
export async function integrationEnabled(db: DbOrTx): Promise<boolean> {
  return (await readState(db)).enabled;
}
```

- [ ] **Шаг 3.** `pnpm --dir services/remote-service typecheck` — без ошибок.
- [ ] **Шаг 4. Коммит:** `feat: состояние и включение связки с Service Desk`.

### Задача 6: клиенты из деска, сверка, очередь

**Файлы:** создать `src/desk-integration/desk-sync.service.ts`. Тесты — в задаче 7.

> **Изменено после ревью.** Пачка (`PUT companies`) клиентов не удаляет: запись с `active: false` отклоняется схемой (400, «Удаление клиентов — только через полную сверку»), а у `CompanyChange` нет поля `active`. Удаление и архивация — только полной сверкой с предохранителем (`assertSafeSnapshot`). Лимит тела 1 МБ — только у сверки, остальной раздел деска — 64 КБ. Код ниже — первоначальный набросок; действующий — в `src/desk-integration/`.

- [ ] **Шаг 1. Код** `src/desk-integration/desk-sync.service.ts`:

```ts
import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { deskOutbox, integrationState, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import { removeOrganization } from "../devices/organization-removal";
import { appendJournal } from "../journal/journal";
import { readState } from "./integration.service";

export interface CompanyChange {
  readonly id: string;
  readonly name: string;
  readonly active: boolean;
}

export interface SyncResult {
  readonly created: number;
  readonly updated: number;
  readonly removed: number;
}

export interface OutboxItem {
  readonly id: string;
  readonly kind: string;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
}

const FROM_DESK = { engineerId: null, ip: null } as const;
const NOT_ENABLED = "Связка с Service Desk не включена в Remote";

/** Всё, что переходник деска делает в Remote. Каждый вызов — отметка «связь была». */
@Injectable()
export class DeskSyncService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Отметка переходника с его последней ошибкой (null — всё хорошо). Отвечает, включена ли связка. */
  async heartbeat(lastError: string | null): Promise<{ enabled: boolean }> {
    await this.db
      .update(integrationState)
      .set({ lastExchangeAt: this.clock.now(), lastError })
      .where(eq(integrationState.id, 1));
    return { enabled: (await readState(this.db)).enabled };
  }

  /** Пачка изменений клиентов (событие деска). */
  async applyCompanies(changes: readonly CompanyChange[]): Promise<SyncResult> {
    await this.touch();
    return this.db.transaction(async (tx) => {
      await this.requireEnabled(tx);
      return this.apply(tx, changes);
    });
  }

  /** Полный список активных клиентов: всех клиентов деска, которых в нём нет, удаляем. */
  async applySnapshot(active: readonly CompanyChange[]): Promise<SyncResult> {
    await this.touch();
    return this.db.transaction(async (tx) => {
      await this.requireEnabled(tx);
      const applied = await this.apply(tx, active.map((c) => ({ ...c, active: true })));
      const keep = active.map((c) => c.id);
      const gone = await tx
        .select()
        .from(organizations)
        .where(
          and(
            eq(organizations.source, "service-desk"),
            isNull(organizations.deletedAt),
            keep.length > 0 ? notInArray(organizations.externalId, keep) : undefined,
          ),
        )
        .for("update");
      for (const org of gone) await removeOrganization(tx, org, this.clock.now(), FROM_DESK);
      return { ...applied, removed: applied.removed + gone.length };
    });
  }

  async pendingOutbox(limit: number): Promise<OutboxItem[]> {
    await this.touch();
    const rows = await this.db
      .select()
      .from(deskOutbox)
      .where(isNull(deskOutbox.ackedAt))
      .orderBy(asc(deskOutbox.id))
      .limit(limit);
    return rows.map((r) => ({ id: String(r.id), kind: r.kind, payload: r.payload, createdAt: r.createdAt.toISOString() }));
  }

  /** Подтверждение доставки; повторное подтверждение ничего не меняет. */
  async ack(ids: readonly string[]): Promise<{ acked: number }> {
    await this.touch();
    if (ids.length === 0) return { acked: 0 };
    const rows = await this.db
      .update(deskOutbox)
      .set({ ackedAt: this.clock.now() })
      .where(and(inArray(deskOutbox.id, ids.map(Number)), isNull(deskOutbox.ackedAt)))
      .returning({ id: deskOutbox.id });
    return { acked: rows.length };
  }

  private async apply(tx: DbOrTx, changes: readonly CompanyChange[]): Promise<SyncResult> {
    let created = 0;
    let updated = 0;
    let removed = 0;
    for (const change of changes) {
      const [current] = await tx
        .select()
        .from(organizations)
        .where(and(eq(organizations.source, "service-desk"), eq(organizations.externalId, change.id)))
        .for("update");
      if (!change.active) {
        if (current !== undefined && current.deletedAt === null) {
          await removeOrganization(tx, current, this.clock.now(), FROM_DESK);
          removed += 1;
        }
        continue;
      }
      if (current === undefined) {
        const [row] = await tx
          .insert(organizations)
          .values({ name: change.name, source: "service-desk", externalId: change.id })
          .returning();
        await this.journal(tx, "organization.created", row.id, { name: change.name });
        created += 1;
      } else if (current.deletedAt !== null || current.name !== change.name) {
        await tx.update(organizations).set({ name: change.name, deletedAt: null }).where(eq(organizations.id, current.id));
        await this.journal(tx, "organization.updated", current.id, {
          name: change.name,
          ...(current.deletedAt !== null ? { restored: true } : {}),
        });
        updated += 1;
      }
    }
    return { created, updated, removed };
  }

  private async journal(
    tx: DbOrTx,
    action: "organization.created" | "organization.updated",
    id: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    await appendJournal(tx, {
      engineerId: null,
      action,
      targetType: "organization",
      targetId: id,
      details: { ...details, by: "service-desk" },
    });
  }

  private async requireEnabled(tx: DbOrTx): Promise<void> {
    if (!(await readState(tx)).enabled) throw new ConflictException(NOT_ENABLED);
  }

  /** Отметка «связь была» — до транзакции, чтобы её не откатил отказ 409. */
  private async touch(): Promise<void> {
    await this.db.update(integrationState).set({ lastExchangeAt: this.clock.now() }).where(eq(integrationState.id, 1));
  }
}
```

- [ ] **Шаг 2.** `typecheck` — без ошибок.
- [ ] **Шаг 3. Коммит:** `feat: клиенты из Service Desk и очередь итогов`.

### Задача 7: маршруты, модуль и сквозные тесты

**Файлы:** создать `src/desk-integration/desk-integration.controller.ts`, `src/desk-integration/integration.controller.ts`, `src/desk-integration/desk-integration.module.ts`; изменить `src/app.module.ts`; тест — `test/desk-integration.e2e.test.ts`.

- [ ] **Шаг 1. Тест** `test/desk-integration.e2e.test.ts`:

```ts
import { createHash } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { deskOutbox, devices, engineers, journal, organizations } from "../src/db/schema";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";
import { addDevice, addOrganization } from "./fixtures";

const NOW = new Date("2026-12-20T10:00:00Z");
const KEY = "desk-key-for-tests-0123456789abcdef0123456789";
const HASH = createHash("sha256").update(KEY).digest("hex");
const C0 = "00000000-0000-4000-8000-000000000000";
const C1 = "11111111-1111-4111-8111-111111111111";
const C2 = "22222222-2222-4222-8222-222222222222";
const SNAPSHOT = "/api/integration/desk/companies/snapshot";

let t: TestDb;
let app: INestApplication;
let adminCookie: string;
let engineerCookie: string;

const server = () => app.getHttpServer();
const desk = {
  put: (url: string, body: object) => request(server()).put(url).set("Authorization", `Bearer ${KEY}`).send(body),
  post: (url: string, body: object) => request(server()).post(url).set("Authorization", `Bearer ${KEY}`).send(body),
  get: (url: string) => request(server()).get(url).set("Authorization", `Bearer ${KEY}`),
};

async function login(name: string, role: "engineer" | "admin"): Promise<string> {
  await t.db.insert(engineers).values({ login: name, name, role, passwordHash: await hashPassword(`пароль-${name}`) });
  const res = await request(server()).post("/api/auth/login").send({ login: name, password: `пароль-${name}` }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}
const deskOrg = async (externalId: string) =>
  (await t.db.select().from(organizations).where(eq(organizations.externalId, externalId)))[0];

beforeAll(async () => {
  t = await createTestDb();
  app = await createApp(t.db, testConfig({ COOKIE_SECURE: false, DESK_INTEGRATION_KEY_HASH: HASH }), {
    logger: false,
    clock: { now: () => NOW },
  });
  adminCookie = await login("admin1", "admin");
  engineerCookie = await login("eng1", "engineer");
});
afterAll(async () => {
  await app.close();
  await t.close();
});

describe("ключ интеграции", () => {
  test("без ключа и с чужим — 401; ключ не открывает консоль", async () => {
    await request(server()).post("/api/integration/desk/heartbeat").send({ lastError: null }).expect(401);
    await request(server())
      .post("/api/integration/desk/heartbeat")
      .set("Authorization", "Bearer чужой-ключ")
      .send({ lastError: null })
      .expect(401);
    await request(server()).get("/api/organizations").set("Authorization", `Bearer ${KEY}`).expect(401);
  });
});

describe("до включения", () => {
  test("отметка работает и видна в консоли; клиенты не принимаются", async () => {
    const hb = await desk.post("/api/integration/desk/heartbeat", { lastError: null }).expect(200);
    expect(hb.body.data).toEqual({ enabled: false });
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C1, name: "Альфа", active: true }] }).expect(409);
    const st = await request(server()).get("/api/integration").set("Cookie", engineerCookie).expect(200);
    expect(st.body.data).toMatchObject({ enabled: false, lastExchangeAt: NOW.toISOString(), pendingOutbox: 0 });
  });
});

describe("включение", () => {
  test("инженер не может, администратор может; ручные клиенты удаляются, ПК — в «Неразобранные»", async () => {
    const own = await addOrganization(t.db, "Ручная");
    const pc = await addDevice(t.db, "900000001", "ПК ручной", own);
    await request(server()).post("/api/integration/enable").set("Cookie", engineerCookie).send({}).expect(403);
    const res = await request(server()).post("/api/integration/enable").set("Cookie", adminCookie).send({}).expect(201);
    expect(res.body.data).toEqual({ removedOrganizations: 1, movedDevices: 1 });
    const [device] = await t.db.select().from(devices).where(eq(devices.id, pc));
    expect(device.organizationId).toBeNull();
    expect(await t.db.select().from(journal).where(eq(journal.action, "integration.enabled"))).toHaveLength(1);
    await request(server()).post("/api/integration/enable").set("Cookie", adminCookie).send({}).expect(409);
  });
});

describe("клиенты из деска", () => {
  test("новый, переименованный, удалённый и вернувшийся", async () => {
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C1, name: "Альфа", active: true }] }).expect(200);
    expect(await deskOrg(C1)).toMatchObject({ name: "Альфа", source: "service-desk", deletedAt: null });

    await desk.put("/api/integration/desk/companies", { companies: [{ id: C1, name: "Альфа-2", active: true }] }).expect(200);
    expect((await deskOrg(C1)).name).toBe("Альфа-2");

    await addDevice(t.db, "900000002", "ПК Альфы", (await deskOrg(C1)).id);
    // Удаление — только полной сверкой (пачка с active: false — 400); C0 — временный клиент.
    await desk.post(SNAPSHOT, { companies: [{ id: C0, name: "Временный" }] }).expect(200);
    expect((await deskOrg(C1)).deletedAt).not.toBeNull();

    await desk.post(SNAPSHOT, { companies: [{ id: C1, name: "Альфа-3" }] }).expect(200);
    expect(await deskOrg(C1)).toMatchObject({ name: "Альфа-3", deletedAt: null });
  });

  test("сверка: кого нет в списке — удаляется; повтор ничего не меняет", async () => {
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C2, name: "Бета", active: true }] }).expect(200);
    const res = await desk.post("/api/integration/desk/companies/snapshot", { companies: [{ id: C2, name: "Бета" }] }).expect(200);
    expect(res.body.data.removed).toBe(1);
    expect((await deskOrg(C1)).deletedAt).not.toBeNull();
    const again = await desk.post("/api/integration/desk/companies/snapshot", { companies: [{ id: C2, name: "Бета" }] }).expect(200);
    expect(again.body.data).toEqual({ created: 0, updated: 0, removed: 0 });
  });

  test("кривые данные — 400", async () => {
    await desk.put("/api/integration/desk/companies", { companies: [{ id: "не-uuid", name: "X", active: true }] }).expect(400);
    await desk.put("/api/integration/desk/companies", { companies: [{ id: C2, name: "", active: true }] }).expect(400);
  });
});

describe("очередь итогов", () => {
  test("отдаёт неподтверждённые по порядку, подтверждает один раз", async () => {
    await t.db.insert(deskOutbox).values([
      { kind: "test", payload: { n: 1 } },
      { kind: "test", payload: { n: 2 } },
    ]);
    const list = await desk.get("/api/integration/desk/outbox?limit=10").expect(200);
    expect(list.body.data.map((i: { payload: { n: number } }) => i.payload.n)).toEqual([1, 2]);
    const ids = list.body.data.map((i: { id: string }) => i.id);
    expect((await desk.post("/api/integration/desk/outbox/ack", { ids }).expect(200)).body.data).toEqual({ acked: 2 });
    expect((await desk.post("/api/integration/desk/outbox/ack", { ids }).expect(200)).body.data).toEqual({ acked: 0 });
    expect((await desk.get("/api/integration/desk/outbox").expect(200)).body.data).toEqual([]);
  });
});

describe("подбор ключа", () => {
  test("после 5 неверных ключей с адреса — 429 даже с верным", async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(server()).post("/api/integration/desk/heartbeat").set("Authorization", "Bearer неверный").send({ lastError: null }).expect(401);
    }
    await desk.post("/api/integration/desk/heartbeat", { lastError: null }).expect(429);
  });
});

describe("связка не настроена", () => {
  test("раздел интеграции отвечает 503", async () => {
    const t2 = await createTestDb();
    const app2 = await createApp(t2.db, testConfig({ COOKIE_SECURE: false }), { logger: false });
    await request(app2.getHttpServer()).post("/api/integration/desk/heartbeat").send({ lastError: null }).expect(503);
    await app2.close();
    await t2.close();
  });
});
```

Тест «подбор ключа» стоит последним среди тестов этого приложения: после него адрес тестового клиента заблокирован на 15 минут по часам теста.
- [ ] **Шаг 2.** Запуск — тест падает: маршрутов нет (404).
- [ ] **Шаг 3. Код.** `src/desk-integration/desk-integration.controller.ts`:

```ts
import { Body, Controller, Get, HttpCode, Inject, Post, Put, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { Public } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import { DeskKeyGuard } from "./desk-key.guard";
import { DeskSyncService } from "./desk-sync.service";

const MAX_BATCH = 5000;
const companyId = z.string().uuid("неверный идентификатор клиента");
const companyName = z.string().trim().min(1, "не может быть пустым").max(200);
const changes = z.object({
  // active: false отклоняется — удаление только через полную сверку (у неё есть предохранитель).
  companies: z
    .array(z.object({ id: companyId, name: companyName, active: z.boolean().refine((v) => v, "Удаление клиентов — только через полную сверку") }))
    .max(MAX_BATCH),
});
const snapshot = z.object({
  companies: z.array(z.object({ id: companyId, name: companyName })).max(MAX_BATCH),
});
const heartbeat = z.object({ lastError: z.string().max(500).nullable() });
const outboxQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });
const ack = z.object({ ids: z.array(z.string().regex(/^\d{1,15}$/)).max(200) });

/** Раздел для переходника деска: без входа инженера, только по ключу интеграции. */
@Public()
@UseGuards(DeskKeyGuard)
@Controller("integration/desk")
export class DeskIntegrationController {
  constructor(@Inject(DeskSyncService) private readonly sync: DeskSyncService) {}

  @Post("heartbeat")
  @HttpCode(200)
  async heartbeat(@Body(new ZodPipe(heartbeat)) body: z.infer<typeof heartbeat>) {
    return ok(await this.sync.heartbeat(body.lastError));
  }

  @Put("companies")
  async companies(@Body(new ZodPipe(changes)) body: z.infer<typeof changes>) {
    return ok(await this.sync.applyCompanies(body.companies));
  }

  @Post("companies/snapshot")
  @HttpCode(200)
  async snapshot(@Body(new ZodPipe(snapshot)) body: z.infer<typeof snapshot>) {
    return ok(await this.sync.applySnapshot(body.companies.map((c) => ({ ...c, active: true }))));
  }

  @Get("outbox")
  async outbox(@Query(new ZodPipe(outboxQuery)) query: z.infer<typeof outboxQuery>) {
    return ok(await this.sync.pendingOutbox(query.limit));
  }

  @Post("outbox/ack")
  @HttpCode(200)
  async ack(@Body(new ZodPipe(ack)) body: z.infer<typeof ack>) {
    return ok(await this.sync.ack(body.ids));
  }
}
```

`src/desk-integration/integration.controller.ts`:

```ts
import { Controller, Get, Inject, Post, Req } from "@nestjs/common";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { ok } from "../common/api";
import { IntegrationService } from "./integration.service";

/** Связка с деском — для консоли инженера. */
@Controller("integration")
export class IntegrationController {
  constructor(@Inject(IntegrationService) private readonly integration: IntegrationService) {}

  @Get()
  @Requires("view")
  async status() {
    return ok(await this.integration.status());
  }

  @Post("enable")
  @Requires("manage-policies")
  async enable(@CurrentEngineer() engineer: Engineer, @Req() request: AuthedRequest) {
    return ok(await this.integration.enable({ engineerId: engineer.id, ip: request.ip ?? null }));
  }
}
```

`src/desk-integration/desk-integration.module.ts`:

```ts
import { Module } from "@nestjs/common";
import { DeskIntegrationController } from "./desk-integration.controller";
import { DeskKeyGuard, deskKeyLimiterProvider } from "./desk-key.guard";
import { DeskSyncService } from "./desk-sync.service";
import { IntegrationController } from "./integration.controller";
import { IntegrationService } from "./integration.service";

/** Связка с Service Desk. DB, CLOCK, APP_CONFIG и страж входа приходят из глобального CoreModule. */
@Module({
  controllers: [DeskIntegrationController, IntegrationController],
  providers: [DeskSyncService, IntegrationService, DeskKeyGuard, deskKeyLimiterProvider],
})
export class DeskIntegrationModule {}
```

В `src/app.module.ts` добавить импорт и строку `DeskIntegrationModule,` после `SessionsModule,`.

Глобальный `AuthGuard` пропускает маршруты переходника, потому что `@Public()` стоит на классе, а `getAllAndOverride` читает метки и с метода, и с класса. Ключ проверяет `DeskKeyGuard`.
- [ ] **Шаг 4.** Запуск файла — тест проходит. Затем весь набор `pnpm --dir services/remote-service test` и `typecheck` — всё зелёное.
- [ ] **Шаг 5. Коммит:** `feat: раздел интеграции для переходника Service Desk`.

### Задача 8: клиентов деска нельзя править в консоли

**Файлы:** изменить `src/devices/organizations.service.ts`; тест — `test/desk-organizations.e2e.test.ts`.

Правила такие. При включённой связке новую организацию в консоли создать нельзя. У клиента деска нельзя менять название и «архив», нельзя его удалить. Согласие (`consentMode`, `askConsent`), группы и ПК по-прежнему правятся в Remote.

- [ ] **Шаг 1. Тест** `test/desk-organizations.e2e.test.ts`:

```ts
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers, integrationState, organizations } from "../src/db/schema";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;
let cookie: string;
let deskOrgId: string;

const api = {
  post: (url: string, body: object) => request(app.getHttpServer()).post(url).set("Cookie", cookie).send(body),
  patch: (url: string, body: object) => request(app.getHttpServer()).patch(url).set("Cookie", cookie).send(body),
  delete: (url: string) => request(app.getHttpServer()).delete(url).set("Cookie", cookie),
};

beforeAll(async () => {
  t = await createTestDb();
  app = await createApp(t.db, testConfig({ COOKIE_SECURE: false }), { logger: false });
  await t.db.insert(engineers).values({ login: "adm", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-админа") });
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login: "adm", password: "пароль-админа" }).expect(200);
  cookie = String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
  const [org] = await t.db
    .insert(organizations)
    .values({ name: "Из деска", source: "service-desk", externalId: "33333333-3333-4333-8333-333333333333" })
    .returning();
  deskOrgId = org.id;
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("клиента деска нельзя переименовать, архивировать и удалить — 409", async () => {
  const rename = await api.patch(`/api/organizations/${deskOrgId}`, { name: "Другое" }).expect(409);
  expect(rename.body.error).toMatch(/Service Desk/);
  await api.patch(`/api/organizations/${deskOrgId}`, { archived: true }).expect(409);
  await api.delete(`/api/organizations/${deskOrgId}`).expect(409);
});

test("согласие и группы клиента деска правятся в Remote", async () => {
  await api.patch(`/api/organizations/${deskOrgId}`, { askConsent: true }).expect(200);
  await api.post(`/api/organizations/${deskOrgId}/groups`, { name: "Бухгалтерия" }).expect(201);
});

test("пока связка выключена, свои организации создаются; после включения — нет", async () => {
  await api.post("/api/organizations", { name: "Своя" }).expect(201);
  await t.db.update(integrationState).set({ enabled: true }).where(eq(integrationState.id, 1));
  const res = await api.post("/api/organizations", { name: "Ещё одна" }).expect(409);
  expect(res.body.error).toMatch(/Service Desk/);
});
```

Проверить по `src/common/api.ts` (`fail(error)`), что текст ошибки лежит в `body.error`. Если поле называется иначе, поправить проверки в тесте.
- [ ] **Шаг 2.** Запуск — тест падает (200 вместо 409).
- [ ] **Шаг 3. Код** в `src/devices/organizations.service.ts`.

Константы рядом с `ORG_NOT_FOUND`:

```ts
const MANAGED_BY_DESK = "Клиент из Service Desk: название и удаление меняются там";
const CREATE_IN_DESK = "Связка с Service Desk включена: новых клиентов заводят в Service Desk";
```

Импорт: `import { integrationEnabled } from "../desk-integration/integration.service";`.

В начале `create`, до транзакции:

```ts
    if (await integrationEnabled(this.db)) throw new ConflictException(CREATE_IN_DESK);
```

В `update` сразу после проверки `current === undefined`:

```ts
      if (current.source === "service-desk" && (changes.name !== undefined || changes.archived !== undefined)) {
        throw new ConflictException(MANAGED_BY_DESK);
      }
```

В `remove` сразу после проверки `current === undefined`:

```ts
      if (current.source === "service-desk") throw new ConflictException(MANAGED_BY_DESK);
```

`devices` импортирует из `desk-integration` только функцию, без внедрения зависимостей, поэтому круговой зависимости модулей Nest не возникает.
- [ ] **Шаг 4.** Файл и весь набор тестов — зелёные; `typecheck` — без ошибок.
- [ ] **Шаг 5. Коммит:** `feat: клиенты Service Desk правятся только в деске`.

### Задача 9: пример настроек и покрытие

**Файлы:** изменить `services/remote-service/.env.example`.

- [ ] **Шаг 1.** Дописать в `.env.example`:

```
# Необязательно: связка с Service Desk. SHA-256 ключа интеграции (64 hex), сам ключ — только у переходника деска.
# Сгенерировать ключ: openssl rand -hex 32; хеш: printf %s "<ключ>" | sha256sum.
# Не задано — раздел /api/integration/desk выключен, сервис работает сам по себе.
# DESK_INTEGRATION_KEY_HASH=CHANGE_ME_64_HEX
```

- [ ] **Шаг 2.** `pnpm --dir services/remote-service coverage` — покрытие строк `src/desk-integration/*` не меньше 80%. Если меньше — дописать тесты на непокрытые ветки.
- [ ] **Шаг 3. Коммит:** `docs: пример настройки связки с Service Desk`.

---

## Консоль

### Задача 10: API консоли — состояние связки и источник клиента

**Файлы:** изменить `apps/web/src/api/types.ts`, `api/httpApi.ts`, `api/mockApi.ts`, при необходимости `api/serverTypes.ts`; тест — `api/httpApi.test.ts`.

- [ ] **Шаг 1. Тест.** Дописать в `api/httpApi.test.ts`, подменяя `fetch` тем же помощником, что и соседние тесты:
  - `getIntegration()` при ответе `{ data: { enabled: true, enabledAt: "2026-12-20T10:00:00.000Z", lastExchangeAt: "2026-12-20T10:05:00.000Z", lastError: null, pendingOutbox: 3 } }` возвращает `{ connected: true, enabled: true, lastSyncAt: Date.parse("2026-12-20T10:05:00.000Z"), pendingOutbox: 3 }` без `lastError`;
  - при `lastExchangeAt: null` — `connected: false`, поля `lastSyncAt` нет;
  - `enableIntegration()` шлёт `POST /api/integration/enable` и возвращает `{ removedOrganizations, movedDevices }`;
  - `listOrgSummaries()` отдаёт `source` каждой организации.
- [ ] **Шаг 2.** `pnpm --dir apps/web exec vitest run src/api/httpApi.test.ts` — тест падает.
- [ ] **Шаг 3. Код.** В `api/types.ts`:

```ts
export interface Integration {
  /** Переходник деска хоть раз приходил с верным ключом. */
  readonly connected: boolean;
  /** Связка включена администратором: клиенты — только из деска. */
  readonly enabled: boolean;
  readonly lastSyncAt?: number;
  readonly pendingOutbox: number;
  readonly lastError?: string;
}

export interface OrgSummary extends OrgRef {
  readonly devices: number;
  readonly online: number;
  readonly source: Source;
}
```

В интерфейс API рядом с `getIntegration()`:

```ts
  /** Включить связку с деском (только администратор). Возвращает, сколько ручных клиентов и ПК затронуто. */
  enableIntegration(): Promise<{ removedOrganizations: number; movedDevices: number }>;
```

В `api/httpApi.ts` заменить `getIntegration` и добавить `enableIntegration`:

```ts
    getIntegration: async () => {
      const s = await http.get<{
        enabled: boolean;
        lastExchangeAt: string | null;
        lastError: string | null;
        pendingOutbox: number;
      }>("/integration");
      return {
        connected: s.lastExchangeAt !== null,
        enabled: s.enabled,
        ...(s.lastExchangeAt !== null ? { lastSyncAt: Date.parse(s.lastExchangeAt) } : {}),
        pendingOutbox: s.pendingOutbox,
        ...(s.lastError !== null ? { lastError: s.lastError } : {}),
      };
    },
    enableIntegration: async () => http.post<{ removedOrganizations: number; movedDevices: number }>("/integration/enable", {}),
```

В `listOrgSummaries` добавить `source` в разбор: `({ id, name, devices: count, online, source }) => ({ id, name, devices: count, online, source })`. Сервер уже отдаёт `source` (`toOrganizationView`). Если в `ServerOrganization` (`api/serverTypes.ts`) этого поля нет — добавить `readonly source: "own" | "service-desk";`.

В `api/mockApi.ts`: `getIntegration` возвращает `{ connected: true, enabled: true, lastSyncAt: <как было>, pendingOutbox: 0 }`; `enableIntegration` — `{ removedOrganizations: 0, movedDevices: 0 }`; `listOrgSummaries` берёт `source` из тестовых данных.
- [ ] **Шаг 4.** Тесты консоли и `pnpm --dir apps/web typecheck` — зелёные. Места, где `Integration` создаётся без новых полей, поправить.
- [ ] **Шаг 5. Коммит:** `feat: консоль знает состояние связки и источник клиента`.

### Задача 11: «Организации» — клиенты деска только для просмотра

**Файлы:** изменить `apps/web/src/pages/organizations/OrganizationsPage.tsx`; тест — `pages/organizations/manage.test.tsx`.

- [ ] **Шаг 1. Тест.** Дописать в `manage.test.tsx` по образцу соседних тестов, с подменённым API:
  - у строки клиента с `source: "service-desk"` есть метка «из Service Desk» и подсказка «Изменяется в Service Desk», а кнопок «Переименовать» и «Удалить» нет;
  - при `getIntegration()` с `enabled: true` кнопки «Новая организация» нет; при `enabled: false` — есть.
- [ ] **Шаг 2.** Запуск — тест падает.
- [ ] **Шаг 3. Код.** В `OrganizationsPage`:

```tsx
  const integration = useLoad((api) => api.getIntegration());
  const deskOwnsOrganizations = integration.status === "ready" && integration.data.enabled;
```

У `PageTitle`: `actions={deskOwnsOrganizations ? undefined : <Button variant="primary" onClick={() => setDialog({ kind: "new" })}>Новая организация</Button>}`. При `deskOwnsOrganizations` `subtitle` — «Клиенты из Service Desk. Новых клиентов заводят в деске.».

Ячейка с названием в строке таблицы:

```tsx
<td className="py-2.5 pl-4 font-semibold">
  {org.name}
  {org.source === "service-desk" && (
    <span className="ml-2 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-ink-muted">из Service Desk</span>
  )}
</td>
```

Ячейка действий: для `org.source === "service-desk"` вместо блока кнопок — `<span className="text-[12px] text-ink-muted">Изменяется в Service Desk</span>`. Для остальных — прежний `<div>` с кнопками «Переименовать» и «Удалить» без изменений.
- [ ] **Шаг 4.** Тесты и `typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `feat: клиенты из Service Desk в «Организациях» только для просмотра`.

### Задача 12: «Настройки → Интеграции» — включение связки

**Файлы:** изменить `apps/web/src/pages/settings/SettingsPage.tsx` (функция `Integrations`); тест — новый `pages/settings/integrations.test.tsx`.

Как это должно работать:
- Карточка «Service Desk» показывает:
  - «Включена» или «Не включена»;
  - «Последний обмен: N мин назад» или «Переходник деска ещё не выходил на связь»;
  - «Ждут отправки в деск: N»;
  - при `lastError` — красную строку «Ошибка переходника: …».
- Кнопку «Включить связку с Service Desk» видит только администратор, и только когда связка выключена, а переходник уже выходил на связь (`connected`).
- По нажатию открывается модальное окно — единый компонент модалки консоли, как в «Удалить организацию». Текст: «Организации, заведённые вручную, будут удалены. Их компьютеры перейдут в „Неразобранные“, история сеансов сохранится. Дальше клиенты берутся только из Service Desk. Выключить связку можно только на сервере.» Кнопки — «Включить» и «Отмена».
- После включения — сообщение «Связка включена. Удалено организаций: X, компьютеров в „Неразобранных“: Y», состояние перезагружается.

- [ ] **Шаг 1. Тест** `pages/settings/integrations.test.tsx`. Рендер — теми же помощниками, что в `AppearanceCard.test.tsx` и `consent.test.tsx`, с подменённым API и ролью. Проверить:
  - администратор при `connected: true, enabled: false` видит кнопку; после нажатия видно предупреждение; «Включить» вызывает `enableIntegration` ровно один раз и показывает «Удалено организаций: 2»;
  - инженер кнопки не видит;
  - при `connected: false` кнопки нет, виден текст «Переходник деска ещё не выходил на связь»;
  - при `lastError: "сеть недоступна"` видно «Ошибка переходника: сеть недоступна».
- [ ] **Шаг 2.** Запуск — тест падает.
- [ ] **Шаг 3. Код.** Переписать `Integrations()` по описанию выше. Роль инженера брать так же, как раздел «Инженеры» (найти: `grep -rn "role === \"admin\"" apps/web/src`). Заглушку «Настроить подключение» с `NEEDS_SERVICE` убрать.
- [ ] **Шаг 4.** Тесты и `typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `feat: включение связки с Service Desk в настройках`.

### Задача 13: строка связки в меню — предупреждение о потере связи

**Файлы:** изменить `apps/web/src/layout/Sidebar.tsx` (`IntegrationStatus`); тест — дописать в тест меню (найти: `grep -rln "Service Desk" apps/web/src --include=*.test.tsx`), а если подходящего нет — создать `layout/Sidebar.test.tsx`.

- [ ] **Шаг 1. Тест:**
  - `enabled: true`, `lastSyncAt` = сейчас − 20 мин → заголовок «Нет связи с Service Desk», жёлтая точка;
  - `lastSyncAt` = сейчас − 2 мин → «Связан с Service Desk» и «Синхронизация 2 мин назад» (текст — в формате существующей `agoLabel`);
  - `enabled: false` → «Service Desk не подключён» и «Сервис работает сам по себе».
- [ ] **Шаг 2.** Запуск — тест падает.
- [ ] **Шаг 3. Код.** В `IntegrationStatus` заменить вычисление заголовка и точки:

```tsx
const STALE_MS = 15 * 60_000;
// …
const enabled = integration?.enabled ?? false;
const stale = enabled && (integration?.lastSyncAt === undefined || now - integration.lastSyncAt > STALE_MS);
const title = !enabled ? "Service Desk не подключён" : stale ? "Нет связи с Service Desk" : "Связан с Service Desk";
const dotColor = !enabled ? "bg-gray-300" : stale ? "bg-amber-500" : "bg-emerald-500";
```

`STALE_MS` вынести на уровень модуля. Точка — `className={\`h-2 w-2 flex-none rounded-full ${dotColor}\`}`. Нижняя строка — как раньше, только вместо `connected` проверять `enabled`.
- [ ] **Шаг 4.** Тесты и `typecheck` — зелёные.
- [ ] **Шаг 5. Коммит:** `feat: предупреждение о потере связи с Service Desk`.

---

## Деск (репозиторий `service.desk`, ветка `feat/remote-bridge`)

Переходник `remote-bridge` — новый сервис в репозитории деска, по образцу его сервисов. Здесь — только то, что нужно для понимания со стороны Remote. Устройство переходника внутри деска (настройки, доступ к справочникам деска, Kafka, запуск) — в README сервиса `remote-bridge` в репозитории Service Desk; там же его план и тесты. Своей базы у переходника в части 1 нет; таблица обработанных номеров появится в части 2.

### Задача 14: каркас сервиса и настройки

- Настройки, нужные со стороны Remote: адрес Remote (`REMOTE_URL`, только `https://`; `http://` — только `localhost` для разработки), ключ интеграции (`REMOTE_INTEGRATION_KEY`, не короче 32 знаков), арендатор VIRTUALOFF (`BRIDGE_TENANT_ID`), служебная учётка деска (`BRIDGE_ACTOR_ID`), сверка раз в 10 минут, обмен раз в 10 секунд. Неверные настройки — переходник не стартует.
- `GET /health` — состояние переходника: время последнего обмена и последняя ошибка.
- Остальное — подробности в README сервиса `remote-bridge` в репозитории Service Desk.
- **Коммит:** `feat(remote-bridge): каркас переходника в Remote`.

### Задача 15: служебный доступ к справочникам деска

Переходник читает справочник клиентов от имени служебной учётки деска (`BRIDGE_ACTOR_ID`) тем же способом, что и другие сервисы деска. Секреты деска за его пределы не выходят, Remote их не знает. Подробности — в README сервиса `remote-bridge` в репозитории Service Desk.

- **Коммит:** `feat(remote-bridge): служебный доступ к справочникам`.

### Задача 16: клиент Remote

HTTPS-клиент раздела `/api/integration/desk` в Remote; ключ — в заголовке `Authorization: Bearer …`, в логи не попадает. Ответ не 2xx — ошибка со статусом и текстом Remote.

- **Тест** (подменный `fetch`): ключ, метод, путь и тело уходят как ожидается, ответ разворачивается из `data`; ответ 409 — ошибка со статусом 409 и текстом сервера.
- **Код** — методы по маршрутам Remote:

```ts
heartbeat(lastError: string | null): Promise<{ enabled: boolean }>; // POST /heartbeat
pushCompanies(companies: readonly { id: string; name: string; active: true }[]); // PUT /companies — только новые и изменённые
pushSnapshot(companies: readonly { id: string; name: string }[]);   // POST /companies/snapshot — полная сверка
pullOutbox(limit?: number): Promise<OutboxItem[]>;                  // GET /outbox?limit=
ack(ids: readonly string[]): Promise<{ acked: number }>;            // POST /outbox/ack
```

`PUT /companies` никого не удаляет: запись с `active: false` Remote отклоняет (400). Удаление и архивация клиентов доходят до Remote только полной сверкой.

- **Коммит:** `feat(remote-bridge): клиент Remote`.

### Задача 17: справочник клиентов деска

Переходник читает все активные компании арендатора постранично (не больше 100 страниц по 200). Если деск ответил ошибкой, сверка не отправляется — сбой деска не должен привести к удалению клиентов из Remote (вторая защита — предохранитель сверки в Remote). Подробности — в README сервиса `remote-bridge` в репозитории Service Desk.

- **Коммит:** `feat(remote-bridge): список клиентов для сверки`.

### Задача 18: обмен по расписанию и события о новых клиентах

- **Тест** (подменные клиент Remote, справочник и часы):
  - при `heartbeat → { enabled: false }` проход не трогает сверку и очередь;
  - при `enabled: true` первый проход делает сверку (`pushSnapshot(список)`); через 30 секунд — не делает, через 10 минут — делает;
  - проход забирает очередь и подтверждает полученные номера (`ack(['1','2'])`); при пустой очереди `ack` не вызывается;
  - ошибка справочника не роняет проход: следующий `heartbeat` уходит с `lastError`, а после удачного прохода — снова с `null`;
  - новый клиент своего арендатора уходит в `pushCompanies([{ id, name, active: true }])`; событие чужого арендатора игнорируется; ответ 409 («связка не включена») не считается ошибкой — клиента подхватит сверка после включения.
- **Код:** проход раз в 10 секунд, не больше одного одновременно: отметка (`heartbeat` с последней ошибкой) → если связка включена и прошло 10 минут — сверка → очередь итогов и подтверждение (в части 1 видов итогов нет — подтверждаем всё, чтобы очередь не росла). Ошибка запоминается (до 500 знаков) и уходит в Remote со следующей отметкой. Новый клиент из события деска — сразу в Remote; сетевая ошибка — повтор средствами деска.
- **Коммит:** `feat(remote-bridge): обмен с Remote и новые клиенты из событий деска`.

Частота запросов к Remote — около 13 в минуту (отметка раз в минуту, очередь и подтверждение раз в 10 секунд, сверка раз в 10 минут, редкие события); nginx консоли пускает этот раздел до 30 в минуту с запасом 10 подряд.

### Задача 19: запуск вместе с деском

- Переходник — отдельный контейнер в боевой сборке деска. Его настройки — в отдельном файле `/opt/service-desk/remote-bridge.env` (только на сервере), подключённом только к контейнеру переходника: ключ интеграции не попадает в остальные сервисы деска. Подробности — в README сервиса `remote-bridge` в репозитории Service Desk.
- Запись в `ЖУРНАЛ.md` деска в его формате: «Клиенты деска появляются в VIRTUALOFF Remote» — простыми словами, без адресов.
- **Коммит:** `feat(remote-bridge): запуск переходника вместе с деском`.

---

## Задача 20: выкладка и проверка (владелец и агент)

- [ ] **Шаг 1.** Ревью кода и безопасности по обоим репозиториям (агенты `ecc:code-reviewer`, `ecc:security-reviewer`). Критичное и важное — исправить.
- [ ] **Шаг 2. Ключ.** Делается на серверах, в чат ключ не попадает. На сервере деска: `openssl rand -hex 32`, результат — строкой `REMOTE_INTEGRATION_KEY=…` в отдельный файл `/opt/service-desk/remote-bridge.env` (права только для владельца файла). Этот файл подключён только к контейнеру переходника, остальные сервисы деска ключа не видят. Там же `REMOTE_URL=https://remote.virtualoff.ru`, `BRIDGE_TENANT_ID` (арендатор VIRTUALOFF) и `BRIDGE_ACTOR_ID`. Хеш ключа (`printf %s "<ключ>" | sha256sum`) — в `.env` Remote строкой `DESK_INTEGRATION_KEY_HASH=…`.
- [ ] **Шаг 3. Служебная учётка в деске.** Завести сотрудника «VIRTUALOFF Remote (служебная)»: активный, с ролью без прав, без пароля и без входа в интерфейс. На заявки его не назначать. Его id записать в `BRIDGE_ACTOR_ID` в `/opt/service-desk/remote-bridge.env`.
- [ ] **Шаг 4.** Выложить Remote (агент `deployer`, с записью в `ЖУРНАЛ.md` Remote). Проверить: запрос к `/api/integration/desk/heartbeat` без ключа получает 401.
- [ ] **Шаг 5.** Выложить деск по его правилам: запись в журнал деска и проверка, что новость ушла в группу ровно один раз. Проверить: `remote-bridge` здоров, в «Настройках → Интеграции» Remote видно «Последний обмен: только что», связка не включена.
- [ ] **Шаг 6.** Владелец включает связку в Remote. Проверить по критериям из документа:
  - клиенты деска появились в «Организациях» с меткой «из Service Desk», кнопок правки нет;
  - новый клиент в деске появляется в Remote меньше чем за минуту; переименование и удаление доходят меньше чем за 10 минут;
  - если остановить `remote-bridge` на 20 минут, в меню Remote видно «Нет связи с Service Desk», консоль работает; после запуска обмен возобновляется сам.
- [ ] **Шаг 7.** В `docs/plan-stage-1.md`, в разделе «Состояние», отметить: часть 1 связки выложена.
