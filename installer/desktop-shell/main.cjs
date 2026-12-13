const { app, BrowserWindow, session, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const { spawn } = require("node:child_process");

const INSTALLER_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(INSTALLER_DIR, "..");
const SERVER_SCRIPT = path.join(INSTALLER_DIR, "run-local-server.mjs");
const ICON_PATH = path.join(
  INSTALLER_DIR,
  "assets",
  process.platform === "win32" ? "restocash.ico" : "restocash-icon.png",
);

const PORT = Number(process.env.RESTOCASH_PORT || 4173);
const APP_URL = `http://127.0.0.1:${PORT}`;

// FydeOS / Crostini / Linux container safety flags
if (process.platform === "linux") {
  app.commandLine.appendSwitch("no-sandbox");
  app.commandLine.appendSwitch("disable-gpu-sandbox");
  app.commandLine.appendSwitch("ozone-platform-hint", "auto");
}

// Store Electron userData OUTSIDE project root so auto-updates never touch local session/storage
const SAFE_USER_DATA_DIR = path.join(app.getPath("home"), ".restocash-erp-data", "desktop-profile");
try {
  fs.mkdirSync(SAFE_USER_DATA_DIR, { recursive: true });
  app.setPath("userData", SAFE_USER_DATA_DIR);
} catch {
  // fallback to default Electron userData
}

let mainWindow = null;
let serverProc = null;

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(`${APP_URL}/api/health`, { timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureLocalServerRunning() {
  const alreadyRunning = await checkHealth();
  if (alreadyRunning) {
    // Trigger background GitHub update check without blocking window open
    const req = http.get(`${APP_URL}/api/check-update`, { timeout: 4000 }, (res) => res.resume());
    req.on("error", () => {});
    return true;
  }

  const nodeBin = process.platform === "win32" ? "node.exe" : "node";
  serverProc = spawn(nodeBin, [SERVER_SCRIPT], {
    cwd: ROOT_DIR,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, RESTOCASH_PORT: String(PORT) },
  });
  serverProc.unref();

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (await checkHealth()) {
      return true;
    }
  }
  return false;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: "Restocash ERP — Standalone Desktop",
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#0b121c",
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: process.platform === "win32",
      webSecurity: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    if (!mainWindow) return;
    mainWindow.maximize();
    mainWindow.show();
  });

  // Handle print preview & external links cleanly without requiring an external browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === "about:blank" || url.startsWith(APP_URL) || url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          width: 1100,
          height: 820,
          icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
          },
        },
      };
    }
    if (url.startsWith("https://") || url.startsWith("http://")) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: "deny" };
  });

  mainWindow.loadURL(APP_URL);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    // Allow camera/media access for Gate Security QR Scanner inside local/LAN origins
    session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
      if (permission === "media" || permission === "clipboard-read" || permission === "clipboard-sanitized-write") {
        callback(true);
        return;
      }
      callback(false);
    });

    await ensureLocalServerRunning();
    createMainWindow();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
