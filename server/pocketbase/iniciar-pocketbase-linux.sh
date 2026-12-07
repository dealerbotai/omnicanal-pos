#!/usr/bin/env bash
set -euo pipefail

PB_VERSION="0.40.6"
PORT="${PORT:-4580}"
INSTALL_DIR="${INSTALL_DIR:-/opt/omnicanal-pocketbase}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

mkdir -p "$INSTALL_DIR/pb_migrations" "$INSTALL_DIR/pb_hooks" "$INSTALL_DIR/pb_public/app-updates" "$INSTALL_DIR/pb_public/botas" "$INSTALL_DIR/pb_data"

if [ ! -x "$INSTALL_DIR/pocketbase" ]; then
  ARCH="$(uname -m)"
  PB_ARCH="amd64"
  if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then PB_ARCH="arm64"; fi
  echo "==> Descargando PocketBase v${PB_VERSION} para linux_${PB_ARCH}..."
  curl -fsSL "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${PB_ARCH}.zip" -o /tmp/pb.zip
  unzip -o /tmp/pb.zip pocketbase -d "$INSTALL_DIR"
  chmod +x "$INSTALL_DIR/pocketbase"
  rm -f /tmp/pb.zip
fi

cp -r "$SCRIPT_DIR/pb_migrations/"* "$INSTALL_DIR/pb_migrations/"
cp -r "$SCRIPT_DIR/pb_hooks/"* "$INSTALL_DIR/pb_hooks/"

echo "==> Iniciando PocketBase en 0.0.0.0:${PORT}..."
exec "$INSTALL_DIR/pocketbase" serve \
  --http="0.0.0.0:${PORT}" \
  --dir="$INSTALL_DIR/pb_data" \
  --migrationsDir="$INSTALL_DIR/pb_migrations" \
  --hooksDir="$INSTALL_DIR/pb_hooks" \
  --publicDir="$INSTALL_DIR/pb_public"
