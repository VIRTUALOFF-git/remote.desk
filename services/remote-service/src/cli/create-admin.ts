/**
 * Создание администратора на сервере:
 *   docker compose exec remote-service node dist/cli/create-admin.js <логин> "<Имя Фамилия>"
 * Тонкая обёртка: вся логика — в src/engineers/create-admin.ts (покрыта тестами).
 */
import "reflect-metadata";
import { createInterface, type Interface } from "node:readline";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { z } from "zod";
import * as schema from "../db/schema";
import { type CreateAdminIo, EXIT, runCreateAdmin, type WithDb } from "../engineers/create-admin";

/**
 * Строки ввода — через очередь, а не rl.question: при вводе из канала обе строки
 * приходят сразу, и вторая иначе потерялась бы. Конец ввода раньше ответа — ошибка.
 */
function terminalIo(rl: Interface): CreateAdminIo {
  // У readline нет штатного «тихого» режима: глушим эхо вводимых символов целиком.
  (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = () => undefined;
  const lines: string[] = [];
  const waiters: { resolve: (line: string) => void; reject: (error: Error) => void }[] = [];
  let closed = false;
  rl.on("line", (line) => {
    const waiter = waiters.shift();
    if (waiter === undefined) lines.push(line);
    else waiter.resolve(line);
  });
  rl.on("close", () => {
    closed = true;
    for (const waiter of waiters.splice(0)) waiter.reject(new Error("Ввод закончился раньше, чем введён пароль"));
  });
  return {
    askHidden: (question) => {
      process.stdout.write(question);
      const answered = (line: string) => {
        process.stdout.write("\n");
        return line;
      };
      const ready = lines.shift();
      if (ready !== undefined) return Promise.resolve(answered(ready));
      if (closed) return Promise.reject(new Error("Ввод закончился раньше, чем введён пароль"));
      return new Promise((resolve, reject) => waiters.push({ resolve: (line) => resolve(answered(line)), reject }));
    },
    print: (text) => console.log(text),
    printError: (text) => console.error(text),
  };
}

/** Строка подключения из DATABASE_URL; соединение открывается только на время работы. */
function databaseFromEnv(): WithDb {
  return async (work) => {
    const url = z.string().url().safeParse(process.env.DATABASE_URL);
    if (!url.success) throw new Error("DATABASE_URL не задан или неверен");
    const pool = new Pool({ connectionString: url.data, max: 1 });
    try {
      return await work(drizzle(pool, { schema }));
    } finally {
      await pool.end();
    }
  };
}

async function main(): Promise<number> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY === true });
  try {
    return await runCreateAdmin(process.argv.slice(2), terminalIo(rl), databaseFromEnv());
  } finally {
    rl.close();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(EXIT.failed);
  },
);
