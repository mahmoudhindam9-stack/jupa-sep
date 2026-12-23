/**
 * Centralized App-Only Update Client (Web & Installed/Portable EXE)
 *
 * Security & Reliability Guarantees:
 * - Queries ONLY the centralized Vercel update endpoint (`/api/update/manifest`),
 *   NEVER GitHub directly from client startups.
 * - Never contains, reads, or exposes any signing secret.
 * - Verifies `minCompatibleVersion`, Electron runtime major version compatibility,
 *   and per-asset SHA-256 hashes before applying.
 * - Clearly reports when a release requires a full desktop installer instead of
 *   attempting to replace Electron/native runtime binaries in-place.
 * - Downloads ONLY changed JS/CSS/static assets from durable HTTPS Storage URLs
 *   (falling back to `${manifest.baseUrl}/${asset.path}` when absent).
 * - Never interrupts an active financial transaction, unsaved outbox, or draft.
 * - Supports Supabase Realtime broadcast notifications (`app_update_available`)
 *   with a reliable polling fallback.
 * - On desktop/EXE builds (installed or portable Windows & Linux), delegates atomic
 *   staging -> SHA-256 verification -> swap -> health check -> auto-rollback to
 *   the local desktop helper (`/api/app-update/apply`) stored outside the EXE in
 *   `~/.restocash-erp-data/app-updates/`.
 */

export const DEFAULT_PRODUCTION_UPDATE_ENDPOINT =
  "https://jupa-sep.vercel.app/api/update/manifest";
export const APP_ONLY_INSTALLED_MANIFEST_KEY = "restocash_installed_app_manifest_v1";
const VALID_SHA256_RE = /^[a-f0-9]{64}$/i;
const BLOCKED_BINARY_EXT_RE = /\.(exe|dll|asar|node|msi|so|dylib|bin|bat|cmd|ps1|sh|appimage|dmg)$/i;

export type UpdateLifecycleStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "verifying"
  | "applying"
  | "deferred"
  | "updated"
  | "full-installer-required"
  | "rolled-back"
  | "error";

export interface UpdateStatusSnapshot {
  status: UpdateLifecycleStatus;
  version?: string | null;
  buildId?: string | null;
  message?: string | null;
  updatedAt: string;
}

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

export interface UpdateCheckResult {
  ok: boolean;
  updateAvailable: boolean;
  compatible?: boolean;
  requiresFullInstaller?: boolean;
  fullInstallerReason?: string;
  historyCount?: number;
  manifest?: AppUpdateManifest | null;
  changedAssets?: AppUpdateAsset[];
  downloadBytes?: number;
  error?: string;
}

export interface SafeApplyContext {
  isOnline: boolean;
  pendingOutboxCount: number;
  hasActiveFinancialTransaction: boolean;
  hasUnsavedDraft?: boolean;
}

type StatusListener = (snapshot: UpdateStatusSnapshot) => void;
const statusListeners = new Set<StatusListener>();
let currentStatusSnapshot: UpdateStatusSnapshot = {
  status: "idle",
  version: null,
  buildId: null,
  message: null,
  updatedAt: new Date(0).toISOString(),
};

export function getUpdateStatusSnapshot(): UpdateStatusSnapshot {
  return currentStatusSnapshot;
}

export function subscribeUpdateStatus(listener: StatusListener): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

