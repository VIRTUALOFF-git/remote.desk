#!/usr/bin/env bash
# Выкладка VIRTUALOFF Remote на боевой сервер.
#
#   bash scripts/deploy.sh [сервисы...]     по умолчанию: console edge
#   сервисы: console edge engine-server turn certbot remote-service postgres db-backup
#
# Что делает:
#   1. Упаковывает закоммиченный HEAD (только engine/public, engine/web, apps/web,
#      services/remote-service).
#   2. Загружает архив в уникальную папку /tmp/remote-desk-upload-* и сверяет sha256.
#   3. Собирает образы консоли и remote-service из архива (если они названы): внутри
#      сборки идут тесты и проверка типов. Проверяет compose.yaml с текущим .env.
#      Если что-то не прошло — выкладка прерывается ДО изменений, работает старая версия.
#   4. Раскладывает файлы в стек (настройки .env, сертификаты, база и копии не трогает),
#      пересоздаёт только названные сервисы, ждёт «healthy», печатает сводку.
#      Для remote-service дополнительно проверяет, что рабочая роль не может править журнал.
#   5. Убирает за собой: папку в /tmp, висящие образы и старый кэш сборки.
#
# Вход — только по SSH-ключу (алиас из ~/.ssh/config). Пароли не нужны.
set -euo pipefail

HOST="${DEPLOY_HOST:-remote-desk}"
STACK="${DEPLOY_STACK:-remote-public}"   # папка стека в домашнем каталоге на сервере
SERVICES="${*:-console edge}"
SSH=(ssh -o BatchMode=yes "$HOST")

for service in $SERVICES; do
  case "$service" in
    console|edge|engine-server|turn|certbot|remote-service|postgres|db-backup) ;;
    *) echo "FAIL: неизвестный сервис '$service'" >&2; exit 1 ;;
  esac
done

cd "$(git rev-parse --show-toplevel)"
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "FAIL: есть незакоммиченные изменения — выкладывается только HEAD" >&2
  exit 1
fi

SHA="$(git rev-parse --short HEAD)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ARCHIVE="$WORK/release-$SHA.tar.gz"
git archive --format=tar.gz -o "$ARCHIVE" HEAD engine/public engine/web apps/web services/remote-service
SUM="$(sha256sum "$ARCHIVE" | cut -d' ' -f1)"

REMOTE_DIR="$("${SSH[@]}" 'mktemp -d /tmp/remote-desk-upload-XXXXXX')"
case "$REMOTE_DIR" in /tmp/remote-desk-upload-*) ;; *) echo "FAIL: не удалось создать папку на сервере" >&2; exit 1 ;; esac
scp -q -o BatchMode=yes "$ARCHIVE" "$HOST:$REMOTE_DIR/release.tar.gz"

echo "Выкладка $SHA → $HOST:~/$STACK ($SERVICES)"

# shellcheck disable=SC2087  # переменные подставляются здесь намеренно
"${SSH[@]}" bash -s <<EOF
set -euo pipefail
DIR="$REMOTE_DIR"
STACK_DIR="\$HOME/$STACK"
cleanup() {
  rm -rf "\$DIR"
  docker image prune -f >/dev/null
  docker builder prune -f --filter until=48h >/dev/null
}
trap cleanup EXIT

cd "\$DIR"
echo "$SUM  release.tar.gz" | sha256sum -c --quiet - || { echo "FAIL: контрольная сумма архива не сошлась"; exit 1; }
mkdir src && tar -xzf release.tar.gz -C src

# Сборка с тестами и проверкой типов — до любых изменений в стеке.
if echo " $SERVICES " | grep -q " console "; then
  if ! docker build -q -t vo/console:prod src/apps/web >build.log 2>&1; then
    echo "FAIL: сборка консоли не прошла (тесты или типы), стек не тронут"
    tail -n 30 build.log
    exit 1
  fi
fi
if echo " $SERVICES " | grep -q " remote-service "; then
  if ! docker build -q -t vo/remote-service:prod src/services/remote-service >build-rs.log 2>&1; then
    echo "FAIL: сборка remote-service не прошла (тесты или типы), стек не тронут"
    tail -n 30 build-rs.log
    exit 1
  fi
fi

# Новый compose.yaml должен читаться с текущим .env (например, заданы пароли базы).
if ! docker compose -f src/engine/public/compose.yaml --project-directory "\$STACK_DIR" config -q; then
  echo "FAIL: новый compose.yaml не сходится с .env на сервере (см. .env.example), стек не тронут"
  exit 1
fi

# Раскладка файлов. .env, data, letsencrypt, acme, log, pgdata, backups — не трогаем.
cd "\$STACK_DIR"
for f in compose.yaml console.conf.template edge.conf.template install-cert.sh db-backup.sh .env.example README.md; do
  cp "\$DIR/src/engine/public/\$f" "\$f"
done
rsync -a --delete "\$DIR/src/engine/public/postgres-init/" postgres-init/
mkdir -p backups
rsync -a --delete "\$DIR/src/apps/web/" console-src/
rsync -a --delete "\$DIR/src/services/remote-service/" remote-service-src/
rm -rf web.old && cp -a web web.old
rsync -a --delete \
  --exclude tests --exclude docs --exclude scripts \
  --exclude 'README*.md' --exclude CNAME --exclude sitemap.xml --exclude sponsors.js \
  "\$DIR/src/engine/web/" web/

# Папка для программы (её наполняет scripts/publish-app.sh); создаём сами, чтобы владельцем был не root.
mkdir -p downloads

docker compose config -q
docker compose up -d --no-build --force-recreate $SERVICES >/dev/null 2>&1

unhealthy=""
for _ in \$(seq 1 30); do
  unhealthy="\$(docker compose ps --format '{{.Service}} {{.Status}}' $SERVICES | grep -E 'starting|unhealthy|Restarting|Exited' || true)"
  [ -z "\$unhealthy" ] && break
  sleep 2
done
docker compose ps --format '{{.Service}}: {{.Status}}'
[ -z "\$unhealthy" ] || { echo "FAIL: не все сервисы поднялись"; exit 1; }

# Журнал только дописывается: у рабочей роли не должно быть прав на правку и удаление.
if echo " $SERVICES " | grep -q " remote-service "; then
  rights="\$(docker compose exec -T postgres psql -U postgres -d remote -tAc \
    "SELECT CASE WHEN to_regclass('public.journal') IS NULL THEN 'нет таблицы'
                 WHEN has_table_privilege('remote_app', 'public.journal', 'UPDATE')
                   OR has_table_privilege('remote_app', 'public.journal', 'DELETE')
                   OR has_table_privilege('remote_app', 'public.journal', 'TRUNCATE') THEN 'есть правка'
                 ELSE 'ok' END")"
  [ "\$rights" = "ok" ] || { echo "FAIL: права на журнал: \$rights"; exit 1; }
  echo "Журнал: рабочая роль может только читать и дописывать"
fi
echo "OK: выложен $SHA"
EOF
