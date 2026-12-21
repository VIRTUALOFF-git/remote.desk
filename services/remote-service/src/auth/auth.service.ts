import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { authSessions, engineers, integrationState } from "../db/schema";
import { CLOCK, DB, type Clock, type Db, type DbOrTx } from "../db/types";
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
  /** Откуда учётка: своя Remote или из Service Desk (время в заявку списывается только у второй). */
  readonly source: "own" | "service-desk";
}

export type LoginResult =
  | { readonly ok: true; readonly token: string; readonly engineer: CurrentEngineer }
  | { readonly ok: false; readonly reason: "invalid" | "blocked" };

type EngineerRow = typeof engineers.$inferSelect;

export function normalizeLogin(login: string): string {
  return login.trim().toLowerCase();
}

/** Логин для журнала: только если похож на логин — иначе это может быть пароль, введённый не в то поле. */
const LOGIN_SHAPE = /^[a-z0-9._-]{1,64}$/;
export function journalLogin(login: string): string {
  return LOGIN_SHAPE.test(login) ? login : "<не логин>";
}

export function toCurrent(row: EngineerRow): CurrentEngineer {
  return { id: row.id, login: row.login, name: row.name, role: row.role, source: row.source };
}

/** Открывает вход инженера: в базе — только хеш токена. Токен уходит в cookie. */
export async function openSession(tx: DbOrTx, engineerId: string, now: Date): Promise<string> {
  const token = newToken();
  await tx.insert(authSessions).values({
    tokenHash: hashToken(token),
    engineerId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
  });
  return token;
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
    @Inject(LoginLimiter) private readonly limiter: LoginLimiter,
  ) {}

  async login(rawLogin: string, password: string, ip: string | null): Promise<LoginResult> {
    const login = normalizeLogin(rawLogin);
    const loginKey = `login:${login}`;
    const keys = [loginKey, `ip:${ip ?? "unknown"}`];
    // Попытка занимается до первого await: параллельные запросы не проскочат лимит.
    const ticket = this.limiter.attempt(keys);
    if (ticket === null) {
      // Во время блока — одна запись в журнал за окно, а не на каждый запрос.
      if (this.limiter.firstBlockNotice(loginKey)) await this.recordFailure(null, login, "blocked", ip);
      return { ok: false, reason: "blocked" };
    }

    const [row] = await this.db.select().from(engineers).where(eq(engineers.login, login)).limit(1);
    // У учётки из деска пароля нет: проверяем пустышку и отвечаем как на неверный пароль.
    const passwordOk = await verifyPassword(row?.passwordHash ?? (await getDummyHash()), password);
    if (row === undefined || !row.active || row.source !== "own" || !passwordOk) {
      await this.recordFailure(row?.id ?? null, login, row?.active === false ? "inactive" : "invalid", ip);
      return { ok: false, reason: "invalid" };
    }

    // Удачная попытка не копится против адреса; счётчик логина сбрасывается целиком.
    this.limiter.forgive(keys, ticket);
    this.limiter.reset([loginKey]);
    const token = await this.db.transaction(async (tx) => {
      const opened = await openSession(tx, row.id, this.clock.now());
      await appendJournal(tx, { engineerId: row.id, action: "auth.login", ip });
      return opened;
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
    if (row.session.expiresAt <= now || !row.engineer.active || !(await this.deskLinkAllows(row.engineer))) {
      await this.db.delete(authSessions).where(eq(authSessions.id, row.session.id));
      return null;
    }
    await this.db
      .update(authSessions)
      .set({ lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_IDLE_MS) })
      .where(eq(authSessions.id, row.session.id));
    return toCurrent(row.engineer);
  }

  /** Учётки из деска работают, только пока связка включена. Для своих учёток — без запроса. */
  private async deskLinkAllows(engineer: EngineerRow): Promise<boolean> {
    if (engineer.source !== "service-desk") return true;
    const [state] = await this.db.select({ enabled: integrationState.enabled }).from(integrationState).where(eq(integrationState.id, 1));
    return state?.enabled === true;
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
      targetId: journalLogin(login),
      details: { reason },
      ip,
    });
  }
}
