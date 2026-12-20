const { app, BrowserWindow, dialog, session, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const { spawn } = require("node:child_process");

const isPackaged = Boolean(app && app.isPackaged);
const RESOURCES_DIR = isPackaged ? process.resourcesPath : path.resolve(__dirname, "..", "..");
const INSTALLER_DIR = isPackaged
  ? path.join(RESOURCES_DIR, "installer")
  : path.resolve(__dirname, "..");
const ROOT_DIR = isPackaged ? RESOURCES_DIR : path.resolve(INSTALLER_DIR, "..");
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

// Store Electron userData OUTSIDE app folder so updates/uninstall never erase local session/storage
const VAULT_ROOT_DIR = path.join(app.getPath("home"), ".restocash-erp-data");
const SAFE_USER_DATA_DIR = path.join(VAULT_ROOT_DIR, "desktop-profile");
const MAIN_LOG_FILE = path.join(VAULT_ROOT_DIR, "desktop-main.log");

try {
  fs.mkdirSync(SAFE_USER_DATA_DIR, { recursive: true });
  app.setPath("userData", SAFE_USER_DATA_DIR);
} catch {
  // fallback to default Electron userData
}

function appendMainLog(message) {
  try {
    fs.mkdirSync(VAULT_ROOT_DIR, { recursive: true });
    fs.appendFileSync(MAIN_LOG_FILE, `[${new Date().toISOString()}] ${message}\n`, "utf8");
  } catch {
    // ignore log write errors
  }
}

let mainWindow = null;
let serverProc = null;

function readExpectedAppVersion() {
  try {
    const pkgPath = path.join(ROOT_DIR, "package.json");
    if (fs.existsSync(pkgPath)) {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      return String(parsed?.version || "").trim();
    }
  } catch {
    // ignore
  }
  return "";
}

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(`${APP_URL}/api/health`, { timeout: 1500 }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        if (res.statusCode !== 200) {
          resolve({ ok: false, version: "", mode: "" });
          return;
        }
        try {
          const parsed = JSON.parse(body || "{}");
          resolve({
            ok: Boolean(parsed?.ok !== false),
            version: String(parsed?.version || "").trim(),
            mode: String(parsed?.mode || "").trim(),
          });
        } catch {
          resolve({ ok: true, version: "", mode: "" });
        }
      });
    });
    req.on("error", () => resolve({ ok: false, version: "", mode: "" }));
    req.on("timeout", () => {
      req.destroy();
      resolve({ ok: false, version: "", mode: "" });
    });
  });
}

function spawnLocalServerProcess() {
  if (!fs.existsSync(SERVER_SCRIPT)) {
    appendMainLog(`Server script not found at: ${SERVER_SCRIPT}`);
    return null;
  }

  // In packaged .exe mode, ALWAYS use the bundled Electron runtime as Node (requires ZERO system Node.js)
  // Also allow falling back to ELECTRON_RUN_AS_NODE if system node is missing in unpacked mode
  const spawnEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    RESTOCASH_PACKAGED: isPackaged ? "1" : "0",
    RESTOCASH_RESOURCES_DIR: RESOURCES_DIR,
    RESTOCASH_APP_ROOT: ROOT_DIR,
    RESTOCASH_PORT: String(PORT),
    RESTOCASH_PARENT_PID: String(process.pid),
    RESTOCASH_EXECUTABLE_PATH: process.execPath,
    RESTOCASH_ELECTRON_VERSION: String(process.versions?.electron || ""),
    RESTOCASH_IS_PORTABLE: process.env.PORTABLE_EXECUTABLE_FILE ? "1" : "0",
  };

  const child = spawn(process.execPath, [SERVER_SCRIPT], {
    cwd: ROOT_DIR,
    detached: !isPackaged,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    env: spawnEnv,
  });

  if (child.stderr) {
    child.stderr.on("data", (chunk) => {
      appendMainLog(`[server:stderr] ${String(chunk).trim()}`);
    });
  }
  child.on("error", (err) => {
    appendMainLog(`Failed to spawn local server: ${err?.message || err}`);
  });

  if (!isPackaged) {
    child.unref();
  }
  return child;
}

async function ensureLocalServerRunning() {
  const expectedVersion = readExpectedAppVersion();
  let alreadyRunning = await checkHealth();

  if (alreadyRunning.ok) {
    const versionMatches =
      !isPackaged ||
      !expectedVersion ||
      !alreadyRunning.version ||
      alreadyRunning.version === expectedVersion;
    if (versionMatches) {
      // Starting the desktop shell must not trigger a GitHub pull or replace editable files.
      return true;
    }

    appendMainLog(
      `Detected stale local server v${alreadyRunning.version} on port ${PORT} (expected v${expectedVersion}); waiting briefly for previous instance to exit.`,
    );
    for (let wait = 0; wait < 12; wait++) {
      await new Promise((r) => setTimeout(r, 350));
      alreadyRunning = await checkHealth();
      if (!alreadyRunning.ok) break;
      if (alreadyRunning.version === expectedVersion) return true;
    }
    if (alreadyRunning.ok && alreadyRunning.version !== expectedVersion) {
      appendMainLog(
        `Port ${PORT} is still occupied by server v${alreadyRunning.version} (expected v${expectedVersion}).`,
      );
      return false;
    }
  }

  serverProc = spawnLocalServerProcess();
  if (!serverProc) return false;

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const health = await checkHealth();
    if (health.ok) {
      return true;
    }
  }
  return false;
}

function stopManagedServer() {
  if (isPackaged && serverProc && !serverProc.killed) {
    try {
      serverProc.kill();
    } catch {
      // ignore
    }
    serverProc = null;
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: "Restocash ERP",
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
    if (
      !url ||
      url === "about:blank" ||
      url.startsWith(APP_URL) ||
      url.startsWith("http://127.0.0.1") ||
      url.startsWith("http://localhost")
    ) {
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
      if (
        permission === "media" ||
        permission === "clipboard-read" ||
        permission === "clipboard-sanitized-write"
      ) {
        callback(true);
        return;
      }
      callback(false);
    });

    const serverReady = await ensureLocalServerRunning();
    if (!serverReady) {
      dialog.showErrorBox(
        "Restocash ERP — Startup Error",
        `Could not start local application server on port ${PORT}.\nSee log: ${MAIN_LOG_FILE}`,
      );
      app.quit();
      return;
    }
    createMainWindow();
  });

  app.on("before-quit", () => {
    stopManagedServer();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      stopManagedServer();
      app.quit();
    }
  });
}
