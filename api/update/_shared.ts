/**
 * Shared server-side helpers for the centralized GitHub -> Vercel -> EXE
 * automatic frontend-only update pipeline.
 *
 * Security invariants:
 * - Reads `APP_UPDATE_SIGNING_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` strictly
 *   from server-side `process.env`. Never returns, logs, or embeds secrets.
 * - Authenticates every publish request with HMAC-SHA256 over
 *   `${timestamp}.${nonce}.${rawBody}` using `crypto.timingSafeEqual`.
 * - Enforces timestamp freshness (±5 minutes) AND durable replay-nonce rejection
 *   persisted in `public.erp_store_state` (`app_update_replay_nonces_v1`).
 * - Blocks Electron/native runtime binaries (`.exe`, `.dll`, `.asar`, `.node`,
 *   `.msi`, `.so`, `.dylib`, `.bin`, `.bat`, `.ps1`, `.sh`) from frontend updates.
 * - Stores built assets in durable Supabase Storage (`app-updates` bucket) and
 *   manifests in existing `public.erp_store_state` — never in temp Vercel FS.
 */

import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

export const APP_UPDATE_ROW_ID = "app_update_manifest_v1";
export const APP_UPDATE_NONCE_ROW_ID = "app_update_replay_nonces_v1";
export const DEFAULT_UPDATE_STORAGE_BUCKET = "app-updates";
export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_REPLAY_NONCES = 500;
export const NONCE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const MAX_MANIFEST_HISTORY = 10;
export const MAX_BODY_BYTES = 4 * 1024 * 1024; // 4 MB (fits inside Vercel serverless limit)

export const VALID_SHA256_RE = /^[a-f0-9]{64}$/i;
export const VALID_ASSET_PATH_RE = /^[a-zA-Z0-9._\-/]+$/;
const BLOCKED_BINARY_EXT_RE = /\.(exe|dll|asar|node|msi|so|dylib|bin|bat|cmd|ps1|sh|appimage|dmg)$/i;

export interface AppUpdateAsset {
  path: string;
  sha256: string;
  size: number;
  contentType?: string;
  url?: string;
}

export interface AppUpdateManifest {
  schemaVersion: number;
  channel: string;
  version: string;
  buildId: string;
  commitSha?: string;
  minCompatibleVersion: string;
  electronRuntimeVersion?: string;
  requiresFullInstaller?: boolean;
  fullInstallerReason?: string;
  releaseNotes?: string;
  baseUrl: string;
  publishedAt: string;
  packageSizeBytes: number;
  packageChecksum: string;
  assets: AppUpdateAsset[];
}

export interface StoredManifestRecord {
  current: AppUpdateManifest | null;
  history: AppUpdateManifest[];
}

export function getEnv(name: string): string {
  return String(process.env[name] || "").trim();
}

export function isSupabaseSecretKeyFormat(key: string): boolean {
  return String(key || "").trim().startsWith("sb_secret_");
}

export function isSupabasePublishableKeyFormat(key: string): boolean {
  return String(key || "").trim().startsWith("sb_publishable_");
}

export function isLikelyJwt(key: string): boolean {
  const trimmed = String(key || "").trim();
  return trimmed.startsWith("eyJ") && trimmed.split(".").length === 3;
}

/**
 * Builds Supabase REST/Storage/Realtime headers compliant with official API-key rules:
 * - New opaque keys (`sb_secret_...`, `sb_publishable_...`) MUST be sent ONLY in `apikey`,
 *   NEVER in `Authorization: Bearer ...` (they are not JWTs).
 * - Legacy JWT keys (`eyJ...`) are sent in both `apikey` and `Authorization: Bearer <jwt>`.
 */
export function buildSupabaseServerHeaders(
  apiKey: string,
  extra?: Record<string, string>,
): Record<string, string> {
  const cleanKey = String(apiKey || "").trim();
  const headers: Record<string, string> = {
    apikey: cleanKey,
    ...(extra || {}),
  };
  if (
    !isSupabaseSecretKeyFormat(cleanKey) &&
    !isSupabasePublishableKeyFormat(cleanKey) &&
    isLikelyJwt(cleanKey)
  ) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }
  return headers;
}

