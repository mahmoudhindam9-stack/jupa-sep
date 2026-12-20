#!/usr/bin/env node
/**
 * Generates a versioned app-only update manifest with per-file SHA-256 hashes
 * from `dist/` and optionally publishes built frontend-only assets + manifest
 * to durable storage via HMAC-SHA256 signed requests to the centralized Vercel
 * `POST /api/update/publish` endpoint.
 *
 * Security invariants:
 * - Safe to run locally without credentials (generates `dist/app-update-manifest.json` only).
 * - Never prints, logs, or embeds `APP_UPDATE_SIGNING_SECRET`.
 * - Signs every request over `${timestamp}.${nonce}.${rawBody}` with timestamp & unique nonce.
 * - Rejects native desktop/Electron runtime binaries from frontend-only manifests.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");
const PKG_PATH = path.join(ROOT_DIR, "package.json");
const DESKTOP_PKG_PATH = path.join(ROOT_DIR, "installer", "desktop-shell", "package.json");
const MANIFEST_OUT_PATH = path.join(DIST_DIR, "app-update-manifest.json");
const BLOCKED_BINARY_EXT_RE = /\.(exe|dll|asar|node|msi|so|dylib|bin|bat|cmd|ps1|sh|appimage|dmg)$/i;
const INLINE_UPLOAD_LIMIT_BYTES = 2.5 * 1024 * 1024; // Files <= 2.5 MB upload inline; larger files use signed Storage URL
const MAX_SIGNED_ASSET_BYTES = 50 * 1024 * 1024;

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function guessContentType(relPath) {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".html")) return "text/html; charset=utf-8";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".woff2")) return "font/woff2";
  if (lower.endsWith(".ico")) return "image/x-icon";
  return "application/octet-stream";
}

function readElectronRuntimeVersion(desktopPkgPath = DESKTOP_PKG_PATH) {
  try {
    if (!fs.existsSync(desktopPkgPath)) return "";
    const desktopPkg = JSON.parse(fs.readFileSync(desktopPkgPath, "utf8"));
    const raw =
      desktopPkg?.devDependencies?.electron ||
      desktopPkg?.dependencies?.electron ||
      "";
    return String(raw).trim().replace(/^[\^~>=<]+/, "");
  } catch {
    return "";
  }
}

function collectAppOnlyFiles(baseDir, currentDir = baseDir, acc = []) {
  if (!fs.existsSync(currentDir)) return acc;
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      // Skip large optional training/media folders or source maps
      if (rel === "maps") continue;
      collectAppOnlyFiles(baseDir, full, acc);
      continue;
    }
    if (!entry.isFile()) continue;
    if (rel === "app-update-manifest.json" || rel.endsWith(".map")) continue;
    if (BLOCKED_BINARY_EXT_RE.test(rel)) continue;
    // Include core web shell, JS/CSS bundles, manifests, and service worker
    if (
      rel === "index.html" ||
      rel === "build-meta.json" ||
      rel === "offline-precache.json" ||
      rel === "manifest.json" ||
      rel === "sw.js" ||
      rel.startsWith("assets/")
    ) {
      acc.push(rel);
    }
  }
  return acc.sort();
}

export function buildAppOnlyManifest(options = {}) {
  const distDir = options.distDir || DIST_DIR;
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    throw new Error(`dist/index.html not found in ${distDir}. Run npm run build first.`);
  }
  const pkg = JSON.parse(fs.readFileSync(options.pkgPath || PKG_PATH, "utf8"));
  const buildMeta = fs.existsSync(path.join(distDir, "build-meta.json"))
    ? JSON.parse(fs.readFileSync(path.join(distDir, "build-meta.json"), "utf8"))
    : {};

  const version = String(options.version || buildMeta.version || pkg.version || "1.0.0").trim();
  const buildId = String(
    options.buildId ||
      buildMeta.buildId ||
      `${version}-${Date.now().toString(36)}`,
  ).trim();
  const minCompatibleVersion = String(
    options.minCompatibleVersion || process.env.MIN_COMPATIBLE_VERSION || "1.0.0",
  ).trim();
  const electronRuntimeVersion = String(
    options.electronRuntimeVersion ?? readElectronRuntimeVersion(options.desktopPkgPath),
  ).trim();
  const channel = String(options.channel || process.env.UPDATE_CHANNEL || "stable")
    .trim()
    .toLowerCase();
  const baseUrl = String(
    options.baseUrl || process.env.APP_UPDATE_BASE_URL || "https://jupa-sep.vercel.app",
  ).replace(/\/+$/, "");
  const commitSha = String(
    options.commitSha || buildMeta.commitSha || process.env.GITHUB_SHA || "",
  ).trim();
  const requiresFullInstaller = Boolean(
    options.requiresFullInstaller || process.env.REQUIRES_FULL_INSTALLER === "true",
  );
  const fullInstallerReason = String(
    options.fullInstallerReason || process.env.FULL_INSTALLER_REASON || "",
  ).trim();
  const releaseNotes = String(
    options.releaseNotes || process.env.UPDATE_RELEASE_NOTES || "",
  ).trim();

  const relFiles = collectAppOnlyFiles(distDir);
  const assets = [];
  let packageSizeBytes = 0;

  for (const rel of relFiles) {
    const buf = fs.readFileSync(path.join(distDir, rel));
    const hash = sha256Hex(buf);
    packageSizeBytes += buf.byteLength;
    assets.push({
      path: rel,
      sha256: hash,
      size: buf.byteLength,
      contentType: guessContentType(rel),
    });
  }

  const combinedInput = assets.map((a) => `${a.path}:${a.sha256}:${a.size}`).join("\n");
  const packageChecksum = sha256Hex(Buffer.from(combinedInput, "utf8"));

  return {
    schemaVersion: 1,
    channel,
    version,
    buildId,
    ...(commitSha ? { commitSha } : {}),
    minCompatibleVersion,
    ...(electronRuntimeVersion ? { electronRuntimeVersion } : {}),
    requiresFullInstaller,
    ...(fullInstallerReason ? { fullInstallerReason } : {}),
    ...(releaseNotes ? { releaseNotes } : {}),
    baseUrl,
    publishedAt: new Date().toISOString(),
    packageSizeBytes,
    packageChecksum,
    assets,
  };
}

/**
 * Produces canonical HMAC-SHA256 authentication headers expected by
 * `POST /api/update/publish`. Never logs or returns the secret.
 */
