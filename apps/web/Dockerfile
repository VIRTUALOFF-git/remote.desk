# Веб-консоль инженера: сборка из исходников и раздача готовых файлов через nginx.
# Перед сборкой прогоняются тесты — если они не прошли, образ не соберётся
# и на сервере продолжит работать прежняя версия.

FROM node:22.12.0-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm test && pnpm build

FROM nginx:1.27.3-alpine
COPY --from=build /app/dist /usr/share/nginx/html