export function getSupabaseServerConfig(): {
  url: string;
  apiKey: string;
  isServiceRole: boolean;
  keyFormat: "secret" | "legacy-jwt" | "anon" | "missing";
  storageBucket: string;
} {
  const url = (getEnv("SUPABASE_URL") || getEnv("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const secretKey = getEnv("SUPABASE_SECRET_KEY");
  const legacyServiceKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey =
    getEnv("SUPABASE_ANON_KEY") ||
    getEnv("VITE_SUPABASE_ANON_KEY") ||
    getEnv("VITE_SUPABASE_PUBLISHABLE_KEY");
  const storageBucket = getEnv("APP_UPDATE_STORAGE_BUCKET") || DEFAULT_UPDATE_STORAGE_BUCKET;

  // Prefer new SUPABASE_SECRET_KEY (sb_secret_...); fall back strictly to legacy SUPABASE_SERVICE_ROLE_KEY.
  // Never accept sb_publishable_... or anon keys as privileged server credentials.
  if (secretKey && !isSupabasePublishableKeyFormat(secretKey)) {
    return {
      url,
      apiKey: secretKey,
      isServiceRole: true,
      keyFormat: isSupabaseSecretKeyFormat(secretKey) ? "secret" : "legacy-jwt",
      storageBucket,
    };
  }
  if (legacyServiceKey && !isSupabasePublishableKeyFormat(legacyServiceKey)) {
    return {
      url,
      apiKey: legacyServiceKey,
      isServiceRole: true,
      keyFormat: isSupabaseSecretKeyFormat(legacyServiceKey) ? "secret" : "legacy-jwt",
      storageBucket,
    };
  }
  return {
    url,
    apiKey: anonKey,
    isServiceRole: false,
    keyFormat: anonKey ? "anon" : "missing",
    storageBucket,
  };
}

export function setUpdateCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
  const origin = String(req.headers.origin || "").trim();
  if (origin) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (
        host === "jupa-sep.vercel.app" ||
        host.endsWith(".jupa-sep.vercel.app") ||
        host === "localhost" ||
        host === "127.0.0.1" ||
        host.endsWith(".local") ||
        host.startsWith("192.168.") ||
        host.startsWith("10.")
      ) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
      }
    } catch {
      // ignore malformed origin
    }
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Update-Signature, X-Update-Timestamp, X-Update-Nonce, X-Update-Channel",
  );
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("X-Content-Type-Options", "nosniff");
}

export function sendJson(res: ServerResponse, status: number, payload: Record<string, any>) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

