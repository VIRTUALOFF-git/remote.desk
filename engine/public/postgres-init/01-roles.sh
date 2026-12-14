#!/bin/sh
# Роли базы remote-service. Выполняется ОДИН раз — при первом запуске postgres
# с пустой папкой ./pgdata (так устроен официальный образ).
#
#   remote_owner — владелец таблиц, им идут миграции (MIGRATION_DATABASE_URL);
#   remote_app   — рабочая роль сервиса (DATABASE_URL): читать и менять данные,
#                  но не схему; журнал — только читать и дописывать.
#
# Пароли приходят из .env через переменные контейнера и передаются в psql
# как переменные (:'...'), а не подстановкой в текст — кавычки в пароле не сломают SQL.
set -eu

: "${REMOTE_OWNER_PASSWORD:?нужен REMOTE_OWNER_PASSWORD}"
: "${REMOTE_APP_PASSWORD:?нужен REMOTE_APP_PASSWORD}"

psql -v ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v db="$POSTGRES_DB" \
  -v owner_password="$REMOTE_OWNER_PASSWORD" \
  -v app_password="$REMOTE_APP_PASSWORD" <<'SQL'
CREATE ROLE remote_owner LOGIN PASSWORD :'owner_password';
CREATE ROLE remote_app LOGIN PASSWORD :'app_password';

-- База принадлежит владельцу; посторонним ролям в неё не войти.
ALTER DATABASE :"db" OWNER TO remote_owner;
REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO remote_app;

-- Схема public в PostgreSQL 15+ принадлежит владельцу базы, создавать в ней
-- таблицы может только он. Рабочей роли — только доступ к объектам.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO remote_app;

-- Права на всё, что владелец создаст миграциями в будущем.
ALTER DEFAULT PRIVILEGES FOR ROLE remote_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO remote_app;
ALTER DEFAULT PRIVILEGES FOR ROLE remote_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO remote_app;

-- Журнал: только чтение и дописывание. Таблицу создаст миграция позже, поэтому
-- лишние права снимает событийный триггер — сразу после любой команды, которая
-- создаёт или меняет таблицу либо раздаёт права. Функция работает с правами
-- суперпользователя (SECURITY DEFINER), поэтому снимет права, кто бы ни выдал.
-- Вторая защита — триггер в самой таблице (миграция сервиса) запрещает
-- UPDATE/DELETE/TRUNCATE даже владельцу.
CREATE FUNCTION public.vo_journal_append_only_rights() RETURNS event_trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF to_regclass('public.journal') IS NOT NULL THEN
    REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.journal FROM remote_app;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.vo_journal_append_only_rights() FROM PUBLIC;

CREATE EVENT TRIGGER vo_journal_append_only_rights
  ON ddl_command_end
  WHEN TAG IN ('CREATE TABLE', 'CREATE TABLE AS', 'ALTER TABLE', 'GRANT', 'ALTER DEFAULT PRIVILEGES')
  EXECUTE FUNCTION public.vo_journal_append_only_rights();
SQL
