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

# Step 1: Ensure Node.js LTS is installed
progress 12 "Step 1/5: Checking Node.js runtime requirements..."
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  progress 20 "Step 1/5: Installing Node.js LTS automatically..."
  if command -v apt-get >/dev/null 2>&1; then
    if command -v pkexec >/dev/null 2>&1; then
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

# Step 2: Install npm packages
progress 42 "Step 2/5: Installing Restocash ERP modules & dependencies..."
npm install --no-audit --no-fund >> "$LOG_FILE" 2>&1 || fail_with_error "npm install failed."

# Step 3: Build offline production bundle
progress 72 "Step 3/5: Building offline-ready desktop production bundle..."
npm run build >> "$LOG_FILE" 2>&1 || fail_with_error "npm run build failed."

# Step 4: Install luxury icon & Desktop/Menu shortcuts
progress 90 "Step 4/5: Installing luxury Desktop & Application Menu icon..."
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
Comment=Restocash ERP — Offline-First POS, Accounting, HR, Mall & Park Management
Exec=\"$INSTALLER_DIR/launch-linux.sh\"
Path=$ROOT_DIR
Icon=$ICON_PATH
Terminal=false
Categories=Office;Finance;
StartupNotify=true
"

printf "%s" "$DESKTOP_ENTRY" > "$APP_MENU_DIR/restocash-erp.desktop"
chmod +x "$APP_MENU_DIR/restocash-erp.desktop"

DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
if [ -d "$DESKTOP_DIR" ]; then
  printf "%s" "$DESKTOP_ENTRY" > "$DESKTOP_DIR/Restocash ERP.desktop"
  chmod +x "$DESKTOP_DIR/Restocash ERP.desktop"
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_DIR/Restocash ERP.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi

# Step 5: Launch app
progress 100 "Step 5/5: Installation complete! Launching Restocash ERP..."
sleep 1.1
"$INSTALLER_DIR/launch-linux.sh"
