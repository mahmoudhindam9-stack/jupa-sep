import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, "dist");
const distClientDir = path.join(distDir, "client");
const serverEntryPath = path.join(distDir, "server", "server.js");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".pdf": "application/pdf",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".zip": "application/zip",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".wasm": "application/wasm",
};

let serverEntryPromise = null;
async function getServerEntry() {
  if (!serverEntryPromise) {
    serverEntryPromise = import(pathToFileURL(serverEntryPath).href)
      .then((mod) => mod.default ?? mod)
      .catch((err) => {
        serverEntryPromise = null;
        throw err;
      });
  }
  return serverEntryPromise;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || "application/octet-stream";
}

function resolveStaticFile(pathname) {
  let decodedPath = pathname;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  const normalized = path.posix.normalize(decodedPath).replace(/^(\.\.(\/|\\|$))+/, "");
  const relative = normalized.replace(/^\/+/, "");
  if (!relative) return null;

  for (const baseDir of [distDir, distClientDir]) {
    if (!fs.existsSync(baseDir)) continue;
    const candidate = path.resolve(baseDir, relative);
    if (!candidate.startsWith(baseDir + path.sep)) continue;
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) return { filePath: candidate, stat };
    } catch {
      // ignore missing file
    }
  }
  return null;
}

function getCacheControl(urlPath) {
  if (urlPath.startsWith("/assets/") && !urlPath.startsWith("/assets/aistudio/")) {
    return "public, max-age=31536000, immutable";
  }
  if (
    urlPath === "/" ||
    urlPath.endsWith(".html") ||
    urlPath === "/sw.js" ||
    urlPath === "/build-meta.json"
  ) {
    return "no-cache, no-store, must-revalidate";
  }
  return "public, max-age=3600";
}

function serveFile(req, res, filePath, stat, urlPath) {
  const headers = {
    "Content-Type": getMimeType(filePath),
    "Content-Length": String(stat.size),
    "Cache-Control": getCacheControl(urlPath),
    "X-Content-Type-Options": "nosniff",
  };

  if (req.method === "HEAD") {
    res.writeHead(200, headers);
    res.end();
    return;
  }

  res.writeHead(200, headers);
  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}

async function readRequestBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

async function handleWithServerEntry(req, res, requestUrl) {
  const entry = await getServerEntry();
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else {
      headers.set(key, value);
    }
  }

  const body = await readRequestBody(req);
  const webReq = new Request(requestUrl.href, {
    method: req.method || "GET",
    headers,
    body,
  });

  const webRes = await entry.fetch(webReq, {}, {});
  const outHeaders = {};
  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === "content-encoding") return;
    outHeaders[key] = value;
  });

  res.writeHead(webRes.status, outHeaders);
  if (!webRes.body || req.method === "HEAD") {
    res.end();
    return;
  }

  const arrayBuffer = await webRes.arrayBuffer();
  res.end(Buffer.from(arrayBuffer));
}

const server = http.createServer(async (req, res) => {
  try {
    const hostHeader = req.headers.host || `127.0.0.1:${PORT}`;
    const protoHeader = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
    const requestUrl = new URL(req.url || "/", `${protoHeader}://${hostHeader}`);
    const pathname = requestUrl.pathname;

    if (pathname === "/health" || pathname === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (pathname.startsWith("/api/")) {
      if (fs.existsSync(serverEntryPath)) {
        await handleWithServerEntry(req, res, requestUrl);
        return;
      }
      res.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Server bundle is not built yet." }));
      return;
    }

    if (req.method === "GET" || req.method === "HEAD") {
      const staticMatch = resolveStaticFile(pathname);
      if (staticMatch) {
        serveFile(req, res, staticMatch.filePath, staticMatch.stat, pathname);
        return;
      }

      const hasAssetExtension = /\.[a-z0-9]{1,8}$/i.test(pathname);
      if (pathname.startsWith("/assets/") || hasAssetExtension) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Not Found");
        return;
      }

      const indexCandidate =
        fs.existsSync(path.join(distDir, "index.html"))
          ? path.join(distDir, "index.html")
          : path.join(distClientDir, "index.html");

      if (fs.existsSync(indexCandidate)) {
        const stat = fs.statSync(indexCandidate);
        serveFile(req, res, indexCandidate, stat, "/index.html");
        return;
      }
    }

    if (fs.existsSync(serverEntryPath)) {
      await handleWithServerEntry(req, res, requestUrl);
      return;
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  } catch (err) {
    console.error("[server] Request handling failed:", err);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    }
    res.end("Internal Server Error");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[Restocash] Production server listening on http://${HOST}:${PORT}`);
});
