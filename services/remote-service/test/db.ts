import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/db/schema";
import type { Db } from "../src/db/types";
import { DEFAULT_RULES } from "../src/rules/rules";

// ESM-сборка drizzle-kit/api внутри vitest падает на «Dynamic require of fs»,
// поэтому берём CommonJS-сборку через require.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pushSchema } = require("drizzle-kit/api") as typeof import("drizzle-kit/api");

export interface TestDb {
  readonly db: Db;
  close(): Promise<void>;
}

/** PGlite — только ESM, а пакет сервиса — CommonJS: подключаем через import(). */
export async function newPglite() {
  const { PGlite } = await import("@electric-sql/pglite");
  return new PGlite();
}

const JOURNAL_GUARD =path.resolve(__dirname, "../src/db/sql/journal-guard.sql");

/** Запрет правки журнала — тот же текст, что в ручной миграции, без разделителей drizzle-kit. */
async function applyJournalGuard(db: Db): Promise<void> {
  const text = await readFile(JOURNAL_GUARD, "utf8");
  for (const statement of text.split("--> statement-breakpoint")) {
    if (statement.trim() !== "") await db.execute(sql.raw(statement));
  }
}

/**
 * Чистая база в памяти — на каждый файл тестов своя.
 * Таблицы создаются из ТЕКУЩЕЙ схемы (src/db/schema), а не из папки миграций:
 * ветки не коммитят миграции, общий набор собирается после слияния.
 */
export async function createTestDb(): Promise<TestDb> {
  const client = await newPglite();
  const db = drizzle(client, { schema });
  const { apply } = await pushSchema(schema, db as never);
  await apply();
  await applyJournalGuard(db);
  // В боевой базе эту строку создаёт миграция 0005; pushSchema миграции не применяет.
  await db.insert(schema.integrationState).values({ id: 1 });
  // Общие правила доступа — их создаёт миграция 0010.
  await db.insert(schema.accessRules).values(DEFAULT_RULES);
  return { db, close: () => client.close() };
}
