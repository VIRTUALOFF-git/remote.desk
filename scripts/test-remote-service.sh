#!/usr/bin/env bash
# Проверка remote-service на настоящем PostgreSQL — на сервере, в одноразовых контейнерах.
#
#   bash scripts/test-remote-service.sh
#
# Что делает:
#   1. Упаковывает закоммиченный HEAD: services/remote-service и engine/public
#      (роли базы из postgres-init, образ postgres — тот же, что в compose.yaml).
#   2. Загружает во временную папку на сервер, поднимает отдельную сеть и два контейнера
#      с лимитами: postgres (роли создаёт тот же скрипт, что в бою) и node.
#      Наружу ничего не открывается, работающий стек не трогается.
#   3. Если в сервисе уже есть код (package.json): pnpm test, pnpm build, запуск
#      сервиса — миграции идут под владельцем remote_owner, затем /api/health.
#      Если кода ещё нет: таблицы journal и проверочная создаются вручную под владельцем.
#   4. Под рабочей ролью remote_app: create-admin заводит администратора, затем
#      scripts/remote-service-smoke.mjs проходит API (вход, инженеры, организации,
#      группы, устройства, сеансы, коды, журнал, выход). Права: на все таблицы
#      сервиса — чтение и запись; журнал — только читать и дописывать, без
#      UPDATE/DELETE/TRUNCATE; создавать таблицы нельзя.
#   5. Убирает за собой всё (контейнеры, сеть, папку) — даже при ошибке.
#
# Вход — только по SSH-ключу. Пароли базы генерируются на сервере и не печатаются.
set -euo pipefail

HOST="${DEPLOY_HOST:-remote-desk}"
SSH=(ssh -o BatchMode=yes "$HOST")
NODE_IMAGE="node:22.12.0-alpine@sha256:51eff88af6dff26f59316b6e356188ffa2c422bd3c3b76f2556a2e7e89d080bd"

cd "$(git rev-parse --show-toplevel)"
PG_IMAGE="$(git show HEAD:engine/public/compose.yaml | sed -n 's/^ *image: "\(postgres:[^"]*\)"$/\1/p' | head -n 1)"
[ -n "$PG_IMAGE" ] || { echo "FAIL: не нашёл образ postgres в engine/public/compose.yaml" >&2; exit 1; }

SHA="$(git rev-parse --short HEAD)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ARCHIVE="$WORK/test-$SHA.tar.gz"
git archive --format=tar.gz -o "$ARCHIVE" HEAD services/remote-service engine/public/postgres-init \
  scripts/remote-service-smoke.mjs
SUM="$(sha256sum "$ARCHIVE" | cut -d' ' -f1)"

REMOTE_DIR="$("${SSH[@]}" 'mktemp -d /tmp/remote-desk-test-XXXXXX')"
case "$REMOTE_DIR" in /tmp/remote-desk-test-*) ;; *) echo "FAIL: не удалось создать папку на сервере" >&2; exit 1 ;; esac
scp -q -o BatchMode=yes "$ARCHIVE" "$HOST:$REMOTE_DIR/test.tar.gz"

echo "Проверка remote-service $SHA на настоящем PostgreSQL ($HOST)"

# shellcheck disable=SC2087  # переменные подставляются здесь намеренно
"${SSH[@]}" bash -s <<EOF
set -euo pipefail
DIR="$REMOTE_DIR"
NAME="vo-test-\$(date +%s)-\$RANDOM"
cleanup() {
  docker rm -f "\$NAME-node" "\$NAME-pg" >/dev/null 2>&1 || true
  docker network rm "\$NAME" >/dev/null 2>&1 || true
  rm -rf "\$DIR"
}
trap cleanup EXIT

cd "\$DIR"
echo "$SUM  test.tar.gz" | sha256sum -c --quiet - || { echo "FAIL: контрольная сумма архива не сошлась"; exit 1; }
mkdir src && tar -xzf test.tar.gz -C src
chmod -R a+rX src

# Пароли — только для этого прогона, на экран не выводятся.
OWNER_PW="\$(openssl rand -hex 24)"
APP_PW="\$(openssl rand -hex 24)"
CODE_SECRET="\$(openssl rand -hex 32)"
SMOKE_PW="\$(openssl rand -hex 16)"
SUPER_PW="\$(openssl rand -hex 24)"

