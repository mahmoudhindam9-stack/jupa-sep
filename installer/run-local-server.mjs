#!/usr/bin/env node
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exec } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const CONFIG_DIR = path.join(ROOT_DIR, "config");
const COMMIT_MARKER_FILE = path.join(CONFIG_DIR, ".restocash-commit-sha");
const UPDATER_LOG_FILE = path.join(__dirname, "updater.log");

// Persistent User Data Vault stored OUTSIDE ROOT_DIR so code updates can NEVER touch or erase it
const VAULT_DIR = path.join(os.homedir(), ".restocash-erp-data");
const VAULT_FILE = path.join(VAULT_DIR, "vault-snapshot.json");
const VAULT_PREV_FILE = path.join(VAULT_DIR, "vault-snapshot.prev.json");
const LAN_CONFIG_FILE = path.join(VAULT_DIR, "lan-config.json");

const HOST = "127.0.0.1";
const PORT = Number(process.env.RESTOCASH_PORT || 4173);
const DEFAULT_LAN_PORT = Number(process.env.RESTOCASH_LAN_PORT || 4174);
const GITHUB_REPO = process.env.RESTOCASH_GITHUB_REPO || "mahmoudhindam9-stack/jupa-sep";
const GITHUB_BRANCH = process.env.RESTOCASH_GITHUB_BRANCH || "main";

let currentBuildId = getInitialBuildId();
let currentCommitSha = readSavedCommitSha();
let isUpdatingInBackground = false;
let lastAutoCheckAt = null;
let lastUpdatedAt = null;
let lastUpdateError = null;
let lastUpdateStatus = "idle";

// Offline Local Network (LAN) server state
let lanServer = null;
let lanActivePort = DEFAULT_LAN_PORT;
let lanEnabled = false;
const recentLanClients = new Map();

function getLanIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(interfaces || {})) {
    if (!Array.isArray(list)) continue;
    for (const addr of list) {
      if (!addr || addr.internal) continue;
      if (addr.family !== "IPv4" && addr.family !== 4) continue;
      const ip = String(addr.address || "").trim();
      if (!ip || ip.startsWith("169.254.")) continue;
      const priority =
        ip.startsWith("192.168.")
          ? 1
          : ip.startsWith("10.")
            ? 2
            : /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
              ? 3
              : 4;
      candidates.push({ name, address: ip, priority });
    }
  }
  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

function readLanConfig() {
  try {
    if (fs.existsSync(LAN_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LAN_CONFIG_FILE, "utf8"));
      return {
        enabled: Boolean(parsed?.enabled),
        port: Number(parsed?.port) > 1024 && Number(parsed?.port) < 65535 ? Number(parsed.port) : DEFAULT_LAN_PORT,
      };
    }
  } catch {
    // ignore
  }
  return { enabled: false, port: DEFAULT_LAN_PORT };
}

function writeLanConfig(enabled, port) {
  try {
    ensureVaultDir();
    fs.writeFileSync(
      LAN_CONFIG_FILE,
      JSON.stringify({ enabled: Boolean(enabled), port: Number(port || DEFAULT_LAN_PORT), updatedAt: new Date().toISOString() }),
      "utf8",
    );
  } catch {
    // ignore
  }
}

function getActiveLanClientsCount() {
  const cutoff = Date.now() - 5 * 60 * 1000;
  let count = 0;
  for (const [ip, ts] of recentLanClients.entries()) {
    if (ts >= cutoff) count += 1;
    else recentLanClients.delete(ip);
  }
  return count;
}

