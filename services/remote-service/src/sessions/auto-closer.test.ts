import { Logger } from "@nestjs/common";
import { AUTO_CLOSE_INTERVAL_MS, SessionAutoCloser } from "./auto-closer";
import type { SessionsService } from "./sessions.service";

function fakeService(autoCloseStale: () => Promise<number>): SessionsService {
  return { autoCloseStale } as unknown as SessionsService;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("проверяет раз в 10 минут и останавливается при выключении", async () => {
  const autoCloseStale = vi.fn().mockResolvedValue(0);
  const closer = new SessionAutoCloser(fakeService(autoCloseStale));
  closer.onModuleInit();

  await vi.advanceTimersByTimeAsync(AUTO_CLOSE_INTERVAL_MS - 1);
  expect(autoCloseStale).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(autoCloseStale).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(AUTO_CLOSE_INTERVAL_MS);
  expect(autoCloseStale).toHaveBeenCalledTimes(2);

  closer.onModuleDestroy();
  await vi.advanceTimersByTimeAsync(AUTO_CLOSE_INTERVAL_MS * 3);
  expect(autoCloseStale).toHaveBeenCalledTimes(2);
  expect(AUTO_CLOSE_INTERVAL_MS).toBe(10 * 60 * 1000);
});

test("ошибка проверки пишется в лог и не роняет сервис", async () => {
  const error = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  const closer = new SessionAutoCloser(fakeService(() => Promise.reject(new Error("база недоступна"))));
  closer.onModuleInit();
  await vi.advanceTimersByTimeAsync(AUTO_CLOSE_INTERVAL_MS);
  expect(error).toHaveBeenCalledWith(expect.stringContaining("база недоступна"));
  closer.onModuleDestroy();
});

test("о закрытых сеансах пишет в лог", async () => {
  const log = vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined);
  const closer = new SessionAutoCloser(fakeService(() => Promise.resolve(2)));
  closer.onModuleInit();
  await vi.advanceTimersByTimeAsync(AUTO_CLOSE_INTERVAL_MS);
  expect(log).toHaveBeenCalledWith(expect.stringContaining("2"));
  closer.onModuleDestroy();
});
