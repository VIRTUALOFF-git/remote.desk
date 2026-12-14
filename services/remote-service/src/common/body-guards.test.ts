import type { NextFunction, Request, Response } from "express";
import { bodyErrorHandler, requireJsonBody } from "./body-guards";

function fakeResponse() {
  const sent: { status?: number; body?: unknown } = {};
  const response = {
    status(code: number) {
      sent.status = code;
      return response;
    },
    json(body: unknown) {
      sent.body = body;
      return response;
    },
  };
  return { response: response as unknown as Response, sent };
}

const request = (method: string, headers: Record<string, string>) => ({ method, headers }) as unknown as Request;

test("GET и запросы без тела пропускаются без проверки типа", () => {
  const next = vi.fn() as NextFunction & ReturnType<typeof vi.fn>;
  requireJsonBody(request("GET", { "content-type": "text/plain", "content-length": "5" }), fakeResponse().response, next);
  requireJsonBody(request("POST", {}), fakeResponse().response, next);
  expect(next).toHaveBeenCalledTimes(2);
});

test("JSON с charset проходит, тело кусками без типа — 415", () => {
  const next = vi.fn() as NextFunction & ReturnType<typeof vi.fn>;
  requireJsonBody(request("PATCH", { "content-type": "Application/JSON; charset=utf-8", "content-length": "2" }), fakeResponse().response, next);
  expect(next).toHaveBeenCalledTimes(1);
  const { response, sent } = fakeResponse();
  requireJsonBody(request("POST", { "transfer-encoding": "chunked" }), response, next);
  expect(sent.status).toBe(415);
});

test("прочие ошибки разбора 4xx — без подробностей; остальное — дальше", () => {
  const { response, sent } = fakeResponse();
  const next = vi.fn() as NextFunction & ReturnType<typeof vi.fn>;
  bodyErrorHandler({ status: 415, type: "encoding.unsupported", message: "подробности" }, request("POST", {}), response, next);
  expect(sent).toEqual({ status: 415, body: { success: false, data: null, error: "Неверный запрос" } });
  const other = new Error("не наша");
  bodyErrorHandler(other, request("POST", {}), fakeResponse().response, next);
  bodyErrorHandler(null, request("POST", {}), fakeResponse().response, next);
  expect(next).toHaveBeenNthCalledWith(1, other);
  expect(next).toHaveBeenCalledTimes(2);
});