function getLanStatusPayload() {
  const addresses = getLanIPv4Addresses();
  const primaryIp = addresses[0]?.address || "127.0.0.1";
  const running = Boolean(lanServer && lanServer.listening);
  const lanUrl = running ? `http://${primaryIp}:${lanActivePort}` : null;
  const gateScannerUrl = running ? `http://${primaryIp}:${lanActivePort}/gate-scanner` : null;
  return {
    ok: true,
    enabled: lanEnabled,
    running,
    port: lanActivePort,
    primaryIp,
    lanUrl,
    gateScannerUrl,
    addresses: addresses.map((a) => ({
      name: a.name,
      address: a.address,
      url: `http://${a.address}:${lanActivePort}`,
    })),
    connectedClientsCount: getActiveLanClientsCount(),
    hostname: os.hostname(),
  };
}

function startLanServer(requestedPort) {
  return new Promise((resolve) => {
    if (lanServer && lanServer.listening) {
      lanEnabled = true;
      writeLanConfig(true, lanActivePort);
      resolve(getLanStatusPayload());
      return;
    }

    const basePort =
      Number(requestedPort) > 1024 && Number(requestedPort) < 65535
        ? Number(requestedPort)
        : lanActivePort || DEFAULT_LAN_PORT;

    const tryPort = (portToTry, attemptsLeft) => {
      const candidate = http.createServer(handleHttpRequest);
      candidate.once("error", (err) => {
        if (err && err.code === "EADDRINUSE" && attemptsLeft > 0) {
          tryPort(portToTry + 1, attemptsLeft - 1);
          return;
        }
        appendUpdaterLog(`LAN server failed on port ${portToTry}: ${err?.message || err}`);
        resolve({
          ...getLanStatusPayload(),
          ok: false,
          error: err?.message || "Could not start LAN server",
        });
      });
      candidate.listen(portToTry, "0.0.0.0", () => {
        lanServer = candidate;
        lanActivePort = portToTry;
        lanEnabled = true;
        writeLanConfig(true, lanActivePort);
        const status = getLanStatusPayload();
        appendUpdaterLog(`Offline LAN server started at ${status.lanUrl || `http://0.0.0.0:${portToTry}`}`);
        resolve(status);
      });
    };

    tryPort(basePort, 6);
  });
}

function stopLanServer() {
  return new Promise((resolve) => {
    lanEnabled = false;
    writeLanConfig(false, lanActivePort);
    if (!lanServer) {
      resolve(getLanStatusPayload());
      return;
    }
    const closing = lanServer;
    lanServer = null;
    closing.close(() => {
      appendUpdaterLog("Offline LAN server stopped.");
      resolve(getLanStatusPayload());
    });
  });
}

function appendUpdaterLog(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    fs.appendFileSync(UPDATER_LOG_FILE, line, "utf8");
  } catch {
    // ignore log write errors
  }
}

function readLocalPackageJson() {
  try {
    const pkgPath = path.join(ROOT_DIR, "package.json");
    if (fs.existsSync(pkgPath)) {
      return JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    }
  } catch {
    // ignore
  }
  return {};
}

function readLocalVersion() {
  const pkg = readLocalPackageJson();
  return String(pkg?.version || "0.0.0").trim();
}

function getInitialBuildId() {
  try {
    const metaFile = path.join(DIST_DIR, "build-meta.json");
    if (fs.existsSync(metaFile)) {
      const parsed = JSON.parse(fs.readFileSync(metaFile, "utf8"));
      if (parsed?.buildId) return String(parsed.buildId);
    }
  } catch {
    // ignore
  }
  try {
    const idx = path.join(DIST_DIR, "index.html");
    if (fs.existsSync(idx)) {
      return String(Math.floor(fs.statSync(idx).mtimeMs));
    }
  } catch {
    // ignore
  }
  return String(Date.now());
}

function readSavedCommitSha() {
  try {
    if (fs.existsSync(COMMIT_MARKER_FILE)) {
      return fs.readFileSync(COMMIT_MARKER_FILE, "utf8").trim();
    }
  } catch {
    // ignore
  }
  return "";
}

function writeSavedCommitSha(sha) {
  try {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
    fs.writeFileSync(COMMIT_MARKER_FILE, String(sha || "").trim(), "utf8");
    currentCommitSha = String(sha || "").trim();
  } catch {
    // ignore
  }
}

