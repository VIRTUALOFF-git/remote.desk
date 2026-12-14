import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// swc нужен, чтобы декораторы NestJS работали в тестах так же, как после сборки.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    globals: true,
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    testTimeout: 20_000,
    // Подъём тестовой базы и хеширование паролей в параллельных файлах бывают небыстрыми.
    hookTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/main.ts", "src/cli/**", "src/**/*.module.ts"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
