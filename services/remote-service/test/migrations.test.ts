import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, isNull, sql } from "drizzle-orm";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema";
import { DEFAULT_RULES } from "../src/rules/rules";
import { newPglite } from "./db";

// Проверяет сами файлы миграций из drizzle/: они применяются с нуля,
// и ручная 0001 действительно запрещает правку журнала.
test("миграции применяются и включают запрет правки журнала", async () => {
  const client = await newPglite();
  try {
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: path.resolve(__dirname, "../drizzle") });
    await db.insert(schema.journal).values({ action: "test.added" });
    await expect(db.update(schema.journal).set({ action: "подмена" })).rejects.toThrow(/только дополнять/);
    await expect(db.execute(sql`TRUNCATE journal`)).rejects.toThrow(/только дополнять/);
    // 0002: настройки согласия и пропуска прямого подключения.
    const [org] = await db.insert(schema.organizations).values({ name: "Ромашка" }).returning();
    expect(org.askConsent).toBe(false);
    const [device] = await db.insert(schema.devices).values({ engineId: "1", name: "ПК" }).returning();
    expect(device.consentOverride).toBe("inherit");
    await expect(db.select().from(schema.directPasses)).resolves.toEqual([]);
    // 0005: единственная строка состояния связки с Service Desk.
    const [state] = await db.select().from(schema.integrationState);
    expect(state).toMatchObject({ id: 1, enabled: false });
    // 0006: учётки из деска без пароля; свои — только с паролем.
    const [deskEngineer] = await db
      .insert(schema.engineers)
      .values({ login: "a@b.test", name: "Из деска", source: "service-desk", externalId: "e1" })
      .returning();
    expect(deskEngineer).toMatchObject({ passwordHash: null, source: "service-desk" });
    await expect(db.insert(schema.engineers).values({ login: "own", name: "Свой" })).rejects.toThrow();
    await expect(
      db.insert(schema.engineers).values({ login: "c@b.test", name: "Дубль", source: "service-desk", externalId: "e1" }),
    ).rejects.toThrow();
    await db.insert(schema.deskTicketsUsed).values({ jti: "j1", usedAt: new Date() });
    // 0007: у учётки из деска обязателен id сотрудника в деске.
    await expect(db.insert(schema.engineers).values({ login: "d@b.test", name: "Без id", source: "service-desk" })).rejects.toThrow();
    // 0008: состояние итога для деска у сеанса.
    const [session] = await db.insert(schema.remoteSessions).values({ engineerId: deskEngineer.id }).returning();
    expect(session).toMatchObject({ deskState: "none", deskError: null, billCapped: false, deskAttemptId: null });
    await expect(
      db.insert(schema.remoteSessions).values({ engineerId: deskEngineer.id, deskState: "lost" as never }),
    ).rejects.toThrow();
    await expect(
      db.insert(schema.remoteSessions).values({ engineerId: deskEngineer.id, deskState: "failed", deskError: "я".repeat(301) }),
    ).rejects.toThrow();
    await expect(db.insert(schema.remoteSessions).values({ engineerId: deskEngineer.id, deskState: "queued" })).rejects.toThrow();
    // 0009: копия карточек оборудования из деска, привязка ПК — одна карточка у одного ПК.
    const [card] = await db
      .insert(schema.cmdbItems)
      .values({ id: "00000000-0000-4000-8000-000000000512", companyId: "11111111-2222-4333-8444-555555555555", name: "БУХ-03", syncedAt: new Date() })
      .returning();
    expect(device.cmdbItemId).toBeNull();
    await db.update(schema.devices).set({ cmdbItemId: card.id });
    await expect(db.insert(schema.devices).values({ engineId: "2", name: "ПК 2", cmdbItemId: card.id })).rejects.toThrow();
    await expect(db.select().from(schema.deskCmdbRequests)).resolves.toEqual([]);
    // 0010: общие правила — ровно одна строка, со значениями из спецификации; у прежних сеансов пометки нет.
    const rules = await db.select().from(schema.accessRules);
    expect(rules).toEqual([expect.objectContaining({ organizationId: null, updatedBy: null, ...DEFAULT_RULES })]);
    await expect(db.insert(schema.accessRules).values(DEFAULT_RULES)).rejects.toThrow();
    expect(session.outsideHours).toBeNull();
  } finally {
    await client.close();
  }
});

/** Применяет миграции до `last` включительно, даёт наполнить базу и докатывает остальные. */
async function migrateThrough(last: number, fill: (db: PgliteDatabase<typeof schema>) => Promise<void>, check: (db: PgliteDatabase<typeof schema>) => Promise<void>) {
  const client = await newPglite();
  const folder = path.resolve(__dirname, "../drizzle");
  const before = await mkdtemp(path.join(tmpdir(), `migrations-${last}-`));
  try {
    await cp(folder, before, { recursive: true });
    const journalPath = path.join(before, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: { idx: number }[] };
    await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= last) }));
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: before });
    await fill(db);
    await migrate(db, { migrationsFolder: folder });
    await check(db);
  } finally {
    await client.close();
    await rm(before, { recursive: true, force: true });
  }
}

