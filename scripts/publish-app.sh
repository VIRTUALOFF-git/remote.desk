#!/usr/bin/env bash
# Выкладка свежей программы на сайт: https://<адрес сайта>/download/<файл>.
#
#   bash scripts/publish-app.sh             выложить
#   DRY_RUN=1 bash scripts/publish-app.sh   только скачать и проверить, сервер не трогать
#
# Что делает:
#   1. Берёт последние УСПЕШНЫЕ сборки ветки main (Windows и macOS) из GitHub Actions.
#   2. Сверяет каждый файл с контрольными суммами из сборки (файл без суммы не выкладывается).
#   3. Даёт файлам постоянные имена — ссылки на сайте не меняются от версии к версии.
#   4. Загружает в стек на сервере через временную папку; каждый файл заменяется целиком.
#
# Вход — только по SSH-ключу (алиас из ~/.ssh/config). Пароли не нужны.
set -euo pipefail

HOST="${DEPLOY_HOST:-remote-desk}"
STACK="${DEPLOY_STACK:-remote-public}"
BRANCH="${APP_BRANCH:-main}"
SSH=(ssh -o BatchMode=yes "$HOST")

# Шаблон имени файла из сборки → постоянное имя на сайте.
MAPPING=(
  "virtualoff-remote-win-x64-v*.exe|virtualoff-remote-windows.exe"
  "virtualoff-remote-win-x64-portable-v*.zip|virtualoff-remote-windows-portable.zip"
  "virtualoff-remote-macos-arm64-v*.pkg|virtualoff-remote-mac-apple-silicon.pkg"
  "virtualoff-remote-macos-x64-v*.pkg|virtualoff-remote-mac-intel.pkg"
)

fail() { echo "FAIL: $*" >&2; exit 1; }

cd "$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

latest_run() {
  gh run list --workflow "$1" --branch "$BRANCH" --status success -L 1 \
    --json databaseId --jq '.[0].databaseId // empty'
}

for wf in engine-windows.yml engine-macos.yml; do
  run="$(latest_run "$wf")"
  [ -n "$run" ] || fail "нет успешной сборки $wf в ветке $BRANCH"
  echo "Сборка $wf: запуск $run"
  gh run download "$run" -D "$WORK/raw/$wf" \
    || fail "не удалось скачать сборку $run (файлы сборок хранятся 30 дней — перезапустите сборку в Actions)"
done

# Каждый файл сборки сверяем с SHA256SUMS.txt своей папки.
# Сборка Windows пишет список с концами строк CRLF — приводим к обычным, иначе sha256sum не найдёт файлы.
while IFS= read -r sums; do
  tr -d '\r' < "$sums" > "$sums.lf" && mv -f "$sums.lf" "$sums"
  (cd "$(dirname "$sums")" && sha256sum -c --quiet SHA256SUMS.txt) \
    || fail "контрольная сумма не сошлась в $(basename "$(dirname "$sums")")"
done < <(find "$WORK/raw" -name SHA256SUMS.txt)

OUT="$WORK/out"
mkdir -p "$OUT"
: > "$OUT/version.txt"
for pair in "${MAPPING[@]}"; do
  pattern="${pair%%|*}"
  target="${pair##*|}"
  mapfile -t found < <(find "$WORK/raw" -type f -name "$pattern")
  [ "${#found[@]}" -eq 1 ] || fail "ожидался ровно один файл $pattern, найдено ${#found[@]}"
  src="${found[0]}"
  # Файл обязан быть в списке сумм своей сборки — иначе его целостность никто не проверил.
  grep -qF "  $(basename "$src")" "$(dirname "$src")/SHA256SUMS.txt" 2>/dev/null \
    || fail "у файла $(basename "$src") нет контрольной суммы в сборке"
  cp "$src" "$OUT/$target"
  echo "$target  ←  $(basename "$src")" >> "$OUT/version.txt"
done
(cd "$OUT" && sha256sum -- *.exe *.zip *.pkg > SHA256SUMS.txt)
SUM="$(cd "$OUT" && sha256sum SHA256SUMS.txt | cut -d' ' -f1)"

if [ -n "${DRY_RUN:-}" ]; then
  echo "OK: проверка без выкладки пройдена, сервер не тронут"
  cat "$OUT/version.txt"
  exit 0
fi

REMOTE_DIR="$("${SSH[@]}" "mkdir -p ~/$STACK/downloads && mktemp -d ~/$STACK/.downloads-incoming-XXXXXX")"
case "$REMOTE_DIR" in */.downloads-incoming-*) ;; *) fail "не удалось создать папку на сервере" ;; esac
scp -q -o BatchMode=yes "$OUT"/* "$HOST:$REMOTE_DIR/"

# shellcheck disable=SC2087  # переменные подставляются здесь намеренно
"${SSH[@]}" bash -s <<EOF
set -euo pipefail
DIR="$REMOTE_DIR"
trap 'rm -rf "\$DIR"' EXIT
cd "\$DIR"
echo "$SUM  SHA256SUMS.txt" | sha256sum -c --quiet - || { echo "FAIL: список сумм повреждён при загрузке"; exit 1; }
sha256sum -c --quiet SHA256SUMS.txt || { echo "FAIL: файлы повреждены при загрузке"; exit 1; }
chmod 644 ./*
# Переименование внутри одного диска — каждый файл заменяется мгновенно, без «половинок».
for f in ./*; do mv -f "\$f" "\$HOME/$STACK/downloads/"; done
ls -l "\$HOME/$STACK/downloads"
EOF

echo "OK: программа выложена"
cat "$OUT/version.txt"
