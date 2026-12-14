# remote-service, план 1 из 5: каркас, база, вход инженеров

> **Для агентов:** выполнять задачу за задачей через superpowers:subagent-driven-development (рекомендуется) или superpowers:executing-plans. Шаги отмечаются галочками (`- [ ]`).
> **Коммиты:** по правилам проекта — только если владелец разрешил коммиты по ходу работ. Если не разрешал, шаг «Коммит» пропускать.

**Цель:** работающий сервис `services/remote-service` со своей базой: инженеры входят по логину и паролю, администратор заводит и выключает инженеров, каждое действие пишется в журнал, который нельзя править.

**Архитектура:** NestJS, Drizzle ORM поверх PostgreSQL, миграции drizzle-kit (папка `drizzle/`). Вход — cookie со случайным токеном, в базе только хеш токена. Права — таблица «роль → разрешения» и общий страж на все запросы. Тесты — на встроенном PostgreSQL (PGlite) прямо в Node, без Docker.

**Технологии:** Node 22, pnpm 9, TypeScript 5.6, NestJS 10, drizzle-orm 0.38 / drizzle-kit 0.30, pg 8, zod 3, @node-rs/argon2, vitest 2 + unplugin-swc, supertest, @electric-sql/pglite.

Спецификация: [`docs/specs/2026-12-14-remote-service-db.md`](../specs/2026-12-14-remote-service-db.md).

## Весь путь (5 планов)

| План | Что даёт | Когда пишется подробно |
|---|---|---|
| **1. Каркас, база, вход** (этот) | Сервис, таблицы `engineers`, `auth_sessions`, `journal`, вход/выход, заведение инженеров, `create-admin` | сейчас |
| 2. Организации и устройства | `organizations`, `device_groups`, `devices`, «Неразобранные», ручное добавление, раз в минуту — список ПК у сервера соединения (его служебный API на `127.0.0.1`, `/api/admin/overview`) | после плана 1 |
| 3. Сеансы, коды, журнал | `remote_sessions`, `quick_codes`, автозакрытие через 12 ч, чтение журнала с фильтрами | после плана 2 |
| 4. Консоль | экран входа, `httpApi.ts` вместо `mockApi`, экраны «Неразобранные» и «Инженеры» | после плана 3 |
| 5. Выкладка | контейнеры `remote-service` и `postgres` в `engine/public/compose.yaml`, `/api/` в nginx, роль базы без UPDATE/DELETE на журнал, ежедневный `pg_dump`, `ЖУРНАЛ.md` | после плана 4 |

Планы 2–5 пишутся подробно по итогам предыдущего, чтобы опираться на настоящий код.

## Осознанные отступления от `docs/conventions.md`

- **PGlite вместо testcontainers:** на рабочей машине нет Docker; PGlite — настоящий PostgreSQL 16 для Node (триггеры, `gen_random_uuid()`, транзакции). Проверка на «живом» PostgreSQL — в плане 5.
- **Без RLS и `app.tenant_id`** — сервисом пользуется одна компания.
- **Без общего `@remote/tsconfig`** — его в репозитории нет, настройки лежат в сервисе.

## Файлы

```
services/remote-service/
  package.json, tsconfig.json, tsconfig.build.json, vitest.config.ts, drizzle.config.ts, .env.example
  drizzle/                           — миграции (drizzle-kit + одна ручная)
  src/config.ts                      — настройки (zod)
  src/db/schema.ts, src/db/types.ts  — таблицы; тип Db, токены DB/CLOCK
  src/journal/journal.ts             — appendJournal: единственный способ писать в журнал
  src/auth/password.ts, token.ts, login-limiter.ts, roles.ts
  src/auth/auth.service.ts, decorators.ts, auth.guard.ts, auth.controller.ts
  src/common/api.ts, api-exception.filter.ts, cookies.ts
  src/engineers/engineers.service.ts, engineers.controller.ts
  src/health.controller.ts, app.module.ts, create-app.ts, main.ts
  src/cli/create-admin.ts
  test/db.ts, test/auth.e2e.test.ts, test/engineers.e2e.test.ts
```

---

### Задача 1: Каркас пакета

**Files:** Create `services/remote-service/{package.json,tsconfig.json,tsconfig.build.json,vitest.config.ts,drizzle.config.ts,.env.example}`; временный `src/smoke.test.ts`.

- [ ] **Шаг 1: package.json**

```json
{
  "name": "@virtualoff-remote/remote-service",
  "private": true,
  "version": "0.1.0",
  "scripts": {
    "build": "tsc -p tsconfig.build.json",
    "start": "node dist/main.js",
    "test": "vitest run",
    "coverage": "vitest run --coverage",
    "typecheck": "tsc --noEmit",
    "db:generate": "drizzle-kit generate"
  },
  "dependencies": {
    "@nestjs/common": "10.4.15",
    "@nestjs/core": "10.4.15",
    "@nestjs/platform-express": "10.4.15",
    "@node-rs/argon2": "2.0.2",
    "drizzle-orm": "0.38.3",
    "pg": "8.13.1",
    "reflect-metadata": "0.2.2",
    "rxjs": "7.8.1",
    "zod": "3.24.1"
  },
  "devDependencies": {
    "@electric-sql/pglite": "0.2.15",
    "@nestjs/testing": "10.4.15",
    "@swc/core": "1.10.1",
    "@types/express": "4.17.21",
    "@types/node": "22.10.2",
    "@types/pg": "8.11.10",
    "@types/supertest": "6.0.2",
    "@vitest/coverage-v8": "2.1.8",
    "drizzle-kit": "0.30.1",
    "supertest": "7.0.0",
    "typescript": "5.6.3",
    "unplugin-swc": "1.5.1",
    "vitest": "2.1.8"
  }
}
```

- [ ] **Шаг 2: настройки**

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "strict": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "outDir": "dist",
    "types": ["node", "vitest/globals"]
  },
  "include": ["src", "test", "vitest.config.ts", "drizzle.config.ts"]
}
```

`tsconfig.build.json`:
```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "rootDir": "src", "types": ["node"] },
  "include": ["src"],
  "exclude": ["src/**/*.test.ts"]
}
```

`vitest.config.ts`:
```ts
import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// swc нужен, чтобы декораторы NestJS работали в тестах так же, как после сборки.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    globals: true,
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/main.ts", "src/cli/**", "src/**/*.module.ts"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
```

`drizzle.config.ts`:
```ts
import { defineConfig } from "drizzle-kit";

export default defineConfig({ dialect: "postgresql", schema: "./src/db/schema.ts", out: "./drizzle" });
```

`.env.example`:
```
# Строка подключения к базе сервиса (заглушка — настоящая только в .env на сервере).
DATABASE_URL=postgres://remote:CHANGE_ME@postgres:5432/remote
PORT=3000
# false — только для локальной разработки без HTTPS.
COOKIE_SECURE=true
```

- [ ] **Шаг 3: временный тест** `src/smoke.test.ts`:

```ts
import "reflect-metadata";
import { Injectable } from "@nestjs/common";

@Injectable()
class Probe {
  value(): number {
    return 1;
  }
}

