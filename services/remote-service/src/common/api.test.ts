import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { ok, ZodPipe } from "./api";

test("ok заворачивает данные", () => {
  expect(ok({ a: 1 })).toEqual({ success: true, data: { a: 1 }, error: null });
});

test("ZodPipe пропускает верное и отдаёт разобранное", () => {
  expect(new ZodPipe(z.object({ n: z.coerce.number() })).transform({ n: "5" })).toEqual({ n: 5 });
});

test("ZodPipe на неверном — 400 с указанием поля", () => {
  const pipe = new ZodPipe(z.object({ n: z.number() }));
  expect(() => pipe.transform({ n: "x" })).toThrow(BadRequestException);
  expect(() => pipe.transform({ n: "x" })).toThrow(/n:/);
});

test("ZodPipe: ошибка всего запроса подписана словом «запрос»", () => {
  expect(() => new ZodPipe(z.object({ n: z.number() })).transform("не объект")).toThrow(/запрос:/);
});
