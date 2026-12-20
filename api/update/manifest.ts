/**
 * GET /api/update/manifest
 *
 * Public read endpoint returning the latest published frontend-only update
 * manifest stored durably in `public.erp_store_state` (assets served from
 * durable Supabase Storage or HTTPS CDN).
 *
 * Supports compatibility & Electron runtime checks so clients automatically
 * distinguish safe frontend-only updates from releases that genuinely require
 * a full desktop installer download.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import {
  compareSemver,
  getMajorVersion,
  getSupabaseServerConfig,
  readStoredManifestRecord,
  sendJson,
  setUpdateCorsHeaders,
} from "./_shared.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  setUpdateCorsHeaders(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET") {
    sendJson(res, 405, { ok: false, error: "method-not-allowed" });
    return;
  }

  const { url: supabaseUrl, apiKey } = getSupabaseServerConfig();
  if (!supabaseUrl || !apiKey) {
    sendJson(res, 503, { ok: false, error: "update-service-unconfigured" });
    return;
  }

  const reqUrl = new URL(req.url || "/api/update/manifest", "https://jupa-sep.vercel.app");
  const channel = String(reqUrl.searchParams.get("channel") || "stable").trim().toLowerCase();
  const currentVersion = String(reqUrl.searchParams.get("currentVersion") || "").trim();
  const currentBuildId = String(reqUrl.searchParams.get("currentBuildId") || "").trim();
  const currentRuntimeVersion = String(
    reqUrl.searchParams.get("currentRuntimeVersion") || "",
  ).trim();

  const stored = await readStoredManifestRecord(supabaseUrl, apiKey, channel);
  if (!stored.ok) {
    sendJson(res, 502, { ok: false, error: stored.error || "manifest-read-failed" });
    return;
  }

  const manifest = stored.record.current;
  if (!manifest || !manifest.buildId || !manifest.version) {
    sendJson(res, 200, {
      ok: true,
      updateAvailable: false,
      compatible: true,
      requiresFullInstaller: false,
      channel,
      manifest: null,
      historyCount: 0,
      serverTime: new Date().toISOString(),
    });
    return;
  }

  const upToDate =
    Boolean(currentBuildId && currentBuildId === manifest.buildId) &&
    (!currentVersion || currentVersion === manifest.version);

  const versionCompatible =
    !currentVersion || compareSemver(currentVersion, manifest.minCompatibleVersion) >= 0;

  const currentRuntimeMajor = currentRuntimeVersion ? getMajorVersion(currentRuntimeVersion) : null;
  const targetRuntimeMajor = manifest.electronRuntimeVersion
    ? getMajorVersion(manifest.electronRuntimeVersion)
    : null;
  const runtimeCompatible =
    currentRuntimeMajor === null ||
    targetRuntimeMajor === null ||
    currentRuntimeMajor === targetRuntimeMajor;

  const requiresFullInstaller =
    Boolean(manifest.requiresFullInstaller) || !versionCompatible || !runtimeCompatible;

  const fullInstallerReason = !runtimeCompatible
    ? `تحديث محرك سطح المكتب (Electron ${currentRuntimeVersion} → ${manifest.electronRuntimeVersion}) يتطلب تثبيت حزمة التثبيت الكاملة الجديدة.`
    : !versionCompatible
      ? `الإصدار الحالي (${currentVersion}) أقدم من الحد الأدنى المتوافق (${manifest.minCompatibleVersion}) ويتطلب تثبيت حزمة التثبيت الكاملة.`
      : manifest.fullInstallerReason || undefined;

  sendJson(res, 200, {
    ok: true,
    updateAvailable: !upToDate,
    compatible: !requiresFullInstaller,
    requiresFullInstaller,
    ...(fullInstallerReason ? { fullInstallerReason } : {}),
    channel,
    version: manifest.version,
    buildId: manifest.buildId,
    minCompatibleVersion: manifest.minCompatibleVersion,
    electronRuntimeVersion: manifest.electronRuntimeVersion || null,
    packageChecksum: manifest.packageChecksum,
    packageSizeBytes: manifest.packageSizeBytes,
    historyCount: stored.record.history.length,
    manifest: upToDate ? null : manifest,
    updatedAt: stored.updatedAt || manifest.publishedAt,
    serverTime: new Date().toISOString(),
  });
}
