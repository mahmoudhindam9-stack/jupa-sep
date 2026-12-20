const { app, BrowserWindow, dialog, session, shell } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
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
let activePort = PORT;
let activeAppUrl = `http://127.0.0.1:${activePort}`;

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

process.on("uncaughtException", (err) => {
  appendMainLog(`[uncaughtException] ${err?.stack || err?.message || err}`);
});
process.on("unhandledRejection", (reason) => {
  appendMainLog(`[unhandledRejection] ${reason?.stack || reason?.message || reason}`);
});

let mainWindow = null;
let serverProc = null;
let lastServerExitInfo = null;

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

function checkHealth(portToCheck = activePort) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${portToCheck}/api/health`, { timeout: 1500 }, (res) => {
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
          const isRestocash = parsed?.ok === true && parsed?.app === "Restocash ERP";
          resolve({
            ok: isRestocash,
            version: String(parsed?.version || "").trim(),
            mode: String(parsed?.mode || "").trim(),
          });
        } catch {
          resolve({ ok: false, version: "", mode: "" });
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

function findFreeLoopbackPort() {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(null));
    probe.listen(0, "127.0.0.1", () => {
      const addr = probe.address();
      const freePort = addr && typeof addr === "object" ? addr.port : null;
      probe.close(() => resolve(freePort));
    });
  });
}

function spawnLocalServerProcess(targetPort = activePort) {
  if (!fs.existsSync(SERVER_SCRIPT)) {
    appendMainLog(`Server script not found at: ${SERVER_SCRIPT}`);
    return null;
  }

  lastServerExitInfo = null;
  // In packaged .exe mode, ALWAYS use the bundled Electron runtime as Node (requires ZERO system Node.js)
  // Also allow falling back to ELECTRON_RUN_AS_NODE if system node is missing in unpacked mode
  const spawnEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: "1",
    RESTOCASH_PACKAGED: isPackaged ? "1" : "0",
    RESTOCASH_RESOURCES_DIR: RESOURCES_DIR,
    RESTOCASH_APP_ROOT: ROOT_DIR,
    RESTOCASH_PORT: String(targetPort),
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

  if (child.stdout) {
    // Always drain stdout so Windows pipe buffers never fill up and block the server
    child.stdout.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) appendMainLog(`[server:stdout] ${text}`);
    });
  }
  if (child.stderr) {
    child.stderr.on("data", (chunk) => {
      const text = String(chunk).trim();
      if (text) appendMainLog(`[server:stderr] ${text}`);
    });
  }
  child.on("exit", (code, signal) => {
    lastServerExitInfo = { code, signal };
    appendMainLog(`[server:exit] code=${code} signal=${signal || "none"}`);
  });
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
  activePort = PORT;
  activeAppUrl = `http://127.0.0.1:${activePort}`;
  let alreadyRunning = await checkHealth(activePort);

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
      `Detected stale local server v${alreadyRunning.version} on port ${activePort} (expected v${expectedVersion}); waiting briefly for previous instance to exit.`,
    );
    for (let wait = 0; wait < 12; wait++) {
      await new Promise((r) => setTimeout(r, 350));
      alreadyRunning = await checkHealth(activePort);
      if (!alreadyRunning.ok) break;
      if (alreadyRunning.version === expectedVersion) return true;
    }
    if (alreadyRunning.ok && alreadyRunning.version !== expectedVersion) {
      const fallbackPort = await findFreeLoopbackPort();
      if (!fallbackPort) {
        appendMainLog(
          `Port ${PORT} is still occupied by server v${alreadyRunning.version} (expected v${expectedVersion}).`,
        );
        return false;
      }
      appendMainLog(
        `Port ${PORT} occupied by stale v${alreadyRunning.version}; falling back to free port ${fallbackPort}.`,
      );
      activePort = fallbackPort;
      activeAppUrl = `http://127.0.0.1:${activePort}`;
    }
  }

  serverProc = spawnLocalServerProcess(activePort);
  if (!serverProc) return false;

  let triedFallbackPort = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const health = await checkHealth(activePort);
    if (health.ok) {
      return true;
    }
    if (lastServerExitInfo && lastServerExitInfo.code !== 0) {
      appendMainLog(`Local server exited prematurely with code ${lastServerExitInfo.code}.`);
      return false;
    }
    if (lastServerExitInfo && lastServerExitInfo.code === 0) {
      if (triedFallbackPort) {
        appendMainLog(`Local server exited with code 0 again on fallback port ${activePort}.`);
        return false;
      }
      // Port was taken by another process (EADDRINUSE -> exit 0). Try a free ephemeral port once.
      const fallbackPort = await findFreeLoopbackPort();
      if (!fallbackPort || fallbackPort === activePort) return false;
      triedFallbackPort = true;
      appendMainLog(`Port ${activePort} unavailable; retrying local server on free port ${fallbackPort}.`);
      activePort = fallbackPort;
      activeAppUrl = `http://127.0.0.1:${activePort}`;
      serverProc = spawnLocalServerProcess(activePort);
      if (!serverProc) return false;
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

function buildLoadFailureHtml(errorDescription, failedUrl) {
  const safeDesc = String(errorDescription || "Unknown error")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const safeUrl = String(failedUrl || activeAppUrl)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><title>Restocash ERP</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b121c;color:#f1f5f9;font-family:'Segoe UI',Tahoma,sans-serif;padding:24px;text-align:center;"><div style="max-width:480px;background:#132033;border:1px solid #2b3f5e;border-radius:16px;padding:28px;"><h1 style="margin:0 0 12px;font-size:20px;">تعذر تحميل واجهة Restocash ERP</h1><p style="margin:0 0 16px;color:#cbd5e1;font-size:14px;line-height:1.7;">${safeDesc}<br/><span style="color:#94a3b8;font-size:12px;">${safeUrl}</span></p><button onclick="location.href='${activeAppUrl}'" style="background:#d4af37;color:#0b121c;border:none;border-radius:10px;padding:10px 24px;font-weight:700;cursor:pointer;">إعادة المحاولة</button></div></body></html>`;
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

  const revealWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isVisible()) {
      mainWindow.maximize();
      mainWindow.show();
    }
  };

  mainWindow.once("ready-to-show", revealWindow);
  const showFallbackTimer = setTimeout(revealWindow, 5000);
  if (typeof showFallbackTimer.unref === "function") showFallbackTimer.unref();

  let didRetryLoad = false;
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    appendMainLog(`[did-fail-load] code=${errorCode} desc=${errorDescription} url=${validatedURL}`);
    if (!didRetryLoad && mainWindow && !mainWindow.isDestroyed()) {
      didRetryLoad = true;
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(activeAppUrl);
      }, 600);
      return;
    }
    revealWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(buildLoadFailureHtml(errorDescription, validatedURL))}`,
      );
    }
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    appendMainLog(`[render-process-gone] reason=${details?.reason || "unknown"} exitCode=${details?.exitCode ?? ""}`);
    revealWindow();
  });

  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    if (level >= 3) {
      appendMainLog(`[renderer:error] ${message} (${sourceId}:${line})`);
    }
  });

  // Handle print preview & external links cleanly without requiring an external browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      !url ||
      url === "about:blank" ||
      url.startsWith(activeAppUrl) ||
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

  mainWindow.loadURL(activeAppUrl);

  mainWindow.on("closed", () => {
    clearTimeout(showFallbackTimer);
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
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
        `Could not start local application server on port ${activePort}.\nSee log: ${MAIN_LOG_FILE}`,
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