function ensureVaultDir() {
  if (!fs.existsSync(VAULT_DIR)) {
    fs.mkdirSync(VAULT_DIR, { recursive: true });
  }
}

function readLocalVault() {
  try {
    if (fs.existsSync(VAULT_FILE)) {
      const raw = fs.readFileSync(VAULT_FILE, "utf8");
      if (raw && raw.trim()) return JSON.parse(raw);
    }
    if (fs.existsSync(VAULT_PREV_FILE)) {
      const rawPrev = fs.readFileSync(VAULT_PREV_FILE, "utf8");
      if (rawPrev && rawPrev.trim()) return JSON.parse(rawPrev);
    }
  } catch (err) {
    appendUpdaterLog(`Vault read error: ${err?.message || err}`);
  }
  return null;
}

function writeLocalVault(snapshot) {
  ensureVaultDir();
  const payload = {
    ...snapshot,
    savedAt: new Date().toISOString(),
    appVersion: readLocalVersion(),
  };
  const serialized = JSON.stringify(payload);
  const tmpFile = `${VAULT_FILE}.tmp-${Date.now()}`;
  fs.writeFileSync(tmpFile, serialized, "utf8");
  if (fs.existsSync(VAULT_FILE)) {
    try {
      fs.copyFileSync(VAULT_FILE, VAULT_PREV_FILE);
    } catch {
      // ignore prev backup copy failure
    }
  }
  fs.renameSync(tmpFile, VAULT_FILE);
  return payload.savedAt;
}

