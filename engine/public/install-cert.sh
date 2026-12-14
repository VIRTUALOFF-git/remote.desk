#!/bin/sh
# Вызывается certbot после получения или продления сертификата (--deploy-hook).
# Кладёт сертификат под именами, которые ждёт сервер соединения. Сначала пишем
# во временные файлы, потом переименовываем: сервер никогда не увидит половину файла.
set -eu

src="${RENEWED_LINEAGE:?RENEWED_LINEAGE is not set (run only as certbot deploy hook)}"
dst=/engine-certs
bundle="$dst/remote.virtualoff.ru_bundle.crt"
key="$dst/remote.virtualoff.ru.key"

mkdir -p "$dst"
umask 077
cp "$src/privkey.pem" "$key.tmp"
cp "$src/fullchain.pem" "$bundle.tmp"
chmod 600 "$key.tmp"
chmod 644 "$bundle.tmp"
mv -f "$key.tmp" "$key"
mv -f "$bundle.tmp" "$bundle"
# Запасной самоподписанный корень больше не нужен — программы доверяют Let's Encrypt.
rm -f "$dst/remote.virtualoff.ru_root.crt"
echo "Сертификат установлен: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
