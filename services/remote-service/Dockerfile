# remote-service: сборка из исходников и запуск.
# Перед сборкой прогоняются тесты (на встроенном PostgreSQL, Docker внутри не нужен) —
# если они не прошли, образ не соберётся и на сервере продолжит работать прежняя версия.

FROM node:22.12.0-alpine AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml ./

# Тесты и сборка.
FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm test && pnpm build

# Только то, что нужно для работы (без тестовых и сборочных пакетов).
FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --prod

FROM node:22.12.0-alpine
ENV NODE_ENV=production
WORKDIR /app
# Файлы принадлежат root: сервис их читает, но изменить не может.
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "dist/main.js"]