function emitUpdateStatus(
  status: UpdateLifecycleStatus,
  meta?: { version?: string | null; buildId?: string | null; message?: string | null },
): void {
  currentStatusSnapshot = {
    status,
    version: meta?.version ?? currentStatusSnapshot.version,
    buildId: meta?.buildId ?? currentStatusSnapshot.buildId,
    message: meta?.message ?? null,
    updatedAt: new Date().toISOString(),
  };
  for (const listener of statusListeners) {
    try {
      listener(currentStatusSnapshot);
    } catch {
      // ignore subscriber errors
    }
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

function getMajorVersion(version: string): number | null {
  const match = String(version || "").trim().match(/^(\d+)/);
  return match ? Number(match[1]) : null;
}

export function isVersionCompatible(currentVersion: string, minCompatibleVersion: string): boolean {
  if (!minCompatibleVersion) return true;
  return compareSemver(currentVersion, minCompatibleVersion) >= 0;
}

export function isRuntimeCompatible(
  currentRuntimeVersion?: string,
  targetRuntimeVersion?: string,
): boolean {
  if (!currentRuntimeVersion || !targetRuntimeVersion) return true;
  const curMajor = getMajorVersion(currentRuntimeVersion);
  const targetMajor = getMajorVersion(targetRuntimeVersion);
  if (curMajor === null || targetMajor === null) return true;
  return curMajor === targetMajor;
}

export function isValidManifestShape(input: any): input is AppUpdateManifest {
  if (!input || typeof input !== "object") return false;
  if (!input.version || !input.buildId || !VALID_SHA256_RE.test(String(input.packageChecksum || ""))) {
    return false;
  }
  if (!Array.isArray(input.assets) || input.assets.length === 0) return false;
  return input.assets.every(
    (a: any) =>
      a &&
      typeof a.path === "string" &&
      a.path.length > 0 &&
      !a.path.includes("..") &&
      !a.path.includes("\\") &&
      !BLOCKED_BINARY_EXT_RE.test(a.path) &&
      VALID_SHA256_RE.test(String(a.sha256 || "")) &&
      Number.isFinite(Number(a.size)) &&
      Number(a.size) >= 0 &&
      (a.url === undefined || (typeof a.url === "string" && /^https:\/\//i.test(a.url))),
  );
}

/**
 * Returns ONLY the assets that are new or have a different SHA-256 hash than
 * the currently installed manifest.
 */
export function computeChangedAssets(
  currentManifest: Pick<AppUpdateManifest, "assets"> | null | undefined,
  targetManifest: AppUpdateManifest,
): { changedAssets: AppUpdateAsset[]; downloadBytes: number } {
  const currentHashes = new Map<string, string>();
  if (currentManifest && Array.isArray(currentManifest.assets)) {
    for (const asset of currentManifest.assets) {
      if (asset?.path && asset?.sha256) {
        currentHashes.set(asset.path, asset.sha256.toLowerCase());
      }
    }
  }
  const changedAssets: AppUpdateAsset[] = [];
  let downloadBytes = 0;
  for (const asset of targetManifest.assets) {
    const prevHash = currentHashes.get(asset.path);
    if (!prevHash || prevHash !== asset.sha256.toLowerCase()) {
      changedAssets.push(asset);
      downloadBytes += Math.max(0, Number(asset.size || 0));
    }
  }
  return { changedAssets, downloadBytes };
}

/**
 * Computes SHA-256 hex digest using Web Crypto (`crypto.subtle`) so it works in
 * browsers, Electron renderers, and Node 22+ without extra dependencies.
 */
export async function computeSha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Verifies a single downloaded asset buffer strictly against its manifest SHA-256.
 */
export async function verifyAssetHash(
  data: ArrayBuffer | Uint8Array,
  expectedSha256: string,
): Promise<boolean> {
  if (!VALID_SHA256_RE.test(String(expectedSha256 || ""))) return false;
  const actual = await computeSha256Hex(data);
  return actual.toLowerCase() === expectedSha256.toLowerCase();
}

/**
 * Blocks applying an app update while offline, while unsynced deltas remain in
 * the durable outbox, or while a financial transaction / order is actively in progress.
 */
export function isSafeToApplyUpdate(ctx: SafeApplyContext): {
  safe: boolean;
  reason?: string;
} {
  if (!ctx.isOnline) return { safe: false, reason: "offline" };
  if (ctx.pendingOutboxCount > 0) return { safe: false, reason: "pending-sync-outbox" };
  if (ctx.hasActiveFinancialTransaction) {
    return { safe: false, reason: "active-financial-transaction" };
  }
  if (ctx.hasUnsavedDraft) return { safe: false, reason: "unsaved-draft" };
  return { safe: true };
}

export function resolveCentralUpdateEndpoint(): string {
  if (typeof window === "undefined") return DEFAULT_PRODUCTION_UPDATE_ENDPOINT;
  const host = String(window.location?.hostname || "").toLowerCase();
  if (host === "jupa-sep.vercel.app" || host.endsWith(".jupa-sep.vercel.app")) {
    return "/api/update/manifest";
  }
  return DEFAULT_PRODUCTION_UPDATE_ENDPOINT;
}

export function readInstalledManifest(): AppUpdateManifest | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(APP_ONLY_INSTALLED_MANIFEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidManifestShape(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveInstalledManifest(manifest: AppUpdateManifest): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(APP_ONLY_INSTALLED_MANIFEST_KEY, JSON.stringify(manifest));
  } catch {
    // ignore quota errors
  }
}

/**
 * Lightweight manifest check against the centralized Vercel `/api/update/manifest`
 * gateway. Never queries GitHub directly.
 */
export async function checkCentralUpdateManifest(params: {
  currentVersion: string;
  currentBuildId: string;
  currentRuntimeVersion?: string;
  channel?: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}): Promise<UpdateCheckResult> {
  const endpoint = params.endpoint || resolveCentralUpdateEndpoint();
  const fetchFn = params.fetchImpl || fetch;
  const qs = new URLSearchParams({
    channel: params.channel || "stable",
    currentVersion: params.currentVersion || "",
    currentBuildId: params.currentBuildId || "",
  });
  if (params.currentRuntimeVersion) {
    qs.set("currentRuntimeVersion", params.currentRuntimeVersion);
  }

  emitUpdateStatus("checking", {
    version: params.currentVersion,
    buildId: params.currentBuildId,
  });

  try {
    const resp = await fetchFn(`${endpoint}?${qs.toString()}`, {
      method: "GET",
      cache: "no-store",
    });
    if (!resp.ok) {
      emitUpdateStatus("error", { message: `update-http-${resp.status}` });
      return { ok: false, updateAvailable: false, error: `update-http-${resp.status}` };
    }
    const data = (await resp.json()) as any;
    if (!data?.ok) {
      emitUpdateStatus("error", { message: data?.error || "update-check-failed" });
      return { ok: false, updateAvailable: false, error: data?.error || "update-check-failed" };
    }
    if (!data.updateAvailable || !data.manifest) {
      emitUpdateStatus("up-to-date", {
        version: data.version || params.currentVersion,
        buildId: data.buildId || params.currentBuildId,
      });
      return {
        ok: true,
        updateAvailable: false,
        compatible: true,
        requiresFullInstaller: false,
        historyCount: Number(data.historyCount || 0),
        manifest: null,
      };
    }
    if (!isValidManifestShape(data.manifest)) {
      emitUpdateStatus("error", { message: "invalid-manifest-shape" });
      return { ok: false, updateAvailable: false, error: "invalid-manifest-shape" };
    }

    const manifest = data.manifest as AppUpdateManifest;
    const versionCompatible = isVersionCompatible(
      params.currentVersion,
      manifest.minCompatibleVersion,
    );
    const runtimeCompatible = isRuntimeCompatible(
      params.currentRuntimeVersion,
      manifest.electronRuntimeVersion,
    );
    const requiresFullInstaller =
      Boolean(data.requiresFullInstaller) ||
      Boolean(manifest.requiresFullInstaller) ||
      !versionCompatible ||
      !runtimeCompatible;

    const fullInstallerReason =
      data.fullInstallerReason ||
      (!runtimeCompatible
        ? `تحديث محرك سطح المكتب (Electron ${params.currentRuntimeVersion} → ${manifest.electronRuntimeVersion}) يتطلب تثبيت حزمة التثبيت الكاملة لأن التحديث التلقائي يقتصر على ملفات الواجهة فقط.`
        : !versionCompatible
          ? `الإصدار الحالي (${params.currentVersion}) أقدم من الحد الأدنى المتوافق (${manifest.minCompatibleVersion}) ويتطلب تثبيت حزمة التثبيت الكاملة.`
          : manifest.fullInstallerReason || undefined);

    if (requiresFullInstaller) {
      emitUpdateStatus("full-installer-required", {
        version: manifest.version,
        buildId: manifest.buildId,
        message: fullInstallerReason || "full-installer-required",
      });
      return {
        ok: true,
        updateAvailable: true,
        compatible: false,
        requiresFullInstaller: true,
        fullInstallerReason,
        historyCount: Number(data.historyCount || 0),
        manifest,
        error: "full-installer-required",
      };
    }

    const { changedAssets, downloadBytes } = computeChangedAssets(
      readInstalledManifest(),
      manifest,
    );
    emitUpdateStatus("available", {
      version: manifest.version,
      buildId: manifest.buildId,
      message: `${changedAssets.length} changed asset(s)`,
    });
    return {
      ok: true,
      updateAvailable: true,
      compatible: true,
      requiresFullInstaller: false,
      historyCount: Number(data.historyCount || 0),
      manifest,
      changedAssets,
      downloadBytes,
    };
  } catch (err: any) {
    const msg = String(err?.message || "update-network-error");
    emitUpdateStatus("error", { message: msg });
    return {
      ok: false,
      updateAvailable: false,
      error: msg,
    };
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Downloads ONLY changed assets from their durable HTTPS URL (or baseUrl fallback),
 * verifies every SHA-256 hash, blocks native binaries or full-installer releases,
 * and asks the local desktop server (`/api/app-update/apply`) to atomically swap
 * them into persistent external storage (`~/.restocash-erp-data/app-updates/current/`).
 */
export async function stageAndApplyAppOnlyUpdate(params: {
  manifest: AppUpdateManifest;
  currentManifest?: AppUpdateManifest | null;
  safetyContext: SafeApplyContext;
  currentRuntimeVersion?: string;
  applyEndpoint?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; applied: boolean; downloadedAssets: number; error?: string }> {
  const fetchFn = params.fetchImpl || fetch;
  const applyEndpoint = params.applyEndpoint || "/api/app-update/apply";

  const safeCheck = isSafeToApplyUpdate(params.safetyContext);
  if (!safeCheck.safe) {
    emitUpdateStatus("deferred", {
      version: params.manifest?.version,
      buildId: params.manifest?.buildId,
      message: safeCheck.reason,
    });
    return { ok: false, applied: false, downloadedAssets: 0, error: safeCheck.reason };
  }
  if (!isValidManifestShape(params.manifest)) {
    emitUpdateStatus("error", { message: "invalid-manifest" });
    return { ok: false, applied: false, downloadedAssets: 0, error: "invalid-manifest" };
  }
  if (
    params.manifest.requiresFullInstaller ||
    !isRuntimeCompatible(params.currentRuntimeVersion, params.manifest.electronRuntimeVersion)
  ) {
    const reason =
      params.manifest.fullInstallerReason ||
      "full-installer-required";
    emitUpdateStatus("full-installer-required", {
      version: params.manifest.version,
      buildId: params.manifest.buildId,
      message: reason,
    });
    return { ok: false, applied: false, downloadedAssets: 0, error: "full-installer-required" };
  }

  const { changedAssets } = computeChangedAssets(
    params.currentManifest ?? readInstalledManifest(),
    params.manifest,
  );
  if (changedAssets.length === 0) {
    emitUpdateStatus("up-to-date", {
      version: params.manifest.version,
      buildId: params.manifest.buildId,
    });
    return { ok: true, applied: false, downloadedAssets: 0 };
  }

  emitUpdateStatus("downloading", {
    version: params.manifest.version,
    buildId: params.manifest.buildId,
    message: `0/${changedAssets.length}`,
  });

  const files: Array<{ path: string; sha256: string; base64: string }> = [];
  for (const asset of changedAssets) {
    if (BLOCKED_BINARY_EXT_RE.test(asset.path)) {
      emitUpdateStatus("full-installer-required", { message: `native-binary-blocked:${asset.path}` });
      return {
        ok: false,
        applied: false,
        downloadedAssets: files.length,
        error: `native-binary-not-allowed:${asset.path}`,
      };
    }
    const assetUrl =
      asset.url && /^https:\/\//i.test(asset.url)
        ? asset.url
        : `${params.manifest.baseUrl.replace(/\/+$/, "")}/${asset.path.replace(/^\/+/, "")}`;

    const resp = await fetchFn(assetUrl, { cache: "no-store" });
    if (!resp.ok) {
      const err = `asset-download-failed:${asset.path}:${resp.status}`;
      emitUpdateStatus("error", { message: err });
      return {
        ok: false,
        applied: false,
        downloadedAssets: files.length,
        error: err,
      };
    }

    const buf = new Uint8Array(await resp.arrayBuffer());
    emitUpdateStatus("verifying", {
      version: params.manifest.version,
      buildId: params.manifest.buildId,
      message: asset.path,
    });
    const hashOk = await verifyAssetHash(buf, asset.sha256);
    if (!hashOk) {
      const err = `asset-checksum-mismatch:${asset.path}`;
      emitUpdateStatus("error", { message: err });
      return {
        ok: false,
        applied: false,
        downloadedAssets: files.length,
        error: err,
      };
    }
    files.push({
      path: asset.path,
      sha256: asset.sha256,
      base64: bytesToBase64(buf),
    });
  }

  emitUpdateStatus("applying", {
    version: params.manifest.version,
    buildId: params.manifest.buildId,
  });

  const applyResp = await fetchFn(applyEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      manifest: params.manifest,
      files,
    }),
  });
  const applyData = (await applyResp.json().catch(() => null)) as any;
  if (!applyResp.ok || !applyData?.ok) {
    const err = applyData?.error || `local-apply-failed-${applyResp.status}`;
    emitUpdateStatus("error", { message: err });
    return {
      ok: false,
      applied: false,
      downloadedAssets: files.length,
      error: err,
    };
  }
  saveInstalledManifest(params.manifest);
  emitUpdateStatus("updated", {
    version: params.manifest.version,
    buildId: params.manifest.buildId,
  });
  return { ok: true, applied: true, downloadedAssets: files.length };
}

/**
 * Triggers the local desktop server to mark a newly applied overlay update as
 * healthy so it will NOT automatically roll back on the next launch.
 */
export async function confirmLocalAppUpdateHealth(
  confirmEndpoint = "/api/app-update/confirm-health",
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const resp = await fetchImpl(confirmEndpoint, { method: "POST" });
    return resp.ok;
  } catch {
    return false;
  }
}

/**
 * Triggers rollback to the previous known-good overlay (or bundled dist/).
 */
export async function rollbackLocalAppUpdate(
  rollbackEndpoint = "/api/app-update/rollback",
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; rolledBackTo?: string; error?: string }> {
  try {
    const resp = await fetchImpl(rollbackEndpoint, { method: "POST" });
    const data = (await resp.json().catch(() => null)) as any;
    if (resp.ok && data?.ok) {
      emitUpdateStatus("rolled-back", { message: data.rolledBackTo || "previous" });
      return { ok: true, rolledBackTo: data.rolledBackTo };
    }
    return { ok: false, error: data?.error || `rollback-http-${resp.status}` };
  } catch (err: any) {
    return { ok: false, error: String(err?.message || "rollback-network-error") };
  }
}

export interface RealtimeLikeChannel {
  on(
    type: "broadcast",
    filter: { event: string },
    callback: (payload: { payload?: Record<string, any> }) => void,
  ): RealtimeLikeChannel;
}

/**
 * Subscribes to lightweight Supabase Realtime `app_update_available` broadcasts
 * on the existing `restocash-live-sync` channel, paired with a reliable polling
 * fallback against `/api/update/manifest`. Never polls GitHub directly.
 */
export function subscribeToAppUpdateNotifications(params: {
  channel?: RealtimeLikeChannel | null;
  checkParams: {
    currentVersion: string;
    currentBuildId: string;
    currentRuntimeVersion?: string;
    channel?: string;
    endpoint?: string;
    fetchImpl?: typeof fetch;
  };
  pollIntervalMs?: number;
  onUpdateDetected: (result: UpdateCheckResult) => void;
}): () => void {
  const intervalMs = Math.max(60_000, params.pollIntervalMs ?? 10 * 60 * 1000);
  let disposed = false;
  let inFlight = false;

  const runCheck = async () => {
    if (disposed || inFlight) return;
    inFlight = true;
    try {
      const result = await checkCentralUpdateManifest(params.checkParams);
      if (!disposed && result.ok && result.updateAvailable) {
        params.onUpdateDetected(result);
      }
    } finally {
      inFlight = false;
    }
  };

  if (params.channel && typeof params.channel.on === "function") {
    try {
      params.channel.on("broadcast", { event: "app_update_available" }, (evt) => {
        const targetChannel = String(evt?.payload?.channel || "stable").toLowerCase();
        const myChannel = String(params.checkParams.channel || "stable").toLowerCase();
        if (targetChannel !== myChannel) return;
        const notifiedBuildId = String(evt?.payload?.buildId || "").trim();
        if (notifiedBuildId && notifiedBuildId === params.checkParams.currentBuildId) return;
        void runCheck();
      });
    } catch {
      // ignore realtime attach error; polling fallback remains active
    }
  }

  const timer = setInterval(() => {
    void runCheck();
  }, intervalMs);

  return () => {
    disposed = true;
    clearInterval(timer);
  };
}

export const APP_UPDATE_REALTIME_EVENT = "restocash-app-update-available";

export interface UpdateRuntimeEnvironment {
  kind:
    | "vercel-web"
    | "desktop-installed"
    | "desktop-portable"
    | "desktop-linux"
    | "dev-preview";
  isDesktopLocal: boolean;
  isPortable: boolean;
  applySupported: boolean;
  currentVersion: string;
  currentBuildId: string;
  currentRuntimeVersion?: string;
  pendingHealthCheck: boolean;
  portableNote?: string;
}

function isPreviewOrTestHostname(hostname: string): boolean {
  const host = String(hostname || "").toLowerCase();
  return (
    host.includes("ais-dev-") ||
    host.includes("ais-pre-") ||
    host.endsWith(".run.app") ||
    host.endsWith(".webcontainer.io")
  );
}

/**
 * Probes the current runtime environment so the updater behaves accurately on:
 * - Hosted Vercel website (`vercel-web`)
 * - Installed Windows EXE (`desktop-installed`)
 * - Portable Windows EXE (`desktop-portable`, with clear runtime limitations note)
 * - Linux desktop installation (`desktop-linux`)
 * - AI Studio / preview sandboxes (`dev-preview`, no automatic checks or reloads)
 */
export async function detectUpdateRuntimeEnvironment(params?: {
  fallbackVersion?: string;
  fetchImpl?: typeof fetch;
}): Promise<UpdateRuntimeEnvironment> {
  const fallbackVersion = String(params?.fallbackVersion || "0.0.0").trim();
  if (typeof window === "undefined") {
    return {
      kind: "dev-preview",
      isDesktopLocal: false,
      isPortable: false,
      applySupported: false,
      currentVersion: fallbackVersion,
      currentBuildId: "",
      pendingHealthCheck: false,
    };
  }

  const host = String(window.location?.hostname || "").toLowerCase();
  if (isPreviewOrTestHostname(host)) {
    return {
      kind: "dev-preview",
      isDesktopLocal: false,
      isPortable: false,
      applySupported: false,
      currentVersion: fallbackVersion,
      currentBuildId: "",
      pendingHealthCheck: false,
    };
  }

  if (host === "jupa-sep.vercel.app" || host.endsWith(".jupa-sep.vercel.app")) {
    let buildId = "";
    let version = fallbackVersion;
    const fetchFn = params?.fetchImpl || fetch;
    try {
      const metaResp = await fetchFn("/build-meta.json", { cache: "no-store" });
      if (metaResp.ok) {
        const meta = (await metaResp.json()) as any;
        if (meta?.buildId) buildId = String(meta.buildId);
        if (meta?.version) version = String(meta.version);
      }
    } catch {
      // ignore
    }
    return {
      kind: "vercel-web",
      isDesktopLocal: false,
      isPortable: false,
      applySupported: false,
      currentVersion: version,
      currentBuildId: buildId,
      pendingHealthCheck: false,
    };
  }

  // Local desktop servers (Installed Windows EXE, Portable Windows EXE, Linux desktop)
  if (host === "127.0.0.1" || host === "localhost") {
    const fetchFn = params?.fetchImpl || fetch;
    try {
      const resp = await fetchFn("/api/health", { cache: "no-store" });
      if (resp.ok) {
        const health = (await resp.json()) as any;
        if (health?.ok && health?.app === "Restocash ERP") {
          const isPortable = Boolean(health.isPortable);
          const runtimeKind = String(health.runtimeKind || "");
          const kind = isPortable
            ? "desktop-portable"
            : runtimeKind === "linux-desktop" || health.platform === "linux"
              ? "desktop-linux"
              : "desktop-installed";
          return {
            kind,
            isDesktopLocal: true,
            isPortable,
            applySupported: true,
            currentVersion: String(health.appUpdateVersion || health.version || fallbackVersion),
            currentBuildId: String(health.buildId || ""),
            currentRuntimeVersion: health.electronRuntimeVersion
              ? String(health.electronRuntimeVersion)
              : undefined,
            pendingHealthCheck: Boolean(health.pendingHealthCheck),
            portableNote: isPortable
              ? "تحديثات الواجهة تُحفظ خارج ملف Portable EXE في مجلد البيانات الدائم (~/.restocash-erp-data/app-updates/)؛ ولا يتطلب تنزيل EXE كامل إلا عند تحديث محرك Electron أو الملفات التنفيذية."
              : undefined,
          };
        }
      }
    } catch {
      // Not a managed desktop server (e.g. plain Vite dev server)
    }
  }

  return {
    kind: "dev-preview",
    isDesktopLocal: false,
    isPortable: false,
    applySupported: false,
    currentVersion: fallbackVersion,
    currentBuildId: "",
    pendingHealthCheck: false,
  };
}

/**
 * Connects automatic frontend-only updates into the live application startup
 * lifecycle for hosted Vercel web, installed Windows EXE, portable Windows EXE,
 * and Linux desktop installations.
 *
 * - Confirms pending overlay health immediately on desktop boot (clearing auto-rollback).
 * - Listens to Supabase Realtime `app_update_available` broadcasts forwarded from
 *   the existing `restocash-live-sync` channel (`APP_UPDATE_REALTIME_EVENT`).
 * - Falls back to reliable periodic polling against `/api/update/manifest`.
 * - Never polls GitHub directly, never force-reloads over active work, and never
 *   modifies local business data, outbox entries, or Electron runtime binaries.
 */
export function startAppOnlyUpdateLifecycle(options: {
  fallbackVersion: string;
  getPendingOutboxCount: () => number;
  hasActiveFinancialTransaction?: () => boolean;
  hasUnsavedDraft?: () => boolean;
  pollIntervalMs?: number;
  initialDelayMs?: number;
  onNotify?: (info: {
    status: UpdateLifecycleStatus;
    version?: string | null;
    message: string;
    requiresFullInstaller?: boolean;
    portableNote?: string;
    applyNow?: () => void;
    reloadNow?: () => void;
  }) => void;
  fetchImpl?: typeof fetch;
}): () => void {
  if (typeof window === "undefined") return () => {};
  const fetchFn = options.fetchImpl || fetch;
  const pollIntervalMs = Math.max(60_000, options.pollIntervalMs ?? 10 * 60 * 1000);
  const initialDelayMs = Math.max(0, options.initialDelayMs ?? 6_000);

  let disposed = false;
  let inFlight = false;
  let envInfo: UpdateRuntimeEnvironment | null = null;
  let lastNotifiedBuildId = "";
  let lastDeferredNotifiedBuildId = "";
  let deferredCheckNeeded = false;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let initTimer: ReturnType<typeof setTimeout> | null = null;

  const defaultActiveTxCheck = () => {
    try {
      if (typeof document === "undefined") return false;
      return Boolean(document.querySelector('[data-active-financial-tx="true"], [role="dialog"] form'));
    } catch {
      return false;
    }
  };

  const evaluateSafety = (): SafeApplyContext => ({
    isOnline: typeof navigator === "undefined" ? true : navigator.onLine !== false,
    pendingOutboxCount: Math.max(0, Number(options.getPendingOutboxCount?.() || 0)),
    hasActiveFinancialTransaction: Boolean(
      options.hasActiveFinancialTransaction
        ? options.hasActiveFinancialTransaction()
        : defaultActiveTxCheck(),
    ),
    hasUnsavedDraft: Boolean(options.hasUnsavedDraft?.()),
  });

  const runUpdateCheck = async (reason: string) => {
    if (disposed || inFlight) return;
    if (!envInfo) {
      envInfo = await detectUpdateRuntimeEnvironment({
        fallbackVersion: options.fallbackVersion,
        fetchImpl: fetchFn,
      });
    }
    if (disposed || envInfo.kind === "dev-preview") return;

    // On desktop boot, confirm health of any freshly applied overlay immediately
    if (envInfo.isDesktopLocal && envInfo.pendingHealthCheck) {
      const confirmed = await confirmLocalAppUpdateHealth(
        "/api/app-update/confirm-health",
        fetchFn,
      );
      if (confirmed) {
        envInfo.pendingHealthCheck = false;
      }
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      deferredCheckNeeded = true;
      return;
    }

    inFlight = true;
    try {
      const result = await checkCentralUpdateManifest({
        currentVersion: envInfo.currentVersion,
        currentBuildId: envInfo.currentBuildId,
        currentRuntimeVersion: envInfo.currentRuntimeVersion,
        fetchImpl: fetchFn,
      });
      if (disposed || !result.ok || !result.updateAvailable || !result.manifest) return;

      const manifest = result.manifest;

      if (result.requiresFullInstaller) {
        if (lastNotifiedBuildId !== manifest.buildId) {
          lastNotifiedBuildId = manifest.buildId;
          options.onNotify?.({
            status: "full-installer-required",
            version: manifest.version,
            requiresFullInstaller: true,
            portableNote: envInfo.portableNote,
            message:
              result.fullInstallerReason ||
              `الإصدار ${manifest.version} يتطلب تحميل مثبت سطح المكتب الكامل لأن التحديث التلقائي يقتصر على ملفات الواجهة فقط.`,
          });
        }
        return;
      }

      // Desktop runtimes (Installed Windows EXE, Portable EXE, Linux desktop)
      if (envInfo.applySupported) {
        const safetyContext = evaluateSafety();
        const safe = isSafeToApplyUpdate(safetyContext);
        if (!safe.safe) {
          deferredCheckNeeded = true;
          const deferredMessage = `${reason}:${safe.reason}`;
          emitUpdateStatus("deferred", {
            version: manifest.version,
            buildId: manifest.buildId,
            message: deferredMessage,
          });
          if (lastDeferredNotifiedBuildId !== manifest.buildId) {
            lastDeferredNotifiedBuildId = manifest.buildId;
            const waitingForSync = safe.reason === "pending-sync-outbox";
            options.onNotify?.({
              status: "deferred",
              version: manifest.version,
              message: waitingForSync
                ? `التحديث v${manifest.version} جاهز، لكن تم تأجيل تطبيقه حتى اكتمال مزامنة التغييرات المحلية.`
                : `التحديث v${manifest.version} جاهز، وتم تأجيل تطبيقه مؤقتًا لحماية عملية جارية أو مسودة غير محفوظة.`,
            });
          }
          return;
        }
        deferredCheckNeeded = false;
        lastDeferredNotifiedBuildId = "";
        const applied = await stageAndApplyAppOnlyUpdate({
          manifest,
          currentRuntimeVersion: envInfo.currentRuntimeVersion,
          safetyContext,
          fetchImpl: fetchFn,
        });
        if (applied.ok && applied.applied) {
          envInfo.currentVersion = manifest.version;
          envInfo.currentBuildId = manifest.buildId;
          lastNotifiedBuildId = manifest.buildId;
          options.onNotify?.({
            status: "updated",
            version: manifest.version,
            portableNote: envInfo.portableNote,
            message: `تم تنزيل وتثبيت تحديث الواجهة v${manifest.version} بأمان دون إعادة تحميل ملف EXE أو المساس ببياناتك المحلية. أعد تحميل الصفحة عند الانتهاء من عملك لتفعيله.`,
            reloadNow: () => {
              if (typeof window !== "undefined") window.location.reload();
            },
          });
        }
        return;
      }

      // Hosted Vercel website: notify cleanly without interrupting active transactions
      if (lastNotifiedBuildId !== manifest.buildId) {
        lastNotifiedBuildId = manifest.buildId;
        const safe = isSafeToApplyUpdate(evaluateSafety());
        options.onNotify?.({
          status: safe.safe ? "available" : "deferred",
          version: manifest.version,
          message: `يتوفر تحديث جديد للواجهة (v${manifest.version}). يمكنك إعادة التحميل عندما تكون جاهزاً دون فقدان أي بيانات.`,
          reloadNow: () => {
            if (typeof window !== "undefined") window.location.reload();
          },
        });
      }
    } finally {
      inFlight = false;
    }
  };

  const onRealtimeBroadcast = (event: Event) => {
    const detail = (event as CustomEvent)?.detail;
    const notifiedBuildId = String(detail?.buildId || "").trim();
    if (envInfo && notifiedBuildId && notifiedBuildId === envInfo.currentBuildId) return;
    void runUpdateCheck("realtime");
  };

  const onOnline = () => {
    if (deferredCheckNeeded || !lastNotifiedBuildId) {
      void runUpdateCheck("online");
    }
  };

  const onSyncIdle = () => {
    if (deferredCheckNeeded && Number(options.getPendingOutboxCount?.() || 0) === 0) {
      void runUpdateCheck("sync-idle");
    }
  };

  window.addEventListener(APP_UPDATE_REALTIME_EVENT, onRealtimeBroadcast);
  window.addEventListener("online", onOnline);
  window.addEventListener("restocash-sync-status-changed", onSyncIdle);

  initTimer = setTimeout(() => {
    void runUpdateCheck("startup");
  }, initialDelayMs);

  pollTimer = setInterval(() => {
    void runUpdateCheck("poll");
  }, pollIntervalMs);

  return () => {
    disposed = true;
    if (initTimer !== null) clearTimeout(initTimer);
    if (pollTimer !== null) clearInterval(pollTimer);
    window.removeEventListener(APP_UPDATE_REALTIME_EVENT, onRealtimeBroadcast);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("restocash-sync-status-changed", onSyncIdle);
  };
}
