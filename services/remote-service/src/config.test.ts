import { generateKeyPairSync } from "node:crypto";
import { deskKeyHash, deskLoginKey, deskLoginUrl, engineAdmin, enginePass, loadConfig, migrationUrl } from "./config";

const URL = "postgres://u:p@localhost:5432/remote";
const OWNER_URL = "postgres://owner:p@localhost:5432/remote";
const SECRET = "s".repeat(32);
const BASE = { DATABASE_URL: URL, QUICK_CODE_SECRET: SECRET };

describe("loadConfig", () => {
  test("берёт значения по умолчанию", () => {
    expect(loadConfig(BASE)).toEqual({
      DATABASE_URL: URL,
      PORT: 3000,
      COOKIE_SECURE: true,
      QUICK_CODE_SECRET: SECRET,
    });
  });

  test("читает порт и выключенный Secure", () => {
    const config = loadConfig({ ...BASE, PORT: "3100", COOKIE_SECURE: "false" });
    expect(config.PORT).toBe(3100);
    expect(config.COOKIE_SECURE).toBe(false);
  });

  test("без строки подключения падает сразу", () => {
    expect(() => loadConfig({ QUICK_CODE_SECRET: SECRET })).toThrow();
  });

  test("без секрета кодов быстрого подключения падает сразу", () => {
    expect(() => loadConfig({ DATABASE_URL: URL })).toThrow(/QUICK_CODE_SECRET/);
  });

  test("секрет кодов короче 32 символов — ошибка", () => {
    expect(() => loadConfig({ DATABASE_URL: URL, QUICK_CODE_SECRET: "s".repeat(31) })).toThrow(/QUICK_CODE_SECRET/);
  });

  test("неверный порт — ошибка", () => {
    expect(() => loadConfig({ ...BASE, PORT: "70000" })).toThrow();
  });

  test("читает отдельную строку для миграций", () => {
    expect(loadConfig({ ...BASE, MIGRATION_DATABASE_URL: OWNER_URL }).MIGRATION_DATABASE_URL).toBe(OWNER_URL);
  });

  test("пустая строка для миграций — как не заданная", () => {
    expect(loadConfig({ ...BASE, MIGRATION_DATABASE_URL: "" })).not.toHaveProperty("MIGRATION_DATABASE_URL");
  });

  test("неверная строка для миграций — ошибка", () => {
    expect(() => loadConfig({ ...BASE, MIGRATION_DATABASE_URL: "не-адрес" })).toThrow();
  });
});

describe("служебный API сервера соединения", () => {
  const ENGINE = {
    ENGINE_ADMIN_URL: "https://engine.example.test:9100",
    ENGINE_ADMIN_USERNAME: "admin",
    ENGINE_ADMIN_PASSWORD: "секрет",
  };

  test("все три значения заданы — синхронизация включена", () => {
    const config = loadConfig({ ...BASE, ...ENGINE });
    expect(engineAdmin(config)).toEqual({ url: "https://engine.example.test:9100", username: "admin", password: "секрет" });
  });

  test("без адреса — выключена, лишних ключей нет", () => {
    const config = loadConfig({ ...BASE, ENGINE_ADMIN_URL: "", ENGINE_ADMIN_USERNAME: "", ENGINE_ADMIN_PASSWORD: "" });
    expect(config).not.toHaveProperty("ENGINE_ADMIN_URL");
    expect(config).not.toHaveProperty("ENGINE_ADMIN_USERNAME");
    expect(engineAdmin(config)).toBeNull();
  });

  test("адрес есть, а учётки нет — выключена, но сервис стартует", () => {
    const config = loadConfig({ ...BASE, ENGINE_ADMIN_URL: ENGINE.ENGINE_ADMIN_URL, ENGINE_ADMIN_PASSWORD: "" });
    expect(engineAdmin(config)).toBeNull();
  });

  test("косая черта в конце адреса убирается", () => {
    const config = loadConfig({ ...BASE, ...ENGINE, ENGINE_ADMIN_URL: "https://engine.example.test:9100/" });
    expect(engineAdmin(config)?.url).toBe("https://engine.example.test:9100");
  });

  test("неверный адрес — ошибка при старте", () => {
    expect(() => loadConfig({ ...BASE, ...ENGINE, ENGINE_ADMIN_URL: "не-адрес" })).toThrow();
  });
});

