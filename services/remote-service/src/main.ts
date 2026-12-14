import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { type AppConfig, loadConfig, migrationUrl } from "./config";
import { createApp } from "./create-app";
import * as schema from "./db/schema";

const MIGRATIONS_FOLDER = path.resolve(__dirname, "../drizzle");

/**
 * Миграции при старте: база недоступна — сервис не запускается (fail-fast).
 * Если задан MIGRATION_DATABASE_URL, миграции идут под владельцем таблиц
 * отдельным соединением, которое сразу закрывается.
 */
async function runMigrations(config: AppConfig, servicePool: Pool): Promise<void> {
  const url = migrationUrl(config);
  if (url === config.DATABASE_URL) {
    await migrate(drizzle(servicePool, { schema }), { migrationsFolder: MIGRATIONS_FOLDER });
    return;
  }
  const ownerPool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(ownerPool, { schema }), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await ownerPool.end();
  }
}

async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  const pool = new Pool({ connectionString: config.DATABASE_URL });
  // Обрыв простаивающего соединения с базой не должен ронять процесс: пул откроет новое.
  pool.on("error", (error) => console.error("База: соединение оборвалось:", error.message));
  await runMigrations(config, pool);
  const app = await createApp(drizzle(pool, { schema }), config);
  app.enableShutdownHooks();
  process.once("beforeExit", () => void pool.end());
  await app.listen(config.PORT, "0.0.0.0");
}

bootstrap().catch((error: unknown) => {
  console.error("Сервис не запустился:", error);
  process.exit(1);
});
