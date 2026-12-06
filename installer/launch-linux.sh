#!/usr/bin/env bash
set -euo pipefail

INSTALLER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$INSTALLER_DIR/.." && pwd)"
SERVER_SCRIPT="$INSTALLER_DIR/run-local-server.mjs"
PORT="${RESTOCASH_PORT:-4173}"
APP_URL="http://127.0.0.1:${PORT}"

is_running() {
  curl -fsS "${APP_URL}/api/health" >/dev/null 2>&1
}

if ! is_running; then
  nohup node "$SERVER_SCRIPT" >/tmp/restocash-erp-server.log 2>&1 &
  for _ in $(seq 1 30); do
    sleep 0.25
    if is_running; then
      break
    fi
  done
fi

if command -v google-chrome >/dev/null 2>&1; then
  nohup google-chrome --app="$APP_URL" --start-maximized >/dev/null 2>&1 &
elif command -v chromium >/dev/null 2>&1; then
  nohup chromium --app="$APP_URL" --start-maximized >/dev/null 2>&1 &
elif command -v chromium-browser >/dev/null 2>&1; then
  nohup chromium-browser --app="$APP_URL" --start-maximized >/dev/null 2>&1 &
elif command -v microsoft-edge >/dev/null 2>&1; then
  nohup microsoft-edge --app="$APP_URL" --start-maximized >/dev/null 2>&1 &
elif command -v brave-browser >/dev/null 2>&1; then
  nohup brave-browser --app="$APP_URL" --start-maximized >/dev/null 2>&1 &
elif command -v xdg-open >/dev/null 2>&1; then
  nohup xdg-open "$APP_URL" >/dev/null 2>&1 &
else
  echo "Restocash ERP is running at $APP_URL"
fi