export function signPublishRequest(rawBody, secret, options = {}) {
  const timestamp = String(options.timestamp ?? Date.now());
  const nonce = String(options.nonce ?? crypto.randomBytes(16).toString("hex"));
  const canonical = `${timestamp}.${nonce}.${rawBody}`;
  const signature =
    "sha256=" + crypto.createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
  return {
    "Content-Type": "application/json",
    "X-Update-Timestamp": timestamp,
    "X-Update-Nonce": nonce,
    "X-Update-Signature": signature,
  };
}

function resolveManifestEndpoint(publishEndpoint) {
  const cleaned = String(publishEndpoint || "").replace(/\/+$/, "");
  if (cleaned.endsWith("/api/update/publish")) {
    return cleaned.slice(0, -"/publish".length) + "/manifest";
  }
  return cleaned;
}

async function postSignedJson(endpoint, secret, payload, channel, fetchImpl) {
  const rawBody = JSON.stringify(payload);
  const headers = {
    ...signPublishRequest(rawBody, secret),
    "X-Update-Channel": channel,
  };
  const resp = await fetchImpl(endpoint, {
    method: "POST",
    headers,
    body: rawBody,
  });
  const text = await resp.text().catch(() => "");
  if (!resp.ok) {
    throw new Error(`Update publish failed (${resp.status}): ${text.slice(0, 240)}`);
  }
  return text ? JSON.parse(text) : { ok: true };
}

/**
 * Publishes built frontend-only assets and manifest durably via `POST /api/update/publish`.
 * Reuses existing durable URLs for unchanged assets (matching path + sha256).
 */
