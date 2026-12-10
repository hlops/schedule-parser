#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
cd "$PROJECT_DIR"

PLATFORM=${PLATFORM:-linux/arm64}
ARCHIVE=${ARCHIVE:-project-arm64.tar}
DEPLOY_HOST=${DEPLOY_HOST:-root@192.168.31.210}
DEPLOY_DIR=${DEPLOY_DIR:-/opt/schedule-parser}

export DOCKER_DEFAULT_PLATFORM="$PLATFORM"

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Не найдена команда: $1" >&2
    exit 1
  fi
}

need npx
need docker
need scp

for file in .env docker-compose.yaml; do
  if [ ! -f "$file" ]; then
    echo "Не найден обязательный файл: $file" >&2
    exit 1
  fi
done

echo "==> Сборка приложения"
npx nx run-many -t build

echo "==> Сборка Docker-образов для $PLATFORM"
docker compose build

echo "==> Сохранение образов в $ARCHIVE"
TMP_ARCHIVE="$ARCHIVE.tmp"
trap 'rm -f "$TMP_ARCHIVE"' EXIT HUP INT TERM
docker save -o "$TMP_ARCHIVE" \
  schedule-parser-web:latest \
  schedule-parser-api:latest \
  schedule-parser-proxy:latest
mv "$TMP_ARCHIVE" "$ARCHIVE"
trap - EXIT HUP INT TERM

echo "==> Копирование на $DEPLOY_HOST:$DEPLOY_DIR"
scp "$ARCHIVE" docker-compose.yaml .env "$DEPLOY_HOST:$DEPLOY_DIR/"

echo "==> Остановка локального стека"
docker compose down

echo "==> Готово. На удалённой машине выполните:"
echo "    cd $DEPLOY_DIR"
echo "    docker load -i $ARCHIVE"
echo "    docker compose up -d --no-build"