docker network create "\$NAME" >/dev/null
docker run -d --name "\$NAME-pg" --network "\$NAME" --network-alias postgres \
  --cpus=1 --memory=1g --pids-limit=256 --security-opt no-new-privileges:true \
  -e POSTGRES_DB=remote -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="\$SUPER_PW" \
  -e REMOTE_OWNER_PASSWORD="\$OWNER_PW" -e REMOTE_APP_PASSWORD="\$APP_PW" \
  -v "\$DIR/src/engine/public/postgres-init:/docker-entrypoint-initdb.d:ro" \
  "$PG_IMAGE" >/dev/null

ready=""
for _ in \$(seq 1 30); do
  # Готовность по TCP: во время первичной настройки база слушает только сокет.
  if docker exec "\$NAME-pg" pg_isready -q -h 127.0.0.1 -U postgres -d remote; then ready=1; break; fi
  sleep 2
done
[ -n "\$ready" ] || { echo "FAIL: postgres не поднялся"; docker logs --tail 30 "\$NAME-pg"; exit 1; }
echo "OK: postgres поднят, роли созданы"

as_role() {  # as_role <роль> <пароль> <SQL> — выполнить под ролью по сети, как сервис
  docker exec -e PGPASSWORD="\$2" "\$NAME-pg" psql -h 127.0.0.1 -U "\$1" -d remote -v ON_ERROR_STOP=1 -qtAc "\$3"
}
expect_denied() {  # expect_denied <описание> <SQL> — под remote_app должен быть отказ в правах
  local out
  if out="\$(as_role remote_app "\$APP_PW" "\$2" 2>&1)"; then
    echo "FAIL: remote_app смог: \$1"; exit 1
  fi
  echo "\$out" | grep -qE "permission denied|must be owner" || { echo "FAIL: \$1 — неожиданная ошибка: \$out"; exit 1; }
  echo "OK: запрещено — \$1"
}

