import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, eq, isNull } from "drizzle-orm";
import { accessRules, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db, type DbOrTx } from "../db/types";
import type { Actor } from "../devices/organizations.service";
import { appendJournal } from "../journal/journal";
import { type Rules, sameRules } from "./rules";
import { deleteOwnRules, loadRuleSet, rulesFor } from "./rules.store";

export interface OrganizationRules {
  readonly id: string;
  readonly name: string;
  /** Свои правила; false — действуют общие. */
  readonly own: boolean;
  /** Версия своих правил; null — своих нет. */
  readonly version: string | null;
  /** Действующие правила. */
  readonly rules: Rules;
}

export interface VersionedRules {
  readonly rules: Rules;
  readonly version: string;
}

/** Что видел администратор, когда правил клиента. */
export interface SeenRules {
  /** Версия своих правил; null — своих ещё не было. */
  readonly version: string | null;
  /** Версия общих правил, на которых построена форма: обязательна, когда своих не было. */
  readonly defaultsVersion?: string;
}

/** Правила поменялись с тех пор, как их прочитали: консоль по коду перечитывает их. */
function requireSameVersion(expected: string | null, actual: string | null): void {
  if (expected === actual) return;
  throw new ConflictException({ message: "Правила уже изменил другой администратор", code: "rules-changed" });
}

export interface RulesOverview {
  readonly defaults: Rules;
  readonly defaultsVersion: string;
  readonly organizations: readonly OrganizationRules[];
}

/**
 * Правила доступа: общие и свои у клиентов. Изменение и запись журнала — в одной транзакции.
 * Порядок блокировок во всех операциях один: клиент → общая строка → своя строка клиента.
 */
@Injectable()
export class RulesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async overview(): Promise<RulesOverview> {
    const set = await loadRuleSet(this.db);
    const rows = await this.db
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(and(isNull(organizations.deletedAt), eq(organizations.archived, false)))
      .orderBy(asc(organizations.name));
    return {
      defaults: set.defaults,
      defaultsVersion: set.defaultsVersion,
      organizations: rows.map((row) => ({ ...row, own: set.own.has(row.id), version: set.ownVersions.get(row.id) ?? null, rules: rulesFor(set, row.id) })),
    };
  }

  async setDefaults(rules: Rules, version: string, actor: Actor): Promise<VersionedRules> {
    return this.db.transaction(async (tx) => {
      const shared = isNull(accessRules.organizationId);
      // Блокируем строку: «было» в журнале должно совпасть с тем, что меняем.
      await this.lockDefaults(tx, "update");
      const { defaults, defaultsVersion } = await loadRuleSet(tx);
      requireSameVersion(version, defaultsVersion);
      if (sameRules(defaults, rules)) return { rules: defaults, version };
      const values = this.values(rules, actor);
      await tx.update(accessRules).set(values).where(shared);
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "rules.updated",
        targetType: "rules",
        targetId: "default",
        details: { from: defaults, to: rules },
        ip: actor.ip,
      });
      return { rules, version: values.version };
    });
  }

  /**
   * Своих правил ещё не было — сверяем и общие: форма построена на них, и устаревшая
   * молча отменила бы для клиента их ужесточение.
   */
  async setOwn(organizationId: string, rules: Rules, seen: SeenRules, actor: Actor): Promise<OrganizationRules> {
    return this.db.transaction(async (tx) => {
      const { id, name } = await this.lockOrganization(tx, organizationId);
      await this.lockDefaults(tx, "share");
      const set = await loadRuleSet(tx);
      const own = set.own.get(id);
      requireSameVersion(seen.version, set.ownVersions.get(id) ?? null);
      if (own === undefined) requireSameVersion(seen.defaultsVersion ?? null, set.defaultsVersion);
      if (own !== undefined && sameRules(own, rules)) return { id, name, own: true, version: seen.version, rules };
      const values = this.values(rules, actor);
      if (own === undefined) await tx.insert(accessRules).values({ ...values, organizationId: id });
      else await tx.update(accessRules).set(values).where(eq(accessRules.organizationId, id));
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "rules.updated",
        targetType: "organization",
        targetId: id,
        // «Было» — действовавшие правила; fromOwn: false — до этого клиент жил по общим.
        details: { name, fromOwn: own !== undefined, from: rulesFor(set, id), to: rules },
        ip: actor.ip,
      });
      return { id, name, own: true, version: values.version, rules };
    });
  }

  /** Вернуть клиенту общие правила; своих не было — без изменений и без записи. */
  async resetOwn(organizationId: string, version: string | null, actor: Actor): Promise<OrganizationRules> {
    return this.db.transaction(async (tx) => {
      const { id, name } = await this.lockOrganization(tx, organizationId);
      await this.lockDefaults(tx, "share");
      const { defaults, own, ownVersions } = await loadRuleSet(tx);
      const current = own.get(id);
      if (current !== undefined) {
        requireSameVersion(version, ownVersions.get(id) ?? null);
        await deleteOwnRules(tx, id);
        await appendJournal(tx, {
          engineerId: actor.engineerId,
          action: "rules.reset",
          targetType: "organization",
          targetId: id,
          details: { name, from: current, to: defaults },
          ip: actor.ip,
        });
      }
      return { id, name, own: false, version: null, rules: defaults };
    });
  }

  private values(rules: Rules, actor: Actor) {
    return { ...rules, version: randomUUID(), updatedAt: this.clock.now(), updatedBy: actor.engineerId };
  }

  /** Общая строка: share — пока сверяем с ней правила клиента, её никто не поменяет. */
  private async lockDefaults(tx: DbOrTx, mode: "update" | "share"): Promise<void> {
    await tx.select({ id: accessRules.id }).from(accessRules).where(isNull(accessRules.organizationId)).for(mode);
  }

  /** Блокировка клиента: два сохранения подряд и удаление клиента идут по очереди. */
  private async lockOrganization(tx: DbOrTx, id: string): Promise<{ id: string; name: string }> {
    const [row] = await tx
      .select({ id: organizations.id, name: organizations.name })
      .from(organizations)
      .where(and(eq(organizations.id, id), isNull(organizations.deletedAt)))
      .for("update");
    if (row === undefined) throw new NotFoundException("Организация не найдена");
    return row;
  }
}