test("декораторы NestJS работают в тестах", () => {
  expect(new Probe().value()).toBe(1);
});
```

- [ ] **Шаг 4:** из `services/remote-service`: `pnpm install`, затем `pnpm test` → `1 passed`.
- [ ] **Шаг 5:** удалить `src/smoke.test.ts`; `git check-ignore services/remote-service/node_modules services/remote-service/dist` → обе строки напечатаны.
- [ ] **Шаг 6: Коммит** — `git add services/remote-service` и `git commit -m "chore: каркас сервиса remote-service"`

---

### Задача 2: Настройки сервиса

**Files:** Create `src/config.ts`; Test `src/config.test.ts`.

- [ ] **Шаг 1: тест**

```ts
import { loadConfig } from "./config";

describe("loadConfig", () => {
  test("берёт значения по умолчанию", () => {
    expect(loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/remote" })).toEqual({
      DATABASE_URL: "postgres://u:p@localhost:5432/remote",
      PORT: 3000,
      COOKIE_SECURE: true,
    });
  });

  test("читает порт и выключенный Secure", () => {
    const config = loadConfig({ DATABASE_URL: "postgres://u:p@localhost:5432/remote", PORT: "3100", COOKIE_SECURE: "false" });
    expect(config.PORT).toBe(3100);
    expect(config.COOKIE_SECURE).toBe(false);
  });

  test("без строки подключения падает сразу", () => {
    expect(() => loadConfig({})).toThrow();
  });

  test("неверный порт — ошибка", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgres://u:p@h:5432/d", PORT: "70000" })).toThrow();
  });
});
```

- [ ] **Шаг 2:** `pnpm vitest run src/config.test.ts` → FAIL (нет `./config`).
- [ ] **Шаг 3: код**

```ts
import { z } from "zod";

const configSchema = z.object({
  DATABASE_URL: z.string().url(),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
});

export type AppConfig = z.infer<typeof configSchema>;

export const APP_CONFIG = Symbol("APP_CONFIG");

/** Неверные настройки — сервис не стартует (fail-fast). */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  return configSchema.parse(env);
}
```

- [ ] **Шаг 4:** тот же тест → 4 passed.
- [ ] **Шаг 5: Коммит** — `git commit -m "feat: настройки remote-service с проверкой при старте"`

---

### Задача 3: Таблицы и миграции

**Files:** Create `src/db/schema.ts`, `src/db/types.ts`, `test/db.ts`, `drizzle/0000_*.sql` (генерируется), `drizzle/0001_journal_append_only.sql` (вручную); Test `src/db/schema.test.ts`.

- [ ] **Шаг 1: схема** `src/db/schema.ts`:

```ts
import { bigserial, boolean, index, jsonb, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const engineerRole = pgEnum("engineer_role", ["engineer", "senior", "admin"]);

/** Инженеры. Не удаляются — только выключаются, чтобы журнал оставался понятным. */
export const engineers = pgTable("engineers", {
  id: uuid("id").primaryKey().defaultRandom(),
  login: text("login").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: engineerRole("role").notNull().default("engineer"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/** Входы в консоль. Хранится только хеш токена: утечка таблицы не даёт войти. */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    createdAt: createdAt(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("auth_sessions_engineer_idx").on(table.engineerId)],
);

/** Журнал: только дописывание (запрет правки — в миграции 0001). */
export const journal = pgTable(
  "journal",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    engineerId: uuid("engineer_id").references(() => engineers.id),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    ip: text("ip"),
  },
  (table) => [index("journal_at_idx").on(table.at)],
);
```

`src/db/types.ts`:
```ts
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** База сервиса: в работе — node-postgres, в тестах — PGlite. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** То, что умеют и база, и транзакция. */
export type DbOrTx = Pick<Db, "select" | "insert" | "update" | "delete">;

export const DB = Symbol("DB");

export interface Clock {
  now(): Date;
}
export const CLOCK = Symbol("CLOCK");
export const systemClock: Clock = { now: () => new Date() };
```

- [ ] **Шаг 2:** `pnpm db:generate` → появились `drizzle/0000_<имя>.sql` и `drizzle/meta/`; в SQL три таблицы, тип `engineer_role`, два индекса.
- [ ] **Шаг 3:** `pnpm drizzle-kit generate --custom --name journal_append_only` и заполнить `drizzle/0001_journal_append_only.sql`:

```sql
CREATE FUNCTION journal_forbid_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Журнал можно только дополнять';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER journal_append_only
  BEFORE UPDATE OR DELETE ON journal
  FOR EACH ROW EXECUTE FUNCTION journal_forbid_change();
--> statement-breakpoint
CREATE TRIGGER journal_no_truncate
  BEFORE TRUNCATE ON journal
  FOR EACH STATEMENT EXECUTE FUNCTION journal_forbid_change();
```

- [ ] **Шаг 4: база для тестов** `test/db.ts`:

```ts
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema";
import type { Db } from "../src/db/types";

export interface TestDb {
  readonly db: Db;
  close(): Promise<void>;
}

/** Чистая база в памяти с применёнными миграциями — на каждый файл тестов своя. */
export async function createTestDb(): Promise<TestDb> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle") });
  return { db, close: () => client.close() };
}
```

- [ ] **Шаг 5: тест** `src/db/schema.test.ts`:

```ts
import { eq, sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { engineers, journal } from "./schema";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

test("логин инженера уникален", async () => {
  await t.db.insert(engineers).values({ login: "ivanov", name: "Иванов", passwordHash: "x" });
  await expect(t.db.insert(engineers).values({ login: "ivanov", name: "Другой", passwordHash: "y" })).rejects.toThrow();
});

test("журнал можно дописывать", async () => {
  await t.db.insert(journal).values({ action: "test.added" });
  const rows = await t.db.select().from(journal).where(eq(journal.action, "test.added"));
  expect(rows).toHaveLength(1);
  expect(rows[0].details).toEqual({});
});

test("журнал нельзя править", async () => {
  await expect(t.db.update(journal).set({ action: "подмена" })).rejects.toThrow(/только дополнять/);
});

test("из журнала нельзя удалять", async () => {
  await expect(t.db.delete(journal)).rejects.toThrow(/только дополнять/);
});

test("журнал нельзя очистить целиком", async () => {
  await expect(t.db.execute(sql`TRUNCATE journal`)).rejects.toThrow(/только дополнять/);
});
```

- [ ] **Шаг 6:** `pnpm vitest run src/db` → 5 passed. Если запрет правки не срабатывает — проверить, что 0001 есть в `drizzle/meta/_journal.json`.
- [ ] **Шаг 7: Коммит** — `git commit -m "feat: таблицы инженеров, входов и журнала без права правки"`

---

### Задача 4: Запись в журнал

**Files:** Create `src/journal/journal.ts`; Test `src/journal/journal.test.ts`.

- [ ] **Шаг 1: тест**

```ts
import { createTestDb, type TestDb } from "../../test/db";
import { journal } from "../db/schema";
import { appendJournal } from "./journal";

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

test("пишет запись со всеми полями", async () => {
  await appendJournal(t.db, {
    engineerId: null,
    action: "auth.login_failed",
    targetType: "engineer",
    targetId: "ivanov",
    details: { reason: "invalid" },
    ip: "192.0.2.1",
  });
  const [row] = await t.db.select().from(journal);
  expect(row).toMatchObject({ engineerId: null, action: "auth.login_failed", targetType: "engineer", targetId: "ivanov", details: { reason: "invalid" }, ip: "192.0.2.1" });
  expect(row.at).toBeInstanceOf(Date);
});

test("необязательные поля можно не указывать", async () => {
  await appendJournal(t.db, { engineerId: null, action: "auth.logout" });
  const rows = await t.db.select().from(journal);
  expect(rows.at(-1)).toMatchObject({ targetType: null, targetId: null, details: {}, ip: null });
});
```

- [ ] **Шаг 2:** запустить → FAIL.
- [ ] **Шаг 3: код**

```ts
import { journal } from "../db/schema";
import type { DbOrTx } from "../db/types";

/** События плана 1. Следующие планы дописывают сюда свои. */
export type JournalAction =
  | "auth.login"
  | "auth.login_failed"
  | "auth.logout"
  | "engineer.created"
  | "engineer.updated"
  | "engineer.password_reset";

export interface JournalEntry {
  readonly engineerId: string | null;
  readonly action: JournalAction;
  readonly targetType?: string;
  readonly targetId?: string;
  readonly details?: Record<string, unknown>;
  readonly ip?: string | null;
}

/** Единственный способ писать в журнал. Внутри транзакции передавайте tx. */
export async function appendJournal(db: DbOrTx, entry: JournalEntry): Promise<void> {
  await db.insert(journal).values({
    engineerId: entry.engineerId,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
    details: entry.details ?? {},
    ip: entry.ip ?? null,
  });
}
```

- [ ] **Шаг 4:** → 2 passed.
- [ ] **Шаг 5: Коммит** — `git commit -m "feat: запись событий в журнал"`

---

### Задача 5: Пароли, токены, ограничение попыток, роли

**Files:** Create `src/auth/{password,token,login-limiter,roles}.ts`; Test — одноимённые `*.test.ts`.

- [ ] **Шаг 1: тесты**

`password.test.ts`:
```ts
import { hashPassword, verifyPassword } from "./password";

test("хеш — argon2id и не содержит пароля", async () => {
  const hash = await hashPassword("правильный-пароль");
  expect(hash.startsWith("$argon2id$")).toBe(true);
  expect(hash).not.toContain("правильный-пароль");
});

test("верный пароль подходит, неверный — нет", async () => {
  const hash = await hashPassword("правильный-пароль");
  expect(await verifyPassword(hash, "правильный-пароль")).toBe(true);
  expect(await verifyPassword(hash, "неправильный")).toBe(false);
});

test("испорченный хеш — просто «не подходит»", async () => {
  expect(await verifyPassword("не-хеш", "что-угодно")).toBe(false);
});
```

`token.test.ts`:
```ts
import { hashToken, newToken } from "./token";

test("токены случайные и длинные", () => {
  const a = newToken();
  expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(newToken()).not.toBe(a);
});

test("хеш токена постоянный и не равен токену", () => {
  const token = newToken();
  expect(hashToken(token)).toBe(hashToken(token));
  expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
});
```

`login-limiter.test.ts`:
```ts
import { LoginLimiter } from "./login-limiter";

function makeLimiter() {
  const clock = { ms: 0 };
  return { limiter: new LoginLimiter(() => clock.ms), clock };
}

test("после 5 неудач — блок", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 4; i += 1) limiter.recordFailure(["login:a"]);
  expect(limiter.isBlocked(["login:a"])).toBe(false);
  limiter.recordFailure(["login:a"]);
  expect(limiter.isBlocked(["login:a"])).toBe(true);
});