function execAsync(cmd, cwd = ROOT_DIR) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    if (process.platform === "win32" && fs.existsSync("C:\\Program Files\\nodejs")) {
      env.Path = `C:\\Program Files\\nodejs;${env.Path || env.PATH || ""}`;
    }
    exec(cmd, { cwd, env, maxBuffer: 40 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || stdout || err.message || "").trim()));
      } else {
        resolve((stdout || "").trim());
      }
    });
  });
}

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          "User-Agent": "Restocash-ERP-Desktop-Updater",
          Accept: "application/vnd.github.v3+json",
          "Cache-Control": "no-cache",
        },
        timeout: 12000,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          fetchJson(res.headers.location).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode}`));
          res.resume();
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("timeout", () => {
      req.destroy(new Error("Request timeout"));
    });
    req.on("error", reject);
  });
}

function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: { "User-Agent": "Restocash-ERP-Desktop-Updater" },
        timeout: 60000,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          downloadFile(res.headers.location, destPath).then(resolve).catch(reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`Download HTTP ${res.statusCode}`));
          res.resume();
          return;
        }
        const fileStream = fs.createWriteStream(destPath);
        res.pipe(fileStream);
        fileStream.on("finish", () => {
          fileStream.close(() => resolve(destPath));
        });
        fileStream.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Download timeout")));
    req.on("error", reject);
  });
}

const PRESERVED_TOP_LEVEL_ENTRIES = new Set([
  "node_modules",
  ".git",
  ".env",
  ".env.local",
  ".env.production",
  "dist",
  ".restocash-data",
]);

function copyStagingTreeIntoRoot(stagingRoot, targetRoot) {
  const entries = fs.readdirSync(stagingRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (PRESERVED_TOP_LEVEL_ENTRIES.has(entry.name)) {
      continue;
    }
    const srcPath = path.join(stagingRoot, entry.name);
    const destPath = path.join(targetRoot, entry.name);

    // Preserve local commit marker & updater logs inside config/ and installer/
    if (entry.isDirectory()) {
      if (!fs.existsSync(destPath)) {
        fs.mkdirSync(destPath, { recursive: true });
      }
      copyDirectoryRecursivePreservingLocal(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copyDirectoryRecursivePreservingLocal(srcDir, destDir) {
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".restocash-commit-sha" ||
      entry.name === "updater.log" ||
      entry.name === "install-windows.log" ||
      entry.name === "install-linux.log" ||
      entry.name === ".env" ||
      entry.name === ".env.local"
    ) {
      continue;
    }
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      if (!fs.existsSync(destPath)) {
        fs.mkdirSync(destPath, { recursive: true });
      }
      copyDirectoryRecursivePreservingLocal(srcPath, destPath);
    } else {
      try {
        fs.copyFileSync(srcPath, destPath);
      } catch (err) {
        appendUpdaterLog(`Warning: could not overwrite ${destPath}: ${err?.message || err}`);
      }
    }
  }
}

async function extractGitHubArchiveSafely() {
  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-stage-"));
  const archiveExt = process.platform === "win32" ? "zip" : "tar.gz";
  const tmpArchive = path.join(os.tmpdir(), `restocash-update-${Date.now()}.${archiveExt}`);
  const archiveUrl =
    process.platform === "win32"
      ? `https://codeload.github.com/${GITHUB_REPO}/zip/refs/heads/${GITHUB_BRANCH}`
      : `https://codeload.github.com/${GITHUB_REPO}/tar.gz/refs/heads/${GITHUB_BRANCH}`;

  try {
    await downloadFile(archiveUrl, tmpArchive);
    if (process.platform === "win32") {
      // Native PowerShell Expand-Archive is far more reliable than bsdtar on Windows paths
      await execAsync(
        `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -LiteralPath '${tmpArchive.replace(/'/g, "''")}' -DestinationPath '${stagingDir.replace(/'/g, "''")}' -Force"`,
      );
    } else {
      await execAsync(`tar -xzf "${tmpArchive}" -C "${stagingDir}"`);
    }

    const extractedEntries = fs.readdirSync(stagingDir, { withFileTypes: true });
    const innerFolder = extractedEntries.find((e) => e.isDirectory());
    const sourceRoot = innerFolder ? path.join(stagingDir, innerFolder.name) : stagingDir;

    copyStagingTreeIntoRoot(sourceRoot, ROOT_DIR);
  } finally {
    try {
      if (fs.existsSync(tmpArchive)) fs.unlinkSync(tmpArchive);
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

async function checkAndApplyGitHubUpdates(options = {}) {
  const force = Boolean(options.force);
  if (isUpdatingInBackground) {
    return { updated: false, reason: "already_updating", isUpdating: true };
  }
  isUpdatingInBackground = true;
  lastAutoCheckAt = new Date().toISOString();
  lastUpdateError = null;
  lastUpdateStatus = "checking";

  try {
    const commitData = await fetchJson(
      `https://api.github.com/repos/${GITHUB_REPO}/commits/${GITHUB_BRANCH}`,
    );
    const remoteSha = String(commitData?.sha || "").trim();
    if (!remoteSha) {
      lastUpdateStatus = "idle";
      return { updated: false, reason: "no_remote_sha" };
    }

    // Initialize local git SHA if this installation is a git clone
    if (!currentCommitSha && fs.existsSync(path.join(ROOT_DIR, ".git"))) {
      try {
        const localGitSha = await execAsync("git rev-parse HEAD");
        if (localGitSha) {
          writeSavedCommitSha(localGitSha);
        }
      } catch {
        // ignore
      }
    }

    // Also compare remote package.json version to catch updates even if commit marker was never initialized
    let remotePkgVersion = "";
    try {
      const remotePkg = await fetchJson(
        `https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_BRANCH}/package.json?_t=${Date.now()}`,
      );
      remotePkgVersion = String(remotePkg?.version || "").trim();
    } catch {
      // non-fatal
    }

    const localVersion = readLocalVersion();
    const versionMismatch =
      Boolean(remotePkgVersion) && Boolean(localVersion) && remotePkgVersion !== localVersion;

    if (!force && currentCommitSha && currentCommitSha === remoteSha && !versionMismatch) {
      lastUpdateStatus = "up_to_date";
      return { updated: false, reason: "up_to_date", commitSha: remoteSha, localVersion };
    }

    appendUpdaterLog(
      `Applying GitHub update (${currentCommitSha ? currentCommitSha.slice(0, 7) : "initial"} -> ${remoteSha.slice(0, 7)}, local v${localVersion} -> remote v${remotePkgVersion || localVersion})`,
    );
    console.log(
      `[Restocash Auto-Updater] New GitHub update detected (${remoteSha.slice(0, 7)}). Applying automatically while preserving all user data...`,
    );

    const prevPkgRaw = fs.existsSync(path.join(ROOT_DIR, "package.json"))
      ? fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8")
      : "";

    lastUpdateStatus = "downloading";

    if (fs.existsSync(path.join(ROOT_DIR, ".git"))) {
      // Backup .env / .env.local if present before hard reset
      const envBackup = {};
      for (const envName of [".env", ".env.local"]) {
        const p = path.join(ROOT_DIR, envName);
        if (fs.existsSync(p)) {
          envBackup[envName] = fs.readFileSync(p, "utf8");
        }
      }
      await execAsync(
        `git fetch origin ${GITHUB_BRANCH} && git reset --hard origin/${GITHUB_BRANCH}`,
      );
      for (const [envName, content] of Object.entries(envBackup)) {
        fs.writeFileSync(path.join(ROOT_DIR, envName), content, "utf8");
      }
    } else {
      await extractGitHubArchiveSafely();
    }

    const nextPkgRaw = fs.existsSync(path.join(ROOT_DIR, "package.json"))
      ? fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8")
      : "";

    if (nextPkgRaw !== prevPkgRaw) {
      lastUpdateStatus = "installing_deps";
      appendUpdaterLog("package.json changed — running npm install --no-audit --no-fund...");
      await execAsync("npm install --no-audit --no-fund");
    }

    lastUpdateStatus = "building";
    appendUpdaterLog("Running npm run build...");
    await execAsync("npm run build");

    writeSavedCommitSha(remoteSha);
    currentBuildId = getInitialBuildId();
    lastUpdatedAt = new Date().toISOString();
    lastUpdateStatus = "updated";
    appendUpdaterLog(
      `Successfully updated to ${remoteSha.slice(0, 7)} (v${readLocalVersion()}, build ${currentBuildId})`,
    );
    console.log(
      `[Restocash Auto-Updater] Successfully updated to ${remoteSha.slice(0, 7)} (Build ${currentBuildId})`,
    );
    return {
      updated: true,
      commitSha: remoteSha,
      buildId: currentBuildId,
      localVersion: readLocalVersion(),
    };
  } catch (err) {
    const msg = err?.message || "offline";
    lastUpdateError = msg;
    lastUpdateStatus = "error";
    appendUpdaterLog(`Update check/apply skipped or failed: ${msg}`);
    return { updated: false, reason: msg, error: msg };
  } finally {
    isUpdatingInBackground = false;
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function safeResolve(baseDir, reqPathname) {
  const decoded = decodeURIComponent(reqPathname.split("?")[0] || "/");
  const normalized = path.normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, "");
  const fullPath = path.join(baseDir, normalized);
  if (!fullPath.startsWith(baseDir)) return null;
  return fullPath;
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  const isImmutable = filePath.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    "Content-Type": contentType,
    "Cache-Control": isImmutable ? "public, max-age=31536000, immutable" : "no-store, no-cache",
  });
  fs.createReadStream(filePath).pipe(res);
}

function readJsonBody(req, maxBytes = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function handleHttpRequest(req, res) {
  const remoteIp = String(req.socket?.remoteAddress || "").replace(/^::ffff:/, "");
  if (remoteIp && remoteIp !== "127.0.0.1" && remoteIp !== "::1") {
    recentLanClients.set(remoteIp, Date.now());
  }

  const parsedUrl = new URL(req.url || "/", `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const urlPath = parsedUrl.pathname;

  if (urlPath === "/api/health") {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        ok: true,
        app: "Restocash ERP",
        mode: "offline-desktop",
        port: PORT,
        version: readLocalVersion(),
        buildId: currentBuildId,
        commitSha: currentCommitSha || null,
        isUpdating: isUpdatingInBackground,
        updateStatus: lastUpdateStatus,
        lastAutoCheckAt,
        lastUpdatedAt,
        lastError: lastUpdateError,
        vaultExists: fs.existsSync(VAULT_FILE),
        lan: getLanStatusPayload(),
      }),
    );
    return;
  }

  if (urlPath === "/api/lan/status") {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(getLanStatusPayload()));
    return;
  }

  if (urlPath === "/api/lan/start" && (req.method === "POST" || req.method === "GET")) {
    const portParam = parsedUrl.searchParams.get("port");
    startLanServer(portParam ? Number(portParam) : undefined).then((status) => {
      res.writeHead(status.ok ? 200 : 500, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(status));
    });
    return;
  }

  if (urlPath === "/api/lan/stop" && (req.method === "POST" || req.method === "GET")) {
    stopLanServer().then((status) => {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(status));
    });
    return;
  }

  if (urlPath === "/api/check-update") {
    const force = parsedUrl.searchParams.get("force") === "1";
    checkAndApplyGitHubUpdates({ force }).then((result) => {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          ok: true,
          ...result,
          version: readLocalVersion(),
          buildId: currentBuildId,
          commitSha: currentCommitSha || null,
          isUpdating: isUpdatingInBackground,
          lastError: lastUpdateError,
        }),
      );
    });
    return;
  }

  if (urlPath === "/api/local-vault") {
    if (req.method === "GET") {
      const snapshot = readLocalVault();
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          ok: true,
          exists: Boolean(snapshot),
          snapshot,
        }),
      );
      return;
    }
    if (req.method === "POST") {
      readJsonBody(req)
        .then((body) => {
          const savedAt = writeLocalVault(body || {});
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify({ ok: true, savedAt }));
        })
        .catch((err) => {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ ok: false, error: err?.message || "Invalid payload" }));
        });
      return;
    }
    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
    return;
  }

  // 1. Try dist/ exact file
  const distCandidate = safeResolve(DIST_DIR, urlPath);
  if (distCandidate && fs.existsSync(distCandidate) && fs.statSync(distCandidate).isFile()) {
    serveFile(res, distCandidate);
    return;
  }

  // 2. Try public/ exact file (icons, manifest, sw, assets, training assets)
  const publicCandidate = safeResolve(PUBLIC_DIR, urlPath);
  if (publicCandidate && fs.existsSync(publicCandidate) && fs.statSync(publicCandidate).isFile()) {
    serveFile(res, publicCandidate);
    return;
  }

  // 3. SPA fallback -> dist/index.html
  const indexHtml = path.join(DIST_DIR, "index.html");
  if (fs.existsSync(indexHtml)) {
    serveFile(res, indexHtml);
    return;
  }

  res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Restocash ERP build not found. Please run Setup for Windows or Setup for Linux first.");
}

const server = http.createServer(handleHttpRequest);

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    // Another Restocash ERP server instance is already serving cleanly on this port.
    process.exit(0);
  }
  console.error("[Restocash Local Server]", err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  appendUpdaterLog(`Desktop server started at http://${HOST}:${PORT} (v${readLocalVersion()})`);
  console.log(`Restocash ERP Local Offline Server running at http://${HOST}:${PORT}`);

  // Restore saved LAN server mode automatically if previously enabled
  const savedLan = readLanConfig();
  if (savedLan.enabled) {
    void startLanServer(savedLan.port);
  }

  // Automatically check for new GitHub updates right after startup and every 60 seconds when online
  setTimeout(() => {
    void checkAndApplyGitHubUpdates();
  }, 3000);
  setInterval(() => {
    void checkAndApplyGitHubUpdates();
  }, 60 * 1000);
});
