#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const HOST = "127.0.0.1";
const PORT = Number(process.env.RESTOCASH_PORT || 4173);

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
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ ok: true, app: "Restocash ERP", mode: "offline-desktop", port: PORT }));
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
});
