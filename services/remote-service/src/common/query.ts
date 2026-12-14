import { z } from "zod";

export const LIST_LIMIT_MAX = 200;
export const LIST_LIMIT_DEFAULT = 50;

/** Время в ISO 8601 с поясом (`Z` или `+03:00`) → Date. */
export const isoDate = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

/** Сколько записей вернуть: 1…200, по умолчанию 50. */
export const listLimit = z.coerce.number().int().min(1).max(LIST_LIMIT_MAX).default(LIST_LIMIT_DEFAULT);

export const uuidParam = z.string().uuid();

/** Тело без полей можно не присылать вовсе. */
export function optionalBody<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => value ?? {}, schema);
}
