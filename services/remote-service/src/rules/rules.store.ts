import { eq, isNull, or } from "drizzle-orm";
import { accessRules } from "../db/schema";
import type { DbOrTx } from "../db/types";
import type { Rules } from "./rules";

/** Все правила разом: общие и свои по id клиента. */
export interface RuleSet {
  readonly defaults: Rules;
  readonly own: ReadonlyMap<string, Rules>;
  /** Версии строк: общей и своих по id клиента. */
  readonly defaultsVersion: string;
  readonly ownVersions: ReadonlyMap<string, string>;
}

const columns = {
  organizationId: accessRules.organizationId,
  askConsent: accessRules.askConsent,
  serversUnattended: accessRules.serversUnattended,
  serverTicketRequired: accessRules.serverTicketRequired,
  filesAllowed: accessRules.filesAllowed,
  workHours: accessRules.workHours,
  version: accessRules.version,
};

type RulesRow = Rules & { readonly organizationId: string | null; readonly version: string };

const toRules = ({ askConsent, serversUnattended, serverTicketRequired, filesAllowed, workHours }: Rules): Rules => ({
  askConsent,
  serversUnattended,
  serverTicketRequired,
  filesAllowed,
  workHours,
});

function toRuleSet(rows: readonly RulesRow[]): RuleSet {
  const defaults = rows.find((row) => row.organizationId === null);
  // Строку создаёт миграция 0010 и никто не удаляет: без неё нельзя решать, кого пускать.
  if (defaults === undefined) throw new Error("В базе нет общих правил доступа (access_rules)");
  const own = rows.flatMap((row) => (row.organizationId === null ? [] : [{ ...row, id: row.organizationId }]));
  return {
    defaults: toRules(defaults),
    defaultsVersion: defaults.version,
    own: new Map(own.map((row) => [row.id, toRules(row)])),
    ownVersions: new Map(own.map((row) => [row.id, row.version])),
  };
}

export async function loadRuleSet(db: DbOrTx): Promise<RuleSet> {
  return toRuleSet(await db.select(columns).from(accessRules));
}

/** Действующие правила: свои у клиента, иначе общие. ПК без клиента (null) — общие. */
export function rulesFor(set: RuleSet, organizationId: string | null): Rules {
  return (organizationId === null ? undefined : set.own.get(organizationId)) ?? set.defaults;
}

/** Действующие правила одного клиента (null — общие) — для подключения и старта сеанса. */
export async function effectiveRules(db: DbOrTx, organizationId: string | null): Promise<Rules> {
  const shared = isNull(accessRules.organizationId);
  const rows = await db
    .select(columns)
    .from(accessRules)
    .where(organizationId === null ? shared : or(shared, eq(accessRules.organizationId, organizationId)));
  return rulesFor(toRuleSet(rows), organizationId);
}

/** Убирает свои правила клиента (дальше для него действуют общие) и возвращает их; null — своих не было. */
export async function deleteOwnRules(tx: DbOrTx, organizationId: string): Promise<Rules | null> {
  const [removed] = await tx.delete(accessRules).where(eq(accessRules.organizationId, organizationId)).returning(columns);
  return removed === undefined ? null : toRules(removed);
}
