import { engineAdmin, loadConfig, migrationUrl } from "./config";

const URL = "postgres://u:p@localhost:5432/remote";
const OWNER_URL = "postgres://owner:p@localhost:5432/remote";

describe("loadConfig", () => {
  test("берёт значения по умолчанию", () => {
    expect(loadConfig({ DATABASE_URL: URL })).toEqual({
      DATABASE_URL: URL,
      PORT: 3000,
      COOKIE_SECURE: true,
    });
  });

  test("читает порт и выключенный Secure", () => {
    const config = loadConfig({ DATABASE_URL: URL, PORT: "3100", COOKIE_SECURE: "false" });
    expect(config.PORT).toBe(3100);
    expect(config.COOKIE_SECURE).toBe(false);
  });

  test("без строки подключения падает сразу", () => {
    expect(() => loadConfig({})).toThrow();
  });

  test("неверный порт — ошибка", () => {
    expect(() => loadConfig({ DATABASE_URL: "postgres://u:p@h:5432/d", PORT: "70000" })).toThrow();
  });

  test("читает отдельную строку для миграций", () => {
    expect(loadConfig({ DATABASE_URL: URL, MIGRATION_DATABASE_URL: OWNER_URL }).MIGRATION_DATABASE_URL).toBe(OWNER_URL);
  });

  test("пустая строка для миграций — как не заданная", () => {
    expect(loadConfig({ DATABASE_URL: URL, MIGRATION_DATABASE_URL: "" })).not.toHaveProperty("MIGRATION_DATABASE_URL");
  });

  test("неверная строка для миграций — ошибка", () => {
    expect(() => loadConfig({ DATABASE_URL: URL, MIGRATION_DATABASE_URL: "не-адрес" })).toThrow();
  });
});

describe("служебный API сервера соединения", () => {
  const ENGINE = {
    ENGINE_ADMIN_URL: "https://engine.example.test:9100",
    ENGINE_ADMIN_USERNAME: "admin",
    ENGINE_ADMIN_PASSWORD: "секрет",
  };

  test("все три значения заданы — синхронизация включена", () => {
    const config = loadConfig({ DATABASE_URL: URL, ...ENGINE });
    expect(engineAdmin(config)).toEqual({ url: "https://engine.example.test:9100", username: "admin", password: "секрет" });
  });

  test("без адреса — выключена, лишних ключей нет", () => {
    const config = loadConfig({ DATABASE_URL: URL, ENGINE_ADMIN_URL: "", ENGINE_ADMIN_USERNAME: "", ENGINE_ADMIN_PASSWORD: "" });
    expect(config).not.toHaveProperty("ENGINE_ADMIN_URL");
    expect(config).not.toHaveProperty("ENGINE_ADMIN_USERNAME");
    expect(engineAdmin(config)).toBeNull();
  });

  test("адрес есть, а учётки нет — выключена, но сервис стартует", () => {
    const config = loadConfig({ DATABASE_URL: URL, ENGINE_ADMIN_URL: ENGINE.ENGINE_ADMIN_URL, ENGINE_ADMIN_PASSWORD: "" });
    expect(engineAdmin(config)).toBeNull();
  });

  test("косая черта в конце адреса убирается", () => {
    const config = loadConfig({ DATABASE_URL: URL, ...ENGINE, ENGINE_ADMIN_URL: "https://engine.example.test:9100/" });
    expect(engineAdmin(config)?.url).toBe("https://engine.example.test:9100");
  });

  test("неверный адрес — ошибка при старте", () => {
    expect(() => loadConfig({ DATABASE_URL: URL, ...ENGINE, ENGINE_ADMIN_URL: "не-адрес" })).toThrow();
  });
});

describe("migrationUrl", () => {
  test("без отдельной строки миграции идут под строкой сервиса", () => {
    expect(migrationUrl(loadConfig({ DATABASE_URL: URL }))).toBe(URL);
  });

  test("с отдельной строкой — под владельцем таблиц", () => {
    expect(migrationUrl(loadConfig({ DATABASE_URL: URL, MIGRATION_DATABASE_URL: OWNER_URL }))).toBe(OWNER_URL);
  });
});