if [ -f src/services/remote-service/package.json ]; then
  # Полный прогон: тесты, сборка и запуск сервиса — миграции под владельцем.
  docker run -d --name "\$NAME-node" --network "\$NAME" \
    --cpus=1 --memory=1g --pids-limit=512 --security-opt no-new-privileges:true \
    -v "\$DIR/src/services/remote-service:/src:ro" \
    -e DATABASE_URL="postgres://remote_app:\$APP_PW@postgres:5432/remote" \
    -e MIGRATION_DATABASE_URL="postgres://remote_owner:\$OWNER_PW@postgres:5432/remote" \
    -e TEST_DATABASE_URL="postgres://remote_owner:\$OWNER_PW@postgres:5432/remote" \
    -e QUICK_CODE_SECRET="\$CODE_SECRET" \
    -e PORT=3000 -e COOKIE_SECURE=false -e CI=true \
    --entrypoint sleep "$NODE_IMAGE" 1800 >/dev/null
  if ! docker exec "\$NAME-node" sh -c '
      set -e
      cp -a /src /work && cd /work
      corepack enable >/dev/null && corepack prepare pnpm@9.15.0 --activate >/dev/null
      pnpm install --frozen-lockfile --reporter=silent
      pnpm test
      pnpm build' >node.log 2>&1; then
    echo "FAIL: тесты или сборка не прошли"; tail -n 40 node.log; exit 1
  fi
  echo "OK: pnpm test и pnpm build"
  docker exec -d "\$NAME-node" sh -c 'cd /work && node dist/main.js >/tmp/service.log 2>&1'
  healthy=""
  for _ in \$(seq 1 30); do
    if docker exec "\$NAME-node" wget -q -O /dev/null http://127.0.0.1:3000/api/health 2>/dev/null; then healthy=1; break; fi
    sleep 2
  done
  [ -n "\$healthy" ] || { echo "FAIL: сервис не ответил на /api/health"; docker exec "\$NAME-node" tail -n 30 /tmp/service.log; exit 1; }
  echo "OK: сервис запущен, миграции применены, /api/health отвечает"
  owner="\$(as_role postgres "\$SUPER_PW" "SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'journal'")"
  [ "\$owner" = "remote_owner" ] || { echo "FAIL: журнал принадлежит '\$owner', а не remote_owner"; exit 1; }
  echo "OK: таблицы созданы владельцем remote_owner"

  # Права по умолчанию должны покрыть каждую таблицу из миграций (кроме журнала).
  missing="\$(as_role postgres "\$SUPER_PW" "
    SELECT string_agg(t.tablename || ':' || p.priv, ' ')
    FROM pg_tables t CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS p(priv)
    WHERE t.schemaname = 'public' AND t.tablename <> 'journal'
      AND NOT has_table_privilege('remote_app', format('public.%I', t.tablename), p.priv)")"
  [ -z "\$missing" ] || { echo "FAIL: у remote_app нет прав: \$missing"; exit 1; }
  tables="\$(as_role postgres "\$SUPER_PW" "SELECT string_agg(tablename, ' ' ORDER BY tablename) FROM pg_tables WHERE schemaname = 'public'")"
  echo "OK: remote_app читает и пишет все таблицы сервиса: \$tables"

  # Первый администратор — той же командой, что в бою; пароль приходит из канала.
  if ! printf '%s\n%s\n' "\$SMOKE_PW" "\$SMOKE_PW" | docker exec -i "\$NAME-node" \
      sh -c 'cd /work && node dist/cli/create-admin.js vo-smoke "Проверка Прогона"' >admin.log 2>&1; then
    echo "FAIL: create-admin не прошёл"; tail -n 20 admin.log; exit 1
  fi
  echo "OK: create-admin завёл администратора под remote_app"
  docker cp "\$DIR/src/scripts/remote-service-smoke.mjs" "\$NAME-node:/tmp/smoke.mjs" >/dev/null
  if ! docker exec -e SMOKE_LOGIN=vo-smoke -e SMOKE_PASSWORD="\$SMOKE_PW" "\$NAME-node" \
      node /tmp/smoke.mjs http://127.0.0.1:3000/api; then
    echo "FAIL: проверка API под remote_app"; docker exec "\$NAME-node" tail -n 30 /tmp/service.log; exit 1
  fi
else
  # Кода сервиса ещё нет: имитируем миграцию — таблицы создаёт владелец.
  as_role remote_owner "\$OWNER_PW" "
    CREATE TABLE journal (id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), action text NOT NULL);
    CREATE TABLE vo_check (id bigserial PRIMARY KEY, name text NOT NULL);" >/dev/null
  as_role remote_app "\$APP_PW" "
    INSERT INTO vo_check (name) VALUES ('a');
    UPDATE vo_check SET name = 'b';
    DELETE FROM vo_check;" >/dev/null
  echo "OK: в обычных таблицах remote_app читает, пишет, меняет и удаляет (миграции под владельцем — вручную)"
  as_role remote_app "\$APP_PW" "INSERT INTO journal (action) VALUES ('проверка')" >/dev/null
  # Владелец раздаёт права заново — событийный триггер должен снять их снова.
  as_role remote_owner "\$OWNER_PW" "GRANT ALL ON journal TO remote_app" >/dev/null
fi

as_role remote_app "\$APP_PW" "SELECT count(*) FROM journal" >/dev/null
echo "OK: remote_app читает журнал"
for priv in INSERT SELECT; do
  [ "\$(as_role remote_app "\$APP_PW" "SELECT has_table_privilege('public.journal', '\$priv')")" = "t" ] \
    || { echo "FAIL: у remote_app нет \$priv на журнал"; exit 1; }
done
echo "OK: remote_app может дописывать журнал"
expect_denied "UPDATE журнала" "UPDATE journal SET id = id WHERE false"
expect_denied "DELETE из журнала" "DELETE FROM journal WHERE false"
expect_denied "TRUNCATE журнала" "TRUNCATE journal"
expect_denied "создание таблиц" "CREATE TABLE vo_intruder (id int)"
expect_denied "изменение структуры журнала" "ALTER TABLE journal ADD COLUMN x int"
echo "OK: проверка на настоящем PostgreSQL пройдена"
EOF
