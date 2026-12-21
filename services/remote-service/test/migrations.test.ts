import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "../src/db/schema";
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
  } finally {
    await client.close();
  }
});

test("0008: завершённые до связки сеансы получают состояние legacy, идущие — none", async () => {
  const client = await newPglite();
  const folder = path.resolve(__dirname, "../drizzle");
  const before = await mkdtemp(path.join(tmpdir(), "migrations-0007-"));
  try {
    // Папка миграций «как до 0008»: тот же набор без последней записи журнала.
    await cp(folder, before, { recursive: true });
    const journalPath = path.join(before, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as { entries: { idx: number }[] };
    await writeFile(journalPath, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 7) }));
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: before });
    const [engineer] = await db.execute<{ id: string }>(
      sql`INSERT INTO engineers (login, name, password_hash) VALUES ('old', 'Старый', 'x') RETURNING id`,
    ).then((r) => r.rows);
    await db.execute(sql`INSERT INTO remote_sessions (engineer_id, ended_at, bill_minutes) VALUES (${engineer.id}, now(), 15)`);
    await db.execute(sql`INSERT INTO remote_sessions (engineer_id) VALUES (${engineer.id})`);

    await migrate(db, { migrationsFolder: folder });
    const rows = await db.select().from(schema.remoteSessions);
    expect(rows.map((r) => [r.endedAt === null ? "идёт" : "закончен", r.deskState]).sort()).toEqual([
      ["закончен", "legacy"],
      ["идёт", "none"],
    ]);
  } finally {
    await client.close();
    await rm(before, { recursive: true, force: true });
  }
});

test("файлы миграций кончаются переводом строки", async () => {
  const text = await readFile(path.resolve(__dirname, "../drizzle/0008_desk_tickets.sql"), "utf8");
  expect(text.endsWith(String.fromCharCode(10))).toBe(true);
});

test("ручная миграция 0001 совпадает с src/db/sql/journal-guard.sql", async () => {
  const read = async (file: string) => (await readFile(path.resolve(__dirname, "..", file), "utf8")).replace(/\r\n/g, "\n");
  expect(await read("drizzle/0001_journal_append_only.sql")).toBe(await read("src/db/sql/journal-guard.sql"));
});
