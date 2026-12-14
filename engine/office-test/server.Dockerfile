# Сборка сервера соединения из нашей копии кода (engine/server), без готовых образов.
# Контекст сборки — папка engine/server. Шаг 1 собирает программу, шаг 2 — образ для запуска
# (тот же состав, что в engine/server/docker/dockerfile).

FROM ubuntu:22.04 AS build
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates gnupg software-properties-common git curl unzip build-essential && \
    add-apt-repository -y ppa:xmake-io/xmake && \
    apt-get update && \
    apt-get install -y --no-install-recommends xmake && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /src
COPY . .
# Версию задаём сами: в контексте сборки нет истории git.
ARG ENGINE_SERVER_VERSION=v1.1.52-vo
ENV XMAKE_ROOT=y GITHUB_REF_TYPE=tag GITHUB_REF_NAME=${ENGINE_SERVER_VERSION}
RUN xmake f -m release --root -y && \
    xmake b --root -y virtualoff_server && \
    mkdir -p dist && \
    cp "$(find build -type f -path '*/release/virtualoff_server' | head -n 1)" dist/virtualoff_server

FROM ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates libsqlite3-0 libstdc++6 openssl && \
    rm -rf /var/lib/apt/lists/*
COPY --chmod=755 docker/start.sh /start.sh
COPY --chmod=755 docker/generate_certs.sh /docker/generate_certs.sh
COPY --chmod=755 --from=build /src/dist/virtualoff_server /virtualoff-server/virtualoff_server
COPY src/admin/web /virtualoff-server/admin
ENTRYPOINT ["/start.sh"]