export async function readRawBody(req: IncomingMessage): Promise<string> {
  const rawBody = (req as any).body;
  if (typeof rawBody === "string") return rawBody;
  if (Buffer.isBuffer(rawBody)) return rawBody.toString("utf8");
  if (rawBody && typeof rawBody === "object") return JSON.stringify(rawBody);
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new Error("PAYLOAD_TOO_LARGE");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function parseUpdateTimestampMs(headerValue: string): number | null {
  const trimmed = String(headerValue || "").trim();
  if (!trimmed) return null;
  if (/^\d{10,16}$/.test(trimmed)) {
    const n = Number(trimmed);
    // Support unix seconds (10 digits) or unix milliseconds (13 digits)
    return trimmed.length <= 10 ? n * 1000 : n;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function computePublishSignature(
  timestamp: string,
  nonce: string,
  rawBody: string,
  secret: string,
): string {
  const canonical = `${timestamp}.${nonce}.${rawBody}`;
  return "sha256=" + crypto.createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
}

/**
 * Verifies HMAC-SHA256 signature with timestamp freshness validation.
 * Supports canonical `${timestamp}.${nonce}.${rawBody}` (required on `/api/update/publish`).
 */
export function verifySignedPublishRequest(params: {
  rawBody: string;
  signatureHeader: string;
  timestampHeader: string;
  nonceHeader: string;
  secret: string;
  nowMs?: number;
}): { ok: boolean; status?: number; error?: string; timestampMs?: number; nonce?: string } {
  const { rawBody, signatureHeader, timestampHeader, nonceHeader, secret } = params;
  if (!secret) {
    return { ok: false, status: 503, error: "update-signing-secret-not-configured" };
  }
  const tsHeader = String(timestampHeader || "").trim();
  const nonce = String(nonceHeader || "").trim();
  const sigHeader = String(signatureHeader || "").trim();

  if (!sigHeader || !tsHeader || !nonce) {
    return { ok: false, status: 401, error: "missing-auth-headers" };
  }
  if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(nonce)) {
    return { ok: false, status: 400, error: "invalid-nonce-format" };
  }

  const tsMs = parseUpdateTimestampMs(tsHeader);
  if (tsMs === null) {
    return { ok: false, status: 401, error: "invalid-timestamp" };
  }
  const nowMs = params.nowMs ?? Date.now();
  if (Math.abs(nowMs - tsMs) > MAX_CLOCK_SKEW_MS) {
    return { ok: false, status: 401, error: "timestamp-expired" };
  }

  if (!sigHeader.toLowerCase().startsWith("sha256=")) {
    return { ok: false, status: 401, error: "invalid-signature-scheme" };
  }
  const providedHex = sigHeader.slice(7).trim();
  if (!VALID_SHA256_RE.test(providedHex)) {
    return { ok: false, status: 401, error: "invalid-signature-format" };
  }

  const expectedHex = computePublishSignature(tsHeader, nonce, rawBody, secret).slice(7);
  const providedBuf = Buffer.from(providedHex.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { ok: false, status: 401, error: "invalid-update-signature" };
  }

  return { ok: true, timestampMs: tsMs, nonce };
}

/**
 * Legacy helper kept for compatibility with existing tests verifying raw-body HMAC.
 */
export function verifyUpdateSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): boolean {
  if (!secret || !signatureHeader || !rawBody) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.toLowerCase().startsWith("sha256=")) return false;
  const providedHex = trimmed.slice(7).trim();
  if (!VALID_SHA256_RE.test(providedHex)) return false;
  const expectedHex = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const providedBuf = Buffer.from(providedHex.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Durable replay protection backed by existing `erp_store_state` table.
 * Rejects any nonce already seen within `NONCE_TTL_MS`.
 */
export async function checkAndRecordReplayNonce(params: {
  supabaseUrl: string;
  serviceKey: string;
  nonce: string;
  nowMs?: number;
}): Promise<{ ok: boolean; replay?: boolean; error?: string }> {
  const { supabaseUrl, serviceKey, nonce } = params;
  const nowMs = params.nowMs ?? Date.now();
  const headers = buildSupabaseServerHeaders(serviceKey, {
    "Content-Type": "application/json",
  });

  try {
    const qs = new URLSearchParams({
      id: `eq.${APP_UPDATE_NONCE_ROW_ID}`,
      select: "id,state,updated_at",
    });
    const readResp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?${qs.toString()}`, {
      method: "GET",
      headers,
    });
    if (!readResp.ok) {
      return { ok: false, error: `NONCE_READ_${readResp.status}` };
    }
    const rows = (await readResp.json()) as any[];
    const existingRow = Array.isArray(rows) ? rows[0] : null;
    const rawMap =
      existingRow?.state?.nonces && typeof existingRow.state.nonces === "object"
        ? (existingRow.state.nonces as Record<string, number>)
        : {};

    // Prune expired nonces
    const nextNonces: Record<string, number> = {};
    for (const [k, ts] of Object.entries(rawMap)) {
      if (nowMs - Number(ts || 0) <= NONCE_TTL_MS) {
        nextNonces[k] = Number(ts);
      }
    }

    if (Object.prototype.hasOwnProperty.call(nextNonces, nonce)) {
      return { ok: false, replay: true, error: "replay-detected" };
    }

    nextNonces[nonce] = nowMs;
    const entries = Object.entries(nextNonces)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_REPLAY_NONCES);
    const boundedMap = Object.fromEntries(entries);
    const nowIso = new Date(nowMs).toISOString();

    const writeResp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?on_conflict=id`, {
      method: "POST",
      headers: {
        ...headers,
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify({
        id: APP_UPDATE_NONCE_ROW_ID,
        state: { nonces: boundedMap, updatedAt: nowIso },
        updated_at: nowIso,
        updated_by: "update-replay-guard",
      }),
    });
    if (!writeResp.ok) {
      return { ok: false, error: `NONCE_WRITE_${writeResp.status}` };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "nonce-store-error") };
  }
}

export function isAllowedFrontendAssetPath(assetPath: string): { ok: boolean; normalized: string; error?: string } {
  const normalized = String(assetPath || "").trim().replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("..") ||
    normalized.includes("\\") ||
    !VALID_ASSET_PATH_RE.test(normalized)
  ) {
    return { ok: false, normalized, error: `invalid-asset-path:${normalized.slice(0, 64)}` };
  }
  if (BLOCKED_BINARY_EXT_RE.test(normalized)) {
    return {
      ok: false,
      normalized,
      error: `native-binary-not-allowed:${normalized.slice(0, 64)}`,
    };
  }
  return { ok: true, normalized };
}