test("блок по любому из ключей", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 5; i += 1) limiter.recordFailure(["ip:1"]);
  expect(limiter.isBlocked(["login:b", "ip:1"])).toBe(true);
});

test("через 15 минут старые неудачи забываются", () => {
  const { limiter, clock } = makeLimiter();
  for (let i = 0; i < 5; i += 1) limiter.recordFailure(["login:a"]);
  clock.ms = 15 * 60 * 1000 + 1;
  expect(limiter.isBlocked(["login:a"])).toBe(false);
});

test("сброс снимает блок", () => {
  const { limiter } = makeLimiter();
  for (let i = 0; i < 5; i += 1) limiter.recordFailure(["login:a"]);
  limiter.reset(["login:a"]);
  expect(limiter.isBlocked(["login:a"])).toBe(false);
});
```

`roles.test.ts`:
```ts
import { can } from "./roles";

test.each([
  ["engineer", "view", true],
  ["engineer", "connect", true],
  ["engineer", "manage-devices", true],
  ["engineer", "connect-unattended", false],
  ["engineer", "manage-engineers", false],
  ["engineer", "manage-policies", false],
  ["senior", "connect-unattended", true],
  ["senior", "manage-engineers", false],
  ["senior", "manage-policies", false],
  ["admin", "connect-unattended", true],
  ["admin", "manage-engineers", true],
  ["admin", "manage-policies", true],
] as const)("%s → %s = %s", (role, permission, expected) => {
  expect(can(role, permission)).toBe(expected);
});
```

- [ ] **Шаг 2:** `pnpm vitest run src/auth` → FAIL.
- [ ] **Шаг 3: код**

`password.ts`:
```ts
import { hash, verify } from "@node-rs/argon2";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** argon2id — алгоритм по умолчанию в @node-rs/argon2. */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    // Испорченный или чужой формат хеша: входа нет, но и падать незачем.
    return false;
  }
}
```

`token.ts`:
```ts
import { createHash, randomBytes } from "node:crypto";

/** 32 случайных байта: угадать нельзя. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
```

`login-limiter.ts`:
```ts
export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Считает неудачные входы по ключам (логин, адрес) в окне 15 минут. Хранит в памяти. */
export class LoginLimiter {
  private readonly failures = new Map<string, readonly number[]>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxFailures: number = LOGIN_MAX_FAILURES,
    private readonly windowMs: number = LOGIN_WINDOW_MS,
  ) {}

  isBlocked(keys: readonly string[]): boolean {
    return keys.some((key) => this.recent(key).length >= this.maxFailures);
  }

  recordFailure(keys: readonly string[]): void {
    const at = this.now();
    for (const key of keys) this.failures.set(key, [...this.recent(key), at]);
  }

  reset(keys: readonly string[]): void {
    for (const key of keys) this.failures.delete(key);
  }

  private recent(key: string): readonly number[] {
    const from = this.now() - this.windowMs;
    return (this.failures.get(key) ?? []).filter((at) => at > from);
  }
}
```

`roles.ts`:
```ts
export type Role = "engineer" | "senior" | "admin";

export type Permission =
  | "view"
  | "connect"
  | "manage-devices"
  | "connect-unattended"
  | "manage-engineers"
  | "manage-policies";

const BASE: readonly Permission[] = ["view", "connect", "manage-devices"];

/** Таблица прав из спецификации. Менять только вместе с ней. */
const PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  engineer: BASE,
  senior: [...BASE, "connect-unattended"],
  admin: [...BASE, "connect-unattended", "manage-engineers", "manage-policies"],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}
```

- [ ] **Шаг 4:** `pnpm vitest run src/auth` → passed.
- [ ] **Шаг 5: Коммит** — `git commit -m "feat: пароли argon2id, токены входа, ограничение попыток, права ролей"`

---

### Задача 6: Служба входа

**Files:** Create `src/auth/auth.service.ts`; Test `src/auth/auth.service.test.ts`.

- [ ] **Шаг 1: тест**

```ts
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { engineers, journal } from "../db/schema";
import { AuthService, SESSION_IDLE_MS } from "./auth.service";
import { LoginLimiter } from "./login-limiter";
import { hashPassword } from "./password";

