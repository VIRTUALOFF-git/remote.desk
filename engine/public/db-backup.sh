#!/bin/sh
# Ежедневная копия базы remote-service (сервис db-backup в compose.yaml).
#
# Раз в час проверяет, есть ли копия за сегодня (по UTC); если нет — делает
# pg_dump -Fc в /backups. Так копия появится и после перезапуска, и после сбоя:
# неудачная попытка повторится через час. Копии старше BACKUP_KEEP_DAYS дней удаляются.
# Ошибки — в лог контейнера: docker compose logs db-backup.
#
# Подключение — из переменных PGHOST, PGUSER, PGPASSWORD, PGDATABASE.
# Восстановление: см. README.md, раздел «Копии базы».
set -u

DIR=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
umask 077
trap 'exit 0' TERM INT

log() { echo "$(date -u '+%F %T') $*"; }

backup() {
  if [ ! -w "$DIR" ]; then
    log "ОШИБКА: нет права записи в папку копий (./backups должна принадлежать BACKUP_UID)" >&2
    return 0
  fi
  today="$(date -u +%F)"
  if ls "$DIR"/remote-"$today"_*.dump >/dev/null 2>&1; then
    return 0
  fi
  file="$DIR/remote-${today}_$(date -u +%H%M).dump"
  if pg_dump -Fc --no-password -f "$file.part" 2>"$DIR/.last-error"; then
    mv "$file.part" "$file"
    rm -f "$DIR/.last-error"
    log "копия готова: $(basename "$file") ($(du -h "$file" | cut -f1))"
  else
    rm -f "$file.part"
    log "ОШИБКА: копия базы не сделана, повтор через час: $(tr '\n' ' ' <"$DIR/.last-error")" >&2
  fi
  # Старые копии: -mtime +N — старше N полных суток.
  find "$DIR" -maxdepth 1 -name 'remote-*.dump' -mtime "+$((KEEP_DAYS - 1))" -print -delete |
    while read -r old; do log "удалена старая копия: $(basename "$old")"; done
}

log "копирование базы: раз в сутки, храним $KEEP_DAYS дней"
while :; do
  backup
  sleep 3600 &
  wait $!
done
