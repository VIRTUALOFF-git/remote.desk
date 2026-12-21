import { createHash } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { and, eq, isNull } from "drizzle-orm";
import request from "supertest";
import type { AppConfig } from "../src/config";
import { createApp } from "../src/create-app";
import { integrationState, organizations } from "../src/db/schema";
import type { Clock, Db } from "../src/db/types";
import { testConfig } from "./config";
import { createTestDb, type TestDb } from "./db";

/** Общее для сквозных тестов раздела деска: ключ-заглушка, часы, своё приложение. */
export const NOW = new Date("2026-12-20T10:00:00Z");
export const KEY = "desk-key-for-tests-0123456789abcdef0123456789";
export const HASH = createHash("sha256").update(KEY).digest("hex");

export interface Harness {
  readonly t: TestDb;
  readonly app: INestApplication;
  close(): Promise<void>;
}

/** Отдельное приложение со своей базой: тесты не зависят от порядка и чужих данных. Часы можно подменить. */
export async function startApp(
  overrides: Partial<AppConfig> = { DESK_INTEGRATION_KEY_HASH: HASH },
  clock: Clock = { now: () => NOW },
): Promise<Harness> {
  const db = await createTestDb();
  const nest = await createApp(db.db, testConfig({ COOKIE_SECURE: false, ...overrides }), { logger: false, clock });
  return {
    t: db,
    app: nest,
    close: async () => {
      await nest.close();
      await db.close();
    },
  };
}

/** Запросы переходника деска (с ключом интеграции). */
export function deskClient(target: () => INestApplication) {
  const auth = (r: request.Test) => r.set("Authorization", `Bearer ${KEY}`);
  return {
    put: (url: string, body: object) => auth(request(target().getHttpServer()).put(url)).send(body),
    post: (url: string, body: object) => auth(request(target().getHttpServer()).post(url)).send(body),
    get: (url: string) => auth(request(target().getHttpServer()).get(url)),
  };
}

/** Включает связку прямо в базе (без администратора). */
export async function enableDirectly(db: Db): Promise<void> {
  await db.update(integrationState).set({ enabled: true, enabledAt: NOW }).where(eq(integrationState.id, 1));
}

export async function liveDeskCount(db: Db): Promise<number> {
  const rows = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(and(eq(organizations.source, "service-desk"), isNull(organizations.deletedAt)));
  return rows.length;
}