let t: TestDb;
let clock: { current: Date; now(): Date };
let service: AuthService;

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values([
    { login: "ivanov", name: "Иван Иванов", role: "senior", passwordHash: await hashPassword("пароль-ивана-1") },
    { login: "off", name: "Выключенный", active: false, passwordHash: await hashPassword("пароль-выкл-1") },
  ]);
});
afterAll(() => t.close());

beforeEach(() => {
  clock = {
    current: new Date("2026-12-14T10:00:00Z"),
    now() {
      return this.current;
    },
  };
  service = new AuthService(t.db, clock, new LoginLimiter(() => clock.now().getTime()));
});

const actions = async () => (await t.db.select({ action: journal.action }).from(journal)).map((r) => r.action);

async function loginOk() {
  const result = await service.login("ivanov", "пароль-ивана-1", null);
  if (!result.ok) throw new Error("вход не удался");
  return result;
}

test("верный логин и пароль — вход, токен, запись в журнал", async () => {
  const result = await service.login("  IVANOV ", "пароль-ивана-1", "192.0.2.1");
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.engineer).toMatchObject({ login: "ivanov", name: "Иван Иванов", role: "senior" });
  expect(await service.authenticate(result.token)).toMatchObject({ login: "ivanov" });
  expect(await actions()).toContain("auth.login");
});

test("неверный пароль — отказ и запись о неудаче", async () => {
  expect(await service.login("ivanov", "не-тот", "192.0.2.2")).toEqual({ ok: false, reason: "invalid" });
  expect(await actions()).toContain("auth.login_failed");
});

test("неизвестный логин — такой же отказ", async () => {
  expect(await service.login("nobody", "что-то", "192.0.2.3")).toEqual({ ok: false, reason: "invalid" });
});

test("выключенный инженер войти не может", async () => {
  expect(await service.login("off", "пароль-выкл-1", "192.0.2.4")).toEqual({ ok: false, reason: "invalid" });
});

test("после 5 неудач — блок даже с верным паролем", async () => {
  for (let i = 0; i < 5; i += 1) await service.login("ivanov", "не-тот", "192.0.2.5");
  expect(await service.login("ivanov", "пароль-ивана-1", "192.0.2.5")).toEqual({ ok: false, reason: "blocked" });
});

test("вход продлевается при активности и истекает через 12 часов тишины", async () => {
  const { token } = await loginOk();
  clock.current = new Date(clock.current.getTime() + SESSION_IDLE_MS - 1000);
  expect(await service.authenticate(token)).not.toBeNull();
  clock.current = new Date(clock.current.getTime() + SESSION_IDLE_MS - 1000);
  expect(await service.authenticate(token)).not.toBeNull();
  clock.current = new Date(clock.current.getTime() + SESSION_IDLE_MS + 1000);
  expect(await service.authenticate(token)).toBeNull();
});

test("неизвестный токен — нет входа", async () => {
  expect(await service.authenticate("неизвестный")).toBeNull();
});

test("выключение инженера обрывает его вход", async () => {
  const { token } = await loginOk();
  await t.db.update(engineers).set({ active: false }).where(eq(engineers.login, "ivanov"));
  expect(await service.authenticate(token)).toBeNull();
  await t.db.update(engineers).set({ active: true }).where(eq(engineers.login, "ivanov"));
});

test("выход удаляет вход и пишется в журнал", async () => {
  const { token, engineer } = await loginOk();
  await service.logout(token, engineer.id, null);
  expect(await service.authenticate(token)).toBeNull();
  expect(await actions()).toContain("auth.logout");
});
```

- [ ] **Шаг 2:** запустить → FAIL.
- [ ] **Шаг 3: код**

```ts
import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { authSessions, engineers } from "../db/schema";
import { CLOCK, DB, type Clock, type Db } from "../db/types";
import { appendJournal } from "../journal/journal";
import { LoginLimiter } from "./login-limiter";
import { hashPassword, verifyPassword } from "./password";
import type { Role } from "./roles";
import { hashToken, newToken } from "./token";

export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;

export interface CurrentEngineer {
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly role: Role;
}

export type LoginResult =
  | { readonly ok: true; readonly token: string; readonly engineer: CurrentEngineer }
  | { readonly ok: false; readonly reason: "invalid" | "blocked" };

type EngineerRow = typeof engineers.$inferSelect;

export function normalizeLogin(login: string): string {
  return login.trim().toLowerCase();
}

function toCurrent(row: EngineerRow): CurrentEngineer {
  return { id: row.id, login: row.login, name: row.name, role: row.role };
}

