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
const HOST = "127.0.0.1";
const PORT = Number(process.env.RESTOCASH_PORT || 4173);
const GITHUB_REPO = process.env.RESTOCASH_GITHUB_REPO || "mahmoudhindam9-stack/jupa-sep";
const GITHUB_BRANCH = process.env.RESTOCASH_GITHUB_BRANCH || "main";

let currentBuildId = getInitialBuildId();
let currentCommitSha = readSavedCommitSha();
let isUpdatingInBackground = false;
let lastAutoCheckAt = null;

function getInitialBuildId() {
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

function execAsync(cmd, cwd = ROOT_DIR) {
  return new Promise((resolve, reject) => {
    exec(cmd, { cwd, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr || err.message));
      } else {
        resolve(stdout.trim());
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
        },
        timeout: 7000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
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
        timeout: 25000,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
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

async function checkAndApplyGitHubUpdates() {
  if (isUpdatingInBackground) return { updated: false, reason: "already_updating" };
  isUpdatingInBackground = true;
  lastAutoCheckAt = new Date().toISOString();

  try {
    const commitData = await fetchJson(
      `https://api.github.com/repos/${GITHUB_REPO}/commits/${GITHUB_BRANCH}`,
    );
    const remoteSha = String(commitData?.sha || "").trim();
    if (!remoteSha) {
      return { updated: false, reason: "no_remote_sha" };
    }

    // Initialize baseline if not yet recorded and git repo doesn't exist
    if (!currentCommitSha) {
      if (fs.existsSync(path.join(ROOT_DIR, ".git"))) {
        try {
          const localGitSha = await execAsync("git rev-parse HEAD");
          if (localGitSha) {
            writeSavedCommitSha(localGitSha);
          }
        } catch {
          // ignore
        }
      }
    }

    if (currentCommitSha && currentCommitSha === remoteSha) {
      return { updated: false, reason: "up_to_date", commitSha: remoteSha };
    }

    // If first run on an extracted ZIP without a commit marker yet, check if remote commit is newer than dist build time
    if (!currentCommitSha) {
      const remoteDateMs = Date.parse(commitData?.commit?.committer?.date || "") || 0;
      const localDistMs = Number(currentBuildId) || 0;
      if (localDistMs > 0 && remoteDateMs > 0 && remoteDateMs <= localDistMs + 60000) {
        writeSavedCommitSha(remoteSha);
        return { updated: false, reason: "baseline_recorded", commitSha: remoteSha };
      }
    }

    console.log(`[Restocash Auto-Updater] New GitHub update detected (${remoteSha.slice(0, 7)}). Applying automatically...`);

    if (fs.existsSync(path.join(ROOT_DIR, ".git"))) {
      await execAsync(`git fetch origin ${GITHUB_BRANCH} && git reset --hard origin/${GITHUB_BRANCH}`);
    } else {
      const tmpTar = path.join(os.tmpdir(), `restocash-update-${Date.now()}.tar.gz`);
      try {
        await downloadFile(
          `https://codeload.github.com/${GITHUB_REPO}/tar.gz/refs/heads/${GITHUB_BRANCH}`,
          tmpTar,
        );
        await execAsync(`tar -xzf "${tmpTar}" --strip-components=1 -C "${ROOT_DIR}"`);
      } finally {
        try {
          if (fs.existsSync(tmpTar)) fs.unlinkSync(tmpTar);
        } catch {
          // ignore
        }
      }
    }

    await execAsync("npm run build");
    writeSavedCommitSha(remoteSha);
    currentBuildId = getInitialBuildId();
    console.log(`[Restocash Auto-Updater] Successfully updated to ${remoteSha.slice(0, 7)} (Build ${currentBuildId})`);
    return { updated: true, commitSha: remoteSha, buildId: currentBuildId };
  } catch (err) {
    // Offline or GitHub unreachable — continue running offline silently
    return { updated: false, reason: err?.message || "offline" };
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
    "Cache-Control": isImmutable ? "public, max-age=31536000, immutable" : "no-cache",
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];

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
        buildId: currentBuildId,
        commitSha: currentCommitSha || null,
        isUpdating: isUpdatingInBackground,
        lastAutoCheckAt,
      }),
    );
    return;
  }

  if (urlPath === "/api/check-update") {
    checkAndApplyGitHubUpdates().then((result) => {
      res.writeHead(200, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(
        JSON.stringify({
          ok: true,
          ...result,
          buildId: currentBuildId,
          commitSha: currentCommitSha || null,
        }),
      );
    });
    return;
  }

  // 1. Try dist/ exact file
  const distCandidate = safeResolve(DIST_DIR, urlPath);
  if (distCandidate && fs.existsSync(distCandidate) && fs.statSync(distCandidate).isFile()) {
    serveFile(res, distCandidate);
    return;
  }

  // 2. Try public/ exact file (icons, manifest, sw, training assets)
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
});

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    // Another Restocash ERP server instance is already serving cleanly on this port.
    process.exit(0);
  }
  console.error("[Restocash Local Server]", err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Restocash ERP Local Offline Server running at http://${HOST}:${PORT}`);
  // Automatically check for new GitHub updates every 60 seconds in the background when online
  setTimeout(() => {
    void checkAndApplyGitHubUpdates();
  }, 5000);
  setInterval(() => {
    void checkAndApplyGitHubUpdates();
  }, 60 * 1000);
});
