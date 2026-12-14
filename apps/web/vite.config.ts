/// <reference types="vitest" />
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Откуда консоль берёт данные (VITE_API):
 * - тесты и `pnpm dev` — тестовые данные («mock»);
 * - сборка для сервера (`pnpm build`) — настоящий remote-service по /api.
 * Запустить разработку на настоящем сервисе: VITE_API=http pnpm dev
 * (запросы /api уйдут на VITE_API_PROXY, по умолчанию — локальный сервис).
 */
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, ".", "VITE_");
  const api = env.VITE_API ?? (command === "serve" ? "mock" : "http");
  return {
    plugins: [react()],
    define: { "import.meta.env.VITE_API": JSON.stringify(api) },
    server: {
      port: 5173,
      proxy: {
        "/api": env.VITE_API_PROXY ?? "http://localhost:3000",
        // Просмотрщик ядра для окна сеанса: запустите конфигурацию browser-client (engine/web на 5180).
        "/control": { target: env.VITE_VIEWER_PROXY ?? "http://127.0.0.1:5180", rewrite: (path) => path.replace(/^\/control/, "") },
      },
    },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      env: { VITE_API: "mock" },
      coverage: {
        provider: "v8",
        include: ["src/**/*.{ts,tsx}"],
        exclude: ["src/main.tsx", "src/vite-env.d.ts", "src/test/**", "src/**/*.test.{ts,tsx}"],
      },
    },
  };
});
