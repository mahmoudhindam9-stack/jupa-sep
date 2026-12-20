/**
 * POST /api/update/publish
 *
 * Authenticates GitHub Actions CI releases with HMAC-SHA256
 * (`X-Update-Signature: sha256=<hex>`, `X-Update-Timestamp`, `X-Update-Nonce`)
 * using server-side `process.env.APP_UPDATE_SIGNING_SECRET`, enforces timestamp
 * freshness + durable replay protection, uploads built frontend-only assets to
 * durable Supabase Storage, persists the versioned manifest (with rollback history)
 * in `public.erp_store_state`, and emits a lightweight Realtime update notification.
 */

import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  MAX_MANIFEST_HISTORY,
  VALID_SHA256_RE,
  broadcastUpdateAvailableNotification,
  checkAndRecordReplayNonce,
  createSignedDurableUploadUrl,
  ensureDurableUpdateBucket,
  getEnv,
  getSupabaseServerConfig,
  isAllowedFrontendAssetPath,
  readRawBody,
  readStoredManifestRecord,
  saveStoredManifestRecord,
  sendJson,
  setUpdateCorsHeaders,
  uploadDurableAsset,
  validateAppUpdateManifest,
  verifySignedPublishRequest,
} from "./_shared.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  setUpdateCorsHeaders(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method-not-allowed" });
    return;
  }

  const signingSecret = getEnv("APP_UPDATE_SIGNING_SECRET");
  const { url: supabaseUrl, apiKey, isServiceRole, storageBucket } = getSupabaseServerConfig();
  if (!signingSecret) {
    sendJson(res, 503, { ok: false, error: "update-signing-secret-not-configured" });
    return;
  }
  if (!supabaseUrl || !apiKey || !isServiceRole) {
    sendJson(res, 503, { ok: false, error: "update-publisher-requires-server-secret-key" });
    return;
  }

  let rawBody = "";
  try {
    rawBody = await readRawBody(req);
  } catch (err: any) {
    sendJson(res, err?.message === "PAYLOAD_TOO_LARGE" ? 413 : 400, {
      ok: false,
      error: err?.message === "PAYLOAD_TOO_LARGE" ? "payload-too-large" : "invalid-body",
    });
    return;
  }

  // 1. Verify HMAC-SHA256 signature + timestamp freshness
  const authCheck = verifySignedPublishRequest({
    rawBody,
    signatureHeader: String(req.headers["x-update-signature"] || ""),
    timestampHeader: String(req.headers["x-update-timestamp"] || ""),
    nonceHeader: String(req.headers["x-update-nonce"] || ""),
    secret: signingSecret,
  });
  if (!authCheck.ok || !authCheck.nonce) {
    console.warn("[UpdatePublish] Rejected request:", authCheck.error);
    sendJson(res, authCheck.status || 401, {
      ok: false,
      error: authCheck.error || "invalid-update-signature",
    });
    return;
  }

  // 2. Durable replay-nonce protection (persisted in existing erp_store_state)
  const nonceCheck = await checkAndRecordReplayNonce({
    supabaseUrl,
    serviceKey: apiKey,
    nonce: authCheck.nonce,
  });
  if (!nonceCheck.ok) {
    sendJson(res, nonceCheck.replay ? 409 : 502, {
      ok: false,
      error: nonceCheck.error || "replay-check-failed",
    });
    return;
  }

  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    sendJson(res, 400, { ok: false, error: "invalid-json" });
    return;
  }

  const mode = String(body?.mode || "finalize").trim().toLowerCase();

  // -------------------------------------------------------------------------
  // MODE A0: Issue a short-lived signed upload URL for large bundles (> 2.5 MB)
  // -------------------------------------------------------------------------
  if (mode === "create-upload-url") {
    const buildId = String(body?.buildId || "").trim();
    const pathCheck = isAllowedFrontendAssetPath(String(body?.path || ""));
    const expectedSha = String(body?.sha256 || "").trim().toLowerCase();
    const size = Number(body?.size);
    const contentType = String(body?.contentType || "application/octet-stream").slice(0, 80);

    if (!buildId || buildId.length > 128) {
      sendJson(res, 400, { ok: false, error: "invalid-build-id" });
      return;
    }
    if (!pathCheck.ok) {
      sendJson(res, 400, { ok: false, error: pathCheck.error });
      return;
    }
    if (!VALID_SHA256_RE.test(expectedSha)) {
      sendJson(res, 400, { ok: false, error: "invalid-asset-checksum" });
      return;
    }
    if (!Number.isFinite(size) || size <= 0 || size > 50 * 1024 * 1024) {
      sendJson(res, 400, { ok: false, error: "invalid-asset-size" });
      return;
    }

    const bucketRes = await ensureDurableUpdateBucket(supabaseUrl, apiKey, storageBucket);
    if (!bucketRes.ok) {
      sendJson(res, 502, { ok: false, error: bucketRes.error || "storage-bucket-error" });
      return;
    }

    const signed = await createSignedDurableUploadUrl({
      supabaseUrl,
      serviceKey: apiKey,
      bucket: storageBucket,
      buildId,
      assetPath: pathCheck.normalized,
    });
    if (!signed.ok || !signed.signedUrl || !signed.publicUrl) {
      sendJson(res, 502, { ok: false, error: signed.error || "sign-upload-failed" });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      mode: "create-upload-url",
      buildId,
      path: pathCheck.normalized,
      contentType,
      signedUrl: signed.signedUrl,
      url: signed.publicUrl,
    });
    return;
  }

  // -------------------------------------------------------------------------
  // MODE A: Upload one built frontend asset into durable Supabase Storage
  // -------------------------------------------------------------------------
  if (mode === "upload-asset") {
    const buildId = String(body?.buildId || "").trim();
    const pathCheck = isAllowedFrontendAssetPath(String(body?.path || ""));
    const expectedSha = String(body?.sha256 || "").trim().toLowerCase();
    const contentType = String(body?.contentType || "application/octet-stream").slice(0, 80);
    const base64Data = String(body?.base64 || "");

    if (!buildId || buildId.length > 128) {
      sendJson(res, 400, { ok: false, error: "invalid-build-id" });
      return;
    }
    if (!pathCheck.ok) {
      sendJson(res, 400, { ok: false, error: pathCheck.error });
      return;
    }
    if (!VALID_SHA256_RE.test(expectedSha)) {
      sendJson(res, 400, { ok: false, error: "invalid-asset-checksum" });
      return;
    }
    if (!base64Data) {
      sendJson(res, 400, { ok: false, error: "empty-asset-body" });
      return;
    }

    const buf = Buffer.from(base64Data, "base64");
    const actualSha = crypto.createHash("sha256").update(buf).digest("hex").toLowerCase();
    if (actualSha !== expectedSha) {
      sendJson(res, 400, { ok: false, error: "asset-checksum-mismatch" });
      return;
    }

    const bucketRes = await ensureDurableUpdateBucket(supabaseUrl, apiKey, storageBucket);
    if (!bucketRes.ok) {
      sendJson(res, 502, { ok: false, error: bucketRes.error || "storage-bucket-error" });
      return;
    }

    const uploaded = await uploadDurableAsset({
      supabaseUrl,
      serviceKey: apiKey,
      bucket: storageBucket,
      buildId,
      assetPath: pathCheck.normalized,
      contentType,
      buffer: buf,
    });
    if (!uploaded.ok) {
      sendJson(res, 502, { ok: false, error: uploaded.error || "asset-upload-failed" });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      mode: "upload-asset",
      buildId,
      path: pathCheck.normalized,
      sha256: actualSha,
      size: buf.byteLength,
      url: uploaded.url,
    });
    return;
  }

  // -------------------------------------------------------------------------
  // MODE B: Authenticated server-side rollback to previous published manifest
  // -------------------------------------------------------------------------
  if (mode === "rollback") {
    const channel = String(body?.channel || "stable").trim().toLowerCase();
    const targetBuildId = String(body?.targetBuildId || "").trim();
    const current = await readStoredManifestRecord(supabaseUrl, apiKey, channel);
    if (!current.ok) {
      sendJson(res, 502, { ok: false, error: current.error || "manifest-read-failed" });
      return;
    }
    const targetIdx = targetBuildId
      ? current.record.history.findIndex((m) => m.buildId === targetBuildId)
      : 0;
    const restored = targetIdx >= 0 ? current.record.history[targetIdx] : null;
    if (!restored) {
      sendJson(res, 404, { ok: false, error: "no-previous-manifest-available" });
      return;
    }
    const remainingHistory = current.record.history.filter((_, idx) => idx !== targetIdx);
    if (current.record.current) {
      remainingHistory.unshift(current.record.current);
    }
    const saved = await saveStoredManifestRecord(
      supabaseUrl,
      apiKey,
      channel,
      {
        current: restored,
        history: remainingHistory.slice(0, MAX_MANIFEST_HISTORY),
      },
      "github-actions-rollback",
    );
    if (!saved.ok) {
      sendJson(res, 502, { ok: false, error: saved.error || "rollback-write-failed" });
      return;
    }
    await broadcastUpdateAvailableNotification(supabaseUrl, apiKey, restored);
    sendJson(res, 200, {
      ok: true,
      mode: "rollback",
      channel,
      version: restored.version,
      buildId: restored.buildId,
      publishedAt: saved.updatedAt,
    });
    return;
  }

  // -------------------------------------------------------------------------
  // MODE C: Finalize and durably publish signed frontend-only manifest
  // -------------------------------------------------------------------------
  const manifestInput = body?.manifest && typeof body.manifest === "object" ? body.manifest : body;
  const validation = validateAppUpdateManifest(manifestInput);
  if (!validation.valid || !validation.manifest) {
    sendJson(res, 400, { ok: false, error: validation.error || "invalid-manifest" });
    return;
  }

  const manifest = validation.manifest;
  const existing = await readStoredManifestRecord(supabaseUrl, apiKey, manifest.channel);
  if (!existing.ok) {
    sendJson(res, 502, { ok: false, error: existing.error || "manifest-read-failed" });
    return;
  }

  const nextHistory = [...existing.record.history];
  if (existing.record.current && existing.record.current.buildId !== manifest.buildId) {
    nextHistory.unshift(existing.record.current);
  }

  const saved = await saveStoredManifestRecord(
    supabaseUrl,
    apiKey,
    manifest.channel,
    {
      current: manifest,
      history: nextHistory.slice(0, MAX_MANIFEST_HISTORY),
    },
    "github-actions-app-updater",
  );
  if (!saved.ok) {
    sendJson(res, 502, { ok: false, error: saved.error || "manifest-write-failed" });
    return;
  }

  const notifiedRealtime = await broadcastUpdateAvailableNotification(
    supabaseUrl,
    apiKey,
    manifest,
  );

  sendJson(res, 200, {
    ok: true,
    mode: "finalize",
    channel: manifest.channel,
    version: manifest.version,
    buildId: manifest.buildId,
    assetCount: manifest.assets.length,
    packageSizeBytes: manifest.packageSizeBytes,
    packageChecksum: manifest.packageChecksum,
    requiresFullInstaller: Boolean(manifest.requiresFullInstaller),
    notifiedRealtime,
    publishedAt: saved.updatedAt || manifest.publishedAt,
  });
}