export function validateAppUpdateManifest(input: any): {
  valid: boolean;
  manifest?: AppUpdateManifest;
  error?: string;
} {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, error: "invalid-manifest-object" };
  }
  const version = String(input.version || "").trim();
  const buildId = String(input.buildId || "").trim();
  const minCompatibleVersion = String(input.minCompatibleVersion || "1.0.0").trim();
  const channel = String(input.channel || "stable").trim().toLowerCase();
  const baseUrl = String(input.baseUrl || "https://jupa-sep.vercel.app").replace(/\/+$/, "");
  const packageChecksum = String(input.packageChecksum || "").trim().toLowerCase();

  if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9._-]+)?$/.test(version)) {
    return { valid: false, error: "invalid-version" };
  }
  if (!buildId || buildId.length > 128) {
    return { valid: false, error: "invalid-build-id" };
  }
  if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9._-]+)?$/.test(minCompatibleVersion)) {
    return { valid: false, error: "invalid-min-compatible-version" };
  }
  if (!["stable", "beta", "canary"].includes(channel)) {
    return { valid: false, error: "invalid-channel" };
  }
  if (!/^https:\/\/[a-zA-Z0-9.-]+(:\d+)?(\/[a-zA-Z0-9._\-/]*)?$/.test(baseUrl)) {
    return { valid: false, error: "invalid-base-url" };
  }
  if (!VALID_SHA256_RE.test(packageChecksum)) {
    return { valid: false, error: "invalid-package-checksum" };
  }
  if (!Array.isArray(input.assets) || input.assets.length === 0) {
    return { valid: false, error: "empty-assets-list" };
  }
  if (input.assets.length > 1000) {
    return { valid: false, error: "too-many-assets" };
  }

  const assets: AppUpdateAsset[] = [];
  let totalBytes = 0;
  const seenPaths = new Set<string>();
  for (const raw of input.assets) {
    const pathCheck = isAllowedFrontendAssetPath(String(raw?.path || ""));
    if (!pathCheck.ok) {
      return { valid: false, error: pathCheck.error };
    }
    const sha256 = String(raw?.sha256 || "").trim().toLowerCase();
    const size = Number(raw?.size);
    if (!VALID_SHA256_RE.test(sha256)) {
      return { valid: false, error: `invalid-asset-checksum:${pathCheck.normalized}` };
    }
    if (!Number.isFinite(size) || size < 0 || size > 100 * 1024 * 1024) {
      return { valid: false, error: `invalid-asset-size:${pathCheck.normalized}` };
    }
    let assetUrl: string | undefined;
    if (typeof raw?.url === "string" && raw.url.trim()) {
      const candidateUrl = raw.url.trim();
      if (!/^https:\/\//i.test(candidateUrl)) {
        return { valid: false, error: `invalid-asset-url:${pathCheck.normalized}` };
      }
      assetUrl = candidateUrl;
    }
    if (seenPaths.has(pathCheck.normalized)) continue;
    seenPaths.add(pathCheck.normalized);
    totalBytes += Math.floor(size);
    assets.push({
      path: pathCheck.normalized,
      sha256,
      size: Math.floor(size),
      ...(typeof raw?.contentType === "string" && raw.contentType
        ? { contentType: raw.contentType.slice(0, 80) }
        : {}),
      ...(assetUrl ? { url: assetUrl } : {}),
    });
  }

  if (!seenPaths.has("index.html")) {
    return { valid: false, error: "missing-index-html-asset" };
  }

  return {
    valid: true,
    manifest: {
      schemaVersion: 1,
      channel,
      version,
      buildId,
      ...(typeof input.commitSha === "string" && input.commitSha
        ? { commitSha: input.commitSha.slice(0, 64) }
        : {}),
      minCompatibleVersion,
      ...(typeof input.electronRuntimeVersion === "string" && input.electronRuntimeVersion.trim()
        ? { electronRuntimeVersion: input.electronRuntimeVersion.trim().slice(0, 40) }
        : {}),
      requiresFullInstaller: Boolean(input.requiresFullInstaller),
      ...(typeof input.fullInstallerReason === "string" && input.fullInstallerReason.trim()
        ? { fullInstallerReason: input.fullInstallerReason.trim().slice(0, 300) }
        : {}),
      ...(typeof input.releaseNotes === "string" && input.releaseNotes.trim()
        ? { releaseNotes: input.releaseNotes.trim().slice(0, 1000) }
        : {}),
      baseUrl,
      publishedAt: String(input.publishedAt || new Date().toISOString()),
      packageSizeBytes: totalBytes,
      packageChecksum,
      assets,
    },
  };
}

