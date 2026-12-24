import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, eq, gte, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import type { Role } from "../auth/roles";
import { deviceGroups, devices, organizations } from "../db/schema";
import { CLOCK, type Clock, DB, type Db } from "../db/types";
import { integrationEnabled } from "../desk-integration/integration.service";
import { appendJournal } from "../journal/journal";
import { effectiveRules, loadRuleSet, rulesFor } from "../rules/rules.store";
import { ORGANIZATION_LOCKED, requirePolicies } from "./device-protection";
import { conflictOnDeadlock, isUniqueViolation } from "./db-errors";
import { removeOrganization } from "./organization-removal";
import { type Counts, type GroupView, isProtected, NO_COUNTS, onlineSince, type OrganizationView, toOrganizationView } from "./views";

export interface Actor {
  readonly engineerId: string;
  readonly role: Role;
  readonly ip: string | null;
}

export interface OrganizationChanges {
  readonly name?: string;
  readonly archived?: boolean;
}

const ORG_NOT_FOUND = "Организация не найдена";
const MANAGED_BY_DESK = "Клиент из Service Desk: название и удаление меняются там";
const CREATE_IN_DESK = "Связка с Service Desk включена: новых клиентов заводят в Service Desk";
const GROUP_NOT_FOUND = "Группа не найдена";
/** Организация с этим id, если она не удалена. */
const liveOrganization = (id: string): SQL => and(eq(organizations.id, id), isNull(organizations.deletedAt)) as SQL;

const groupExists = (name: string) => `Группа «${name}» в этой организации уже есть`;

