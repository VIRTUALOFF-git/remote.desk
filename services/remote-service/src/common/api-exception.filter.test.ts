import { type ArgumentsHost, BadRequestException, HttpException, Logger, NotFoundException } from "@nestjs/common";
import { ApiExceptionFilter } from "./api-exception.filter";

function fakeHost() {
  const sent: { status?: number; body?: unknown } = {};
  const response = {
    status(code: number) {
      sent.status = code;
      return this;
    },
    json(body: unknown) {
      sent.body = body;
      return this;
    },
  };
  const host = { switchToHttp: () => ({ getResponse: () => response }) } as unknown as ArgumentsHost;
  return { host, sent };
}

test("HttpException с текстом — его код и текст", () => {
  const { host, sent } = fakeHost();
  new ApiExceptionFilter().catch(new NotFoundException("Инженер не найден"), host);
  expect(sent).toEqual({ status: 404, body: { success: false, data: null, error: "Инженер не найден" } });
});

test("строковый ответ исключения — как есть", () => {
  const { host, sent } = fakeHost();
  new ApiExceptionFilter().catch(new HttpException("Слишком много попыток", 429), host);
  expect(sent).toEqual({ status: 429, body: { success: false, data: null, error: "Слишком много попыток" } });
});

test("список сообщений склеивается", () => {
  const { host, sent } = fakeHost();
  new ApiExceptionFilter().catch(new BadRequestException(["первое", "второе"]), host);
  expect(sent.body).toEqual({ success: false, data: null, error: "первое; второе" });
});

test("ответ-объект без message — общий текст исключения", () => {
  const { host, sent } = fakeHost();
  new ApiExceptionFilter().catch(new HttpException({ code: 1 }, 409), host);
  expect(sent.status).toBe(409);
  expect((sent.body as { error: string }).error).toEqual(expect.any(String));
});

test("непредвиденная ошибка — 500 без подробностей наружу", () => {
  const spy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  const { host, sent } = fakeHost();
  new ApiExceptionFilter().catch(new Error("пароль базы: секрет"), host);
  new ApiExceptionFilter().catch("строка", host);
  expect(sent).toEqual({ status: 500, body: { success: false, data: null, error: "Внутренняя ошибка сервиса" } });
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});