export async function publishManifestViaEndpoint(manifest, options = {}) {
  const distDir = options.distDir || DIST_DIR;
  const endpoint = String(options.endpoint || "").trim();
  const secret = String(options.secret || "").trim();
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if (!endpoint || !secret) {
    throw new Error("VERCEL_UPDATE_ENDPOINT and APP_UPDATE_SIGNING_SECRET are required.");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("No fetch implementation available for publishing.");
  }

  // 1. Optional delta reuse: check currently published manifest for matching durable asset URLs
  const existingUrlByHash = new Map();
  if (!options.skipReuseLookup) {
    try {
      const manifestUrl = `${resolveManifestEndpoint(endpoint)}?channel=${encodeURIComponent(manifest.channel)}`;
      const resp = await fetchImpl(manifestUrl, { method: "GET" });
      if (resp.ok) {
        const data = await resp.json();
        const remoteAssets = data?.manifest?.assets;
        if (Array.isArray(remoteAssets)) {
          for (const ra of remoteAssets) {
            if (ra?.path && ra?.sha256 && typeof ra?.url === "string" && /^https:\/\//i.test(ra.url)) {
              existingUrlByHash.set(`${ra.path}:${ra.sha256.toLowerCase()}`, ra.url);
            }
          }
        }
      }
    } catch {
      // Non-fatal: fall back to uploading assets directly
    }
  }

  // 2. Upload changed assets individually to durable Supabase Storage via gateway
  let uploadedCount = 0;
  let reusedCount = 0;
  const publishedAssets = [];

  for (const asset of manifest.assets) {
    if (BLOCKED_BINARY_EXT_RE.test(asset.path)) {
      throw new Error(`Refusing to publish native binary asset: ${asset.path}`);
    }
    const cacheKey = `${asset.path}:${String(asset.sha256).toLowerCase()}`;
    const existingUrl = existingUrlByHash.get(cacheKey);
    if (existingUrl) {
      publishedAssets.push({ ...asset, url: existingUrl });
      reusedCount += 1;
      continue;
    }

    const absPath = path.resolve(distDir, asset.path);
    if (!absPath.startsWith(path.resolve(distDir) + path.sep)) {
      throw new Error(`Refusing asset outside distDir: ${asset.path}`);
    }
    const buf = fs.readFileSync(absPath);
    if (buf.byteLength > MAX_SIGNED_ASSET_BYTES) {
      throw new Error(
        `Asset ${asset.path} (${buf.byteLength} bytes) exceeds storage limit (${MAX_SIGNED_ASSET_BYTES} bytes).`,
      );
    }

    const contentType = asset.contentType || guessContentType(asset.path);
    let durableUrl = "";

    if (buf.byteLength > INLINE_UPLOAD_LIMIT_BYTES) {
      const signRes = await postSignedJson(
        endpoint,
        secret,
        {
          mode: "create-upload-url",
          buildId: manifest.buildId,
          path: asset.path,
          sha256: asset.sha256,
          size: buf.byteLength,
          contentType,
        },
        manifest.channel,
        fetchImpl,
      );
      if (
        !signRes?.ok ||
        typeof signRes?.signedUrl !== "string" ||
        !/^https:\/\//i.test(signRes.signedUrl) ||
        typeof signRes?.url !== "string" ||
        !/^https:\/\//i.test(signRes.url)
      ) {
        throw new Error(`Signed upload URL creation failed for ${asset.path}.`);
      }
      const putResp = await fetchImpl(signRes.signedUrl, {
        method: "PUT",
        headers: {
          "Content-Type": contentType,
          "x-upsert": "true",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
        body: buf,
      });
      if (!putResp.ok) {
        const errText = await putResp.text().catch(() => "");
        throw new Error(
          `Direct Storage upload failed for ${asset.path} (${putResp.status}): ${errText.slice(0, 200)}`,
        );
      }
      durableUrl = signRes.url;
    } else {
      const uploadRes = await postSignedJson(
        endpoint,
        secret,
        {
          mode: "upload-asset",
          buildId: manifest.buildId,
          path: asset.path,
          sha256: asset.sha256,
          contentType,
          base64: buf.toString("base64"),
        },
        manifest.channel,
        fetchImpl,
      );
      if (
        !uploadRes?.ok ||
        typeof uploadRes?.url !== "string" ||
        !/^https:\/\//i.test(uploadRes.url)
      ) {
        throw new Error(`Asset upload did not return a durable HTTPS URL for ${asset.path}.`);
      }
      durableUrl = uploadRes.url;
    }

    publishedAssets.push({ ...asset, url: durableUrl });
    uploadedCount += 1;
  }

  // 3. Finalize durable manifest with rollback history + Realtime notification
  const finalManifest = {
    ...manifest,
    assets: publishedAssets,
  };
  const finalizeRes = await postSignedJson(
    endpoint,
    secret,
    {
      mode: "finalize",
      manifest: finalManifest,
    },
    manifest.channel,
    fetchImpl,
  );

  return {
    ...finalizeRes,
    uploadedAssets: uploadedCount,
    reusedAssets: reusedCount,
    manifest: finalManifest,
  };
}

async function main() {
  const manifest = buildAppOnlyManifest();
  fs.writeFileSync(MANIFEST_OUT_PATH, JSON.stringify(manifest, null, 2), "utf8");
  console.log(
    `[AppOnlyUpdater] Wrote manifest: version=${manifest.version} buildId=${manifest.buildId} electron=${manifest.electronRuntimeVersion || "n/a"} assets=${manifest.assets.length} bytes=${manifest.packageSizeBytes} checksum=${manifest.packageChecksum.slice(0, 12)}...`,
  );

  const shouldPublish = process.argv.includes("--publish");
  if (!shouldPublish) return;

  const endpoint = String(process.env.VERCEL_UPDATE_ENDPOINT || "").trim();
  const secret = String(process.env.APP_UPDATE_SIGNING_SECRET || "").trim();
  if (!endpoint || !secret) {
    console.error(
      "[AppOnlyUpdater] Cannot publish: VERCEL_UPDATE_ENDPOINT and APP_UPDATE_SIGNING_SECRET are required.",
    );
    process.exit(1);
  }

  const result = await publishManifestViaEndpoint(manifest, {
    distDir: DIST_DIR,
    endpoint,
    secret,
  });
  console.log(
    `[AppOnlyUpdater] Published signed release: version=${result.version} buildId=${result.buildId} uploaded=${result.uploadedAssets} reused=${result.reusedAssets} realtime=${Boolean(result.notifiedRealtime)}`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error("[AppOnlyUpdater] Error:", err?.message || err);
    process.exit(1);
  });
}
