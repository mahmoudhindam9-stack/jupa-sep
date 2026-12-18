#!/usr/bin/env node
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { exec, execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const IS_PACKAGED = process.env.RESTOCASH_PACKAGED === "1";
const BASE_APP_DIR = process.env.RESTOCASH_APP_ROOT
  ? path.resolve(process.env.RESTOCASH_APP_ROOT)
  : process.env.RESTOCASH_RESOURCES_DIR
    ? path.resolve(process.env.RESTOCASH_RESOURCES_DIR)
    : ROOT_DIR;
const DIST_DIR = path.join(BASE_APP_DIR, "dist");
const PUBLIC_DIR = path.join(BASE_APP_DIR, "public");

// Persistent User Data Vault stored OUTSIDE app installation folder so updates/uninstall NEVER erase it
const VAULT_DIR = path.join(os.homedir(), ".restocash-erp-data");
const VAULT_FILE = path.join(VAULT_DIR, "vault-snapshot.json");
const VAULT_PREV_FILE = path.join(VAULT_DIR, "vault-snapshot.prev.json");
const LAN_CONFIG_FILE = path.join(VAULT_DIR, "lan-config.json");
const CONFIG_DIR = IS_PACKAGED ? VAULT_DIR : path.join(ROOT_DIR, "config");
const COMMIT_MARKER_FILE = path.join(CONFIG_DIR, ".restocash-commit-sha");
const UPDATER_LOG_FILE = IS_PACKAGED ? path.join(VAULT_DIR, "updater.log") : path.join(__dirname, "updater.log");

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
    if (IS_PACKAGED) {
      ensureVaultDir();
    }
    fs.appendFileSync(UPDATER_LOG_FILE, line, "utf8");
  } catch {
    // ignore log write errors
  }
}

