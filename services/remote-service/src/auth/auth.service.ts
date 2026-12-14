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
    @Inject(LoginLimiter) private readonly limiter: LoginLimiter,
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