describe("служебный пропуск для прямого подключения", () => {
  const TOKEN = "t".repeat(32);
  const URL_ENGINE = "https://engine.example.test:9100";

  test("токен не задан — прямое подключение выключено", () => {
    const config = loadConfig({ ...BASE, ENGINE_ADMIN_URL: URL_ENGINE, ENGINE_SERVICE_TOKEN: "" });
    expect(config).not.toHaveProperty("ENGINE_SERVICE_TOKEN");
    expect(enginePass(config)).toBeNull();
  });

  test("токен короче 32 символов — ошибка при старте", () => {
    expect(() => loadConfig({ ...BASE, ENGINE_SERVICE_TOKEN: "t".repeat(31) })).toThrow(/ENGINE_SERVICE_TOKEN/);
  });

  test("токен и адрес заданы — включено, косая черта в конце убирается", () => {
    const config = loadConfig({ ...BASE, ENGINE_ADMIN_URL: `${URL_ENGINE}/`, ENGINE_SERVICE_TOKEN: TOKEN });
    expect(enginePass(config)).toEqual({ url: URL_ENGINE, token: TOKEN });
  });

  test("токен есть, а адреса нет — выключено", () => {
    expect(enginePass(loadConfig({ ...BASE, ENGINE_SERVICE_TOKEN: TOKEN }))).toBeNull();
  });

  test("учётка администратора для пропуска не нужна", () => {
    const config = loadConfig({ ...BASE, ENGINE_ADMIN_URL: URL_ENGINE, ENGINE_SERVICE_TOKEN: TOKEN });
    expect(engineAdmin(config)).toBeNull();
    expect(enginePass(config)).not.toBeNull();
  });
});

describe("migrationUrl", () => {
  test("без отдельной строки миграции идут под строкой сервиса", () => {
    expect(migrationUrl(loadConfig(BASE))).toBe(URL);
  });

  test("с отдельной строкой — под владельцем таблиц", () => {
    expect(migrationUrl(loadConfig({ ...BASE, MIGRATION_DATABASE_URL: OWNER_URL }))).toBe(OWNER_URL);
  });
});

describe("ключ интеграции с деском", () => {
  test("не задан — связка выключена", () => {
    expect(deskKeyHash(loadConfig(BASE))).toBeNull();
  });
  test("пустая строка из compose — то же, что не задан", () => {
    expect(deskKeyHash(loadConfig({ ...BASE, DESK_INTEGRATION_KEY_HASH: "" }))).toBeNull();
  });
  test("хеш приводится к нижнему регистру", () => {
    expect(deskKeyHash(loadConfig({ ...BASE, DESK_INTEGRATION_KEY_HASH: "A".repeat(64) }))).toBe("a".repeat(64));
  });
  test("не 64 hex-знака — сервис не стартует", () => {
    expect(() => loadConfig({ ...BASE, DESK_INTEGRATION_KEY_HASH: "abc" })).toThrow(/DESK_INTEGRATION_KEY_HASH/);
  });
});

describe("вход через деск", () => {
  const ed = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).toString("base64");
  const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey.export({ format: "der", type: "spki" }).toString("base64");

  test("не заданы (или пустые из compose) — входа через деск и кнопки нет", () => {
    const config = loadConfig({ ...BASE, DESK_LOGIN_PUBLIC_KEY: "", DESK_URL: "" });
    expect(config).not.toHaveProperty("DESK_LOGIN_PUBLIC_KEY");
    expect(deskLoginKey(config)).toBeNull();
    expect(deskLoginUrl(config)).toBeNull();
  });

  test("ключ Ed25519 читается", () => {
    expect(deskLoginKey(loadConfig({ ...BASE, DESK_LOGIN_PUBLIC_KEY: ed }))?.asymmetricKeyType).toBe("ed25519");
  });

  test("не ключ или ключ не Ed25519 — сервис не стартует", () => {
    expect(() => loadConfig({ ...BASE, DESK_LOGIN_PUBLIC_KEY: "не-ключ" })).toThrow(/DESK_LOGIN_PUBLIC_KEY/);
    expect(() => loadConfig({ ...BASE, DESK_LOGIN_PUBLIC_KEY: rsa })).toThrow(/DESK_LOGIN_PUBLIC_KEY/);
  });

  test("адрес деска: косые черты в конце убираются, к нему добавляется /remote-login", () => {
    const config = loadConfig({ ...BASE, DESK_URL: "https://desk.example.test//" });
    expect(config.DESK_URL).toBe("https://desk.example.test");
    expect(deskLoginUrl(config)).toBe("https://desk.example.test/remote-login");
  });

  test("адрес деска не https — сервис не стартует", () => {
    expect(() => loadConfig({ ...BASE, DESK_URL: "http://desk.example.test" })).toThrow(/DESK_URL/);
    expect(() => loadConfig({ ...BASE, DESK_URL: "не-адрес" })).toThrow(/DESK_URL/);
  });
});
