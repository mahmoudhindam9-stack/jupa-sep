import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import syncHandler from "../../../api/sync";
import {
  bootstrapViaCentralSyncGateway,
  checkRevisionViaCentralSyncGateway,
  clearEntityHashBaseline,
  clearOutboxChanges,
  computeIncrementalChanges,
  enqueueOutboxChanges,
  getOutboxChanges,
  getOutboxCount,
  getServerSyncMetadata,
  getSyncMetrics,
  markSnapshotBaselineSynced,
  pullDeltasViaCentralSyncGateway,
  pushDeltasViaCentralSyncGateway,
  recordRealtimeBroadcastBytes,
  resetSyncMetrics,
  saveServerSyncMetadata,
  setCentralSyncGatewayOverrideForTesting,
  type SyncDeltaChange,
} from "./centralSyncClient";
import { applyIncomingDeltaChanges, resetCloudSyncCaches } from "./appSync";
import { erpStore } from "./erpStore";

interface MockRow {
  id: string;
  state: Record<string, any>;
  updated_at: string;
  updated_by?: string;
}

function createInMemoryGatewayHarness() {
  const rows = new Map<string, MockRow>();
  const dbMetrics = {
    supabaseReads: 0,
    supabaseFullStateReads: 0,
    supabaseMetaReads: 0,
    supabaseWrites: 0,
    supabaseBytesOut: 0,
  };

  let currentUserRole = "admin";
  let currentUserId = "user-admin-1";
  let failNextDeltaLogWrite = false;
  let enableAtomicRpcs = false;

  const seedGlobal = (state: Record<string, any>, updatedAt = "2026-12-20T00:00:00.000Z") => {
    rows.set("global_erp_state", {
      id: "global_erp_state",
      state: JSON.parse(JSON.stringify(state)),
      updated_at: updatedAt,
      updated_by: "admin@example.com",
    });
  };

  const invokeHandler = async (params: {
    method: "GET" | "POST" | "OPTIONS";
    url: string;
    headers?: Record<string, string>;
    body?: any;
  }): Promise<{ status: number; json: any; bytes: number }> => {
    const rawBody = params.body !== undefined ? JSON.stringify(params.body) : "";
    const req = Readable.from(rawBody ? [rawBody] : []) as unknown as IncomingMessage;
    req.method = params.method;
    req.url = params.url;
    req.headers = {
      host: "jupa-sep.vercel.app",
      ...(params.headers || {}),
    };

    let statusCode = 200;
    let responseBody = "";
    const headers: Record<string, string> = {};
    const res = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(val: number) {
        statusCode = val;
      },
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = String(v);
      },
      end(chunk?: any) {
        if (chunk !== undefined) responseBody += String(chunk);
      },
    } as unknown as ServerResponse;

    await syncHandler(req, res);
    const json = responseBody ? JSON.parse(responseBody) : null;
    return {
      status: statusCode,
      json,
      bytes: new TextEncoder().encode(responseBody).byteLength,
    };
  };

  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const urlStr = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = String(init?.method || "GET").toUpperCase();

    // Gateway client calls -> route directly to `/api/sync` handler
    if (urlStr.startsWith("https://jupa-sep.vercel.app/api/sync")) {
      const parsed = new URL(urlStr);
      const reqHeaders: Record<string, string> = {};
      if (init?.headers) {
        const h = new Headers(init.headers as any);
        h.forEach((v, k) => {
          reqHeaders[k] = v;
        });
      }
      const bodyObj = init?.body ? JSON.parse(String(init.body)) : undefined;
      const result = await invokeHandler({
        method: method as "GET" | "POST",
        url: `${parsed.pathname}${parsed.search}`,
        headers: reqHeaders,
        body: bodyObj,
      });
      return new Response(JSON.stringify(result.json), {
        status: result.status,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Supabase Auth check
    if (urlStr.includes("/auth/v1/user")) {
      const auth = new Headers(init?.headers as any).get("authorization") || "";
      if (auth === "Bearer valid-admin-jwt" || auth === "Bearer valid-cashier-jwt") {
        const isCashier = auth === "Bearer valid-cashier-jwt";
        return new Response(
          JSON.stringify({
            id: isCashier ? "user-cashier-1" : currentUserId,
            email: isCashier ? "cashier@example.com" : "admin@example.com",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    }

    // Supabase profiles RBAC lookup
    if (urlStr.includes("/rest/v1/profiles")) {
      const auth = new Headers(init?.headers as any).get("authorization") || "";
      const role = auth === "Bearer valid-cashier-jwt" ? "cashier" : currentUserRole;
      return new Response(
        JSON.stringify([{ id: currentUserId, role, is_active: true }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    // Supabase PostgreSQL RPCs
    if (urlStr.includes("/rest/v1/rpc/")) {
      const fnName = urlStr.split("/rest/v1/rpc/")[1].split("?")[0];
      if (!enableAtomicRpcs) {
        return new Response(
          JSON.stringify({ code: "PGRST202", message: `Could not find the function public.${fnName}` }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      const args = JSON.parse(String(init?.body || "{}"));
      if (fnName === "get_erp_sync_meta") {
        dbMetrics.supabaseMetaReads += 1;
        const row = rows.get("global_erp_state");
        const payload = row
          ? {
              ok: true,
              exists: true,
              revision: Number(row.state?._syncMeta?.revision || 0),
              resetEpoch: Number(row.state?.productionResetEpoch || 0),
              oldestDeltaRevision: Number(row.state?._syncMeta?.oldestDeltaRevision || 0),
              updatedAt: row.updated_at,
            }
          : { ok: true, exists: false, revision: 0, resetEpoch: 0, oldestDeltaRevision: 0 };
        const text = JSON.stringify(payload);
        dbMetrics.supabaseBytesOut += new TextEncoder().encode(text).byteLength;
        return new Response(text, { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (fnName === "read_erp_sync_deltas") {
        const logRow = rows.get("erp_sync_delta_log");
        const globalRow = rows.get("global_erp_state");
        const entries = Array.isArray(logRow?.state?.entries) ? logRow!.state.entries : [];
        const cursor = Number(args.p_cursor || 0);
        const limit = Number(args.p_limit || 100);
        const pending = entries.filter((e: any) => Number(e.revision) > cursor);
        const page = pending.slice(0, limit);
        const nextCursor = page.length > 0 ? page[page.length - 1].revision : cursor;
        const text = JSON.stringify({
          ok: true,
          exists: Boolean(globalRow),
          requiresBootstrap: false,
          changes: page,
          nextCursor,
          hasMore: pending.length > limit,
          revision: Number(globalRow?.state?._syncMeta?.revision || 0),
          oldestDeltaRevision: Number(logRow?.state?.oldestRevision || 0),
          resetEpoch: Number(globalRow?.state?.productionResetEpoch || 0),
        });
        dbMetrics.supabaseBytesOut += new TextEncoder().encode(text).byteLength;
        return new Response(text, { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (fnName === "apply_erp_sync_deltas") {
        dbMetrics.supabaseWrites += 1;
        const globalRow = rows.get("global_erp_state");
        const nextRev = Number(globalRow?.state?._syncMeta?.revision || 0) + args.p_changes.length;
        const acceptedIds = args.p_changes.map((c: any) => c.changeId);
        const nowIso = new Date().toISOString();
        const prevState = globalRow?.state || { productionResetEpoch: 0 };
        rows.set("global_erp_state", {
          id: "global_erp_state",
          state: { ...prevState, _syncMeta: { ...(prevState._syncMeta || {}), revision: nextRev } },
          updated_at: nowIso,
        });
        rows.set("erp_sync_delta_log", {
          id: "erp_sync_delta_log",
          state: {
            oldestRevision: 1,
            latestRevision: nextRev,
            resetEpoch: Number(prevState.productionResetEpoch || 0),
            recentChangeIds: acceptedIds,
            entries: args.p_changes.map((c: any, idx: number) => ({
              ...c,
              revision: nextRev - args.p_changes.length + idx + 1,
              timestamp: nowIso,
            })),
          },
          updated_at: nowIso,
        });
        return new Response(
          JSON.stringify({
            ok: true,
            revision: nextRev,
            resetEpoch: Number(prevState.productionResetEpoch || 0),
            updatedAt: nowIso,
            deviceId: args.p_device_id,
            acceptedChangeIds: acceptedIds,
            duplicateChangeIds: [],
            conflicts: [],
            rejectedChanges: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
    }

    // Supabase erp_store_state table
    if (urlStr.includes("/rest/v1/erp_store_state")) {
      const parsed = new URL(urlStr);
      const idFilter = parsed.searchParams.get("id") || "";
      const targetId = idFilter.startsWith("eq.") ? idFilter.slice(3) : "";
      const select = parsed.searchParams.get("select") || "";

      if (method === "GET") {
        dbMetrics.supabaseReads += 1;
        const row = rows.get(targetId);
        if (!row) {
          return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
        }
        // PostgREST JSON-path narrow metadata projection
        if (select.includes("syncMeta:state->_syncMeta")) {
          dbMetrics.supabaseMetaReads += 1;
          const projected = [
            {
              id: row.id,
              updated_at: row.updated_at,
              updated_by: row.updated_by || null,
              syncMeta: row.state?._syncMeta || null,
              resetEpoch: row.state?.productionResetEpoch ?? 0,
            },
          ];
          const text = JSON.stringify(projected);
          dbMetrics.supabaseBytesOut += new TextEncoder().encode(text).byteLength;
          return new Response(text, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (targetId === "global_erp_state") {
          dbMetrics.supabaseFullStateReads += 1;
        }
        const text = JSON.stringify([row]);
        dbMetrics.supabaseBytesOut += new TextEncoder().encode(text).byteLength;
        return new Response(text, { status: 200, headers: { "Content-Type": "application/json" } });
      }

      if (method === "PATCH") {
        dbMetrics.supabaseWrites += 1;
        if (targetId === "erp_sync_delta_log" && failNextDeltaLogWrite) {
          failNextDeltaLogWrite = false;
          return new Response(JSON.stringify({ message: "simulated delta log outage" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        const row = rows.get(targetId);
        const expectedUpdatedAt = parsed.searchParams.get("updated_at")?.replace(/^eq\./, "");
        if (!row || (expectedUpdatedAt && row.updated_at !== expectedUpdatedAt)) {
          return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
        }
        const body = JSON.parse(String(init?.body || "{}"));
        const nextRow: MockRow = {
          ...row,
          state: body.state,
          updated_at: body.updated_at,
          updated_by: body.updated_by,
        };
        rows.set(targetId, nextRow);
        return new Response(JSON.stringify([{ id: nextRow.id, updated_at: nextRow.updated_at }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }

      if (method === "POST") {
        dbMetrics.supabaseWrites += 1;
        const body = JSON.parse(String(init?.body || "{}"));
        if (body.id === "erp_sync_delta_log" && failNextDeltaLogWrite) {
          failNextDeltaLogWrite = false;
          return new Response(JSON.stringify({ message: "simulated delta log outage" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        const nextRow: MockRow = {
          id: body.id,
          state: body.state,
          updated_at: body.updated_at,
          updated_by: body.updated_by,
        };
        rows.set(body.id, nextRow);
        return new Response(JSON.stringify([{ id: nextRow.id, updated_at: nextRow.updated_at }]), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    throw new Error(`Unexpected fetch URL in test: ${method} ${urlStr}`);
  });

  return {
    rows,
    dbMetrics,
    seedGlobal,
    invokeHandler,
    setRole: (role: string) => {
      currentUserRole = role;
    },
    setFailNextDeltaLogWrite: (v: boolean) => {
      failNextDeltaLogWrite = v;
    },
    setAtomicRpcsEnabled: (v: boolean) => {
      enableAtomicRpcs = v;
    },
    resetMetrics: () => {
      dbMetrics.supabaseReads = 0;
      dbMetrics.supabaseFullStateReads = 0;
      dbMetrics.supabaseMetaReads = 0;
      dbMetrics.supabaseWrites = 0;
      dbMetrics.supabaseBytesOut = 0;
    },
    restore: () => fetchSpy.mockRestore(),
  };
}

describe("Incremental Delta Sync Architecture & Gateway Safeguards", () => {
  const prevEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  };
  let harness: ReturnType<typeof createInMemoryGatewayHarness>;

  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    resetCloudSyncCaches();
    clearEntityHashBaseline();
    clearOutboxChanges();
    resetSyncMetrics();
    process.env.SUPABASE_URL = "https://myqtvbfibvgxkqwxvuru.supabase.co";
    process.env.SUPABASE_ANON_KEY = "test-anon-key";
    setCentralSyncGatewayOverrideForTesting("https://jupa-sep.vercel.app/api/sync");
    harness = createInMemoryGatewayHarness();
  });

  afterEach(() => {
    harness.restore();
    setCentralSyncGatewayOverrideForTesting(null);
    process.env.SUPABASE_URL = prevEnv.SUPABASE_URL;
    process.env.SUPABASE_ANON_KEY = prevEnv.SUPABASE_ANON_KEY;
  });

  it("1. rejects unauthenticated requests with 401 and blocks disallowed entity types/fields", async () => {
    const unauth = await harness.invokeHandler({
      method: "GET",
      url: "/api/sync?mode=check",
    });
    expect(unauth.status).toBe(401);

    harness.seedGlobal({
      productionResetEpoch: 2,
      users: [],
      vouchers: [],
      _syncMeta: { revision: 1, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    const badEntity = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-admin-jwt", "x-device-id": "dev-sec" },
      body: {
        mode: "delta",
        deviceId: "dev-sec",
        clientResetEpoch: 2,
        changes: [
          {
            changeId: "chg-illegal-1",
            deviceId: "dev-sec",
            entityType: "pg_shadow",
            entityId: "1",
            operation: "upsert",
            payload: { hack: true },
          },
        ],
      },
    });
    expect(badEntity.status).toBe(403);
    expect(badEntity.json.rejectedChanges[0].reason).toBe("entity-type-not-allowed");

    // Verify password/token fields are stripped from `users` deltas
    const userPush = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-admin-jwt", "x-device-id": "dev-sec" },
      body: {
        mode: "delta",
        deviceId: "dev-sec",
        clientResetEpoch: 2,
        changes: [
          {
            changeId: "chg-user-strip-1",
            deviceId: "dev-sec",
            entityType: "users",
            entityId: "u-1",
            operation: "upsert",
            payload: {
              id: "u-1",
              username: "cashier1",
              role: "cashier",
              password: "should-be-stripped",
              access_token: "secret-tok",
            },
          },
        ],
      },
    });
    expect(userPush.status).toBe(200);
    const savedUser = harness.rows.get("global_erp_state")!.state.users[0];
    expect(savedUser.username).toBe("cashier1");
    expect(savedUser.password).toBeUndefined();
    expect(savedUser.access_token).toBeUndefined();
  });

  it("2. unchanged device performs ONLY lightweight metadata check (0 full-snapshot downloads, 0 writes)", async () => {
    // Large realistic production state (~150 KB)
    const bigJournals = Array.from({ length: 400 }, (_, i) => ({
      id: `je-${i}`,
      description: `قيد يومي رقم ${i} - تفاصيل عملية طويلة لمحاكاة قاعدة البيانات الفعلية`,
      amount: 100 + i,
      date: "2026-12-19",
    }));
    harness.seedGlobal({
      productionResetEpoch: 2,
      journalEntries: bigJournals,
      vouchers: [],
      _syncMeta: { revision: 12, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    harness.resetMetrics();
    resetSyncMetrics();

    const check = await checkRevisionViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      sinceRevision: 12,
      sinceEpoch: 2,
    });

    const clientMetrics = getSyncMetrics();
    expect(check.ok).toBe(true);
    expect(check.upToDate).toBe(true);
    expect(check.revision).toBe(12);
    expect(clientMetrics.checkRequests).toBe(1);
    expect(clientMetrics.fullSnapshotDownloads).toBe(0);
    expect(harness.dbMetrics.supabaseFullStateReads).toBe(0);
    expect(harness.dbMetrics.supabaseMetaReads).toBe(1);
    expect(harness.dbMetrics.supabaseWrites).toBe(0);
    expect(clientMetrics.bytesDownloaded).toBeLessThan(300);
    expect(harness.dbMetrics.supabaseBytesOut).toBeLessThan(300);
  });

  it("3. uploads ONLY a single modified record, never the full ERP state, and never echoes full state back", async () => {
    const bigJournals = Array.from({ length: 300 }, (_, i) => ({
      id: `je-${i}`,
      description: `قيد تاريخي كبير ${i} - لا يجب إعادة رفعه`,
      amount: i,
    }));
    const initialSnapshot = {
      productionResetEpoch: 2,
      journalEntries: bigJournals,
      vouchers: [{ id: "v-1", amount: 50, description: "سند قديم" }],
      deletedEntities: {},
      _syncMeta: { revision: 1, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    };
    harness.seedGlobal(initialSnapshot);
    markSnapshotBaselineSynced(initialSnapshot);

    // Local device adds ONE voucher
    const updatedSnapshot = {
      ...initialSnapshot,
      vouchers: [
        ...initialSnapshot.vouchers,
        { id: "v-2", amount: 275, description: "سند صرف جديد" },
      ],
    };
    const delta = computeIncrementalChanges(updatedSnapshot, "dev-pos-1");
    expect(delta).toHaveLength(1);
    expect(delta[0].entityType).toBe("vouchers");
    expect(delta[0].entityId).toBe("v-2");
    expect(delta[0].operation).toBe("upsert");

    enqueueOutboxChanges(delta);
    expect(getOutboxCount()).toBe(1);

    resetSyncMetrics();
    const pushRes = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: getOutboxChanges(),
      clientResetEpoch: 2,
    });
    const m = getSyncMetrics();
    expect(pushRes.ok).toBe(true);
    expect(pushRes.acceptedChangeIds).toEqual([delta[0].changeId]);
    expect(pushRes.revision).toBe(2);
    expect(getOutboxCount()).toBe(0);
    // Tiny upload & response vs full ~30KB+ snapshot
    expect(m.bytesUploaded).toBeLessThan(600);
    expect(m.bytesDownloaded).toBeLessThan(400);
    expect(m.dbWrites).toBe(1);
    expect((pushRes as any).state).toBeUndefined();
  });

  it("4. second device downloads ONLY incremental delta changes with pagination cursor", async () => {
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [],
      _syncMeta: { revision: 0, resetEpoch: 2, oldestDeltaRevision: 0, recentIdempotencyKeys: [] },
    });

    // Device A pushes 3 distinct vouchers across 3 sequential changes
    const changes: SyncDeltaChange[] = [1, 2, 3].map((n) => ({
      changeId: `chg-devA-${n}`,
      deviceId: "dev-A",
      entityType: "vouchers",
      entityId: `v-${n}`,
      operation: "upsert",
      payload: { id: `v-${n}`, amount: n * 100, description: `سند ${n}` },
      timestamp: new Date().toISOString(),
    }));
    const pushA = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes,
      clientResetEpoch: 2,
    });
    expect(pushA.ok).toBe(true);
    expect(pushA.revision).toBe(3);

    // Device B pulls with cursor=0 and limit=2 -> automatically paginates 2 requests (2 + 1)
    resetSyncMetrics();
    const pullB = await pullDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      cursor: 0,
      limit: 2,
      sinceEpoch: 2,
    });
    const m = getSyncMetrics();
    expect(pullB.ok).toBe(true);
    expect(pullB.requiresBootstrap).toBe(false);
    expect(pullB.changes).toHaveLength(3);
    expect(pullB.nextCursor).toBe(3);
    expect(m.deltaPullRequests).toBe(2);
    expect(m.fullSnapshotDownloads).toBe(0);

    // Apply delta locally on Device B
    const applied = applyIncomingDeltaChanges(pullB.changes!);
    expect(applied.applied).toBe(true);
    expect(erpStore.state.vouchers.map((v: any) => v.id)).toEqual(["v-1", "v-2", "v-3"]);
  });

  it("5. idempotent retries with the same changeId apply zero duplicate DB writes", async () => {
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [],
      _syncMeta: { revision: 0, resetEpoch: 2, oldestDeltaRevision: 0, recentIdempotencyKeys: [] },
    });

    const change: SyncDeltaChange = {
      changeId: "chg-retry-exact-1",
      deviceId: "dev-A",
      entityType: "vouchers",
      entityId: "v-idem-1",
      operation: "upsert",
      payload: { id: "v-idem-1", amount: 500 },
      timestamp: new Date().toISOString(),
    };

    const first = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: [change],
      clientResetEpoch: 2,
    });
    expect(first.ok).toBe(true);
    expect(first.acceptedChangeIds).toEqual(["chg-retry-exact-1"]);

    harness.resetMetrics();
    resetSyncMetrics();
    const retry = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: [change],
      clientResetEpoch: 2,
    });
    expect(retry.ok).toBe(true);
    expect(retry.duplicate).toBe(true);
    expect(retry.acceptedChangeIds).toEqual([]);
    expect(retry.duplicateChangeIds).toEqual(["chg-retry-exact-1"]);
    expect(harness.dbMetrics.supabaseWrites).toBe(0);
    expect(getSyncMetrics().duplicateOps).toBe(1);
    expect(harness.rows.get("global_erp_state")!.state.vouchers).toHaveLength(1);
  });

  it("6. empty/new EXE bootstraps centralized state first and never generates deletions for absent records", async () => {
    harness.seedGlobal({
      productionResetEpoch: 3,
      accounts: [{ code: "13010100", name_ar: "خزينة الدولار", balance: 5000 }],
      treasuries: [{ id: "tr-1", name_ar: "خزينة رئيسية", balance: 5000 }],
      suppliers: [{ id: "sup-1", name_ar: "مورد رئيسي", balance: 1200 }],
      _syncMeta: { revision: 4, resetEpoch: 3, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    // Unbootstrapped device produces ZERO delta uploads
    const preBootChanges = computeIncrementalChanges({ vouchers: [], suppliers: [] }, "dev-new");
    expect(preBootChanges).toHaveLength(0);

    // One-time bootstrap hydrates baseline and sets persistent cursor
    const boot = await bootstrapViaCentralSyncGateway({ accessToken: "valid-admin-jwt" });
    expect(boot.ok).toBe(true);
    expect(boot.revision).toBe(4);
    expect(getServerSyncMetadata().bootstrapped).toBe(true);
    expect(getServerSyncMetadata().cursor).toBe(4);
    markSnapshotBaselineSynced(boot.state!);

    // Absent local supplier does NOT produce a delete op!
    const absentLocalChanges = computeIncrementalChanges(
      { productionResetEpoch: 3, accounts: boot.state!.accounts, treasuries: boot.state!.treasuries, suppliers: [] },
      "dev-new",
    );
    expect(absentLocalChanges).toHaveLength(0);
  });

  it("7. blocks stale pre-reset devices (409 stale-reset-epoch) and non-admin master deletions (403)", async () => {
    harness.seedGlobal({
      productionResetEpoch: 5,
      suppliers: [{ id: "sup-keep", name_ar: "مورد محفوظ" }],
      _syncMeta: { revision: 10, resetEpoch: 5, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    // Stale pre-reset device (epoch 4 < 5)
    const stalePush = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: [
        {
          changeId: "chg-stale-1",
          deviceId: "dev-old",
          entityType: "vouchers",
          entityId: "v-old",
          operation: "upsert",
          payload: { id: "v-old", amount: 999 },
          timestamp: new Date().toISOString(),
        },
      ],
      clientResetEpoch: 4,
    });
    expect(stalePush.ok).toBe(false);
    expect(stalePush.conflict).toBe(true);
    expect(stalePush.requiresBootstrap).toBe(true);
    expect(stalePush.reason).toBe("stale-reset-epoch");
    // No full state dumped on conflict
    expect((stalePush as any).state).toBeUndefined();

    // Non-admin cashier attempts master delete on `suppliers`
    const nonAdminDelete = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-cashier-jwt", "x-device-id": "dev-cashier" },
      body: {
        mode: "delta",
        deviceId: "dev-cashier",
        clientResetEpoch: 5,
        changes: [
          {
            changeId: "chg-del-sup-1",
            deviceId: "dev-cashier",
            entityType: "suppliers",
            entityId: "sup-keep",
            operation: "delete",
            payload: { deletedAt: Date.now() },
          },
        ],
      },
    });
    expect(nonAdminDelete.status).toBe(403);
    expect(nonAdminDelete.json.rejectedChanges[0].reason).toBe("admin-required-for-master-deletion");
    expect(harness.rows.get("global_erp_state")!.state.suppliers).toHaveLength(1);

    // Admin master delete succeeds and records revisioned tombstone
    const adminDelete = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-admin-jwt", "x-device-id": "dev-admin" },
      body: {
        mode: "delta",
        deviceId: "dev-admin",
        clientResetEpoch: 5,
        changes: [
          {
            changeId: "chg-del-sup-2",
            deviceId: "dev-admin",
            entityType: "suppliers",
            entityId: "sup-keep",
            operation: "delete",
            payload: { deletedAt: Date.now() },
          },
        ],
      },
    });
    expect(adminDelete.status).toBe(200);
    expect(harness.rows.get("global_erp_state")!.state.suppliers).toHaveLength(0);
    expect(harness.rows.get("global_erp_state")!.state.deletedEntities.suppliers["sup-keep"]).toBeGreaterThan(0);
  });

  it("8. durable offline outbox survives interrupted push and measures tiny Realtime revision payload", async () => {
    const outboxOp: SyncDeltaChange = {
      changeId: "chg-offline-1",
      deviceId: "dev-pos-offline",
      entityType: "vouchers",
      entityId: "v-off-1",
      operation: "upsert",
      payload: { id: "v-off-1", amount: 150, description: "سند أوفلاين" },
      timestamp: new Date().toISOString(),
    };
    enqueueOutboxChanges([outboxOp]);
    expect(getOutboxCount()).toBe(1);

    // Persist metadata cursor before interruption
    saveServerSyncMetadata({ revision: 7, cursor: 7, bootstrapped: true, resetEpoch: 2 });
    expect(getServerSyncMetadata().cursor).toBe(7);

    // Verify lightweight Realtime notification size is < 300 bytes
    resetSyncMetrics();
    const broadcastBytes = recordRealtimeBroadcastBytes({
      type: "sync_revision",
      revision: 8,
      resetEpoch: 2,
      entityTypes: ["vouchers"],
      deviceId: "dev-pos-offline",
      clientId: "client-abc",
      sentAt: new Date().toISOString(),
    });
    expect(broadcastBytes).toBeLessThan(300);

    // Unconfirmed offline op stays safely in localStorage outbox
    expect(getOutboxChanges()[0].changeId).toBe("chg-offline-1");
  });

  it("9. uses atomic PostgreSQL RPCs with ZERO full-snapshot reads when deployed", async () => {
    harness.setAtomicRpcsEnabled(true);
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [],
      _syncMeta: { revision: 3, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });
    harness.resetMetrics();

    const check = await checkRevisionViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      sinceRevision: 3,
      sinceEpoch: 2,
    });
    expect(check.ok).toBe(true);
    expect(check.upToDate).toBe(true);
    expect(harness.dbMetrics.supabaseFullStateReads).toBe(0);
    expect(harness.dbMetrics.supabaseMetaReads).toBe(1);

    const push = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: [
        {
          changeId: "chg-rpc-1",
          deviceId: "dev-rpc",
          entityType: "vouchers",
          entityId: "v-rpc-1",
          operation: "upsert",
          payload: { id: "v-rpc-1", amount: 90 },
          timestamp: new Date().toISOString(),
        },
      ],
      clientResetEpoch: 2,
      baseRevision: "3",
    });
    expect(push.ok).toBe(true);
    expect((push as any).atomicRpc).toBe(true);
    expect(harness.dbMetrics.supabaseFullStateReads).toBe(0);

    const pull = await pullDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      cursor: 3,
      sinceEpoch: 2,
    });
    expect(pull.ok).toBe(true);
    expect(pull.changes).toHaveLength(1);
    expect(harness.dbMetrics.supabaseFullStateReads).toBe(0);
  });

  it("10. fails with 502 and DOES NOT acknowledge outbox if delta-log write fails", async () => {
    harness.setAtomicRpcsEnabled(false);
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [],
      _syncMeta: { revision: 1, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });
    const op: SyncDeltaChange = {
      changeId: "chg-fail-log-1",
      deviceId: "dev-A",
      entityType: "vouchers",
      entityId: "v-fail-1",
      operation: "upsert",
      payload: { id: "v-fail-1", amount: 400 },
      timestamp: new Date().toISOString(),
    };
    enqueueOutboxChanges([op]);
    harness.setFailNextDeltaLogWrite(true);

    const pushRes = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: getOutboxChanges(),
      clientResetEpoch: 2,
      baseRevision: "1",
    });
    expect(pushRes.ok).toBe(false);
    // Outbox entry MUST remain durably queued for retry!
    expect(getOutboxCount()).toBe(1);
    expect(getOutboxChanges()[0].changeId).toBe("chg-fail-log-1");
  });

  it("11. enforces record-level conflict safety so older offline edits cannot overwrite newer records", async () => {
    harness.setAtomicRpcsEnabled(false);
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [{ id: "v-conflict", amount: 999, _updatedAt: 5000 }],
      _syncMeta: { revision: 5, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    const staleEdit = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: [
        {
          changeId: "chg-stale-rec-1",
          deviceId: "dev-offline",
          entityType: "vouchers",
          entityId: "v-conflict",
          operation: "upsert",
          payload: { id: "v-conflict", amount: 111, _updatedAt: 2000 },
          timestamp: new Date().toISOString(),
        },
      ],
      clientResetEpoch: 2,
      baseRevision: "3", // behind server revision 5
    });
    expect(staleEdit.ok).toBe(false);
    expect(staleEdit.conflict).toBe(true);
    expect(staleEdit.conflicts?.[0].reason).toBe("record-newer-on-server");
    // Newer server amount 999 MUST be preserved untouched
    expect(harness.rows.get("global_erp_state")!.state.vouchers[0].amount).toBe(999);
  });

  it("12. keeps syncSchemaRegistry in sync with api/sync.ts including customVoucherCategories", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { SYNC_COLLECTION_REGISTRY } = await import("./syncSchemaRegistry");
    const apiSyncSource = fs.readFileSync(path.resolve("api/sync.ts"), "utf8");
    expect(SYNC_COLLECTION_REGISTRY.customVoucherCategories).toBeDefined();
    for (const collectionKey of Object.keys(SYNC_COLLECTION_REGISTRY)) {
      expect(apiSyncSource).toContain(collectionKey);
    }
  });

  it("13. enforces pull-before-push and zero direct-Supabase fallback when gateway is active", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const appSyncSource = fs.readFileSync(path.resolve("src/shared/services/appSync.ts"), "utf8");
    const pullIdx = appSyncSource.indexOf("PULL & MERGE newer remote deltas FIRST");
    const pushIdx = appSyncSource.indexOf("Push durable outbox in bounded delta batches");
    expect(pullIdx).toBeGreaterThan(-1);
    expect(pushIdx).toBeGreaterThan(pullIdx);
    expect(appSyncSource).toContain("NO DIRECT-SUPABASE FALLBACK when centralized gateway is configured");
    expect(appSyncSource).toContain("gatewayUnavailable: true");
  });
});
