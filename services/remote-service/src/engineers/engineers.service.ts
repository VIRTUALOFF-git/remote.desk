import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { CurrentEngineer } from "../auth/auth.service";
import { hashPassword, PASSWORD_MAX, PASSWORD_MIN } from "../auth/password";
import { authSessions, engineers } from "../db/schema";
import { DB, type Db, type DbOrTx } from "../db/types";
import { appendJournal } from "../journal/journal";

const roleSchema = z.enum(["engineer", "senior", "admin"]);
const nameField = z.string().trim().min(1, "Имя не может быть пустым").max(120);
const passwordField = z.string().min(PASSWORD_MIN, `Пароль — не короче ${PASSWORD_MIN} символов`).max(PASSWORD_MAX);

export const createEngineerSchema = z.object({
  login: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,64}$/, "Логин: 3–64 символа, латиница, цифры, точка, дефис, подчёркивание"),
  name: nameField,
  role: roleSchema,
  password: passwordField,
});
export type CreateEngineerInput = z.infer<typeof createEngineerSchema>;

export const updateEngineerSchema = z
  .object({
    name: nameField.optional(),
    role: roleSchema.optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), "Нечего менять");
export type UpdateEngineerInput = z.infer<typeof updateEngineerSchema>;

export const passwordSchema = z.object({ password: passwordField });

export interface EngineerView {
  readonly id: string;
  readonly login: string;
  readonly name: string;
  readonly role: CurrentEngineer["role"];
  readonly active: boolean;
  /** own — своя учётка Remote; service-desk — из деска, меняется только там. */
  readonly source: EngineerRow["source"];
  readonly createdAt: string;
}

type EngineerRow = typeof engineers.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function toView(row: EngineerRow): EngineerView {
  return {
    id: row.id,
    login: row.login,
    name: row.name,
    role: row.role,
    active: row.active,
    source: row.source,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Изменение отнимает у инженера права администратора (выключение или другая роль). */
function removesAdmin(input: UpdateEngineerInput): boolean {
  return input.active === false || (input.role !== undefined && input.role !== "admin");
}

export const DESK_MANAGED = "Изменяется в Service Desk";

/** Обрывает все входы инженера (после выключения, смены пароля или роли). */
export function dropSessions(tx: DbOrTx, engineerId: string) {
  return tx.delete(authSessions).where(eq(authSessions.engineerId, engineerId));
}

/**
 * Не даёт оставить сервис без своего администратора: если цель — активный свой админ и
 * изменение отнимает у него права, нужен ещё хотя бы один активный свой админ. Админы из
 * деска не считаются: при недоступном деске у Remote должен остаться аварийный вход. Строки активных админов
 * блокируются до конца транзакции, поэтому два админа, одновременно понижающие друг друга,
 * не пройдут оба.
 */
async function ensureAnotherActiveAdmin(tx: Tx, targetId: string): Promise<void> {
  const admins = await tx
    .select({ id: engineers.id })
    .from(engineers)
    .where(and(eq(engineers.role, "admin"), eq(engineers.active, true), eq(engineers.source, "own")))
    .orderBy(asc(engineers.id))
    .for("update");
  const targetIsActiveAdmin = admins.some((row) => row.id === targetId);
  if (targetIsActiveAdmin && admins.length === 1) {
    throw new ConflictException("Нельзя выключить или понизить последнего активного администратора — сначала назначьте другого");
  }
}

/**
 * Учётку из деска в Remote менять нельзя: 409. Источник учётки не меняется никогда,
 * поэтому строку не блокируем (блокировки админов берёт ensureAnotherActiveAdmin).
 */
async function ensureOwnAccount(tx: Tx, id: string): Promise<void> {
  const [row] = await tx.select({ source: engineers.source }).from(engineers).where(eq(engineers.id, id));
  if (row === undefined) throw new NotFoundException("Инженер не найден");
  if (row.source !== "own") throw new ConflictException(DESK_MANAGED);
}

@Injectable()
export class EngineersService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(): Promise<EngineerView[]> {
    const rows = await this.db.select().from(engineers).orderBy(asc(engineers.name), asc(engineers.login));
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
    const losesAdmin = removesAdmin(input);
    if (id === actor.id && losesAdmin) throw new BadRequestException("Нельзя выключить себя или снять с себя роль администратора");
    return this.db.transaction(async (tx) => {
      await ensureOwnAccount(tx, id);
      if (losesAdmin) await ensureAnotherActiveAdmin(tx, id);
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
      await ensureOwnAccount(tx, id);
      const [row] = await tx.update(engineers).set({ passwordHash }).where(eq(engineers.id, id)).returning({ id: engineers.id });
      if (row === undefined) throw new NotFoundException("Инженер не найден");
      await dropSessions(tx, id);
      await appendJournal(tx, { engineerId: actor.id, action: "engineer.password_reset", targetType: "engineer", targetId: id, ip });
    });
  }
}
