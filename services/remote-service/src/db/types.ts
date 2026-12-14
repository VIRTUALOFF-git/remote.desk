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
