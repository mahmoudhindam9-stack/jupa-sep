#!/usr/bin/env bash
set -euo pipefail

INSTALLER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$INSTALLER_DIR/.." && pwd)"
ASSETS_DIR="$INSTALLER_DIR/assets"
LOG_FILE="$INSTALLER_DIR/install-linux.log"
FIFO_FILE="/tmp/restocash_installer_fifo_$$"

: > "$LOG_FILE"
echo "=== Restocash ERP Linux Setup Started: $(date) ===" >> "$LOG_FILE"

SPLASH_PID=""
HAS_GUI=0
if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v python3 >/dev/null 2>&1; then
  if python3 -c "import tkinter" >/dev/null 2>&1; then
    mkfifo "$FIFO_FILE"
    python3 "$INSTALLER_DIR/linux-splash.py" < "$FIFO_FILE" &
    SPLASH_PID=$!
    exec 3>"$FIFO_FILE"
    HAS_GUI=1
  fi
fi

cleanup() {
  if [ "$HAS_GUI" -eq 1 ]; then
    echo "QUIT" >&3 2>/dev/null || true
    exec 3>&- 2>/dev/null || true
    rm -f "$FIFO_FILE"
  fi
}
trap cleanup EXIT

progress() {
  local pct="$1"
  local msg="$2"
  echo "[$pct%] $msg" >> "$LOG_FILE"
  if [ "$HAS_GUI" -eq 1 ]; then
    echo "${pct}|${msg}" >&3 || true
  else
    printf "\r\033[1;33m[Restocash ERP Setup %3s%%]\033[0m %s\n" "$pct" "$msg"
  fi
}

fail_with_error() {
  local err="$1"
  echo "ERROR: $err" >> "$LOG_FILE"
  cleanup
  if command -v zenity >/dev/null 2>&1 && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
    zenity --error --title="Restocash ERP Setup" --text="$err\n\nLog: $LOG_FILE" || true
  else
    echo "ERROR: $err (see $LOG_FILE)" >&2
  fi
  exit 1
}

cd "$ROOT_DIR"

# Step 1: Ensure Node.js LTS & standalone Desktop Engine libraries (Linux & FydeOS Crostini) are installed
progress 10 "Step 1/6: Checking Node.js & Linux/FydeOS runtime requirements..."
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  progress 18 "Step 1/6: Installing Node.js LTS automatically..."
  if command -v apt-get >/dev/null 2>&1; then
    if command -v pkexec >/dev/null 2>&1 && [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then
      pkexec bash -c "curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs" >> "$LOG_FILE" 2>&1 || fail_with_error "Unable to install Node.js automatically via apt."
    else
      sudo bash -c "curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y nodejs" >> "$LOG_FILE" 2>&1 || fail_with_error "Unable to install Node.js automatically via apt."
    fi
  elif command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs npm >> "$LOG_FILE" 2>&1 || fail_with_error "Unable to install Node.js via dnf."
  elif command -v pacman >/dev/null 2>&1; then
    sudo pacman -Sy --noconfirm nodejs npm >> "$LOG_FILE" 2>&1 || fail_with_error "Unable to install Node.js via pacman."
  else
    fail_with_error "Node.js 22+ is required. Please install Node.js LTS and re-run Setup for Linux."
  fi
fi

# Install lightweight native GUI libraries needed by Electron on FydeOS Crostini / minimal Debian (best effort)
if command -v apt-get >/dev/null 2>&1; then
  progress 24 "Step 1/6: Verifying FydeOS / Linux standalone window libraries..."
  LIB_CMD="apt-get update -qq && apt-get install -y --no-install-recommends libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libgtk-3-0 || true"
  if [ "$(id -u)" -eq 0 ]; then
    bash -c "$LIB_CMD" >> "$LOG_FILE" 2>&1 || true
  elif command -v sudo >/dev/null 2>&1; then
    sudo -n bash -c "$LIB_CMD" >> "$LOG_FILE" 2>&1 || true
  fi
fi

# Step 2: Install npm packages
progress 36 "Step 2/6: Installing Restocash ERP modules & dependencies..."
npm install --no-audit --no-fund >> "$LOG_FILE" 2>&1 || fail_with_error "npm install failed."

# Step 3: Build offline production bundle
progress 58 "Step 3/6: Building offline-ready production application..."
npm run build >> "$LOG_FILE" 2>&1 || fail_with_error "npm run build failed."

# Step 4: Install standalone browserless Desktop App Engine (Electron) for Linux & FydeOS
DESKTOP_SHELL_DIR="$INSTALLER_DIR/desktop-shell"
if [ -f "$DESKTOP_SHELL_DIR/package.json" ]; then
  progress 78 "Step 4/6: Installing standalone Desktop Engine (no browser required)..."
  (cd "$DESKTOP_SHELL_DIR" && npm install --no-audit --no-fund) >> "$LOG_FILE" 2>&1 || echo "Warning: Electron install skipped; falling back to local app window." >> "$LOG_FILE"
fi

# Step 5: Install luxury icon & Desktop / FydeOS App Launcher shortcuts
progress 92 "Step 5/6: Installing Desktop & FydeOS Application Launcher shortcut..."
chmod +x "$INSTALLER_DIR/launch-linux.sh" "$INSTALLER_DIR/linux-installer.sh" "$INSTALLER_DIR/run-local-server.mjs"

ICON_TARGET_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
APP_MENU_DIR="$HOME/.local/share/applications"
mkdir -p "$ICON_TARGET_DIR" "$APP_MENU_DIR"

ICON_PATH="$ICON_TARGET_DIR/restocash-erp.png"
if [ -f "$ASSETS_DIR/restocash-icon.png" ]; then
  cp -f "$ASSETS_DIR/restocash-icon.png" "$ICON_PATH"
fi

DESKTOP_ENTRY="[Desktop Entry]
Version=1.0
Type=Application
Name=Restocash ERP
GenericName=Hospitality & Financial ERP Suite
Comment=Restocash ERP — Standalone Offline + Cloud Sync App (Linux & FydeOS)
Exec=\"$INSTALLER_DIR/launch-linux.sh\"
Path=$ROOT_DIR
Icon=$ICON_PATH
Terminal=false
Categories=Office;Finance;
StartupNotify=true
"

printf "%s" "$DESKTOP_ENTRY" > "$APP_MENU_DIR/restocash-erp.desktop"
chmod +x "$APP_MENU_DIR/restocash-erp.desktop"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APP_MENU_DIR" >/dev/null 2>&1 || true
fi

DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
if [ -d "$DESKTOP_DIR" ]; then
  printf "%s" "$DESKTOP_ENTRY" > "$DESKTOP_DIR/Restocash ERP.desktop"
  chmod +x "$DESKTOP_DIR/Restocash ERP.desktop"
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_DIR/Restocash ERP.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi

# Step 6: Launch standalone desktop app
progress 100 "Step 6/6: Installation complete! Launching standalone Restocash ERP..."
sleep 1.0
"$INSTALLER_DIR/launch-linux.sh"
