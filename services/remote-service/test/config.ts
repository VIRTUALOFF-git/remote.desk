import type { AppConfig } from "../src/config";

/** Настройки для тестов: только заглушки, ничего настоящего. */
export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    DATABASE_URL: "postgres://u:u@localhost:5432/u",
    PORT: 1,
    COOKIE_SECURE: true,
    QUICK_CODE_SECRET: "test-quick-code-secret-0123456789abcdef",
    ...overrides,
  };
}
