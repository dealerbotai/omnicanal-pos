#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-4580}"
TOKEN="${TOKEN-}"
INSTALL_DIR="${INSTALL_DIR:-/opt/omnicanal-rust-sync}"
SRC_DIR="${SRC_DIR:-${INSTALL_DIR}/src}"
FORCE_ENV="${FORCE_ENV:-0}"
SERVICE_NAME="omnicanal-rust-sync"
ENV_FILE="/etc/${SERVICE_NAME}.env"
UNIT_FILE="/etc/systemd/system/${SERVICE_NAME}.service"

echo "==> [1/6] Verificando herramientas de compilación (gcc, curl, ca-certificates)..."
if ! command -v gcc >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq build-essential curl ca-certificates
fi

echo "==> [2/6] Verificando toolchain Rust en Linux..."
if [ -f "$HOME/.cargo/env" ]; then
  # shellcheck disable=SC1091
  . "$HOME/.cargo/env"
fi
export PATH="$HOME/.cargo/bin:$PATH"

if ! command -v cargo >/dev/null 2>&1; then
  echo "    Instalando rustup (perfil minimal)..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --no-modify-path
  # shellcheck disable=SC1091
  . "$HOME/.cargo/env"
  export PATH="$HOME/.cargo/bin:$PATH"
fi

if [ ! -f "$SRC_DIR/rust/Cargo.toml" ]; then
  echo "ERROR: No se encontró $SRC_DIR/rust/Cargo.toml" >&2
  exit 1
fi

echo "==> [3/6] Ejecutando pruebas Rust (omnicanal-core + omnicanal-sync-server)..."
export CARGO_BUILD_JOBS="${CARGO_BUILD_JOBS:-2}"
cargo test --manifest-path "$SRC_DIR/rust/Cargo.toml" --release -p omnicanal-core -p omnicanal-sync-server

echo "==> [4/6] Compilando omnicanal-sync-server (--release)..."
cargo build --manifest-path "$SRC_DIR/rust/Cargo.toml" --release -p omnicanal-sync-server

mkdir -p "$INSTALL_DIR/sync_data" "$INSTALL_DIR/pb_public/app-updates" "$INSTALL_DIR/pb_public/botas"

if systemctl is-active --quiet "$SERVICE_NAME"; then
  echo "    Deteniendo servicio previo $SERVICE_NAME antes de actualizar binario..."
  systemctl stop "$SERVICE_NAME"
fi

cp "$SRC_DIR/rust/target/release/omnicanal-sync-server" "$INSTALL_DIR/omnicanal-sync-server"
chmod +x "$INSTALL_DIR/omnicanal-sync-server"

echo "    Limpiando artefactos intermedios de compilación..."
cargo clean --manifest-path "$SRC_DIR/rust/Cargo.toml" || true

echo "==> [5/6] Configurando $ENV_FILE y servicio systemd ($SERVICE_NAME)..."
if [ ! -f "$ENV_FILE" ] || [ "$FORCE_ENV" = "1" ]; then
  cat >"$ENV_FILE" <<EOF
OMNICANAL_SYNC_BIND=0.0.0.0:${PORT}
OMNICANAL_SYNC_TOKEN=${TOKEN}
OMNICANAL_SYNC_DATA_DIR=${INSTALL_DIR}/sync_data
OMNICANAL_PUBLIC_DIR=${INSTALL_DIR}/pb_public
RUST_LOG=omnicanal_sync_server=info,tower_http=warn
EOF
  chmod 600 "$ENV_FILE"
fi

cat >"$UNIT_FILE" <<EOF
[Unit]
Description=Omnicanal Rust Sync Engine (Sharded SQLite WAL)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=${ENV_FILE}
WorkingDirectory=${INSTALL_DIR}
ExecStart=${INSTALL_DIR}/omnicanal-sync-server
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable --now "$SERVICE_NAME"

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
  echo "    Abriendo puerto ${PORT}/tcp en ufw..."
  ufw allow "${PORT}/tcp" >/dev/null
fi

echo "==> [6/6] Verificando salud local en http://127.0.0.1:${PORT}/api/sync/ping..."
sleep 2
if [ -n "$TOKEN" ]; then
  curl -fsS -H "x-bridge-token: ${TOKEN}" "http://127.0.0.1:${PORT}/api/sync/ping"
else
  curl -fsS "http://127.0.0.1:${PORT}/api/sync/ping"
fi
echo ""
echo "Instalación completada. Binario activo en ${INSTALL_DIR}/omnicanal-sync-server"
