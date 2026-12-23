import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APP_UPDATE_REALTIME_EVENT,
  checkCentralUpdateManifest,
  compareSemver,
  computeChangedAssets,
  computeSha256Hex,
  detectUpdateRuntimeEnvironment,
  getUpdateStatusSnapshot,
  isSafeToApplyUpdate,
  isVersionCompatible,
  stageAndApplyAppOnlyUpdate,
  startAppOnlyUpdateLifecycle,
  subscribeToAppUpdateNotifications,
  subscribeUpdateStatus,
  verifyAssetHash,
  type AppUpdateManifest,
  type RealtimeLikeChannel,
} from "./appOnlyUpdater";
import { validateAppUpdateManifest, verifyUpdateSignature } from "../../../api/updates";
import publishHandler from "../../../api/update/publish";
import manifestHandler from "../../../api/update/manifest";
import {
  buildAppOnlyManifest,
  publishManifestViaEndpoint,
  signPublishRequest,
} from "../../../scripts/publish-app-only-update.mjs";

function sha256(content: string | Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function makeManifest(overrides?: Partial<AppUpdateManifest>): AppUpdateManifest {
  const indexHash = sha256("<html>v1</html>");
  const jsHash = sha256("console.log('v1')");
  const cssHash = sha256("body{color:black}");
  return {
    schemaVersion: 1,
    channel: "stable",
    version: "1.4.0",
    buildId: "1.4.0-abc123",
    minCompatibleVersion: "1.0.0",
    electronRuntimeVersion: "35.0.0",
    baseUrl: "https://jupa-sep.vercel.app",
    publishedAt: "2026-12-20T00:00:00.000Z",
    packageSizeBytes: 51,
    packageChecksum: sha256(`index.html:${indexHash}:17`),
    assets: [
      { path: "index.html", sha256: indexHash, size: 17 },
      { path: "assets/app.js", sha256: jsHash, size: 17 },
      { path: "assets/app.css", sha256: cssHash, size: 17 },
    ],
    ...overrides,
  };
}

function createMockSupabaseEnv() {
  const rows = new Map<string, any>();
  const storageObjects = new Map<string, { contentType: string; bytes: Buffer }>();
  const buckets = new Set<string>();
  const broadcasts: any[] = [];
  const supabaseUrl = "https://mock-supabase.supabase.co";

  const mockFetch = vi.fn(async (input: any, init?: any) => {
    const urlStr = typeof input === "string" ? input : String(input?.url || input);
    const method = String(init?.method || "GET").toUpperCase();

    // REST erp_store_state reads/writes
    if (urlStr.startsWith(`${supabaseUrl}/rest/v1/erp_store_state`)) {
      const parsed = new URL(urlStr);
      if (method === "GET") {
        const idEq = parsed.searchParams.get("id") || "";
        const id = idEq.replace(/^eq\./, "");
        const row = rows.get(id);
        return new Response(JSON.stringify(row ? [row] : []), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (method === "POST") {
        const body = JSON.parse(String(init?.body || "{}"));
        rows.set(body.id, body);
        return new Response(JSON.stringify([body]), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    // Storage bucket check/create
    if (urlStr.startsWith(`${supabaseUrl}/storage/v1/bucket/`)) {
      const bucketName = decodeURIComponent(urlStr.split("/bucket/")[1]);
      return new Response(
        buckets.has(bucketName) ? JSON.stringify({ id: bucketName }) : "Not Found",
        { status: buckets.has(bucketName) ? 200 : 404 },
      );
    }
    if (urlStr === `${supabaseUrl}/storage/v1/bucket` && method === "POST") {
      const body = JSON.parse(String(init?.body || "{}"));
      buckets.add(body.id);
      return new Response(JSON.stringify({ name: body.id }), { status: 200 });
    }

    // Storage signed upload URL creation
    if (urlStr.startsWith(`${supabaseUrl}/storage/v1/object/upload/sign/`) && method === "POST") {
      const rest = urlStr.slice(`${supabaseUrl}/storage/v1/object/upload/sign/`.length);
      return new Response(
        JSON.stringify({ url: `/object/upload/sign/${rest}?token=mock-upload-token` }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    // Storage direct signed PUT upload
    if (urlStr.startsWith(`${supabaseUrl}/storage/v1/object/upload/sign/`) && method === "PUT") {
      const rest = urlStr
        .slice(`${supabaseUrl}/storage/v1/object/upload/sign/`.length)
        .split("?")[0];
      const buf = Buffer.isBuffer(init?.body) ? init.body : Buffer.from(init?.body || "");
      storageObjects.set(rest, {
        contentType: String(init?.headers?.["Content-Type"] || "application/octet-stream"),
        bytes: buf,
      });
      return new Response(JSON.stringify({ Key: rest }), { status: 200 });
    }

    // Storage object upload
    if (urlStr.startsWith(`${supabaseUrl}/storage/v1/object/`) && method === "POST") {
      const rest = urlStr.slice(`${supabaseUrl}/storage/v1/object/`.length);
      const buf = Buffer.isBuffer(init?.body)
        ? init.body
        : Buffer.from(init?.body || "");
      storageObjects.set(rest, {
        contentType: String(init?.headers?.["Content-Type"] || "application/octet-stream"),
        bytes: buf,
      });
      return new Response(JSON.stringify({ Key: rest }), { status: 200 });
    }

    // Storage public download
    if (urlStr.startsWith(`${supabaseUrl}/storage/v1/object/public/`) && method === "GET") {
      const rest = urlStr.slice(`${supabaseUrl}/storage/v1/object/public/`.length);
      const found = storageObjects.get(rest);
      if (!found) return new Response("Not Found", { status: 404 });
      return new Response(new Uint8Array(found.bytes), {
        status: 200,
        headers: { "Content-Type": found.contentType },
      });
    }

    // Realtime broadcast
    if (urlStr === `${supabaseUrl}/realtime/v1/api/broadcast` && method === "POST") {
      broadcasts.push(JSON.parse(String(init?.body || "{}")));
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    }

    return new Response(`Unexpected mock URL: ${method} ${urlStr}`, { status: 404 });
  });

  return { supabaseUrl, rows, storageObjects, buckets, broadcasts, mockFetch };
}

async function invokeHandler(
  handler: (req: any, res: any) => Promise<void>,
  opts: { method: string; url: string; headers?: Record<string, string>; rawBody?: string },
): Promise<{ status: number; headers: Record<string, any>; json: any }> {
  const reqStream = Readable.from(opts.rawBody ? [Buffer.from(opts.rawBody, "utf8")] : []);
  const req: any = Object.assign(reqStream, {
    method: opts.method,
    url: opts.url,
    headers: Object.fromEntries(
      Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v]),
    ),
  });
  let bodyText = "";
  const respHeaders: Record<string, any> = {};
  const res: any = {
    statusCode: 200,
    setHeader(name: string, value: any) {
      respHeaders[name.toLowerCase()] = value;
    },
    end(chunk?: any) {
      if (chunk) bodyText += String(chunk);
    },
  };
  await handler(req, res);
  return {
    status: res.statusCode,
    headers: respHeaders,
    json: bodyText ? JSON.parse(bodyText) : null,
  };
}

describe("Centralized App-Only Updater & HMAC Manifest Security", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("1. verifies legacy HMAC-SHA256 helper strictly and rejects tampered payloads", () => {
    const secret = "unit-test-only-hmac-key";
    const body = JSON.stringify(makeManifest());
    const validSig = "sha256=" + crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

    expect(verifyUpdateSignature(body, validSig, secret)).toBe(true);
    expect(verifyUpdateSignature(body, "", secret)).toBe(false);
    expect(verifyUpdateSignature(body + " ", validSig, secret)).toBe(false);
    expect(verifyUpdateSignature(body, validSig, "wrong-secret")).toBe(false);
    expect(verifyUpdateSignature(body, "sha256=not-hex", secret)).toBe(false);
  });

  it("2. validates manifest schema and rejects traversal, missing index.html, native binaries, or bad checksums", () => {
    const valid = makeManifest();
    expect(validateAppUpdateManifest(valid).valid).toBe(true);

    expect(
      validateAppUpdateManifest({
        ...valid,
        assets: [{ path: "../etc/passwd", sha256: sha256("x"), size: 1 }],
      }).valid,
    ).toBe(false);

    expect(
      validateAppUpdateManifest({
        ...valid,
        assets: [
          valid.assets[0],
          { path: "native/restocash.exe", sha256: sha256("mz"), size: 10 },
        ],
      }).valid,
    ).toBe(false);

    expect(
      validateAppUpdateManifest({
        ...valid,
        assets: [
          valid.assets[0],
          { path: "app.asar", sha256: sha256("asar"), size: 10 },
        ],
      }).valid,
    ).toBe(false);

    expect(
      validateAppUpdateManifest({
        ...valid,
        assets: [{ path: "assets/app.js", sha256: sha256("x"), size: 1 }],
      }).valid,
    ).toBe(false);

    expect(validateAppUpdateManifest({ ...valid, packageChecksum: "bad" }).valid).toBe(false);
  });

  it("3. computes changed-asset delta so devices download ONLY modified JS/CSS files", () => {
    const v1 = makeManifest({ version: "1.4.0", buildId: "b1" });
    const newJsHash = sha256("console.log('v2')");
    const v2 = makeManifest({
      version: "1.4.1",
      buildId: "b2",
      assets: [
        v1.assets[0],
        { path: "assets/app.js", sha256: newJsHash, size: 1200 },
        v1.assets[2],
      ],
    });

    const delta = computeChangedAssets(v1, v2);
    expect(delta.changedAssets).toHaveLength(1);
    expect(delta.changedAssets[0].path).toBe("assets/app.js");
    expect(delta.downloadBytes).toBe(1200);
  });

  it("4. checks semver compatibility and verifies SHA-256 asset hashes with Web Crypto", async () => {
    expect(compareSemver("1.4.0", "1.3.9")).toBe(1);
    expect(compareSemver("1.4.0", "1.4.0")).toBe(0);
    expect(isVersionCompatible("1.4.0", "1.2.0")).toBe(true);
    expect(isVersionCompatible("1.1.0", "1.2.0")).toBe(false);

    const bytes = new TextEncoder().encode("hello-update");
    const expected = await computeSha256Hex(bytes);
    expect(await verifyAssetHash(bytes, expected)).toBe(true);
    expect(await verifyAssetHash(new TextEncoder().encode("corrupted"), expected)).toBe(false);
  });

  it("5. blocks applying updates while offline, outbox pending, or active transaction in progress", () => {
    expect(
      isSafeToApplyUpdate({
        isOnline: false,
        pendingOutboxCount: 0,
        hasActiveFinancialTransaction: false,
      }),
    ).toEqual({ safe: false, reason: "offline" });

    expect(
      isSafeToApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 2,
        hasActiveFinancialTransaction: false,
      }),
    ).toEqual({ safe: false, reason: "pending-sync-outbox" });

    expect(
      isSafeToApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 0,
        hasActiveFinancialTransaction: true,
      }),
    ).toEqual({ safe: false, reason: "active-financial-transaction" });

    expect(
      isSafeToApplyUpdate({
        isOnline: true,
        pendingOutboxCount: 0,
        hasActiveFinancialTransaction: false,
      }),
    ).toEqual({ safe: true });
  });

  it("6. enforces HMAC, timestamp skew, durable replay nonce, binary block, and service-role guard on POST /api/update/publish", async () => {
    const mock = createMockSupabaseEnv();
    globalThis.fetch = mock.mockFetch as any;
    const secret = "ci-mock-hmac-signing-value";
    process.env.SUPABASE_URL = mock.supabaseUrl;
    process.env.APP_UPDATE_SIGNING_SECRET = secret;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    // Missing service-role key -> 503
    const manifest = makeManifest();
    const body = JSON.stringify({ mode: "finalize", manifest });
    const missingSr = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: signPublishRequest(body, secret),
      rawBody: body,
    });
    expect(missingSr.status).toBe(503);

    process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-service-role-token";

    // Expired timestamp -> 401
    const oldTs = Date.now() - 10 * 60 * 1000;
    const expired = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: signPublishRequest(body, secret, { timestamp: oldTs, nonce: "nonce-expired-001" }),
      rawBody: body,
    });
    expect(expired.status).toBe(401);
    expect(expired.json.error).toBe("timestamp-expired");

    // Tampered body -> 401
    const validHeaders = signPublishRequest(body, secret, { nonce: "nonce-tamper-001" });
    const tampered = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: validHeaders,
      rawBody: body + " ",
    });
    expect(tampered.status).toBe(401);

    // Valid finalize succeeds -> 200 & broadcasts Realtime notification
    const replayHeaders = signPublishRequest(body, secret, { nonce: "nonce-valid-001" });
    const first = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: replayHeaders,
      rawBody: body,
    });
    expect(first.status).toBe(200);
    expect(first.json.ok).toBe(true);
    expect(first.json.notifiedRealtime).toBe(true);
    expect(mock.broadcasts).toHaveLength(1);
    expect(mock.broadcasts[0].messages[0].event).toBe("app_update_available");

    // Replayed nonce -> 409
    const replayed = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: replayHeaders,
      rawBody: body,
    });
    expect(replayed.status).toBe(409);
    expect(replayed.json.error).toBe("replay-detected");

    // Native binary upload rejected -> 400
    const exeBody = JSON.stringify({
      mode: "upload-asset",
      buildId: "1.4.0-exe",
      path: "bin/updater.exe",
      sha256: sha256("MZ"),
      contentType: "application/octet-stream",
      base64: Buffer.from("MZ").toString("base64"),
    });
    const exeReject = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: signPublishRequest(exeBody, secret, { nonce: "nonce-exe-block-01" }),
      rawBody: exeBody,
    });
    expect(exeReject.status).toBe(400);
    expect(exeReject.json.error).toContain("native-binary-not-allowed");
  });

  it("7. runs full E2E: buildAppOnlyManifest -> publishManifestViaEndpoint -> GET /api/update/manifest -> stageAndApplyAppOnlyUpdate -> rollback + Electron compatibility check", async () => {
    const mock = createMockSupabaseEnv();
    const secret = "ci-mock-e2e-signing-value";
    process.env.SUPABASE_URL = mock.supabaseUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-service-role-token";
    process.env.APP_UPDATE_SIGNING_SECRET = secret;
    globalThis.fetch = mock.mockFetch as any;

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-app-update-e2e-"));
    try {
      // Simulate existing user data vault & pending outbox (must never be touched!)
      const vaultFile = path.join(tmpRoot, "vault-snapshot.json");
      const outboxFile = path.join(tmpRoot, "pending-outbox.json");
      fs.writeFileSync(vaultFile, JSON.stringify({ balanceUsd: 4250 }), "utf8");
      fs.writeFileSync(outboxFile, JSON.stringify([{ id: "tx-pending-1" }]), "utf8");

      const distV1 = path.join(tmpRoot, "dist-v1");
      fs.mkdirSync(path.join(distV1, "assets"), { recursive: true });
      fs.writeFileSync(path.join(distV1, "index.html"), "<html>v1</html>", "utf8");
      fs.writeFileSync(path.join(distV1, "assets", "main.js"), "console.log('v1')", "utf8");
      fs.writeFileSync(path.join(distV1, "assets", "main.css"), "body{color:#000}", "utf8");
      fs.writeFileSync(
        path.join(distV1, "build-meta.json"),
        JSON.stringify({ version: "1.5.0", buildId: "1.5.0-b1", commitSha: "aaa111" }),
        "utf8",
      );
      const pkgPath = path.join(tmpRoot, "package.json");
      fs.writeFileSync(pkgPath, JSON.stringify({ version: "1.5.0" }), "utf8");

      const routerFetch = async (input: any, init?: any) => {
        const urlStr = typeof input === "string" ? input : String(input?.url || input);
        if (urlStr.startsWith("https://jupa-sep.vercel.app/api/update/publish")) {
          const res = await invokeHandler(publishHandler, {
            method: String(init?.method || "POST"),
            url: "/api/update/publish",
            headers: init?.headers || {},
            rawBody: typeof init?.body === "string" ? init.body : undefined,
          });
          return new Response(JSON.stringify(res.json), { status: res.status });
        }
        if (urlStr.startsWith("https://jupa-sep.vercel.app/api/update/manifest")) {
          const parsed = new URL(urlStr);
          const res = await invokeHandler(manifestHandler, {
            method: "GET",
            url: `/api/update/manifest${parsed.search}`,
          });
          return new Response(JSON.stringify(res.json), { status: res.status });
        }
        if (urlStr === "/api/app-update/apply") {
          const payload = JSON.parse(String(init?.body || "{}"));
          const appliedDir = path.join(tmpRoot, "overlay-current");
          fs.mkdirSync(appliedDir, { recursive: true });
          for (const f of payload.files) {
            const target = path.join(appliedDir, f.path);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, Buffer.from(f.base64, "base64"));
          }
          return new Response(JSON.stringify({ ok: true, version: payload.manifest.version }), {
            status: 200,
          });
        }
        return mock.mockFetch(input, init);
      };

      // Publish v1.5.0 (uploads all 4 assets to durable Storage)
      const manifestV1 = buildAppOnlyManifest({ distDir: distV1, pkgPath });
      expect(manifestV1.electronRuntimeVersion).toBe("35.0.0");
      const pubV1 = await publishManifestViaEndpoint(manifestV1, {
        distDir: distV1,
        endpoint: "https://jupa-sep.vercel.app/api/update/publish",
        secret,
        fetchImpl: routerFetch,
      });
      expect(pubV1.ok).toBe(true);
      expect(pubV1.uploadedAssets).toBe(4);
      expect(pubV1.reusedAssets).toBe(0);
      expect(pubV1.manifest.assets.every((a: any) => a.url.startsWith(`${mock.supabaseUrl}/storage/v1/object/public/`))).toBe(true);

      // Publish v1.5.1 with ONLY main.js changed -> reuses 3 unchanged durable URLs!
      const distV2 = path.join(tmpRoot, "dist-v2");
      fs.cpSync(distV1, distV2, { recursive: true });
      fs.writeFileSync(path.join(distV2, "assets", "main.js"), "console.log('v2')", "utf8");
      const manifestV2 = buildAppOnlyManifest({
        distDir: distV2,
        pkgPath,
        version: "1.5.1",
        buildId: "1.5.1-b2",
      });
      const pubV2 = await publishManifestViaEndpoint(manifestV2, {
        distDir: distV2,
        endpoint: "https://jupa-sep.vercel.app/api/update/publish",
        secret,
        fetchImpl: routerFetch,
      });
      expect(pubV2.ok).toBe(true);
      expect(pubV2.uploadedAssets).toBe(1);
      expect(pubV2.reusedAssets).toBe(3);

      // Client checks manifest with matching Electron 35.0.0 -> compatible update available
      const statusHistory: string[] = [];
      const unsubStatus = subscribeUpdateStatus((s) => statusHistory.push(s.status));
      const checkRes = await checkCentralUpdateManifest({
        currentVersion: "1.5.0",
        currentBuildId: "1.5.0-b1",
        currentRuntimeVersion: "35.0.0",
        endpoint: "https://jupa-sep.vercel.app/api/update/manifest",
        fetchImpl: routerFetch as any,
      });
      expect(checkRes.ok).toBe(true);
      expect(checkRes.updateAvailable).toBe(true);
      expect(checkRes.compatible).toBe(true);
      expect(checkRes.requiresFullInstaller).toBe(false);
      expect(checkRes.historyCount).toBe(1);

      // Stage & apply update -> downloads from durable Storage URLs, verifies SHA-256, applies cleanly
      const applyRes = await stageAndApplyAppOnlyUpdate({
        manifest: checkRes.manifest!,
        currentManifest: pubV1.manifest,
        currentRuntimeVersion: "35.0.0",
        safetyContext: {
          isOnline: true,
          pendingOutboxCount: 0,
          hasActiveFinancialTransaction: false,
        },
        fetchImpl: routerFetch as any,
      });
      expect(applyRes).toEqual({ ok: true, applied: true, downloadedAssets: 1 });
      expect(getUpdateStatusSnapshot().status).toBe("updated");
      expect(statusHistory).toContain("downloading");
      expect(statusHistory).toContain("verifying");
      expect(statusHistory).toContain("applying");
      unsubStatus();

      // Local vault & pending outbox untouched
      expect(JSON.parse(fs.readFileSync(vaultFile, "utf8"))).toEqual({ balanceUsd: 4250 });
      expect(JSON.parse(fs.readFileSync(outboxFile, "utf8"))).toEqual([{ id: "tx-pending-1" }]);

      // Client on older Electron 34.x -> requiresFullInstaller with clear explanation
      const mismatchRes = await checkCentralUpdateManifest({
        currentVersion: "1.5.0",
        currentBuildId: "1.5.0-b1",
        currentRuntimeVersion: "34.2.0",
        endpoint: "https://jupa-sep.vercel.app/api/update/manifest",
        fetchImpl: routerFetch as any,
      });
      expect(mismatchRes.ok).toBe(true);
      expect(mismatchRes.compatible).toBe(false);
      expect(mismatchRes.requiresFullInstaller).toBe(true);
      expect(mismatchRes.fullInstallerReason).toContain("Electron 34.2.0");

      // Server-side authenticated rollback restores v1.5.0
      const rollbackBody = JSON.stringify({ mode: "rollback", channel: "stable" });
      const rollbackRes = await invokeHandler(publishHandler, {
        method: "POST",
        url: "/api/update/publish",
        headers: signPublishRequest(rollbackBody, secret, { nonce: "nonce-rollback-001" }),
        rawBody: rollbackBody,
      });
      expect(rollbackRes.status).toBe(200);
      expect(rollbackRes.json.version).toBe("1.5.0");
      expect(rollbackRes.json.buildId).toBe("1.5.0-b1");

      // Realtime notification listener triggers manifest check immediately
      let broadcastCb: ((payload: any) => void) | null = null;
      const fakeChannel: RealtimeLikeChannel = {
        on(_t, _f, cb) {
          broadcastCb = cb;
          return fakeChannel;
        },
      };
      const detected: any[] = [];
      const stop = subscribeToAppUpdateNotifications({
        channel: fakeChannel,
        checkParams: {
          currentVersion: "1.4.9",
          currentBuildId: "old-build",
          currentRuntimeVersion: "35.0.0",
          endpoint: "https://jupa-sep.vercel.app/api/update/manifest",
          fetchImpl: routerFetch as any,
        },
        onUpdateDetected: (r) => detected.push(r),
      });
      broadcastCb!({ payload: { channel: "stable", buildId: "1.5.0-b1" } });
      await new Promise((resolve) => setTimeout(resolve, 25));
      stop();
      expect(detected).toHaveLength(1);
      expect(detected[0].manifest.buildId).toBe("1.5.0-b1");
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("8. confirms client updater never exposes signing secrets, desktop server enforces startup auto-rollback & binary block, and GitHub workflow uses vars.VERCEL_UPDATE_ENDPOINT", () => {
    const serverSrc = fs.readFileSync(path.resolve("installer/run-local-server.mjs"), "utf8");
    const updaterSrc = fs.readFileSync(path.resolve("src/shared/services/appOnlyUpdater.ts"), "utf8");
    const workflowSrc = fs.readFileSync(
      path.resolve(".github/workflows/publish-app-only-update.yml"),
      "utf8",
    );

    expect(serverSrc).toContain('path.join(VAULT_DIR, "app-updates")');
    expect(serverSrc).toContain("checkStartupOverlayHealth()");
    expect(serverSrc).toContain("unconfirmed-startup-health");
    expect(serverSrc).toContain("native-binary-not-allowed");
    expect(serverSrc).toContain("app-update-local-only");
    expect(updaterSrc).toContain("/api/update/manifest");
    expect(updaterSrc).not.toContain("api.github.com");
    expect(updaterSrc).not.toContain("APP_UPDATE_SIGNING_SECRET");
    expect(workflowSrc).toContain("vars.VERCEL_UPDATE_ENDPOINT");
    expect(workflowSrc).not.toContain("secrets.VERCEL_UPDATE_ENDPOINT");
    expect(workflowSrc).toContain("secrets.APP_UPDATE_SIGNING_SECRET");
  });

  it("9. uploads large frontend bundles (>2.5 MB) via authenticated signed Storage URLs without hitting Vercel's body limit", async () => {
    const mock = createMockSupabaseEnv();
    const secret = "ci-mock-large-bundle-key";
    process.env.SUPABASE_URL = mock.supabaseUrl;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "mock-service-role-token";
    process.env.APP_UPDATE_SIGNING_SECRET = secret;
    globalThis.fetch = mock.mockFetch as any;

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "restocash-large-asset-"));
    try {
      const distDir = path.join(tmpRoot, "dist");
      fs.mkdirSync(path.join(distDir, "assets"), { recursive: true });
      fs.writeFileSync(path.join(distDir, "index.html"), "<html>large</html>", "utf8");
      const largeBuf = Buffer.alloc(3 * 1024 * 1024, "a");
      fs.writeFileSync(path.join(distDir, "assets", "bundle.js"), largeBuf);
      const pkgPath = path.join(tmpRoot, "package.json");
      fs.writeFileSync(pkgPath, JSON.stringify({ version: "1.6.0" }), "utf8");

      const modesSeen: string[] = [];
      const routerFetch = async (input: any, init?: any) => {
        const urlStr = typeof input === "string" ? input : String(input?.url || input);
        if (urlStr.startsWith("https://jupa-sep.vercel.app/api/update/publish")) {
          const parsedBody = JSON.parse(String(init?.body || "{}"));
          modesSeen.push(parsedBody.mode);
          const res = await invokeHandler(publishHandler, {
            method: "POST",
            url: "/api/update/publish",
            headers: init?.headers || {},
            rawBody: String(init?.body || ""),
          });
          return new Response(JSON.stringify(res.json), { status: res.status });
        }
        if (urlStr.startsWith("https://jupa-sep.vercel.app/api/update/manifest")) {
          const res = await invokeHandler(manifestHandler, {
            method: "GET",
            url: "/api/update/manifest?channel=stable",
          });
          return new Response(JSON.stringify(res.json), { status: res.status });
        }
        return mock.mockFetch(input, init);
      };

      const manifest = buildAppOnlyManifest({ distDir, pkgPath });
      const pubRes = await publishManifestViaEndpoint(manifest, {
        distDir,
        endpoint: "https://jupa-sep.vercel.app/api/update/publish",
        secret,
        fetchImpl: routerFetch,
      });
      expect(pubRes.ok).toBe(true);
      expect(pubRes.uploadedAssets).toBe(2);
      expect(modesSeen).toContain("create-upload-url");
      expect(modesSeen).toContain("upload-asset");
      expect(modesSeen).toContain("finalize");
      const uploadedBundle = Array.from(mock.storageObjects.entries()).find(([k]) =>
        k.endsWith("assets/bundle.js"),
      );
      expect(uploadedBundle?.[1].bytes.byteLength).toBe(3 * 1024 * 1024);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("10. confirms RootComponent invokes startAppOnlyUpdateLifecycle, appSync forwards Realtime broadcasts with NO direct Supabase fallback, workflow builds before typecheck and fails closed, and SQL migration is strictly additive and schema-safe", () => {
    const rootSrc = fs.readFileSync(path.resolve("src/routes/__root.tsx"), "utf8");
    const appSyncSrc = fs.readFileSync(path.resolve("src/shared/services/appSync.ts"), "utf8");
    const workflowSrc = fs.readFileSync(
      path.resolve(".github/workflows/publish-app-only-update.yml"),
      "utf8",
    );
    const migrationSrc = fs.readFileSync(
      path.resolve("supabase/migrations/20261220171058_atomic_incremental_sync_rpcs.sql"),
      "utf8",
    );
    const mainCjsSrc = fs.readFileSync(
      path.resolve("installer/desktop-shell/main.cjs"),
      "utf8",
    );
    const localServerSrc = fs.readFileSync(
      path.resolve("installer/run-local-server.mjs"),
      "utf8",
    );

    // 1. Real lifecycle wiring in app startup
    expect(rootSrc).toContain("startAppOnlyUpdateLifecycle(");
    expect(rootSrc).toContain("stopAppOnlyUpdater?.()");
    expect(appSyncSrc).toContain(`event: "app_update_available"`);
    expect(appSyncSrc).toContain(APP_UPDATE_REALTIME_EVENT);

    // 2. No direct Supabase fallback when central gateway is configured
    expect(appSyncSrc).not.toContain("Fall through to direct revision-guarded Supabase read");
    expect(appSyncSrc).toContain("central-gateway-unavailable");

    // 3. Desktop runtime metadata exposed for installed, portable, and Linux builds
    expect(mainCjsSrc).toContain("RESTOCASH_ELECTRON_VERSION");
    expect(mainCjsSrc).toContain("RESTOCASH_IS_PORTABLE");
    expect(localServerSrc).toContain("electronRuntimeVersion: runtimeInfo.electronRuntimeVersion");
    expect(localServerSrc).toContain("isPortable: runtimeInfo.isPortable");

    // 4. Workflow runs build BEFORE typecheck, defaults empty endpoint cleanly, rejects invalid override, and fails closed on missing secret
    const buildIdx = workflowSrc.indexOf("run: npm run build");
    const typecheckIdx = workflowSrc.indexOf("run: npm run typecheck");
    expect(buildIdx).toBeGreaterThan(-1);
    expect(typecheckIdx).toBeGreaterThan(buildIdx);
    expect(workflowSrc).toContain("exit 1");
    expect(workflowSrc).toContain('DEFAULT_ENDPOINT="https://jupa-sep.vercel.app/api/update/publish"');
    expect(workflowSrc).toContain('EFFECTIVE_ENDPOINT="${VERCEL_UPDATE_ENDPOINT:-${DEFAULT_ENDPOINT}}"');
    expect(workflowSrc).toContain("steps.publish_config.outputs.endpoint");
    expect(workflowSrc).not.toContain("::warning::Set GitHub Actions variable");

    // 5. SQL migration safety: additive only, resilient optional is_active, strict grants, no manager admin escalation
    expect(migrationSrc).not.toMatch(/\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM|ALTER\s+TABLE)\b/i);
    expect(migrationSrc).toContain("to_jsonb(p) ->> 'is_active'");
    expect(migrationSrc).toContain("REVOKE ALL ON FUNCTION public.apply_erp_sync_deltas");
    expect(migrationSrc).toContain("GRANT EXECUTE ON FUNCTION public.apply_erp_sync_deltas");
    expect(migrationSrc).not.toContain("current_user_has_any_permission");
    expect(migrationSrc).not.toMatch(/IN\s*\(\s*'admin'\s*,\s*'super_admin'\s*,\s*'owner'/i);
  });

  it("11. runs startAppOnlyUpdateLifecycle on desktop runtime: confirms health, defers when outbox pending, then applies frontend-only update on Realtime event", async () => {
    const origLocation = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...origLocation, hostname: "127.0.0.1", reload: vi.fn() },
    });

    try {
      const indexHtml = "<html>overlay-v2</html>";
      const indexHash = sha256(indexHtml);
      const manifestV2 = makeManifest({
        version: "1.4.2",
        buildId: "1.4.2-live",
        electronRuntimeVersion: "35.0.0",
        assets: [
          {
            path: "index.html",
            sha256: indexHash,
            size: indexHtml.length,
            url: "https://mock-storage.supabase.co/storage/v1/object/public/app-updates/index.html",
          },
        ],
      });

      const calls: string[] = [];
      const mockFetch = vi.fn(async (input: any, init?: any) => {
        const urlStr = typeof input === "string" ? input : String(input?.url || input);
        calls.push(`${String(init?.method || "GET")} ${urlStr}`);
        if (urlStr === "/api/health") {
          return new Response(
            JSON.stringify({
              ok: true,
              app: "Restocash ERP",
              isPortable: true,
              runtimeKind: "windows-portable-exe",
              platform: "win32",
              electronRuntimeVersion: "35.0.0",
              version: "1.4.1",
              appUpdateVersion: "1.4.1",
              buildId: "1.4.1-old",
              pendingHealthCheck: true,
            }),
            { status: 200 },
          );
        }
        if (urlStr === "/api/app-update/confirm-health") {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (urlStr.startsWith("https://jupa-sep.vercel.app/api/update/manifest")) {
          return new Response(
            JSON.stringify({
              ok: true,
              updateAvailable: true,
              compatible: true,
              requiresFullInstaller: false,
              manifest: manifestV2,
            }),
            { status: 200 },
          );
        }
        if (urlStr.startsWith("https://mock-storage.supabase.co/")) {
          return new Response(indexHtml, { status: 200 });
        }
        if (urlStr === "/api/app-update/apply") {
          return new Response(JSON.stringify({ ok: true, version: "1.4.2" }), { status: 200 });
        }
        return new Response("Not Found", { status: 404 });
      });

      // Verify portable runtime detection carries a clear explanation
      const detected = await detectUpdateRuntimeEnvironment({
        fallbackVersion: "1.4.1",
        fetchImpl: mockFetch as any,
      });
      expect(detected.kind).toBe("desktop-portable");
      expect(detected.isPortable).toBe(true);
      expect(detected.portableNote).toContain("Portable EXE");

      let pendingOutbox = 2; // Start with unsynced offline changes -> must defer!
      const notifications: any[] = [];
      const stop = startAppOnlyUpdateLifecycle({
        fallbackVersion: "1.4.1",
        getPendingOutboxCount: () => pendingOutbox,
        initialDelayMs: 0,
        fetchImpl: mockFetch as any,
        onNotify: (info) => notifications.push(info),
      });

      await new Promise((r) => setTimeout(r, 40));
      // Must confirm health on boot AND MUST NOT apply while outbox has 2 items
      expect(calls).toContain("POST /api/app-update/confirm-health");
      expect(calls.some((c) => c.includes("/api/app-update/apply"))).toBe(false);

      // Flush outbox and simulate Realtime sync-idle -> now safely downloads & applies!
      pendingOutbox = 0;
      window.dispatchEvent(new CustomEvent("restocash-sync-status-changed"));
      await new Promise((r) => setTimeout(r, 50));
      stop();

      expect(calls.some((c) => c === "POST /api/app-update/apply")).toBe(true);
      expect(notifications.map((item) => item.status)).toEqual(["deferred", "updated"]);
      expect(notifications[0].message).toContain("تأجيل تطبيقه حتى اكتمال مزامنة");
      expect(notifications[1].portableNote).toContain("Portable EXE");
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: origLocation,
      });
    }
  });

  it("12. supports SUPABASE_SECRET_KEY (sb_secret_...) with apikey-only headers, preserves legacy JWT fallback, and rejects publishable keys", async () => {
    const { buildSupabaseServerHeaders, getSupabaseServerConfig } = await import(
      "../../../api/update/_shared"
    );

    const mockSecretKey = "sb_secret_mock_unit_test_only_12345";
    const mockLegacyJwt = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.sig";
    const mockPublishableKey = "sb_publishable_mock_anon_key";

    // Header rules: sb_secret_ NEVER sent in Authorization: Bearer
    const secretHeaders = buildSupabaseServerHeaders(mockSecretKey, {
      "Content-Type": "application/json",
    });
    expect(secretHeaders.apikey).toBe(mockSecretKey);
    expect(secretHeaders.Authorization).toBeUndefined();

    // Header rules: legacy JWT sent in BOTH apikey and Authorization: Bearer
    const jwtHeaders = buildSupabaseServerHeaders(mockLegacyJwt, {
      "Content-Type": "application/json",
    });
    expect(jwtHeaders.apikey).toBe(mockLegacyJwt);
    expect(jwtHeaders.Authorization).toBe(`Bearer ${mockLegacyJwt}`);

    // Priority: SUPABASE_SECRET_KEY beats legacy SUPABASE_SERVICE_ROLE_KEY
    process.env.SUPABASE_URL = "https://mock-supabase.supabase.co";
    process.env.SUPABASE_SECRET_KEY = mockSecretKey;
    process.env.SUPABASE_SERVICE_ROLE_KEY = mockLegacyJwt;
    const cfgPreferred = getSupabaseServerConfig();
    expect(cfgPreferred.isServiceRole).toBe(true);
    expect(cfgPreferred.keyFormat).toBe("secret");
    expect(cfgPreferred.apiKey).toBe(mockSecretKey);

    // Reject sb_publishable_... for privileged operations -> 503 on publish
    process.env.SUPABASE_SECRET_KEY = mockPublishableKey;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.APP_UPDATE_SIGNING_SECRET = "ci-mock-secret-check-key";
    const cfgRejected = getSupabaseServerConfig();
    expect(cfgRejected.isServiceRole).toBe(false);

    const body = JSON.stringify({ mode: "finalize", manifest: makeManifest() });
    const rejectedResp = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: signPublishRequest(body, "ci-mock-secret-check-key", {
        nonce: "nonce-pub-key-reject-1",
      }),
      rawBody: body,
    });
    expect(rejectedResp.status).toBe(503);
    expect(rejectedResp.json.error).toBe("update-publisher-requires-server-secret-key");

    // End-to-end outbound header inspection when publishing with sb_secret_...
    const mock = createMockSupabaseEnv();
    const seenOutboundAuth: Array<string | undefined> = [];
    const seenOutboundApikey: Array<string | undefined> = [];
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const h = new Headers(init?.headers || {});
      seenOutboundAuth.push(h.get("authorization") || undefined);
      seenOutboundApikey.push(h.get("apikey") || undefined);
      return mock.mockFetch(input, init);
    }) as any;

    process.env.SUPABASE_URL = mock.supabaseUrl;
    process.env.SUPABASE_SECRET_KEY = mockSecretKey;
    const okResp = await invokeHandler(publishHandler, {
      method: "POST",
      url: "/api/update/publish",
      headers: signPublishRequest(body, "ci-mock-secret-check-key", {
        nonce: "nonce-sb-secret-ok-1",
      }),
      rawBody: body,
    });
    expect(okResp.status).toBe(200);
    expect(seenOutboundApikey.length).toBeGreaterThan(0);
    expect(seenOutboundApikey.every((k) => k === mockSecretKey)).toBe(true);
    expect(seenOutboundAuth.every((a) => !a || !a.includes("sb_secret_"))).toBe(true);

    // Static check: client.server.ts prioritizes SUPABASE_SECRET_KEY
    const clientServerSrc = fs.readFileSync(
      path.resolve("src/integrations/supabase/client.server.ts"),
      "utf8",
    );
    expect(clientServerSrc).toContain("process.env.SUPABASE_SECRET_KEY");
    expect(clientServerSrc).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });
});
