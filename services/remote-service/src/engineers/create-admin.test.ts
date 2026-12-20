import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "../../test/db";
import { verifyPassword } from "../auth/password";
import { engineers, journal } from "../db/schema";
import type { Db } from "../db/types";
import { type CreateAdminIo, EXIT, runCreateAdmin } from "./create-admin";

let t: TestDb;

beforeAll(async () => {
  t = await createTestDb();
});
afterAll(() => t.close());

interface FakeIo extends CreateAdminIo {
  readonly out: string[];
  readonly err: string[];
  readonly questions: string[];
}

/** Подставные ввод и вывод: ответы на вопросы о пароле идут по порядку. */
function fakeIo(answers: readonly string[]): FakeIo {
  const queue = [...answers];
  const out: string[] = [];
  const err: string[] = [];
  const questions: string[] = [];
  return {
    out,
    err,
    questions,
    askHidden: async (question) => {
      questions.push(question);
      return queue.shift() ?? "";
    },
    print: (text) => out.push(text),
    printError: (text) => err.push(text),
  };
}

const withTestDb = <T>(work: (db: Db) => Promise<T>) => work(t.db);

test("создаёт администратора: пароль спрашивается дважды, в базе только хеш, в журнале — cli", async () => {
  const io = fakeIo(["пароль-админа-1", "пароль-админа-1"]);
  const code = await runCreateAdmin(["Ivanov", "Иван", "Иванов"], io, withTestDb);

  expect(code).toBe(EXIT.ok);
  expect(io.questions).toHaveLength(2);
  expect(io.out.join("\n")).toContain("ivanov");
  const [row] = await t.db.select().from(engineers).where(eq(engineers.login, "ivanov"));
  expect(row).toMatchObject({ name: "Иван Иванов", role: "admin", active: true });
  expect(await verifyPassword(row.passwordHash ?? "", "пароль-админа-1")).toBe(true);
  const [entry] = await t.db.select().from(journal).where(eq(journal.targetId, row.id));
  expect(entry).toMatchObject({ action: "engineer.created", engineerId: null });
  expect(entry.details).toMatchObject({ by: "cli" });
});

test("без логина или имени — подсказка, пароль не спрашивается, база не нужна", async () => {
  const io = fakeIo([]);
  const noDb = vi.fn();
  expect(await runCreateAdmin(["only-login"], io, noDb)).toBe(EXIT.usage);
  expect(await runCreateAdmin([], io, noDb)).toBe(EXIT.usage);
  expect(io.err.join("\n")).toContain("create-admin.js");
  expect(io.questions).toHaveLength(0);
  expect(noDb).not.toHaveBeenCalled();
});

test("пароли не совпали — ничего не создано", async () => {
  const io = fakeIo(["пароль-первый-1", "пароль-второй-1"]);
  const noDb = vi.fn();
  expect(await runCreateAdmin(["petrov", "Пётр"], io, noDb)).toBe(EXIT.usage);
  expect(io.err.join("\n")).toContain("не совпали");
  expect(noDb).not.toHaveBeenCalled();
});

test("короткий пароль и плохой логин — понятные сообщения, база не нужна", async () => {
  const noDb = vi.fn();
  const shortPassword = fakeIo(["short", "short"]);
  expect(await runCreateAdmin(["petrov", "Пётр"], shortPassword, noDb)).toBe(EXIT.usage);
  expect(shortPassword.err.join("\n")).toContain("не короче");

  const badLogin = fakeIo(["пароль-норм-12", "пароль-норм-12"]);
  expect(await runCreateAdmin(["пётр", "Пётр"], badLogin, noDb)).toBe(EXIT.usage);
  expect(badLogin.err.join("\n")).toContain("Логин");
  expect(noDb).not.toHaveBeenCalled();
});

test("занятый логин — ошибка с понятным текстом", async () => {
  const io = fakeIo(["пароль-админа-2", "пароль-админа-2"]);
  expect(await runCreateAdmin(["ivanov", "Другой"], io, withTestDb)).toBe(EXIT.failed);
  expect(io.err.join("\n")).toContain("уже занят");
});

test("сбой базы — сообщение и код ошибки", async () => {
  const io = fakeIo(["пароль-админа-3", "пароль-админа-3"]);
  const broken = () => Promise.reject(new Error("connection refused"));
  expect(await runCreateAdmin(["sidorov", "Сидоров"], io, broken)).toBe(EXIT.failed);
  expect(io.err.join("\n")).toContain("connection refused");
});
