import type { CurrentEngineer } from "../src/auth/auth.service";
import type { Role } from "../src/auth/roles";
import { accessRules, devices, engineers, organizations } from "../src/db/schema";
import type { Clock, Db } from "../src/db/types";
import { DEFAULT_RULES, type Rules } from "../src/rules/rules";

/** Часы, которые тест двигает сам. */
export interface TestClock extends Clock {
  set(at: Date): void;
  advance(ms: number): void;
}

export function testClock(start: Date): TestClock {
  let current = start;
  return {
    now: () => current,
    set: (at) => {
      current = at;
    },
    advance: (ms) => {
      current = new Date(current.getTime() + ms);
    },
  };
}

export async function addEngineer(db: Db, login: string, name: string, role: Role = "engineer"): Promise<CurrentEngineer> {
  const [row] = await db.insert(engineers).values({ login, name, role, passwordHash: "не-используется" }).returning();
  return { id: row.id, login: row.login, name: row.name, role: row.role, source: row.source };
}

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

/** Клиент; `rules` — свои правила (не указанное — как по умолчанию), без них действуют общие. */
export async function addOrganization(db: Db, name: string, rules?: Partial<Rules>): Promise<string> {
  const [row] = await db.insert(organizations).values({ name }).returning({ id: organizations.id });
  if (rules !== undefined) await db.insert(accessRules).values({ ...DEFAULT_RULES, ...rules, organizationId: row.id });
  return row.id;
}

export async function addDevice(
  db: Db,
  engineId: string,
  name: string,
  organizationId: string | null,
  kind: "workstation" | "server" = "workstation",
): Promise<string> {
  const [row] = await db.insert(devices).values({ engineId, name, organizationId, kind }).returning({ id: devices.id });
  return row.id;
}