function readLocalPackageJson() {
  const candidates = [
    path.join(BASE_APP_DIR, "package.json"),
    path.join(ROOT_DIR, "package.json"),
  ];
  for (const pkgPath of candidates) {
    try {
      if (fs.existsSync(pkgPath)) {
        return JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      }
    } catch {
      // ignore
    }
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

function fetchJson(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) {
      reject(new Error("GitHub request exceeded the redirect limit."));
      return;
    }
    const requestUrl = new URL(url);
    if (requestUrl.protocol !== "https:") {
      reject(new Error("GitHub update requests must use HTTPS."));
      return;
    }
    const req = https.get(
      requestUrl,
      {
        headers: {
          "User-Agent": "Restocash-ERP-Desktop-Updater",
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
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
          const redirectUrl = new URL(res.headers.location, requestUrl);
          if (redirectUrl.protocol !== "https:") {
            reject(new Error("GitHub redirected the update request to a non-HTTPS URL."));
            res.resume();
            return;
          }
          fetchJson(redirectUrl.toString(), redirectCount + 1).then(resolve).catch(reject);
          res.resume();
          return;
        }
        if (res.statusCode !== 200) {
          const status = Number(res.statusCode || 0);
          const remaining = String(res.headers["x-ratelimit-remaining"] || "");
          const resetAt = Number(res.headers["x-ratelimit-reset"] || 0);
          const rateLimitHint =
            status === 403 && remaining === "0"
              ? " (GitHub API rate limit exceeded" +
                (resetAt ? "; resets at " + new Date(resetAt * 1000).toISOString() : "") +
                ")"
              : "";
          reject(new Error(`HTTP ${status}${rateLimitHint}`));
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

function downloadFile(url, destPath, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 10) {
      reject(new Error("GitHub release download exceeded the redirect limit."));
      return;
    }
    const requestUrl = new URL(url);
    if (requestUrl.protocol !== "https:") {
      reject(new Error("Release downloads must use HTTPS."));
      return;
    }
    const req = https.get(
      requestUrl,
      {
        headers: {
          "User-Agent": "Restocash-ERP-Desktop-Updater",
          Accept: "application/octet-stream",
          "Cache-Control": "no-cache",
        },
        timeout: 10 * 60 * 1000,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          const redirectUrl = new URL(res.headers.location, requestUrl);
          if (redirectUrl.protocol !== "https:") {
            reject(new Error("GitHub redirected the installer download to a non-HTTPS URL."));
            res.resume();
            return;
          }
          downloadFile(redirectUrl.toString(), destPath, redirectCount + 1).then(resolve).catch(reject);
          res.resume();
          return;
        }
        if (res.statusCode !== 200) {
          const status = Number(res.statusCode || 0);
          const detail =
            status === 403
              ? " (GitHub/CDN denied the asset request; retry or use the direct Release download link)"
              : "";
          reject(new Error(`Download HTTP ${status}${detail}`));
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

function quotePowerShell(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * Download the GitHub Windows setup asset, validate it, and hand installation
 * to a detached PowerShell process that waits for Electron to exit.
 */
async function startPackagedWindowsInstaller(latestRelease, targetVersion) {
  if (process.platform !== "win32") {
    throw new Error("التحديث التلقائي لمثبت EXE متاح على Windows فقط.");
  }

  const releaseTag = String(latestRelease?.tag_name || "").replace(/^[vV]/, "").split("-")[0];
  // electron-builder's Portable target runs an extracted inner app from TEMP.
  // PORTABLE_EXECUTABLE_FILE is the actual user-facing Portable EXE that must
  // be replaced; process.execPath alone would point at the temporary inner app.
  const portableExecutablePath = String(process.env.PORTABLE_EXECUTABLE_FILE || "").trim();
  const isPortableBuild =
    Boolean(portableExecutablePath && path.isAbsolute(portableExecutablePath) && fs.existsSync(portableExecutablePath));
  const appExecutable = isPortableBuild
    ? portableExecutablePath
    : String(process.env.RESTOCASH_EXECUTABLE_PATH || "").trim();
  if (!appExecutable || !path.isAbsolute(appExecutable) || !fs.existsSync(appExecutable)) {
    throw new Error("تعذر تحديد ملف EXE الحقيقي المفتوح حاليًا لتحديثه في نفس المسار.");
  }

  // Keep the distribution type consistent. Portable installations must be
  // replaced with the original Portable launcher; Setup installations must
  // be upgraded in their existing installation directory.
  const artifactKind = isPortableBuild ? "Portable" : "Setup";
  const expectedAssetName = "Restocash-ERP-" + artifactKind + "-" + targetVersion + ".exe";
  const matchingRelease = releaseTag === targetVersion ? latestRelease : null;
  const asset = Array.isArray(matchingRelease?.assets)
    ? matchingRelease.assets.find((item) => item?.name === expectedAssetName && typeof item?.browser_download_url === "string")
    : null;
  // GitHub's unauthenticated REST API is rate-limited. Do not make it a hard
  // dependency: the public release asset URL is deterministic from its tag/name.
  const assetDownloadUrl =
    asset?.browser_download_url ||
    "https://github.com/" + GITHUB_REPO + "/releases/download/v" +
      encodeURIComponent(targetVersion) + "/" + encodeURIComponent(expectedAssetName);

  const parentPid = Number(process.env.RESTOCASH_PARENT_PID || 0);
  if (!Number.isInteger(parentPid) || parentPid <= 0) {
    throw new Error("تعذر تحديد عملية البرنامج الحالية لإغلاقها بأمان قبل التحديث.");
  }

  const updateDir = path.join(VAULT_DIR, "updates");
  fs.mkdirSync(updateDir, { recursive: true });
  const safeVersion = targetVersion.replace(/[^0-9A-Za-z.-]/g, "_");
  const installerPath = path.join(updateDir, expectedAssetName);
  const partialPath = installerPath + ".download";
  const scriptPath = path.join(updateDir, "install-" + artifactKind.toLowerCase() + "-" + safeVersion + ".ps1");
  const logPath = path.join(VAULT_DIR, "updater-install.log");

  try {
    lastUpdateStatus = "downloading_installer";
    appendUpdaterLog(
      "Downloading " + expectedAssetName + " for " + artifactKind.toLowerCase() +
      " installation from " + assetDownloadUrl,
    );
    try {
      await downloadFile(assetDownloadUrl, partialPath);
    } catch (primaryDownloadError) {
      // If release metadata provided the API asset URL, try it once as a fallback.
      if (!asset?.url || asset.url === assetDownloadUrl) throw primaryDownloadError;
      try { fs.rmSync(partialPath, { force: true }); } catch { /* ignore */ }
      appendUpdaterLog("Browser download URL failed; retrying via GitHub asset API URL.");
      await downloadFile(asset.url, partialPath);
    }

    const stats = fs.statSync(partialPath);
    if (stats.size < 1024 * 1024) {
      throw new Error("ملف التحديث الذي تم تنزيله أصغر من الحجم المتوقع؛ تم رفضه.");
    }
    if (Number(asset?.size) > 0 && stats.size !== Number(asset.size)) {
      throw new Error("حجم ملف التحديث غير مطابق لـ GitHub (" + stats.size + "/" + asset.size + " bytes).");
    }

    const fd = fs.openSync(partialPath, "r");
    const signature = Buffer.alloc(2);
    fs.readSync(fd, signature, 0, 2, 0);
    fs.closeSync(fd);
    if (signature.toString("ascii") !== "MZ") {
      throw new Error("الملف الذي تم تنزيله ليس ملف Windows EXE صالحًا.");
    }

    if (typeof asset?.digest === "string" && asset.digest.startsWith("sha256:")) {
      const actualDigest = await hashFileSha256(partialPath);
      const expectedDigest = asset.digest.slice("sha256:".length).toLowerCase();
      if (actualDigest.toLowerCase() !== expectedDigest) {
        throw new Error("فشل التحقق من SHA-256 لملف التحديث؛ لم يتم تشغيله.");
      }
    }

    try { fs.rmSync(installerPath, { force: true }); } catch { /* ignore stale file */ }
    fs.renameSync(partialPath, installerPath);

    const ps = [
      "$ErrorActionPreference = 'Stop'",
      "$InstallerPath = " + quotePowerShell(installerPath),
      "$AppExePath = " + quotePowerShell(appExecutable),
      "$UpdateLog = " + quotePowerShell(logPath),
      "$TargetVersion = " + quotePowerShell(targetVersion),
      "$IsPortable = " + (isPortableBuild ? "$true" : "$false"),
      "$ParentPid = " + parentPid,
      "$ServerPid = " + process.pid,
      "$HealthUrl = 'http://127.0.0.1:4173/api/health'",
      "$PortableLauncherPid = 0",
      "function Write-UpdateLog([string]$Message) { Add-Content -LiteralPath $UpdateLog -Value ((Get-Date -Format o) + ' ' + $Message) -Encoding UTF8 }",
      "try {",
      "  if ($IsPortable) {",
      "    try { $PortableLauncher = Get-Process | Where-Object { $_.Path -and [System.IO.Path]::GetFullPath($_.Path) -eq $AppExePath } | Select-Object -First 1; if ($PortableLauncher) { $PortableLauncherPid = [int]$PortableLauncher.Id } } catch { Write-UpdateLog ('Could not identify Portable launcher PID: ' + $_.Exception.Message) }",
      "  }",
      "  Write-UpdateLog ('Waiting for Restocash ERP to close before installing v' + $TargetVersion + ' (' + $(if ($IsPortable) { 'Portable' } else { 'Setup' }) + ').')",
      "  if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {",
      "    try { Wait-Process -Id $ParentPid -Timeout 120 -ErrorAction Stop } catch { Stop-Process -Id $ParentPid -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }",
      "  }",
      "  if ($IsPortable -and $PortableLauncherPid -gt 0 -and $PortableLauncherPid -ne $ParentPid) {",
      "    try { Wait-Process -Id $PortableLauncherPid -Timeout 45 -ErrorAction Stop } catch { Stop-Process -Id $PortableLauncherPid -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }",
      "  }",
      "  # The Electron parent normally stops its managed server on exit. Only stop",
      "  # the exact child server process started by this desktop instance.",
      "  if ($ServerPid -gt 0) { Stop-Process -Id $ServerPid -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }",
      "  if ($IsPortable) {",
      "    # Replace the exact Portable EXE that was launched. Do not install a",
      "    # separate Setup copy in AppData and then reopen the old Portable file.",
      "    $NewExePath = $AppExePath + '.update-' + $TargetVersion",
      "    $BackupExePath = $AppExePath + '.previous'",
      "    Copy-Item -LiteralPath $InstallerPath -Destination $NewExePath -Force",
      "    $NewSignature = [System.IO.File]::ReadAllBytes($NewExePath)",
      "    if ($NewSignature.Length -lt 2 -or [System.Text.Encoding]::ASCII.GetString($NewSignature, 0, 2) -ne 'MZ') { throw 'Downloaded Portable EXE failed its MZ signature check.' }",
      "    Remove-Item -LiteralPath $BackupExePath -Force -ErrorAction SilentlyContinue",
      "    Move-Item -LiteralPath $AppExePath -Destination $BackupExePath -Force",
      "    try { Move-Item -LiteralPath $NewExePath -Destination $AppExePath -Force } catch { Move-Item -LiteralPath $BackupExePath -Destination $AppExePath -Force; throw }",
      "    Write-UpdateLog ('Replaced Portable executable in place: ' + $AppExePath)",
      "  } else {",
      "    # Preserve custom installation locations. NSIS /D must be the final",
      "    # argument; without it a custom install can be left untouched while",
      "    # the updater silently installs a second copy in the default folder.",
      "    $InstallDir = Split-Path -Parent $AppExePath",
      "    $InstallerArguments = '/S /D=' + [char]34 + $InstallDir + [char]34",
      "    Write-UpdateLog ('Installing Setup into the existing directory: ' + $InstallDir)",
      "    $InstallProcess = Start-Process -FilePath $InstallerPath -ArgumentList $InstallerArguments -Wait -PassThru",
      "    if ($InstallProcess.ExitCode -ne 0) { throw ('Installer exited with code ' + $InstallProcess.ExitCode) }",
      "    if (!(Test-Path -LiteralPath $AppExePath)) { throw ('The installer did not update the running EXE path: ' + $AppExePath) }",
      "    $InstalledPackagePath = Join-Path $InstallDir 'resources\\package.json'",
      "    if (!(Test-Path -LiteralPath $InstalledPackagePath)) { throw ('Installed package version file was not found: ' + $InstalledPackagePath) }",
      "    $InstalledPackage = Get-Content -LiteralPath $InstalledPackagePath -Raw -Encoding UTF8 | ConvertFrom-Json",
      "    if ([string]$InstalledPackage.version -ne $TargetVersion) { throw ('Installed version mismatch. Expected ' + $TargetVersion + ', found ' + [string]$InstalledPackage.version) }",
      "    Write-UpdateLog ('Setup installed and package.json confirms v' + $TargetVersion)",
      "  }",
      "  Start-Sleep -Seconds 2",
      "  Start-Process -FilePath $AppExePath",
      "  Write-UpdateLog 'Application restart requested; verifying the version reported by the local server.'",
      "  $Verified = $false",
      "  $ReportedVersion = ''",
      "  for ($i = 0; $i -lt 45; $i++) {",
      "    try {",
      "      $Health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2",
      "      $ReportedVersion = [string]$Health.version",
      "      if ($ReportedVersion -eq $TargetVersion) { $Verified = $true; break }",
      "    } catch { }",
      "    Start-Sleep -Seconds 1",
      "  }",
      "  if (!$Verified) { throw ('The app restarted but is still reporting version ' + $ReportedVersion + '; expected ' + $TargetVersion + '. The update was not confirmed.') }",
      "  Write-UpdateLog ('SUCCESS: local server confirms Restocash ERP v' + $TargetVersion)",
      "  Start-Sleep -Seconds 3",
      "  Remove-Item -LiteralPath $InstallerPath -Force -ErrorAction SilentlyContinue",
      "  Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue",
      "} catch { Write-UpdateLog ('UPDATE FAILED: ' + $_.Exception.Message); exit 1 }"
    ].join("\r\n");
    fs.writeFileSync(scriptPath, ps, "utf8");

    const helper = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", scriptPath], {
      detached: true, stdio: "ignore", windowsHide: true,
    });
    if (!helper.pid) throw new Error("تعذر تشغيل مساعد تثبيت تحديث Windows.");
    helper.unref();

    lastUpdateStatus = "installer_started";
    appendUpdaterLog(
      "Verified " + expectedAssetName + " (mode " + artifactKind.toLowerCase() +
      "); update helper started (pid " + helper.pid + ").",
    );
    setTimeout(() => {
      try { process.kill(parentPid, "SIGTERM"); } catch { /* app already closed */ }
    }, 1400).unref();

    return {
      installerStarted: true,
      remoteVersion: targetVersion,
      installerName: expectedAssetName,
      installMode: isPortableBuild ? "portable_in_place" : "setup_same_directory",
      message:
        "تم التحقق من ملف " + artifactKind + " للإصدار v" + targetVersion +
        ". سيغلق البرنامج، ويستبدل النسخة المفتوحة نفسها، ثم يتحقق من رقم الإصدار بعد إعادة التشغيل.",
    };
  } catch (error) {
    for (const file of [partialPath, installerPath, scriptPath]) {
      try { fs.rmSync(file, { force: true }); } catch { /* ignore cleanup errors */ }
    }
    throw error;
  }
}


/**
 * Update the renderer/runtime payload of an installed Windows Setup build without
 * replacing Electron itself. Portable builds are excluded because their resources
 * are unpacked from the launcher EXE into a temporary directory on every launch.
 */
function copyDirectoryContents(sourceDir, destinationDir, skipRootNames = [], relativePath = "") {
  fs.mkdirSync(destinationDir, { recursive: true });
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    if (!relativePath && skipRootNames.includes(entry.name)) continue;
    const sourcePath = path.join(sourceDir, entry.name);
    const destinationPath = path.join(destinationDir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error("App update bundle contains an unsupported symbolic link: " + entry.name);
    }
    if (entry.isDirectory()) {
      copyDirectoryContents(sourcePath, destinationPath, [], path.join(relativePath, entry.name));
    } else if (entry.isFile()) {
      fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
      fs.copyFileSync(sourcePath, destinationPath);
    }
  }
}

async function applyPackagedAppUpdateBundle(latestRelease, targetVersion) {
  const releaseTag = String(latestRelease?.tag_name || "")
    .replace(/^[vV]/, "")
    .split("-")[0];
  if (releaseTag && releaseTag !== targetVersion) {
    throw new Error("GitHub latest release tag does not match the target application version.");
  }

  const assetName = "Restocash-ERP-App-" + targetVersion + ".zip";
  const asset = Array.isArray(latestRelease?.assets)
    ? latestRelease.assets.find((item) => item?.name === assetName)
    : null;
  const downloadUrl =
    (typeof asset?.browser_download_url === "string" && asset.browser_download_url) ||
    "https://github.com/" + GITHUB_REPO + "/releases/download/v" +
      encodeURIComponent(targetVersion) + "/" + encodeURIComponent(assetName);

  const updateDir = path.join(VAULT_DIR, "updates");
  fs.mkdirSync(updateDir, { recursive: true });
  const archivePath = path.join(updateDir, assetName);
  const extractDir = path.join(updateDir, "app-bundle-" + targetVersion.replace(/[^0-9A-Za-z.-]/g, "_"));
  const packagePath = path.join(BASE_APP_DIR, "package.json");
  const indexPath = path.join(DIST_DIR, "index.html");
  const buildMetaPath = path.join(DIST_DIR, "build-meta.json");

  try {
    lastUpdateStatus = "downloading_app_bundle";
    appendUpdaterLog("Downloading app-only update bundle " + assetName + " from " + downloadUrl);
    await downloadFile(downloadUrl, archivePath);

    const stats = fs.statSync(archivePath);
    if (stats.size < 128 * 1024) {
      throw new Error("App update ZIP is smaller than the minimum expected size; refusing the update.");
    }
    if (Number(asset?.size) > 0 && stats.size !== Number(asset.size)) {
      throw new Error("App update ZIP size does not match GitHub release metadata.");
    }

    const fd = fs.openSync(archivePath, "r");
    const signature = Buffer.alloc(2);
    fs.readSync(fd, signature, 0, 2, 0);
    fs.closeSync(fd);
    if (signature.toString("ascii") !== "PK") {
      throw new Error("The downloaded app update is not a valid ZIP archive.");
    }

    if (typeof asset?.digest === "string" && asset.digest.startsWith("sha256:")) {
      const actualDigest = await hashFileSha256(archivePath);
      const expectedDigest = asset.digest.slice("sha256:".length).toLowerCase();
      if (actualDigest.toLowerCase() !== expectedDigest) {
        throw new Error("SHA-256 verification failed for the app update ZIP.");
      }
    }

    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.mkdirSync(extractDir, { recursive: true });
    const extraction = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        "Expand-Archive -LiteralPath " + quotePowerShell(archivePath) +
          " -DestinationPath " + quotePowerShell(extractDir) + " -Force",
      ],
      { timeout: 120000 },
    );
    if (!extraction.ok) {
      throw new Error("Could not extract app update ZIP: " + (extraction.stderr || extraction.error || "PowerShell extraction failed."));
    }

    const stagedDist = path.join(extractDir, "dist");
    const stagedPublic = path.join(extractDir, "public");
    const stagedPackagePath = path.join(extractDir, "package.json");
    const stagedIndexPath = path.join(stagedDist, "index.html");
    if (
      !fs.existsSync(stagedIndexPath) ||
      !fs.statSync(stagedIndexPath).isFile() ||
      !fs.existsSync(stagedPublic) ||
      !fs.statSync(stagedPublic).isDirectory() ||
      !fs.existsSync(stagedPackagePath)
    ) {
      throw new Error("App update ZIP is missing dist/index.html, public/, or package.json.");
    }

    const stagedPackage = JSON.parse(fs.readFileSync(stagedPackagePath, "utf8"));
    if (String(stagedPackage?.version || "").trim() !== targetVersion) {
      throw new Error("App update package version does not match the requested release version.");
    }

    const previousBuildId = currentBuildId;
    const previousIndex = fs.readFileSync(indexPath);
    const previousPackage = fs.readFileSync(packagePath);
    const hadBuildMeta = fs.existsSync(buildMetaPath);
    const previousBuildMeta = hadBuildMeta ? fs.readFileSync(buildMetaPath) : null;

    try {
      lastUpdateStatus = "installing_app_bundle";
      // Copy assets before switching index.html so the running app never points
      // at files that have not yet arrived. Old hashed assets may remain harmlessly.
      copyDirectoryContents(stagedPublic, PUBLIC_DIR);
      copyDirectoryContents(stagedDist, DIST_DIR, ["index.html", "build-meta.json"]);
      fs.copyFileSync(stagedIndexPath, indexPath);

      const stagedBuildMeta = path.join(stagedDist, "build-meta.json");
      if (fs.existsSync(stagedBuildMeta)) {
        fs.copyFileSync(stagedBuildMeta, buildMetaPath);
      }

      // package.json is written last so /api/health does not report the new
      // version until the new renderer payload is already in place.
      const packageTempPath = packagePath + ".update-" + Date.now();
      fs.copyFileSync(stagedPackagePath, packageTempPath);
      fs.copyFileSync(packageTempPath, packagePath);
      fs.rmSync(packageTempPath, { force: true });

      const installedPackage = JSON.parse(fs.readFileSync(packagePath, "utf8"));
      if (String(installedPackage?.version || "").trim() !== targetVersion) {
        throw new Error("Installed package version verification failed after copying the update.");
      }
    } catch (installError) {
      // Restore the entry point/version on failure. New hashed assets can remain
      // unused; the previous index and package version remain authoritative.
      fs.writeFileSync(indexPath, previousIndex);
      if (hadBuildMeta && previousBuildMeta) {
        fs.writeFileSync(buildMetaPath, previousBuildMeta);
      } else {
        fs.rmSync(buildMetaPath, { force: true });
      }
      fs.writeFileSync(packagePath, previousPackage);
      currentBuildId = previousBuildId;
      throw installError;
    }

    currentBuildId = getInitialBuildId();
    if (!currentBuildId || currentBuildId === previousBuildId) {
      currentBuildId = String(previousBuildId || "build") + "-" + targetVersion;
    }
    lastUpdatedAt = new Date().toISOString();
    lastUpdateStatus = "updated_app_bundle";
    appendUpdaterLog(
      "Successfully installed app-only bundle v" + targetVersion +
        " (build " + currentBuildId + "). The existing Electron EXE was not replaced.",
    );

    return {
      updated: true,
      packaged: true,
      bundleUpdated: true,
      buildId: currentBuildId,
      remoteVersion: targetVersion,
      installMode: "app_bundle_only",
      message: "تم تحديث ملفات التطبيق إلى الإصدار v" + targetVersion + " دون استبدال ملف EXE.",
    };
  } finally {
    try { fs.rmSync(archivePath, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch { /* ignore */ }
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
  let latestReleaseData = null;

  try {
    if (IS_PACKAGED) {
      // Packaged Windows updates must not depend on the GitHub REST commits endpoint.
      // That endpoint can return HTTP 403 after the unauthenticated API rate limit is reached.
      // Read the public package version first; fetch release metadata only as an optional
      // source of SHA-256 and expected-size validation.
      const isSemverNewer = (candidate, current) => {
        if (!candidate || !current) return false;
        const p1 = candidate.replace(/^[vV]/, "").split(".").map((n) => parseInt(n, 10) || 0);
        const p2 = current.replace(/^[vV]/, "").split(".").map((n) => parseInt(n, 10) || 0);
        for (let i = 0; i < 3; i++) {
          if ((p1[i] || 0) > (p2[i] || 0)) return true;
          if ((p1[i] || 0) < (p2[i] || 0)) return false;
        }
        return false;
      };

      let remotePkgVersion = "";
      let latestReleaseData = null;
      let remoteReleaseTag = "";
      const packageUrl =
        "https://raw.githubusercontent.com/" + GITHUB_REPO + "/" + GITHUB_BRANCH +
        "/package.json?_t=" + Date.now();

      try {
        const remotePkg = await fetchJson(packageUrl);
        remotePkgVersion = String(remotePkg?.version || "").trim();
      } catch (error) {
        appendUpdaterLog("Could not read remote package.json: " + (error?.message || error));
      }

      try {
        latestReleaseData = await fetchJson(
          "https://api.github.com/repos/" + GITHUB_REPO + "/releases/latest",
        );
        const rawTag = String(latestReleaseData?.tag_name || latestReleaseData?.name || "").trim();
        if (rawTag) remoteReleaseTag = rawTag.replace(/^[vV]/, "").split("-")[0];
      } catch (error) {
        // Non-fatal: direct release asset URLs work without GitHub API metadata.
        appendUpdaterLog("Optional GitHub release metadata request failed: " + (error?.message || error));
      }

      const effectiveRemoteVersion =
        isSemverNewer(remoteReleaseTag, remotePkgVersion || "0.0.0")
          ? remoteReleaseTag
          : remotePkgVersion || remoteReleaseTag;
      const localVersion = readLocalVersion();

      if (!effectiveRemoteVersion) {
        throw new Error("تعذر قراءة رقم الإصدار الجديد من GitHub. لم يتم تغيير ملفات البرنامج.");
      }

      const versionMismatch = isSemverNewer(effectiveRemoteVersion, localVersion);
      lastUpdateStatus = versionMismatch ? "update_available" : "up_to_date";

      if (!versionMismatch) {
        return {
          updated: false,
          packaged: true,
          hasNewRelease: false,
          reason: "up_to_date",
          localVersion,
          remoteVersion: effectiveRemoteVersion,
          releaseUrl: "https://github.com/" + GITHUB_REPO + "/releases",
        };
      }

      const portableExecutablePath = String(process.env.PORTABLE_EXECUTABLE_FILE || "").trim();
      const isPortableBuild =
        Boolean(
          portableExecutablePath &&
          path.isAbsolute(portableExecutablePath) &&
          fs.existsSync(portableExecutablePath),
        );

      // Installed NSIS builds can replace only dist/, public/, and package.json.
      // Portable builds unpack resources from the EXE into TEMP each launch, so
      // their resources cannot persist and they still require a full launcher update.
      if (process.platform === "win32" && !isPortableBuild) {
        try {
          const bundleUpdate = await applyPackagedAppUpdateBundle(
            latestReleaseData,
            effectiveRemoteVersion,
          );
          return {
            ...bundleUpdate,
            localVersion,
            remoteVersion: effectiveRemoteVersion,
            releaseUrl: "https://github.com/" + GITHUB_REPO + "/releases/tag/v" + effectiveRemoteVersion,
          };
        } catch (bundleError) {
          const message = bundleError?.message || String(bundleError || "App bundle is not ready.");
          appendUpdaterLog("App-only bundle update not applied yet: " + message);
          lastUpdateStatus = "app_bundle_not_ready";
          if (!force) {
            return {
              updated: false,
              packaged: true,
              hasNewRelease: true,
              reason: "app_bundle_not_ready",
              message: "التحديث متاح، لكن حزمة التطبيق لم تصبح جاهزة أو تعذر التحقق منها. ستتم إعادة المحاولة تلقائياً.",
              updateError: message,
              localVersion,
              remoteVersion: effectiveRemoteVersion,
              releaseUrl: "https://github.com/" + GITHUB_REPO + "/releases",
            };
          }
        }
      }

      if (!force) {
        return {
          updated: false,
          packaged: true,
          hasNewRelease: true,
          reason: isPortableBuild ? "portable_exe_update_required" : "packaged_exe_release_available",
          message: isPortableBuild
            ? "هذه نسخة Portable؛ يلزم استبدال ملف EXE نفسه لأن ملفات التشغيل تُفك مؤقتاً عند كل تشغيل."
            : "يلزم تحديث ملف EXE الأساسي لهذا الإصدار.",
          localVersion,
          remoteVersion: effectiveRemoteVersion,
          releaseUrl: "https://github.com/" + GITHUB_REPO + "/releases",
        };
      }

      lastUpdateStatus = "downloading_installer";
      const installation = await startPackagedWindowsInstaller(
        latestReleaseData,
        effectiveRemoteVersion,
      );
      return {
        updated: false,
        packaged: true,
        hasNewRelease: true,
        ...installation,
        localVersion,
        remoteVersion: effectiveRemoteVersion,
        releaseUrl: "https://github.com/" + GITHUB_REPO + "/releases/tag/v" + effectiveRemoteVersion,
      };
    }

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

    // Compare GitHub releases/latest (instant) AND remote package.json version so local installs feel every new release immediately
    let remotePkgVersion = "";
    let remoteReleaseTag = "";
    try {
      latestReleaseData = await fetchJson(
        `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
      );
      const rawTag = String(latestReleaseData?.tag_name || latestReleaseData?.name || "").trim();
      if (rawTag) {
        remoteReleaseTag = rawTag.replace(/^[vV]/, "").split("-")[0];
      }
    } catch {
      // non-fatal
    }

    try {
      const remotePkg = await fetchJson(
        `https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_BRANCH}/package.json?_t=${Date.now()}`,
      );
      remotePkgVersion = String(remotePkg?.version || "").trim();
    } catch {
      // non-fatal
    }

    const isSemverNewer = (candidate, current) => {
      if (!candidate || !current) return false;
      const p1 = candidate.replace(/^[vV]/, "").split(".").map((n) => parseInt(n, 10) || 0);
      const p2 = current.replace(/^[vV]/, "").split(".").map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < 3; i++) {
        if ((p1[i] || 0) > (p2[i] || 0)) return true;
        if ((p1[i] || 0) < (p2[i] || 0)) return false;
      }
      return false;
    };

    const effectiveRemoteVersion = isSemverNewer(remoteReleaseTag, remotePkgVersion || "0.0.0")
      ? remoteReleaseTag
      : remotePkgVersion || remoteReleaseTag;

    const localVersion = readLocalVersion();
    const versionMismatch =
      Boolean(effectiveRemoteVersion) &&
      Boolean(localVersion) &&
      isSemverNewer(effectiveRemoteVersion, localVersion);

    if (!force && currentCommitSha && currentCommitSha === remoteSha && !versionMismatch) {
      lastUpdateStatus = "up_to_date";
      return { updated: false, reason: "up_to_date", commitSha: remoteSha, localVersion };
    }

    appendUpdaterLog(
      `Applying GitHub update (${currentCommitSha ? currentCommitSha.slice(0, 7) : "initial"} -> ${remoteSha.slice(0, 7)}, local v${localVersion} -> remote v${effectiveRemoteVersion || localVersion})`,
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

function execFileAsync(command, args, options = {}) {
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      { windowsHide: true, maxBuffer: 25 * 1024 * 1024, timeout: 60000, ...options },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err?.code ?? 0,
          stdout: String(stdout || ""),
          stderr: String(stderr || ""),
          error: err ? String(err.message || err) : null,
        });
      },
    );
  });
}

async function listConnectedScanners() {
  if (process.platform === "win32") {
    const psScript = `
      $ErrorActionPreference = 'Stop'
      try {
        $mgr = New-Object -ComObject WIA.DeviceManager
        $list = @()
        foreach ($info in $mgr.DeviceInfos) {
          if ($info.Type -eq 1) {
            $name = ''
            $mfr = ''
            try { $name = [string]$info.Properties.Item('Name').Value } catch {}
            try { $mfr = [string]$info.Properties.Item('Manufacturer').Value } catch {}
            $list += [PSCustomObject]@{
              id = [string]$info.DeviceID
              name = if ($name) { $name } else { 'Windows Scanner' }
              manufacturer = $mfr
              backend = 'wia'
            }
          }
        }
        ConvertTo-Json -InputObject $list -Compress
      } catch {
        Write-Output '[]'
      }
    `;
    const res = await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      psScript,
    ]);
    try {
      const parsed = JSON.parse((res.stdout || "[]").trim() || "[]");
      const devices = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
      return { ok: true, platform: "win32", backend: "wia", devices };
    } catch {
      return { ok: true, platform: "win32", backend: "wia", devices: [] };
    }
  }

  // Linux / FydeOS via SANE (scanimage)
  const res = await execFileAsync("scanimage", ["-f", "%d|%v %m%n"], { timeout: 12000 });
  if (!res.ok) {
    return {
      ok: true,
      platform: process.platform,
      backend: "sane",
      devices: [],
      note: "sane_not_available",
    };
  }
  const devices = res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [id, ...nameParts] = line.split("|");
      return {
        id: (id || "").trim(),
        name: (nameParts.join("|") || id || "Linux Scanner").trim(),
        backend: "sane",
      };
    })
    .filter((d) => d.id);
  return { ok: true, platform: process.platform, backend: "sane", devices };
}

async function scanFromPhysicalScanner(options = {}) {
  const mode = ["color", "gray", "bw"].includes(options.mode) ? options.mode : "color";
  const dpi = Math.min(600, Math.max(100, Number(options.dpi) || 200));
  const batchAdf = Boolean(options.batchAdf);
  const requestedDeviceId = typeof options.deviceId === "string" ? options.deviceId.trim() : "";

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-scan-"));
  try {
    if (process.platform === "win32") {
      const colorIntent = mode === "bw" ? 4 : mode === "gray" ? 2 : 1;
      const maxPages = batchAdf ? 25 : 1;
      const psScript = `
        param($OutDir, $TargetId, $Dpi, $Intent, $BatchMode, $MaxPages)
        $ErrorActionPreference = 'Stop'
        Add-Type -AssemblyName System.Drawing
        $mgr = New-Object -ComObject WIA.DeviceManager
        $selectedInfo = $null
        foreach ($info in $mgr.DeviceInfos) {
          if ($info.Type -eq 1) {
            if (-not $TargetId -or [string]$info.DeviceID -eq $TargetId) {
              $selectedInfo = $info
              break
            }
          }
        }
        if (-not $selectedInfo) {
          Write-Output '{"ok":false,"reason":"no_scanner_found","deviceName":"","files":[]}'
          exit 0
        }
        $deviceName = 'Windows Scanner'
        try { $deviceName = [string]$selectedInfo.Properties.Item('Name').Value } catch {}
        $device = $selectedInfo.Connect()
        if ($BatchMode -eq '1') {
          try { $device.Properties.Item('3088').Value = 1 } catch {}
        }
        $item = $device.Items.Item(1)
        try { $item.Properties.Item('6146').Value = [int]$Intent } catch {}
        try { $item.Properties.Item('6147').Value = [int]$Dpi } catch {}
        try { $item.Properties.Item('6148').Value = [int]$Dpi } catch {}

        $pngFormat = '{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}'
        $files = @()
        for ($i = 1; $i -le [int]$MaxPages; $i++) {
          try {
            $img = $item.Transfer($pngFormat)
            if (-not $img) { break }
            $rawFile = Join-Path $OutDir ("scan_raw_" + $i + ".img")
            $pngFile = Join-Path $OutDir ("scan_page_" + $i + ".png")
            $img.SaveFile($rawFile)
            try {
              $bmp = [System.Drawing.Image]::FromFile($rawFile)
              $bmp.Save($pngFile, [System.Drawing.Imaging.ImageFormat]::Png)
              $bmp.Dispose()
              Remove-Item -Force $rawFile -ErrorAction SilentlyContinue
              $files += $pngFile
            } catch {
              $files += $rawFile
            }
          } catch {
            if ($i -eq 1) { throw }
            break
          }
        }
        $out = [PSCustomObject]@{ ok = ($files.Count -gt 0); reason = if ($files.Count -gt 0) { 'ok' } else { 'no_page' }; deviceName = $deviceName; files = $files }
        ConvertTo-Json -InputObject $out -Compress
      `;
      const scriptPath = path.join(tempDir, "wia-scan.ps1");
      fs.writeFileSync(scriptPath, psScript, "utf8");
      const res = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-File",
          scriptPath,
          "-OutDir",
          tempDir,
          "-TargetId",
          requestedDeviceId,
          "-Dpi",
          String(dpi),
          "-Intent",
          String(colorIntent),
          "-BatchMode",
          batchAdf ? "1" : "0",
          "-MaxPages",
          String(maxPages),
        ],
        { timeout: 120000 },
      );

      let parsed = null;
      try {
        const lines = res.stdout.trim().split(/\r?\n/).filter(Boolean);
        parsed = JSON.parse(lines[lines.length - 1] || "{}");
      } catch {
        parsed = null;
      }

      if (!parsed || !parsed.ok) {
        return {
          ok: false,
          reason: parsed?.reason || "no_scanner_found",
          message:
            parsed?.reason === "no_scanner_found"
              ? "No physical scanner detected on this Windows computer."
              : res.stderr.trim() || "Scanner failed to capture a page.",
          pages: [],
        };
      }

      const fileList = Array.isArray(parsed.files)
        ? parsed.files
        : parsed.files
          ? [parsed.files]
          : [];
      const pages = fileList
        .filter((f) => f && fs.existsSync(f))
        .map((filePath, idx) => {
          const buf = fs.readFileSync(filePath);
          return {
            id: `scan-${Date.now()}-${idx + 1}`,
            name: `scanned-page-${idx + 1}.png`,
            mimeType: "image/png",
            size: buf.length,
            dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
            source: "scanner",
            deviceName: parsed.deviceName || "Windows WIA Scanner",
            scannedAt: new Date().toISOString(),
          };
        });

      return { ok: pages.length > 0, deviceName: parsed.deviceName, pages };
    }

    // Linux / FydeOS via SANE scanimage
    const saneMode = mode === "bw" ? "Lineart" : mode === "gray" ? "Gray" : "Color";
    const baseArgs = ["--format=png", `--resolution=${dpi}`, `--mode=${saneMode}`];
    if (requestedDeviceId) {
      baseArgs.unshift(`--device-name=${requestedDeviceId}`);
    }

    if (batchAdf) {
      const batchPattern = path.join(tempDir, "page_%03d.png");
      await execFileAsync(
        "scanimage",
        [...baseArgs, `--batch=${batchPattern}`, "--batch-count=25"],
        { timeout: 120000 },
      );
    } else {
      const singlePath = path.join(tempDir, "page_001.png");
      const singleRes = await execFileAsync("scanimage", [...baseArgs, `-o`, singlePath], {
        timeout: 90000,
      });
      if (!singleRes.ok || !fs.existsSync(singlePath)) {
        return {
          ok: false,
          reason: "no_scanner_found",
          message:
            singleRes.stderr.trim() ||
            "No physical scanner detected via SANE on this Linux/FydeOS computer.",
          pages: [],
        };
      }
    }

    const generated = fs
      .readdirSync(tempDir)
      .filter((name) => name.endsWith(".png"))
      .sort();

    if (generated.length === 0) {
      return {
        ok: false,
        reason: "no_scanner_found",
        message: "No scanned pages were produced by the scanner.",
        pages: [],
      };
    }

    const pages = generated.map((fileName, idx) => {
      const buf = fs.readFileSync(path.join(tempDir, fileName));
      return {
        id: `scan-${Date.now()}-${idx + 1}`,
        name: `scanned-page-${idx + 1}.png`,
        mimeType: "image/png",
        size: buf.length,
        dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
        source: "scanner",
        deviceName: requestedDeviceId || "Linux SANE Scanner",
        scannedAt: new Date().toISOString(),
      };
    });

    return { ok: true, deviceName: requestedDeviceId || "Linux SANE Scanner", pages };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup failure
    }
  }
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
        mode: IS_PACKAGED ? "windows-exe" : "offline-desktop",
        packaged: IS_PACKAGED,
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

  if (urlPath === "/api/scanner/devices" && req.method === "GET") {
    listConnectedScanners().then((result) => {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(result));
    });
    return;
  }

  if (urlPath === "/api/scanner/scan" && req.method === "POST") {
    readJsonBody(req)
      .then((body) => scanFromPhysicalScanner(body || {}))
      .then((result) => {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(result));
      })
      .catch((err) => {
        res.writeHead(500, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(
          JSON.stringify({
            ok: false,
            reason: "scan_error",
            message: err?.message || "Scanner error",
            pages: [],
          }),
        );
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