export async function ensureDurableUpdateBucket(
  supabaseUrl: string,
  serviceKey: string,
  bucket: string,
): Promise<{ ok: boolean; error?: string }> {
  const headers = buildSupabaseServerHeaders(serviceKey, {
    "Content-Type": "application/json",
  });
  try {
    const checkResp = await fetch(`${supabaseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      method: "GET",
      headers,
    });
    if (checkResp.ok) return { ok: true };
    if (checkResp.status !== 404 && checkResp.status !== 400) {
      return { ok: false, error: `BUCKET_CHECK_${checkResp.status}` };
    }
    const createResp = await fetch(`${supabaseUrl}/storage/v1/bucket`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: bucket,
        name: bucket,
        public: true,
        file_size_limit: 52428800, // 50 MB max single frontend bundle
      }),
    });
    if (createResp.ok || createResp.status === 409) {
      return { ok: true };
    }
    const errText = await createResp.text().catch(() => "");
    if (errText.toLowerCase().includes("already exists")) return { ok: true };
    return { ok: false, error: errText.slice(0, 200) || `BUCKET_CREATE_${createResp.status}` };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "bucket-error") };
  }
}

export async function uploadDurableAsset(params: {
  supabaseUrl: string;
  serviceKey: string;
  bucket: string;
  buildId: string;
  assetPath: string;
  contentType: string;
  buffer: Buffer;
}): Promise<{ ok: boolean; url?: string; error?: string }> {
  const safeBuildId = params.buildId.replace(/[^a-zA-Z0-9._-]/g, "");
  const objectPath = `releases/${safeBuildId}/${params.assetPath.replace(/^\/+/, "")}`;
  const encodedPath = objectPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  try {
    const resp = await fetch(`${params.supabaseUrl}/storage/v1/object/${encodeURIComponent(params.bucket)}/${encodedPath}`, {
      method: "POST",
      headers: buildSupabaseServerHeaders(params.serviceKey, {
        "Content-Type": params.contentType || "application/octet-stream",
        "x-upsert": "true",
        "Cache-Control": "public, max-age=31536000, immutable",
      }),
      body: params.buffer as unknown as BodyInit,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { ok: false, error: errText.slice(0, 200) || `ASSET_UPLOAD_${resp.status}` };
    }
    const publicUrl = `${params.supabaseUrl}/storage/v1/object/public/${encodeURIComponent(params.bucket)}/${encodedPath}`;
    return { ok: true, url: publicUrl };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "asset-upload-error") };
  }
}

/**
 * Issues a short-lived, single-object Supabase Storage signed upload URL so
 * bundles larger than Vercel's serverless body limit (e.g. 5+ MB JS chunks) can
 * be uploaded directly from GitHub Actions without exposing service-role keys.
 */
export async function createSignedDurableUploadUrl(params: {
  supabaseUrl: string;
  serviceKey: string;
  bucket: string;
  buildId: string;
  assetPath: string;
}): Promise<{ ok: boolean; signedUrl?: string; publicUrl?: string; error?: string }> {
  const safeBuildId = params.buildId.replace(/[^a-zA-Z0-9._-]/g, "");
  const objectPath = `releases/${safeBuildId}/${params.assetPath.replace(/^\/+/, "")}`;
  const encodedPath = objectPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  try {
    const resp = await fetch(
      `${params.supabaseUrl}/storage/v1/object/upload/sign/${encodeURIComponent(params.bucket)}/${encodedPath}`,
      {
        method: "POST",
        headers: buildSupabaseServerHeaders(params.serviceKey, {
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({}),
      },
    );
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { ok: false, error: errText.slice(0, 200) || `SIGN_UPLOAD_${resp.status}` };
    }
    const data = (await resp.json().catch(() => null)) as any;
    const rawSignedPath = String(data?.url || "").trim();
    if (!rawSignedPath) {
      return { ok: false, error: "empty-signed-upload-url" };
    }
    const signedUrl = rawSignedPath.startsWith("http")
      ? rawSignedPath
      : `${params.supabaseUrl}/storage/v1${rawSignedPath.startsWith("/") ? "" : "/"}${rawSignedPath}`;
    const publicUrl = `${params.supabaseUrl}/storage/v1/object/public/${encodeURIComponent(params.bucket)}/${encodedPath}`;
    return { ok: true, signedUrl, publicUrl };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "sign-upload-error") };
  }
}

export function getManifestRowId(channel: string): string {
  const norm = String(channel || "stable").trim().toLowerCase();
  return norm === "stable" ? APP_UPDATE_ROW_ID : `${APP_UPDATE_ROW_ID}_${norm}`;
}

export async function readStoredManifestRecord(
  supabaseUrl: string,
  apiKey: string,
  channel: string,
): Promise<{ ok: boolean; record: StoredManifestRecord; updatedAt?: string | null; error?: string }> {
  const rowId = getManifestRowId(channel);
  const qs = new URLSearchParams({
    id: `eq.${rowId}`,
    select: "id,state,updated_at",
  });
  try {
    const resp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?${qs.toString()}`, {
      method: "GET",
      headers: buildSupabaseServerHeaders(apiKey, {
        "Content-Type": "application/json",
      }),
    });
    if (!resp.ok) {
      return {
        ok: false,
        record: { current: null, history: [] },
        error: `MANIFEST_READ_${resp.status}`,
      };
    }
    const rows = (await resp.json()) as any[];
    const row = Array.isArray(rows) ? rows[0] : null;
    const raw = row?.state;
    if (!raw || typeof raw !== "object") {
      return { ok: true, record: { current: null, history: [] }, updatedAt: null };
    }
    // Support both legacy direct manifest format and { current, history } format
    if (raw.current && typeof raw.current === "object") {
      return {
        ok: true,
        record: {
          current: raw.current as AppUpdateManifest,
          history: Array.isArray(raw.history) ? (raw.history as AppUpdateManifest[]) : [],
        },
        updatedAt: row.updated_at || null,
      };
    }
    if (raw.version && raw.buildId) {
      return {
        ok: true,
        record: { current: raw as AppUpdateManifest, history: [] },
        updatedAt: row.updated_at || null,
      };
    }
    return { ok: true, record: { current: null, history: [] }, updatedAt: row.updated_at || null };
  } catch (err: any) {
    return {
      ok: false,
      record: { current: null, history: [] },
      error: String(err?.message || "manifest-read-error"),
    };
  }
}