// Для неизвестного логина тоже проверяем пароль (по пустышке),
// чтобы по скорости ответа нельзя было понять, есть ли такой инженер.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword("timing-equalizer-not-a-password");
  return dummyHash;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly limiter: LoginLimiter,
  ) {}

  async login(rawLogin: string, password: string, ip: string | null): Promise<LoginResult> {
    const login = normalizeLogin(rawLogin);
    const keys = [`login:${login}`, `ip:${ip ?? "unknown"}`];
    if (this.limiter.isBlocked(keys)) {
      await this.recordFailure(null, login, "blocked", ip);
      return { ok: false, reason: "blocked" };
    }

    const [row] = await this.db.select().from(engineers).where(eq(engineers.login, login)).limit(1);
    const passwordOk = await verifyPassword(row?.passwordHash ?? (await getDummyHash()), password);
    if (row === undefined || !row.active || !passwordOk) {
      this.limiter.recordFailure(keys);
      await this.recordFailure(row?.id ?? null, login, row?.active === false ? "inactive" : "invalid", ip);
      return { ok: false, reason: "invalid" };
    }

    // Сбрасываем только счётчик логина: адрес остаётся под наблюдением.
    this.limiter.reset([`login:${login}`]);
    const token = newToken();
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      await tx.insert(authSessions).values({
        tokenHash: hashToken(token),
        engineerId: row.id,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
      });
      await appendJournal(tx, { engineerId: row.id, action: "auth.login", ip });
    });
    return { ok: true, token, engineer: toCurrent(row) };
  }

  /** Кто вошёл по этому токену. Каждый запрос продлевает вход ещё на 12 часов. */
  async authenticate(token: string): Promise<CurrentEngineer | null> {
    const now = this.clock.now();
    const [row] = await this.db
      .select({ session: authSessions, engineer: engineers })
      .from(authSessions)
      .innerJoin(engineers, eq(engineers.id, authSessions.engineerId))
      .where(eq(authSessions.tokenHash, hashToken(token)))
      .limit(1);
    if (row === undefined) return null;
    if (row.session.expiresAt <= now || !row.engineer.active) {
      await this.db.delete(authSessions).where(eq(authSessions.id, row.session.id));
      return null;
    }
    await this.db
      .update(authSessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_IDLE_MS) })
      .where(eq(authSessions.id, row.session.id));
    return toCurrent(row.engineer);
  }

  async logout(token: string, engineerId: string, ip: string | null): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(authSessions).where(eq(authSessions.tokenHash, hashToken(token)));
      await appendJournal(tx, { engineerId, action: "auth.logout", ip });
    });
  }

  private recordFailure(engineerId: string | null, login: string, reason: string, ip: string | null): Promise<void> {
    return appendJournal(this.db, {
      engineerId,
      action: "auth.login_failed",
      targetType: "engineer",
      targetId: login,
      details: { reason },
      ip,
    });
  }
}
```

- [ ] **Шаг 4:** → 9 passed.
- [ ] **Шаг 5: Коммит** — `git commit -m "feat: вход инженера, продление и выход"`

---

### Задача 7: Общие части API

**Files:** Create `src/common/{api,api-exception.filter,cookies}.ts`; Test `src/common/{api,cookies}.test.ts`.

- [ ] **Шаг 1: тесты**

`cookies.test.ts`:
```ts
import { clearedSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from "./cookies";

test("находит нужную cookie среди прочих", () => {
  expect(readCookie(`a=1; ${SESSION_COOKIE}=abc; b=2`, SESSION_COOKIE)).toBe("abc");
});

test("нет заголовка или нет cookie — null", () => {
  expect(readCookie(undefined, SESSION_COOKIE)).toBeNull();
  expect(readCookie("a=1; broken", SESSION_COOKIE)).toBeNull();
});

test("cookie входа — HttpOnly, SameSite=Strict, только /api, Secure по настройке", () => {
  expect(sessionCookie("abc", true)).toBe(`${SESSION_COOKIE}=abc; Path=/api; HttpOnly; SameSite=Strict; Secure`);
  expect(sessionCookie("abc", false)).not.toContain("Secure");
});

test("стирающая cookie обнуляет значение", () => {
  expect(clearedSessionCookie(true)).toContain("Max-Age=0");
});
```

`api.test.ts`:
```ts
import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { ok, ZodPipe } from "./api";

test("ok заворачивает данные", () => {
  expect(ok({ a: 1 })).toEqual({ success: true, data: { a: 1 }, error: null });
});

test("ZodPipe пропускает верное и отдаёт разобранное", () => {
  expect(new ZodPipe(z.object({ n: z.coerce.number() })).transform({ n: "5" })).toEqual({ n: 5 });
});

test("ZodPipe на неверном — 400 с указанием поля", () => {
  const pipe = new ZodPipe(z.object({ n: z.number() }));
  expect(() => pipe.transform({ n: "x" })).toThrow(BadRequestException);
  expect(() => pipe.transform({ n: "x" })).toThrow(/n:/);
});
```

- [ ] **Шаг 2:** `pnpm vitest run src/common` → FAIL.
- [ ] **Шаг 3: код**

`cookies.ts`:
```ts
export const SESSION_COOKIE = "vo_session";

/** Без Max-Age: браузер забудет вход при закрытии, срок бездействия следит сервер. */
export function sessionCookie(token: string, secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=${token}`, "Path=/api", "HttpOnly", "SameSite=Strict"];
  return (secure ? [...parts, "Secure"] : parts).join("; ");
}

export function clearedSessionCookie(secure: boolean): string {
  return `${sessionCookie("", secure)}; Max-Age=0`;
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (header === undefined) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}
```

`api.ts`:
```ts
import { BadRequestException, type PipeTransform } from "@nestjs/common";
import type { ZodType, ZodTypeDef } from "zod";

export interface ApiResponse<T> {
  readonly success: boolean;
  readonly data: T | null;
  readonly error: string | null;
}

export function ok<T>(data: T): ApiResponse<T> {
  return { success: true, data, error: null };
}

/** Проверка входных данных схемой zod на границе API. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T, ZodTypeDef, unknown>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const message = result.error.issues
      .map((issue) => `${issue.path.join(".") || "запрос"}: ${issue.message}`)
      .join("; ");
    throw new BadRequestException(message);
  }
}
```

`api-exception.filter.ts`:
```ts
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from "@nestjs/common";
import type { Response } from "express";

function messageOf(exception: HttpException): string {
  const body = exception.getResponse();
  if (typeof body === "string") return body;
  const message = (body as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join("; ");
  return typeof message === "string" ? message : exception.message;
}

/** Любая ошибка уходит как { success: false, data: null, error }. Подробности — только в лог. */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger("Api");

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json({ success: false, data: null, error: messageOf(exception) });
      return;
    }
    this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    response.status(500).json({ success: false, data: null, error: "Внутренняя ошибка сервиса" });
  }
}
```

- [ ] **Шаг 4:** → passed (фильтр проверяется e2e в задачах 8–9).
- [ ] **Шаг 5: Коммит** — `git commit -m "feat: единый вид ответов и ошибок API, cookie входа"`

---

### Задача 8: Страж, контроллеры, сборка приложения

**Files:** Create `src/auth/{decorators,auth.guard,auth.controller}.ts`, `src/health.controller.ts`, `src/app.module.ts`, `src/create-app.ts`; Test `test/auth.e2e.test.ts`.

- [ ] **Шаг 1: e2e-тест**

```ts
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values({ login: "petrov", name: "Пётр Петров", passwordHash: await hashPassword("пароль-петра-1") });
  app = await createApp(t.db, { DATABASE_URL: "postgres://u:u@localhost:5432/u", PORT: 1, COOKIE_SECURE: true }, { logger: false });
});
afterAll(async () => {
  await app.close();
  await t.close();
});

const cookieOf = (res: request.Response): string => String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];

test("здоровье без входа", async () => {
  const res = await request(app.getHttpServer()).get("/api/health").expect(200);
  expect(res.body).toEqual({ success: true, data: { status: "ok" }, error: null });
});

test("без входа — 401 по-русски", async () => {
  const res = await request(app.getHttpServer()).get("/api/auth/me").expect(401);
  expect(res.body).toEqual({ success: false, data: null, error: "Войдите в систему" });
});

test("неверный пароль — 401", async () => {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login: "petrov", password: "не-тот" }).expect(401);
  expect(res.body.error).toBe("Неверный логин или пароль");
});

test("пустое тело — 400 с полями", async () => {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({}).expect(400);
  expect(res.body.error).toContain("login");
});

test("вход → кто я → выход", async () => {
  const server = app.getHttpServer();
  const login = await request(server).post("/api/auth/login").send({ login: "petrov", password: "пароль-петра-1" }).expect(200);
  expect(login.body.data).toMatchObject({ login: "petrov", role: "engineer" });
  expect(String(login.headers["set-cookie"]?.[0])).toContain("HttpOnly");
  const cookie = cookieOf(login);

  const me = await request(server).get("/api/auth/me").set("Cookie", cookie).expect(200);
  expect(me.body.data).toMatchObject({ login: "petrov", name: "Пётр Петров" });

  await request(server).post("/api/auth/logout").set("Cookie", cookie).expect(200);
  await request(server).get("/api/auth/me").set("Cookie", cookie).expect(401);
});
```

- [ ] **Шаг 2:** `pnpm vitest run test/auth.e2e.test.ts` → FAIL.
- [ ] **Шаг 3: код**

`src/auth/decorators.ts`:
```ts
import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Request } from "express";
import type { CurrentEngineer as Engineer } from "./auth.service";
import type { Permission } from "./roles";

export const IS_PUBLIC = "isPublic";
export const REQUIRES = "requires";

export type AuthedRequest = Request & { engineer?: Engineer };

/** Доступно без входа. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Нужно это разрешение. */
export const Requires = (permission: Permission) => SetMetadata(REQUIRES, permission);

/** Инженер, сделавший запрос. Есть на всех маршрутах, кроме @Public. */
export const CurrentEngineer = createParamDecorator((_data: unknown, ctx: ExecutionContext): Engineer => {
  const engineer = ctx.switchToHttp().getRequest<AuthedRequest>().engineer;
  if (engineer === undefined) throw new Error("CurrentEngineer на открытом маршруте");
  return engineer;
});
```

`src/auth/auth.guard.ts`:
```ts
import { type CanActivate, type ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { readCookie, SESSION_COOKIE } from "../common/cookies";
import { AuthService } from "./auth.service";
import { type AuthedRequest, IS_PUBLIC, REQUIRES } from "./decorators";
import { can, type Permission } from "./roles";

/** Стоит на всех маршрутах: без входа — 401, без нужного права — 403. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthedRequest>();
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    const engineer = token ? await this.auth.authenticate(token) : null;
    if (engineer === null) throw new UnauthorizedException("Войдите в систему");
    request.engineer = engineer;

    const needed = this.reflector.getAllAndOverride<Permission | undefined>(REQUIRES, targets);
    if (needed !== undefined && !can(engineer.role, needed)) throw new ForbiddenException("Недостаточно прав");
    return true;
  }
}
```

`src/auth/auth.controller.ts`:
```ts
import { Body, Controller, Get, HttpCode, HttpException, Inject, Post, Req, Res, UnauthorizedException } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ok, ZodPipe } from "../common/api";
import { clearedSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from "../common/cookies";
import { APP_CONFIG, type AppConfig } from "../config";
import { AuthService, type CurrentEngineer as Engineer } from "./auth.service";
import { type AuthedRequest, CurrentEngineer, Public } from "./decorators";
import { PASSWORD_MAX } from "./password";

const loginSchema = z.object({
  login: z.string().trim().min(1).max(64),
  password: z.string().min(1).max(PASSWORD_MAX),
});
type LoginBody = z.infer<typeof loginSchema>;

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginBody,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(body.login, body.password, request.ip ?? null);
    if (!result.ok && result.reason === "blocked") throw new HttpException("Слишком много попыток. Подождите 15 минут", 429);
    if (!result.ok) throw new UnauthorizedException("Неверный логин или пароль");
    response.setHeader("Set-Cookie", sessionCookie(result.token, this.config.COOKIE_SECURE));
    return ok(result.engineer);
  }

  @Post("logout")
  @HttpCode(200)
  async logout(
    @CurrentEngineer() engineer: Engineer,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    if (token !== null) await this.auth.logout(token, engineer.id, request.ip ?? null);
    response.setHeader("Set-Cookie", clearedSessionCookie(this.config.COOKIE_SECURE));
    return ok(null);
  }

  @Get("me")
  me(@CurrentEngineer() engineer: Engineer) {
    return ok(engineer);
  }
}
```

`src/health.controller.ts`:
```ts
import { Controller, Get, Inject } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { Public } from "./auth/decorators";
import { ok } from "./common/api";
import { DB, type Db } from "./db/types";

@Controller("health")
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Для проверки контейнера: сервис жив и база отвечает. */
  @Public()
  @Get()
  async check() {
    await this.db.execute(sql`select 1`);
    return ok({ status: "ok" });
  }
}
```

`src/app.module.ts`:
```ts
import { type DynamicModule, Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { AuthService } from "./auth/auth.service";
import { LoginLimiter } from "./auth/login-limiter";
import { ApiExceptionFilter } from "./common/api-exception.filter";
import { APP_CONFIG, type AppConfig } from "./config";
import { CLOCK, type Clock, DB, type Db, systemClock } from "./db/types";
import { HealthController } from "./health.controller";

@Module({})
export class AppModule {
  /** База и часы приходят снаружи: в работе — PostgreSQL, в тестах — PGlite. */
  static forRoot(db: Db, config: AppConfig, clock: Clock = systemClock): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AuthController],
      providers: [
        { provide: DB, useValue: db },
        { provide: APP_CONFIG, useValue: config },
        { provide: CLOCK, useValue: clock },
        { provide: LoginLimiter, useFactory: () => new LoginLimiter(() => clock.now().getTime()) },
        AuthService,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    };
  }
}
```

`src/create-app.ts`:
```ts
import "reflect-metadata";
import type { INestApplication, LogLevel } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module";
import type { AppConfig } from "./config";
import type { Clock, Db } from "./db/types";

export interface CreateAppOptions {
  readonly clock?: Clock;
  readonly logger?: false | LogLevel[];
}

export async function createApp(db: Db, config: AppConfig, options: CreateAppOptions = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(db, config, options.clock), {
    logger: options.logger ?? ["error", "warn", "log"],
  });
  app.setGlobalPrefix("api");
  // Перед сервисом стоит nginx консоли: настоящий адрес клиента — из X-Forwarded-For.
  app.set("trust proxy", "loopback, uniquelocal");
  await app.init();
  return app;
}
```

- [ ] **Шаг 4:** → 5 passed.
- [ ] **Шаг 5: Коммит** — `git commit -m "feat: API входа и проверки прав"`

---

### Задача 9: Заведение инженеров (только администратор)

**Files:** Create `src/engineers/{engineers.service,engineers.controller}.ts`; Modify `src/app.module.ts`; Test `src/engineers/engineers.service.test.ts`, `test/engineers.e2e.test.ts`.

- [ ] **Шаг 1: тест службы**

```ts
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import type { CurrentEngineer } from "../auth/auth.service";
import { verifyPassword } from "../auth/password";
import { authSessions, engineers, journal } from "../db/schema";
import { createEngineerSchema, EngineersService } from "./engineers.service";

const MISSING = "00000000-0000-0000-0000-000000000000";
let t: TestDb;
let service: EngineersService;
let admin: CurrentEngineer;

beforeAll(async () => {
  t = await createTestDb();
  service = new EngineersService(t.db);
  const created = await service.create(
    createEngineerSchema.parse({ login: "Admin", name: "Главный", role: "admin", password: "пароль-админа-1" }),
    null,
    null,
  );
  admin = { id: created.id, login: created.login, name: created.name, role: "admin" };
});
afterAll(() => t.close());

const sidorovId = async () => (await t.db.select().from(engineers).where(eq(engineers.login, "sidorov")))[0].id;

test("создание: логин в нижнем регистре, пароль только хешем, запись в журнал", async () => {
  const created = await service.create(
    createEngineerSchema.parse({ login: "Sidorov", name: "Сидоров", role: "engineer", password: "пароль-сидорова" }),
    admin,
    "192.0.2.1",
  );
  expect(created).toMatchObject({ login: "sidorov", role: "engineer", active: true });
  expect(created).not.toHaveProperty("passwordHash");
  const [row] = await t.db.select().from(engineers).where(eq(engineers.id, created.id));
  expect(await verifyPassword(row.passwordHash, "пароль-сидорова")).toBe(true);
  const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, created.id));
  expect(entry).toMatchObject({ action: "engineer.created", engineerId: admin.id });
});

test("занятый логин — 409", async () => {
  const input = createEngineerSchema.parse({ login: "sidorov", name: "Ещё", role: "engineer", password: "пароль-другой-1" });
  await expect(service.create(input, admin, null)).rejects.toMatchObject({ status: 409 });
});

test("короткий пароль и плохой логин не проходят схему", () => {
  expect(createEngineerSchema.safeParse({ login: "ab", name: "X", role: "engineer", password: "пароль-норм-1" }).success).toBe(false);
  expect(createEngineerSchema.safeParse({ login: "good", name: "X", role: "engineer", password: "short" }).success).toBe(false);
});

test("список по имени", async () => {
  expect((await service.list()).map((e) => e.login)).toEqual(["admin", "sidorov"]);
});

test("выключение обрывает входы", async () => {
  const id = await sidorovId();
  await t.db.insert(authSessions).values({ tokenHash: "h1", engineerId: id, expiresAt: new Date(Date.now() + 60_000) });
  expect((await service.update(id, { active: false }, admin, null)).active).toBe(false);
  expect(await t.db.select().from(authSessions).where(eq(authSessions.engineerId, id))).toHaveLength(0);
});

test("нельзя выключить себя или снять с себя админа", async () => {
  await expect(service.update(admin.id, { active: false }, admin, null)).rejects.toMatchObject({ status: 400 });
  await expect(service.update(admin.id, { role: "senior" }, admin, null)).rejects.toMatchObject({ status: 400 });
});

test("неизвестный инженер — 404", async () => {
  await expect(service.update(MISSING, { name: "X" }, admin, null)).rejects.toMatchObject({ status: 404 });
  await expect(service.resetPassword(MISSING, "пароль-новый-1", admin, null)).rejects.toMatchObject({ status: 404 });
});

test("смена пароля: новый подходит, входы оборваны", async () => {
  const id = await sidorovId();
  await t.db.insert(authSessions).values({ tokenHash: "h2", engineerId: id, expiresAt: new Date(Date.now() + 60_000) });
  await service.resetPassword(id, "совсем-новый-пароль", admin, null);
  const [row] = await t.db.select().from(engineers).where(eq(engineers.id, id));
  expect(await verifyPassword(row.passwordHash, "совсем-новый-пароль")).toBe(true);
  expect(await t.db.select().from(authSessions).where(eq(authSessions.engineerId, id))).toHaveLength(0);
});
```

- [ ] **Шаг 2: e2e-тест прав** `test/engineers.e2e.test.ts`:

```ts
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { hashPassword } from "../src/auth/password";
import { createApp } from "../src/create-app";
import { engineers } from "../src/db/schema";
import { createTestDb, type TestDb } from "./db";

let t: TestDb;
let app: INestApplication;
let adminCookie: string;
let engineerCookie: string;

async function loginAs(login: string, password: string): Promise<string> {
  const res = await request(app.getHttpServer()).post("/api/auth/login").send({ login, password }).expect(200);
  return String(res.headers["set-cookie"]?.[0] ?? "").split(";")[0];
}

beforeAll(async () => {
  t = await createTestDb();
  await t.db.insert(engineers).values([
    { login: "boss", name: "Админ", role: "admin", passwordHash: await hashPassword("пароль-босса-1") },
    { login: "worker", name: "Инженер", role: "engineer", passwordHash: await hashPassword("пароль-рабочий") },
  ]);
  app = await createApp(t.db, { DATABASE_URL: "postgres://u:u@localhost:5432/u", PORT: 1, COOKIE_SECURE: false }, { logger: false });
  adminCookie = await loginAs("boss", "пароль-босса-1");
  engineerCookie = await loginAs("worker", "пароль-рабочий");
});
afterAll(async () => {
  await app.close();
  await t.close();
});

test("инженер не видит список инженеров — 403", async () => {
  const res = await request(app.getHttpServer()).get("/api/engineers").set("Cookie", engineerCookie).expect(403);
  expect(res.body.error).toBe("Недостаточно прав");
});

test("админ создаёт, меняет и сбрасывает пароль", async () => {
  const server = app.getHttpServer();
  const created = await request(server)
    .post("/api/engineers")
    .set("Cookie", adminCookie)
    .send({ login: "novikov", name: "Новиков", role: "senior", password: "пароль-новикова" })
    .expect(201);
  const id = created.body.data.id as string;

  const updated = await request(server).patch(`/api/engineers/${id}`).set("Cookie", adminCookie).send({ role: "engineer" }).expect(200);
  expect(updated.body.data.role).toBe("engineer");

  await request(server).post(`/api/engineers/${id}/password`).set("Cookie", adminCookie).send({ password: "другой-пароль-1" }).expect(200);
  await loginAs("novikov", "другой-пароль-1");

  const list = await request(server).get("/api/engineers").set("Cookie", adminCookie).expect(200);
  expect(list.body.data.map((e: { login: string }) => e.login)).toContain("novikov");
});

test("неверный id и пустое изменение — 400", async () => {
  const server = app.getHttpServer();
  await request(server).patch("/api/engineers/not-a-uuid").set("Cookie", adminCookie).send({ name: "X" }).expect(400);
  const list = await request(server).get("/api/engineers").set("Cookie", adminCookie);
  const worker = list.body.data.find((e: { login: string }) => e.login === "worker");
  await request(server).patch(`/api/engineers/${worker.id}`).set("Cookie", adminCookie).send({}).expect(400);
});
```

- [ ] **Шаг 3:** `pnpm vitest run src/engineers test/engineers.e2e.test.ts` → FAIL.
- [ ] **Шаг 4: служба** `src/engineers/engineers.service.ts`:

```ts
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { CurrentEngineer } from "../auth/auth.service";
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN } from "../auth/password";
import { authSessions, engineers } from "../db/schema";
import { DB, type Db, type DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";

const roleSchema = z.enum(["engineer", "senior", "admin"]);
const passwordField = z.string().min(PASSWORD_MIN, `Пароль — не короче ${PASSWORD_MIN} символов`).max(PASSWORD_MAX);

export const createEngineerSchema = z.object({
  login: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,64}$/, "Логин: 3–64 символа, латиница, цифры, точка, дефис, подчёркивание"),
  name: z.string().trim().min(1).max(120),
  role: roleSchema,
  password: passwordField,
});
export type CreateEngineerInput = z.infer<typeof createEngineerSchema>;

export const updateEngineerSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    role: roleSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), "Нечего менять");
export type UpdateEngineerInput = z.infer<typeof updateEngineerSchema>;

export const passwordSchema = z.object({ password: passwordField });

export interface EngineerView {
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly role: CurrentEngineer["role"];
  readonly active: boolean;
  readonly createdAt: string;
}

type EngineerRow = typeof engineers.$inferSelect;

function toView(row: EngineerRow): EngineerView {
  return { id: row.id, login: row.login, name: row.name, role: row.role, active: row.active, createdAt: row.createdAt.toISOString() };
}

/** Обрывает все входы инженера (после выключения или смены пароля). */
function dropSessions(tx: DbOrTx, engineerId: string) {
  return tx.delete(authSessions).where(eq(authSessions.engineerId, engineerId));
}

@Injectable()
export class EngineersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(): Promise<EngineerView[]> {
    const rows = await this.db.select().from(engineers).orderBy(asc(engineers.name));
    return rows.map(toView);
  }

  /** actor = null — создание командой create-admin на сервере. */
  async create(input: CreateEngineerInput, actor: CurrentEngineer | null, ip: string | null): Promise<EngineerView> {
    const passwordHash = await hashPassword(input.password);
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(engineers)
        .values({ login: input.login, name: input.name, role: input.role, passwordHash })
        .onConflictDoNothing({ target: engineers.login })
        .returning();
      if (row === undefined) throw new ConflictException(`Логин «${input.login}» уже занят`);
      await appendJournal(tx, {
        engineerId: actor?.id ?? null,
        action: "engineer.created",
        targetType: "engineer",
        targetId: row.id,
        details: { login: row.login, role: row.role, by: actor === null ? "cli" : "console" },
        ip,
      });
      return toView(row);
    });
  }

  async update(id: string, input: UpdateEngineerInput, actor: CurrentEngineer, ip: string | null): Promise<EngineerView> {
    const losesAdmin = input.active === false || (input.role !== undefined && input.role !== "admin");
    if (id === actor.id && losesAdmin) throw new BadRequestException("Нельзя выключить себя или снять с себя роль администратора");
    return this.db.transaction(async (tx) => {
      const [row] = await tx.update(engineers).set(input).where(eq(engineers.id, id)).returning();
      if (row === undefined) throw new NotFoundException("Инженер не найден");
      if (input.active === false) await dropSessions(tx, id);
      await appendJournal(tx, { engineerId: actor.id, action: "engineer.updated", targetType: "engineer", targetId: id, details: { changes: input }, ip });
      return toView(row);
    });
  }

  async resetPassword(id: string, password: string, actor: CurrentEngineer, ip: string | null): Promise<void> {
    const passwordHash = await hashPassword(password);
    await this.db.transaction(async (tx) => {
      const [row] = await tx.update(engineers).set({ passwordHash }).where(eq(engineers.id, id)).returning({ id: engineers.id });
      if (row === undefined) throw new NotFoundException("Инженер не найден");
      await dropSessions(tx, id);
      await appendJournal(tx, { engineerId: actor.id, action: "engineer.password_reset", targetType: "engineer", targetId: id, ip });
    });
  }
}
```

- [ ] **Шаг 5: контроллер** `src/engineers/engineers.controller.ts`:

```ts
import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import type { CurrentEngineer as Engineer } from "../auth/auth.service";
import { type AuthedRequest, CurrentEngineer, Requires } from "../auth/decorators";
import { ok, ZodPipe } from "../common/api";
import {
  type CreateEngineerInput,
  createEngineerSchema,
  EngineersService,
  passwordSchema,
  type UpdateEngineerInput,
  updateEngineerSchema,
} from "./engineers.service";

const uuidPipe = new ParseUUIDPipe({ exceptionFactory: () => new BadRequestException("Неверный идентификатор") });

@Controller("engineers")
@Requires("manage-engineers")
export class EngineersController {
  constructor(private readonly engineers: EngineersService) {}

  @Get()
  async list() {
    return ok(await this.engineers.list());
  }

  @Post()
  async create(
    @Body(new ZodPipe(createEngineerSchema)) body: CreateEngineerInput,
    @CurrentEngineer() actor: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.engineers.create(body, actor, request.ip ?? null));
  }

  @Patch(":id")
  async update(
    @Param("id", uuidPipe) id: string,
    @Body(new ZodPipe(updateEngineerSchema)) body: UpdateEngineerInput,
    @CurrentEngineer() actor: Engineer,
    @Req() request: AuthedRequest,
  ) {
    return ok(await this.engineers.update(id, body, actor, request.ip ?? null));
  }

  @Post(":id/password")
  @HttpCode(200)
  async resetPassword(
    @Param("id", uuidPipe) id: string,
    @Body(new ZodPipe(passwordSchema)) body: { password: string },
    @CurrentEngineer() actor: Engineer,
    @Req() request: AuthedRequest,
  ) {
    await this.engineers.resetPassword(id, body.password, actor, request.ip ?? null);
    return ok(null);
  }
}
```

- [ ] **Шаг 6: подключить в `src/app.module.ts`:** импортировать `EngineersController` и `EngineersService`; `controllers: [HealthController, AuthController, EngineersController]`; в `providers` после `AuthService` добавить `EngineersService`.
- [ ] **Шаг 7:** `pnpm vitest run src/engineers test/engineers.e2e.test.ts` → passed.
- [ ] **Шаг 8: Коммит** — `git commit -m "feat: администратор заводит, меняет и выключает инженеров"`

---

### Задача 10: Запуск сервиса и create-admin

**Files:** Create `src/main.ts`, `src/cli/create-admin.ts` — тонкие обёртки над проверенным кодом (исключены из покрытия), проверяются запуском в шаге 3 и при выкладке (план 5).

- [ ] **Шаг 1:** `src/main.ts`

```ts
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { loadConfig } from "./config";
import { createApp } from "./create-app";
import * as schema from "./db/schema";

async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = new Pool({ connectionString: config.DATABASE_URL });
  const db = drizzle(pool, { schema });
  // Миграции при старте: база недоступна — сервис не запускается (fail-fast).
  await migrate(db, { migrationsFolder: "drizzle" });
  const app = await createApp(db, config);
  app.enableShutdownHooks();
  await app.listen(config.PORT, "0.0.0.0");
}

bootstrap().catch((error: unknown) => {
  console.error("Сервис не запустился:", error);
  process.exit(1);
});
```

- [ ] **Шаг 2:** `src/cli/create-admin.ts`

```ts
import { createInterface } from "node:readline";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { ZodError } from "zod";
import { loadConfig } from "../config";
import * as schema from "../db/schema";
import { createEngineerSchema, EngineersService } from "../engineers/engineers.service";

/** Спрашивает пароль, не показывая его на экране. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(question);
    // У readline нет штатного «тихого» режима: глушим эхо вводимых символов.
    (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = () => undefined;
    rl.question("", (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main(): Promise<void> {
  const [login, ...nameParts] = process.argv.slice(2);
  const name = nameParts.join(" ");
  if (!login || !name) {
    console.error("Использование: node dist/cli/create-admin.js <логин> <Имя Фамилия>");
    process.exit(2);
  }
  const password = await askHidden("Пароль: ");
  if (password !== (await askHidden("Повторите пароль: "))) {
    console.error("Пароли не совпали");
    process.exit(2);
  }

  const input = createEngineerSchema.parse({ login, name, role: "admin", password });
  const pool = new Pool({ connectionString: loadConfig(process.env).DATABASE_URL });
  try {
    const created = await new EngineersService(drizzle(pool, { schema })).create(input, null, null);
    console.log(`Готово: администратор ${created.login}`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof ZodError ? error.issues.map((issue) => issue.message).join("\n") : error instanceof Error ? error.message : error);
  process.exit(1);
});
```

- [ ] **Шаг 3:** `pnpm typecheck`, затем `pnpm build` → без ошибок, есть `dist/main.js` и `dist/cli/create-admin.js`. `node dist/main.js` без `DATABASE_URL` → «Сервис не запустился: … DATABASE_URL», код выхода 1.
- [ ] **Шаг 4: Коммит** — `git commit -m "feat: запуск remote-service с миграциями и команда create-admin"`

---

### Задача 11: Покрытие, ревью, итог

- [ ] **Шаг 1:** `pnpm coverage` → всё passed, пороги 80% выполнены. Не прошло — дописать тест на непокрытую ветку, порог не снижать.
- [ ] **Шаг 2:** ревью агентами `ecc:typescript-reviewer` и `ecc:security-reviewer` по `services/remote-service`; критичное и важное исправить (сначала тест, ловящий проблему).
- [ ] **Шаг 3:** проверка на секреты: `git status` и `git diff` — нет `.env`, адресов, паролей; в `.env.example` только заглушки.
- [ ] **Шаг 4:** в `docs/plan-stage-1.md`, раздел «Состояние», строка: «remote-service: каркас, база инженеров и журнал, вход — готовы (план 1 из 5)».
- [ ] **Шаг 5: Коммит** — `git commit -m "docs: состояние — готов вход в remote-service"`
