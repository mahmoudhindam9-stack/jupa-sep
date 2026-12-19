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
else
  # Server already running: do not pull or replace source files automatically.
  : # no-op; keep the existing source tree unchanged.
fi

# 1. Preferred: Launch built-in standalone Electron desktop window (NO external browser required — works on Linux & FydeOS)
DESKTOP_SHELL_DIR="$INSTALLER_DIR/desktop-shell"
ELECTRON_BIN="$DESKTOP_SHELL_DIR/node_modules/.bin/electron"
if [ -x "$ELECTRON_BIN" ]; then
  nohup "$ELECTRON_BIN" "$DESKTOP_SHELL_DIR" --no-sandbox --ozone-platform-hint=auto >/tmp/restocash-erp-desktop.log 2>&1 &
  exit 0
fi

# 2. Fallback: Browser app mode if Electron is not installed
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