export async function saveStoredManifestRecord(
  supabaseUrl: string,
  serviceKey: string,
  channel: string,
  record: StoredManifestRecord,
  updatedBy: string,
): Promise<{ ok: boolean; updatedAt?: string; error?: string }> {
  const rowId = getManifestRowId(channel);
  const nowIso = new Date().toISOString();
  try {
    const resp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?on_conflict=id`, {
      method: "POST",
      headers: buildSupabaseServerHeaders(serviceKey, {
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=representation",
      }),
      body: JSON.stringify({
        id: rowId,
        state: {
          current: record.current,
          history: record.history.slice(0, MAX_MANIFEST_HISTORY),
        },
        updated_at: nowIso,
        updated_by: updatedBy,
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return { ok: false, error: errText.slice(0, 200) || `MANIFEST_WRITE_${resp.status}` };
    }
    return { ok: true, updatedAt: nowIso };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "manifest-write-error") };
  }
}

/**
 * Emits a tiny (< 250 bytes) Supabase Realtime broadcast notifying connected
 * web and desktop installations that a new frontend update manifest is ready.
 */
export async function broadcastUpdateAvailableNotification(
  supabaseUrl: string,
  serviceKey: string,
  manifest: AppUpdateManifest,
): Promise<boolean> {
  try {
    const resp = await fetch(`${supabaseUrl}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: buildSupabaseServerHeaders(serviceKey, {
        "Content-Type": "application/json",
      }),
      body: JSON.stringify({
        messages: [
          {
            topic: "restocash-live-sync",
            event: "app_update_available",
            payload: {
              channel: manifest.channel,
              version: manifest.version,
              buildId: manifest.buildId,
              minCompatibleVersion: manifest.minCompatibleVersion,
              requiresFullInstaller: Boolean(manifest.requiresFullInstaller),
              publishedAt: manifest.publishedAt,
            },
          },
        ],
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function compareSemver(a: string, b: string): number {
  const pa = String(a || "0.0.0").split("-")[0].split(".").map((n) => Number(n) || 0);
  const pb = String(b || "0.0.0").split("-")[0].split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function getMajorVersion(version: string): number | null {
  const match = String(version || "").trim().match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}