/** Организации и группы устройств. Каждое изменение — в журнал в той же транзакции. */
@Injectable()
export class OrganizationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<OrganizationView[]> {
    const rows = await this.db.select().from(organizations).where(isNull(organizations.deletedAt)).orderBy(asc(organizations.name));
    const counts = await this.organizationCounts();
    const rules = await loadRuleSet(this.db);
    return rows.map((row) => toOrganizationView(row, counts.get(row.id) ?? NO_COUNTS, rulesFor(rules, row.id), rules.own.has(row.id)));
  }

  async create(name: string, actor: Actor): Promise<OrganizationView> {
    if (await integrationEnabled(this.db)) throw new ConflictException(CREATE_IN_DESK);
    const row = await this.db.transaction(async (tx) => {
      const [created] = await tx.insert(organizations).values({ name }).returning();
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "organization.created",
        targetType: "organization",
        targetId: created.id,
        details: { name },
        ip: actor.ip,
      });
      return created;
    });
    return toOrganizationView(row, NO_COUNTS, await effectiveRules(this.db, row.id), false);
  }

  async update(id: string, changes: OrganizationChanges, actor: Actor): Promise<OrganizationView> {
    const row = await conflictOnDeadlock(() => this.updateInTx(id, changes, actor));
    const counts = await this.organizationCounts(id);
    const rules = await loadRuleSet(this.db);
    return toOrganizationView(row, counts.get(id) ?? NO_COUNTS, rulesFor(rules, id), rules.own.has(id));
  }

  private updateInTx(id: string, changes: OrganizationChanges, actor: Actor): Promise<typeof organizations.$inferSelect> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(organizations).where(liveOrganization(id)).for("update").limit(1);
      if (current === undefined) throw new NotFoundException(ORG_NOT_FOUND);
      if (current.source === "service-desk" && (changes.name !== undefined || changes.archived !== undefined)) {
        throw new ConflictException(MANAGED_BY_DESK);
      }
      const [updated] = await tx.update(organizations).set(changes).where(eq(organizations.id, id)).returning();
      await appendJournal(tx, {
        engineerId: actor.engineerId,
        action: "organization.updated",
        targetType: "organization",
        targetId: id,
        details: { ...changes },
        ip: actor.ip,
      });
      return updated;
    });
  }

  /**
   * Удаление клиента: его компьютеры уходят в «Неразобранные» (без группы), сам он пропадает из списков.
   * Удалённые раньше ПК остаются привязаны — так история их сеансов сохраняет название клиента.
   * Клиента со своими правилами или защищёнными ПК удаляет только администратор: иначе это обход правил.
   */
  async remove(id: string, actor: Actor): Promise<{ id: string; devices: number }> {
    return conflictOnDeadlock(() => this.removeInTx(id, actor));
  }

  private removeInTx(id: string, actor: Actor): Promise<{ id: string; devices: number }> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(organizations).where(liveOrganization(id)).for("update").limit(1);
      if (current === undefined) throw new NotFoundException(ORG_NOT_FOUND);
      if (current.source === "service-desk") throw new ConflictException(MANAGED_BY_DESK);
      const rules = await loadRuleSet(tx);
      // Тот же порядок блокировок, что в removeOrganization: клиент → все его живые ПК.
      const own = await tx
        .select({ kind: devices.kind, consentOverride: devices.consentOverride })
        .from(devices)
        .where(and(eq(devices.organizationId, id), isNull(devices.deletedAt)))
        .for("update");
      const locked = rules.own.has(id) || own.some((device) => isProtected(device, rulesFor(rules, id)));
      requirePolicies(actor, locked, ORGANIZATION_LOCKED);
      const moved = await removeOrganization(tx, current, this.clock.now(), actor);
      return { id, devices: moved };
    });
  }

  async listGroups(organizationId: string): Promise<GroupView[]> {
    await this.requireOrganization(organizationId);
    const rows = await this.db
      .select({
        id: deviceGroups.id,
        organizationId: deviceGroups.organizationId,
        name: deviceGroups.name,
        devices: count(devices.id),
      })
      .from(deviceGroups)
      .leftJoin(devices, and(eq(devices.groupId, deviceGroups.id), isNull(devices.deletedAt)))
      .where(eq(deviceGroups.organizationId, organizationId))
      .groupBy(deviceGroups.id)
      .orderBy(asc(deviceGroups.name));
    return rows;
  }

  async createGroup(organizationId: string, name: string, actor: Actor): Promise<GroupView> {
    await this.requireOrganization(organizationId);
    const row = await this.uniqueGroupName(name, () =>
      this.db.transaction(async (tx) => {
        const [created] = await tx.insert(deviceGroups).values({ organizationId, name }).returning();
        await appendJournal(tx, {
          engineerId: actor.engineerId,
          action: "group.created",
          targetType: "group",
          targetId: created.id,
          details: { organizationId, name },
          ip: actor.ip,
        });
        return created;
      }),
    );
    return { ...row, devices: 0 };
  }

  async renameGroup(id: string, name: string, actor: Actor): Promise<GroupView> {
    const row = await this.uniqueGroupName(name, () =>
      this.db.transaction(async (tx) => {
        // Группы удалённой организации не правим.
        const [group] = await tx
          .select({ id: deviceGroups.id })
          .from(deviceGroups)
          .innerJoin(organizations, eq(organizations.id, deviceGroups.organizationId))
          .where(and(eq(deviceGroups.id, id), isNull(organizations.deletedAt)));
        if (group === undefined) throw new NotFoundException(GROUP_NOT_FOUND);
        const [updated] = await tx.update(deviceGroups).set({ name }).where(eq(deviceGroups.id, id)).returning();
        if (updated === undefined) throw new NotFoundException(GROUP_NOT_FOUND);
        await appendJournal(tx, {
          engineerId: actor.engineerId,
          action: "group.updated",
          targetType: "group",
          targetId: id,
          details: { name },
          ip: actor.ip,
        });
        return updated;
      }),
    );
    const [{ value }] = await this.db
      .select({ value: count() })
      .from(devices)
      .where(and(eq(devices.groupId, id), isNull(devices.deletedAt)));
    return { ...row, devices: value };
  }

  async requireOrganization(id: string): Promise<typeof organizations.$inferSelect> {
    const [row] = await this.db.select().from(organizations).where(liveOrganization(id)).limit(1);
    if (row === undefined) throw new NotFoundException(ORG_NOT_FOUND);
    return row;
  }

  private async uniqueGroupName<T>(name: string, action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(groupExists(name));
      throw error;
    }
  }

  /** Сколько устройств и сколько из них в сети — по организациям (одна выборка на всех). */
  private async organizationCounts(onlyId?: string): Promise<Map<string, Counts>> {
    const since = onlineSince(this.clock.now());
    const rows = await this.db
      .select({
        organizationId: devices.organizationId,
        devices: count(),
        online: count(sql`case when ${gte(devices.lastSeenAt, since)} then 1 end`),
        locked: count(sql`case when ${devices.kind} = 'server' or ${devices.consentOverride} = 'ask' then 1 end`),
        inheriting: count(sql`case when ${devices.kind} <> 'server' and ${devices.consentOverride} = 'inherit' then 1 end`),
      })
      .from(devices)
      .where(
        and(
          isNull(devices.deletedAt),
          onlyId === undefined ? isNotNull(devices.organizationId) : eq(devices.organizationId, onlyId),
        ),
      )
      .groupBy(devices.organizationId);
    return new Map(rows.map(({ organizationId, ...counts }) => [organizationId as string, counts]));
  }
}
