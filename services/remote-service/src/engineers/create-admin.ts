import { HttpException } from "@nestjs/common";
import type { Db } from "../db/types";
import { createEngineerSchema, EngineersService } from "./engineers.service";

/** Коды выхода команды create-admin. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const;
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** Ввод и вывод команды: в работе — терминал, в тестах — подставные функции. */
export interface CreateAdminIo {
  /** Спрашивает, не показывая вводимое на экране. */
  askHidden(question: string): Promise<string>;
  print(text: string): void;
  printError(text: string): void;
}

/** Даёт базу на время работы и закрывает соединение после. */
export type WithDb = <T>(work: (db: Db) => Promise<T>) => Promise<T>;

export const USAGE = 'Использование: node dist/cli/create-admin.js <логин> "<Имя Фамилия>"';

function errorText(error: unknown): string {
  if (error instanceof HttpException || error instanceof Error) return error.message;
  return String(error);
}

/**
 * Создаёт первого (или ещё одного) администратора из командной строки на сервере.
 * Пароль спрашивается скрыто и дважды; к базе подключаемся только после проверки ввода.
 */
export async function runCreateAdmin(args: readonly string[], io: CreateAdminIo, withDb: WithDb): Promise<ExitCode> {
  const [login, ...nameParts] = args;
  const name = nameParts.join(" ").trim();
  if (!login || name === "") {
    io.printError(USAGE);
    return EXIT.usage;
  }

  const password = await io.askHidden("Пароль: ");
  if (password !== (await io.askHidden("Повторите пароль: "))) {
    io.printError("Пароли не совпали");
    return EXIT.usage;
  }

  const parsed = createEngineerSchema.safeParse({ login, name, role: "admin", password });
  if (!parsed.success) {
    io.printError(parsed.error.issues.map((issue) => issue.message).join("\n"));
    return EXIT.usage;
  }

  try {
    const created = await withDb((db) => new EngineersService(db).create(parsed.data, null, null));
    io.print(`Готово: администратор ${created.login} (${created.name})`);
    return EXIT.ok;
  } catch (error: unknown) {
    io.printError(`Не удалось создать администратора: ${errorText(error)}`);
    return EXIT.failed;
  }
}