test("0010: свои правила — только у живых клиентов с прежними настройками, поведение то же", async () => {
  await migrateThrough(
    9,
    async (db) => {
      await db.execute(sql`INSERT INTO organizations (name, ask_consent, consent_mode, archived, deleted_at) VALUES
        ('Обычный', false, 'always', false, NULL),
        ('Спрашивать', true, 'always', false, NULL),
        ('Серверы', false, 'unattended-servers', false, NULL),
        ('Архив', true, 'unattended-servers', true, NULL),
        ('Удалённый', true, 'unattended-servers', false, now())`);
      await db.execute(sql`INSERT INTO engineers (login, name, password_hash) VALUES ('old', 'Старый', 'x')`);
      await db.execute(sql`INSERT INTO remote_sessions (engineer_id) SELECT id FROM engineers`);
    },
    async (db) => {
      const own = await db
        .select({ name: schema.organizations.name, rules: schema.accessRules })
        .from(schema.accessRules)
        .innerJoin(schema.organizations, eq(schema.organizations.id, schema.accessRules.organizationId))
        .orderBy(schema.organizations.name);
      const { workHours } = DEFAULT_RULES;
      expect(own.map(({ name, rules: r }) => [name, r.askConsent, r.serversUnattended, r.serverTicketRequired, r.workHours])).toEqual([
        ["Архив", true, true, false, workHours],
        ["Серверы", false, true, false, workHours],
        ["Спрашивать", true, false, false, workHours],
      ]);
      expect(await db.select().from(schema.accessRules)).toHaveLength(4);
      const [session] = await db.select().from(schema.remoteSessions);
      expect(session.outsideHours).toBeNull();
    },
  );
});

test.each([
  ["rollback-client-rules.sql", "unattended-servers"],
  ["rollback-client-rules-strict.sql", "always"],
] as const)("откат выпуска: ops/%s переносит действующие правила в прежние столбцы", async (file, withTicket) => {
  const rollback = await readFile(path.resolve(__dirname, "../ops", file), "utf8");
  await migrateThrough(10, async () => undefined, async (db) => {
    const names = ["Общие", "По заявке", "Свои", "Удалённый"];
    const rows = await db.insert(schema.organizations).values(names.map((name) => ({ name, askConsent: true }))).returning();
    const idOf = (name: string) => rows.find((row) => row.name === name)?.id;
    await db.update(schema.organizations).set({ deletedAt: new Date() }).where(eq(schema.organizations.name, "Удалённый"));
    await db.insert(schema.accessRules).values([
      { ...DEFAULT_RULES, organizationId: idOf("Свои"), askConsent: true },
      { ...DEFAULT_RULES, organizationId: idOf("По заявке"), serversUnattended: true, serverTicketRequired: true },
    ]);
    await db.update(schema.accessRules).set({ serversUnattended: true }).where(isNull(schema.accessRules.organizationId));
    await db.execute(sql.raw(rollback));
    const after = await db.select().from(schema.organizations);
    expect(Object.fromEntries(after.map((o) => [o.name, [o.askConsent, o.consentMode]]))).toEqual({
      Общие: [false, "unattended-servers"],
      "По заявке": [false, withTicket],
      Свои: [true, "always"],
      Удалённый: [true, "always"],
    });
  });
});

test("0011: у каждой строки правил своя версия", async () => {
  await migrateThrough(
    10,
    async (db) => {
      await db.execute(sql`INSERT INTO organizations (name) VALUES ('А'), ('Б')`);
      await db.execute(sql`INSERT INTO access_rules (organization_id, ask_consent, servers_unattended, server_ticket_required)
        SELECT id, false, false, false FROM organizations`);
    },
    async (db) => {
      const versions = (await db.select().from(schema.accessRules)).map((row) => row.version);
      expect(new Set(versions).size).toBe(3);
    },
  );
});

test("0008: завершённые до связки сеансы получают состояние legacy, идущие — none", async () => {
  await migrateThrough(
    7,
    async (db) => {
      await db.execute(sql`INSERT INTO engineers (login, name, password_hash) VALUES ('old', 'Старый', 'x')`);
      await db.execute(sql`INSERT INTO remote_sessions (engineer_id, ended_at, bill_minutes) SELECT id, now(), 15 FROM engineers`);
      await db.execute(sql`INSERT INTO remote_sessions (engineer_id) SELECT id FROM engineers`);
    },
    async (db) => {
      const rows = await db.select().from(schema.remoteSessions);
      expect(rows.map((r) => [r.endedAt === null ? "идёт" : "закончен", r.deskState]).sort()).toEqual([
        ["закончен", "legacy"],
        ["идёт", "none"],
      ]);
    },
  );
});

test("файлы миграций кончаются переводом строки", async () => {
  const text = await readFile(path.resolve(__dirname, "../drizzle/0008_desk_tickets.sql"), "utf8");
  expect(text.endsWith(String.fromCharCode(10))).toBe(true);
});

test("ручная миграция 0001 совпадает с src/db/sql/journal-guard.sql", async () => {
  const read = async (file: string) => (await readFile(path.resolve(__dirname, "..", file), "utf8")).replace(/\r\n/g, "\n");
  expect(await read("drizzle/0001_journal_append_only.sql")).toBe(await read("src/db/sql/journal-guard.sql"));
});
