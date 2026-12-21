import type { CurrentEngineer } from "../src/auth/auth.service";
import type { Role } from "../src/auth/roles";
import { devices, engineers, organizations } from "../src/db/schema";
import type { Clock, Db } from "../src/db/types";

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

export async function addOrganization(
  db: Db,
  name: string,
  consentMode: "always" | "unattended-servers" = "always",
): Promise<string> {
  const [row] = await db.insert(organizations).values({ name, consentMode }).returning({ id: organizations.id });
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
