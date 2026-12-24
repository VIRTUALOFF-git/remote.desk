import { Inject, Injectable, NotFoundException } from "@nestjs/common";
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
  /** Действующие правила. */
  readonly rules: Rules;
}

export interface RulesOverview {
  readonly defaults: Rules;
  readonly organizations: readonly OrganizationRules[];
}

/** Правила доступа: общие и свои у клиентов. Изменение и запись журнала — в одной транзакции. */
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
      organizations: rows.map((row) => ({ ...row, own: set.own.has(row.id), rules: rulesFor(set, row.id) })),
    };
  }

  async setDefaults(rules: Rules, actor: Actor): Promise<Rules> {
    return this.db.transaction(async (tx) => {
      const shared = isNull(accessRules.organizationId);
      // Блокируем строку: «было» в журнале должно совпасть с тем, что меняем.
      await tx.select({ id: accessRules.id }).from(accessRules).where(shared).for("update");
      const { defaults } = await loadRuleSet(tx);
      if (sameRules(defaults, rules)) return defaults;
      await tx.update(accessRules).set(this.values(rules, actor)).where(shared);
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "rules.updated",
        targetType: "rules",
        targetId: "default",
        details: { from: defaults, to: rules },
        ip: actor.ip,
      });
      return rules;
    });
  }

  async setOwn(organizationId: string, rules: Rules, actor: Actor): Promise<OrganizationRules> {
    return this.db.transaction(async (tx) => {
      const { id, name } = await this.lockOrganization(tx, organizationId);
      const set = await loadRuleSet(tx);
      const own = set.own.get(id);
      const saved = { id, name, own: true, rules };
      if (own !== undefined && sameRules(own, rules)) return saved;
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
      return saved;
    });
  }

  /** Вернуть клиенту общие правила; своих не было — без изменений и без записи. */
  async resetOwn(organizationId: string, actor: Actor): Promise<OrganizationRules> {
    return this.db.transaction(async (tx) => {
      const { id, name } = await this.lockOrganization(tx, organizationId);
      const { defaults, own } = await loadRuleSet(tx);
      const current = own.get(id);
      if (current !== undefined) {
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
      return { id, name, own: false, rules: defaults };
    });
  }

  private values(rules: Rules, actor: Actor) {
    return { ...rules, updatedAt: this.clock.now(), updatedBy: actor.engineerId };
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
