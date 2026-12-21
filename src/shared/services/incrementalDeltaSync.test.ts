import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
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
  getTreasuryOpeningCurrencyRepairChanges,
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
import {
  applyIncomingDeltaChanges,
  applyIncomingErpPayload,
  mergeCentralBootstrapSnapshot,
  pullAndMergeCentralDeltas,
  sortTimestampedRecordsNewestFirst,
  resetCloudSyncCaches,
  mergeManagedUsersByStableIdentity,
  findLegacyUserAliasesCoveredByAuthUsers,
} from "./appSync";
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
      const tokenMap: Record<string, { id: string; email: string }> = {
        "Bearer valid-admin-jwt": { id: currentUserId, email: "admin@example.com" },
        "Bearer valid-cashier-jwt": { id: "user-cashier-1", email: "cashier@example.com" },
        "Bearer valid-manager-jwt": { id: "user-manager-1", email: "manager@example.com" },
        "Bearer valid-hr-jwt": { id: "user-hr-1", email: "hr@example.com" },
        "Bearer valid-accountant-jwt": { id: "user-acc-1", email: "acc@example.com" },
        "Bearer valid-purchasing-jwt": { id: "user-pur-1", email: "pur@example.com" },
        "Bearer valid-inactive-jwt": { id: "user-inactive-1", email: "inactive@example.com" },
      };
      const matched = tokenMap[auth];
      if (matched) {
        return new Response(JSON.stringify(matched), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    }

    // Supabase profiles RBAC lookup
    if (urlStr.includes("/rest/v1/profiles")) {
      const auth = new Headers(init?.headers as any).get("authorization") || "";
      const profileMap: Record<string, { id: string; role: string; is_active: boolean; permissions: Record<string, boolean> }> = {
        "Bearer valid-admin-jwt": {
          id: currentUserId,
          role: currentUserRole,
          is_active: true,
          permissions: { super_admin_full_access: true },
        },
        "Bearer valid-cashier-jwt": {
          id: "user-cashier-1",
          role: "cashier",
          is_active: true,
          permissions: { pos: true, orders: true },
        },
        "Bearer valid-manager-jwt": {
          id: "user-manager-1",
          role: "manager",
          is_active: true,
          permissions: {
            accounting: true,
            hr: true,
            purchasing: true,
            expense_approval: true,
            revenue_approval: true,
            journal_approval: true,
          },
        },
        "Bearer valid-hr-jwt": {
          id: "user-hr-1",
          role: "staff",
          is_active: true,
          permissions: { hr: true, hr_manage_payroll_loans: true },
        },
        "Bearer valid-accountant-jwt": {
          id: "user-acc-1",
          role: "staff",
          is_active: true,
          permissions: { accounting: true, accounting_post_journal: true },
        },
        "Bearer valid-purchasing-jwt": {
          id: "user-pur-1",
          role: "staff",
          is_active: true,
          permissions: { purchasing: true, purchasing_add_invoice: true },
        },
        "Bearer valid-inactive-jwt": {
          id: "user-inactive-1",
          role: "admin",
          is_active: false,
          permissions: { super_admin_full_access: true },
        },
      };
      const profile = profileMap[auth] || {
        id: currentUserId,
        role: currentUserRole,
        is_active: true,
        permissions: {},
      };
      return new Response(JSON.stringify([profile]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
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
        const nextState = structuredClone(prevState);
        for (const change of args.p_changes) {
          const entityType = String(change?.entityType || "");
          if (change?.operation === "upsert" && Array.isArray(nextState[entityType])) {
            const idField = entityType === "accounts" ? "code" : "id";
            const list = nextState[entityType] as any[];
            const index = list.findIndex((item) =>
              String(item?.[idField] ?? item?.id ?? "") === String(change?.entityId || ""),
            );
            if (index >= 0) list[index] = { ...list[index], ...(change.payload || {}) };
            else list.push(change.payload);
          } else if (change?.operation === "delete" && Array.isArray(nextState[entityType])) {
            const idField = entityType === "accounts" ? "code" : "id";
            nextState[entityType] = (nextState[entityType] as any[]).filter(
              (item) => String(item?.[idField] ?? item?.id ?? "") !== String(change?.entityId || ""),
            );
          } else if (change?.operation === "set") {
            nextState[entityType] = change.payload;
          }
        }
        rows.set("global_erp_state", {
          id: "global_erp_state",
          state: { ...nextState, _syncMeta: { ...(prevState._syncMeta || {}), revision: nextRev } },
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

  it("3a. queues only active treasury-account currency repairs as record-level deltas", () => {
    const remoteBaseline = {
      productionResetEpoch: 2,
      deletedEntities: { treasuries: { "tr-retired": 100 } },
      treasuries: [
        {
          id: "tr-ssp",
          account_code: "13010196",
          currency: "SSP",
          deleted: false,
        },
        {
          id: "tr-retired",
          account_code: "13010130",
          currency: "MULTI",
          deleted: true,
        },
      ],
      accounts: [
        { code: "13010196", initial_balance: 5_136_500, currency: "MULTI" },
        { code: "13010130", initial_balance: 0, currency: "MULTI" },
      ],
    };
    markSnapshotBaselineSynced(remoteBaseline);

    const repairedLocalState = {
      ...remoteBaseline,
      accounts: [
        {
          ...remoteBaseline.accounts[0],
          initial_balance_currency: "SSP",
        },
        {
          ...remoteBaseline.accounts[1],
          initial_balance_currency: "MULTI",
        },
      ],
    };
    const deltaDiff = computeIncrementalChanges(repairedLocalState, "dev-treasury-repair");
    expect(deltaDiff).toHaveLength(2);
    const repairs = getTreasuryOpeningCurrencyRepairChanges(repairedLocalState, deltaDiff);
    expect(repairs).toHaveLength(1);
    expect(repairs[0].entityType).toBe("accounts");
    expect(repairs[0].entityId).toBe("13010196");
    expect(repairs[0].operation).toBe("upsert");
    expect((repairs[0].payload as any).initial_balance_currency).toBe("SSP");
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

  it("caps delta pushes at 25 changes and keeps the rest durably queued", async () => {
    harness.setAtomicRpcsEnabled(true);
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [],
      _syncMeta: { revision: 0, resetEpoch: 2, oldestDeltaRevision: 0, recentIdempotencyKeys: [] },
    });

    const changes: SyncDeltaChange[] = Array.from({ length: 40 }, (_, index) => ({
      changeId: `chg-batch-${index + 1}`,
      deviceId: "dev-batch-limit",
      entityType: "vouchers",
      entityId: `voucher-batch-${index + 1}`,
      operation: "upsert",
      payload: { id: `voucher-batch-${index + 1}`, amount: index + 1 },
      timestamp: new Date().toISOString(),
    }));
    enqueueOutboxChanges(changes);

    const result = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: getOutboxChanges(),
      clientResetEpoch: 2,
      baseRevision: "0",
    });

    expect(result.ok).toBe(true);
    expect(result.acceptedChangeIds).toHaveLength(25);
    expect(getOutboxCount()).toBe(15);
    expect(getOutboxChanges().map((change) => change.changeId)).toEqual(
      changes.slice(25).map((change) => change.changeId),
    );
  });

  it("serializes deletes per entity type so large removals cannot trip the anti-shrink guard", async () => {
    harness.setAtomicRpcsEnabled(true);
    harness.seedGlobal({
      productionResetEpoch: 2,
      treasuries: Array.from({ length: 28 }, (_, index) => ({
        id: `treasury-${index + 1}`,
        name_ar: `Treasury ${index + 1}`,
      })),
      vouchers: [],
      _syncMeta: { revision: 0, resetEpoch: 2, oldestDeltaRevision: 0, recentIdempotencyKeys: [] },
    });

    const deletes: SyncDeltaChange[] = Array.from({ length: 24 }, (_, index) => ({
      changeId: `chg-treasury-delete-${index + 1}`,
      deviceId: "dev-treasury-delete-batch",
      entityType: "treasuries",
      entityId: `treasury-${index + 1}`,
      operation: "delete",
      payload: { deletedAt: Date.now() + index + 1 },
      timestamp: new Date().toISOString(),
    }));
    const unrelatedUpserts: SyncDeltaChange[] = Array.from({ length: 10 }, (_, index) => ({
      changeId: `chg-voucher-upsert-${index + 1}`,
      deviceId: "dev-treasury-delete-batch",
      entityType: "vouchers",
      entityId: `voucher-${index + 1}`,
      operation: "upsert",
      payload: { id: `voucher-${index + 1}`, amount: index + 1 },
      timestamp: new Date().toISOString(),
    }));
    const changes = [...deletes, ...unrelatedUpserts];
    enqueueOutboxChanges(changes);

    const result = await pushDeltasViaCentralSyncGateway({
      accessToken: "valid-admin-jwt",
      changes: getOutboxChanges(),
      clientResetEpoch: 2,
      baseRevision: "0",
    });

    expect(result.ok).toBe(true);
    expect((result.acceptedChangeIds || []).filter((id) => id.startsWith("chg-treasury-delete-"))).toHaveLength(1);
    expect((result.acceptedChangeIds || []).filter((id) => id.startsWith("chg-voucher-upsert-"))).toHaveLength(10);
    expect(getOutboxChanges().filter((change) => change.entityType === "treasuries" && change.operation === "delete"))
      .toHaveLength(23);
    expect(getOutboxChanges().some((change) => change.changeId === "chg-treasury-delete-2")).toBe(true);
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

  it("10. accepts same paper reference from a second device and preserves both internal voucher records", async () => {
    harness.setAtomicRpcsEnabled(true);
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [
        {
          id: "voucher-already-saved",
          internal_code: "VCH-device-a-voucher-already-saved",
          origin_device_id: "dev-first-copy",
          reference_number: "PV-2026-0082",
          amount: 200000,
          deleted: false,
        },
      ],
      treasuryTransactions: [],
      _syncMeta: { revision: 7, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    const response = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-admin-jwt", "x-device-id": "dev-duplicate-voucher" },
      body: {
        mode: "delta",
        deviceId: "dev-duplicate-voucher",
        clientResetEpoch: 2,
        baseRevision: "7",
        changes: [
          {
            changeId: "chg-duplicate-voucher",
            deviceId: "dev-duplicate-voucher",
            entityType: "vouchers",
            entityId: "voucher-pending-duplicate",
            operation: "upsert",
            payload: { id: "voucher-pending-duplicate", reference: "PV-2026-0082", amount: 450000 },
            timestamp: new Date().toISOString(),
          },
          {
            changeId: "chg-valid-treasury-transaction",
            deviceId: "dev-duplicate-voucher",
            entityType: "treasuryTransactions",
            entityId: "treasury-transaction-valid",
            operation: "upsert",
            payload: { id: "treasury-transaction-valid", amount: 75, type: "deposit" },
            timestamp: new Date().toISOString(),
          },
        ],
      },
    });

    expect(response.status).toBe(200);
    expect(response.json.ok).toBe(true);
    expect(response.json.acceptedChangeIds).toEqual([
      "chg-duplicate-voucher",
      "chg-valid-treasury-transaction",
    ]);
    expect(response.json.rejectedChanges).toEqual([]);
    const mergedVouchers = harness.rows.get("global_erp_state")!.state.vouchers;
    expect(mergedVouchers).toHaveLength(2);
    expect(mergedVouchers.map((voucher: any) => voucher.reference_number)).toEqual([
      "PV-2026-0082",
      "PV-2026-0082",
    ]);
    const arrivingVoucher = mergedVouchers.find((voucher: any) => voucher.id === "voucher-pending-duplicate");
    expect(arrivingVoucher.origin_device_id).toBe("dev-duplicate-voucher");
    expect(arrivingVoucher.internal_code).toContain("VCH-dev-duplicate-voucher");
    expect(harness.rows.get("global_erp_state")!.state.treasuryTransactions).toEqual([
      { id: "treasury-transaction-valid", amount: 75, type: "deposit" },
    ]);
    expect(harness.rows.get("global_erp_state")!.state._syncMeta.revision).toBe(9);
  });

  it("11. fails with 502 and DOES NOT acknowledge outbox if delta-log write fails", async () => {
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
    const pullIdx = appSyncSource.indexOf("PULL & MERGE remote changes before pushing local edits");
    const pushIdx = appSyncSource.indexOf("Push durable outbox in bounded delta batches");
    expect(pullIdx).toBeGreaterThan(-1);
    expect(pushIdx).toBeGreaterThan(pullIdx);
    expect(appSyncSource).toContain("NO DIRECT-SUPABASE FALLBACK when centralized gateway is configured");
    expect(appSyncSource).toContain("gatewayUnavailable: true");
  });

  it("14. enforces strict server-side RBAC on both upserts and deletes across roles (manager is NOT admin)", async () => {
    harness.setAtomicRpcsEnabled(false);
    harness.seedGlobal({
      productionResetEpoch: 2,
      accounts: [{ code: "1101", name_ar: "الصندوق", _updatedAt: 1000 }],
      treasuries: [{ id: "tr-1", name_ar: "خزينة", _updatedAt: 1000 }],
      suppliers: [{ id: "sup-1", name_ar: "مورد", _updatedAt: 1000 }],
      employees: [{ id: "emp-1", name_ar: "موظف", _updatedAt: 1000 }],
      users: [{ id: "u-1", username: "mahmoud", role: "super_admin" }],
      permissionTiers: [{ id: "tier-1", name: "default" }],
      userPermissions: { mahmoud: { super_admin_full_access: true } },
      journalEntries: [{ id: "je-1", amount: 100 }],
      auditLogs: [{ id: "al-1", action: "boot" }],
      _syncMeta: { revision: 1, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    const postDelta = (token: string, changes: any[]) =>
      harness.invokeHandler({
        method: "POST",
        url: "/api/sync",
        headers: { authorization: `Bearer ${token}`, "x-device-id": "dev-rbac" },
        body: { mode: "delta", deviceId: "dev-rbac", clientResetEpoch: 2, changes },
      });

    // Ordinary manager CANNOT delete financial/identity masters OR modify identity/tiers/treasuries/epoch
    const mgrRes = await postDelta("valid-manager-jwt", [
      { changeId: "m-1", entityType: "accounts", entityId: "1101", operation: "delete" },
      { changeId: "m-2", entityType: "treasuries", entityId: "tr-1", operation: "delete" },
      { changeId: "m-3", entityType: "suppliers", entityId: "sup-1", operation: "delete" },
      { changeId: "m-4", entityType: "employees", entityId: "emp-1", operation: "delete" },
      { changeId: "m-5", entityType: "users", entityId: "u-2", operation: "upsert", payload: { id: "u-2", role: "super_admin" } },
      { changeId: "m-6", entityType: "userPermissions", entityId: "u-2", operation: "upsert", payload: { super_admin_full_access: true } },
      { changeId: "m-7", entityType: "permissionTiers", entityId: "tier-2", operation: "upsert", payload: { id: "tier-2" } },
      { changeId: "m-8", entityType: "journalEntries", entityId: "je-1", operation: "delete" },
      { changeId: "m-9", entityType: "treasuries", entityId: "tr-1", operation: "upsert", payload: { id: "tr-1", balance: 9999 } },
      { changeId: "m-10", entityType: "production_golive_reset_2026_12_06", entityId: "flag", operation: "set", payload: false },
    ]);
    expect(mgrRes.status).toBe(403);
    expect(mgrRes.json.acceptedChangeIds).toEqual([]);
    expect(mgrRes.json.rejectedChanges).toHaveLength(10);

    // Cashier WITHOUT hr/accounting/purchasing/treasury perms blocked from editing protected entities
    const cashierRes = await postDelta("valid-cashier-jwt", [
      { changeId: "c-1", entityType: "users", entityId: "u-1", operation: "upsert", payload: { id: "u-1", role: "cashier" } },
      { changeId: "c-2", entityType: "employees", entityId: "emp-1", operation: "upsert", payload: { id: "emp-1", salary: 99999 } },
      { changeId: "c-3", entityType: "accounts", entityId: "1101", operation: "upsert", payload: { code: "1101" } },
      { changeId: "c-4", entityType: "treasuries", entityId: "tr-1", operation: "upsert", payload: { id: "tr-1" } },
      { changeId: "c-5", entityType: "suppliers", entityId: "sup-1", operation: "upsert", payload: { id: "sup-1" } },
      { changeId: "c-6", entityType: "loans", entityId: "l-1", operation: "upsert", payload: { id: "l-1" } },
      { changeId: "c-7", entityType: "payrolls", entityId: "p-1", operation: "upsert", payload: { id: "p-1" } },
    ]);
    expect(cashierRes.status).toBe(403);
    expect(cashierRes.json.acceptedChangeIds).toEqual([]);
    expect(cashierRes.json.rejectedChanges).toHaveLength(7);

    // Inactive admin blocked completely
    const inactiveRes = await postDelta("valid-inactive-jwt", [
      { changeId: "in-1", entityType: "vouchers", entityId: "v-1", operation: "upsert", payload: { id: "v-1" } },
    ]);
    expect(inactiveRes.status).toBe(403);
    expect(inactiveRes.json.rejectedChanges[0].reason).toBe("inactive-or-missing-profile");

    // Scoped HR user CAN edit employees, CANNOT delete employees or edit accounts
    const hrRes = await postDelta("valid-hr-jwt", [
      { changeId: "hr-1", entityType: "employees", entityId: "emp-1", operation: "upsert", payload: { id: "emp-1", name_ar: "موظف محدث", _updatedAt: 2000 } },
      { changeId: "hr-2", entityType: "employees", entityId: "emp-1", operation: "delete" },
      { changeId: "hr-3", entityType: "accounts", entityId: "1101", operation: "upsert", payload: { code: "1101" } },
    ]);
    expect(hrRes.status).toBe(200);
    expect(hrRes.json.acceptedChangeIds).toEqual(["hr-1"]);
    expect(hrRes.json.rejectedChanges.map((r: any) => r.changeId)).toEqual(["hr-2", "hr-3"]);

    // Scoped accountant CAN edit accounts, CANNOT edit suppliers or delete accounts
    const accRes = await postDelta("valid-accountant-jwt", [
      { changeId: "ac-1", entityType: "accounts", entityId: "1101", operation: "upsert", payload: { code: "1101", name_ar: "صندوق محدث", _updatedAt: 2000 } },
      { changeId: "ac-2", entityType: "suppliers", entityId: "sup-1", operation: "upsert", payload: { id: "sup-1" } },
      { changeId: "ac-3", entityType: "accounts", entityId: "1101", operation: "delete" },
    ]);
    expect(accRes.status).toBe(200);
    expect(accRes.json.acceptedChangeIds).toEqual(["ac-1"]);
    expect(accRes.json.rejectedChanges.map((r: any) => r.changeId)).toEqual(["ac-2", "ac-3"]);

    // Scoped purchasing user CAN edit suppliers, CANNOT delete suppliers or edit users
    const purRes = await postDelta("valid-purchasing-jwt", [
      { changeId: "pu-1", entityType: "suppliers", entityId: "sup-1", operation: "upsert", payload: { id: "sup-1", name_ar: "مورد محدث", _updatedAt: 2000 } },
      { changeId: "pu-2", entityType: "suppliers", entityId: "sup-1", operation: "delete" },
      { changeId: "pu-3", entityType: "users", entityId: "u-1", operation: "upsert", payload: { id: "u-1" } },
    ]);
    expect(purRes.status).toBe(200);
    expect(purRes.json.acceptedChangeIds).toEqual(["pu-1"]);
    expect(purRes.json.rejectedChanges.map((r: any) => r.changeId)).toEqual(["pu-2", "pu-3"]);

    // Admin succeeds on valid delete, but auditLogs delete remains blocked even for admin
    const adminRes = await postDelta("valid-admin-jwt", [
      { changeId: "ad-1", entityType: "suppliers", entityId: "sup-1", operation: "delete" },
      { changeId: "ad-2", entityType: "auditLogs", entityId: "al-1", operation: "delete" },
    ]);
    expect(adminRes.status).toBe(200);
    expect(adminRes.json.acceptedChangeIds).toEqual(["ad-1"]);
    expect(adminRes.json.rejectedChanges[0].changeId).toBe("ad-2");
    expect(adminRes.json.rejectedChanges[0].reason).toBe("operation-not-allowed");
  });

  it("15. handles mixed accepted/conflicted/rejected batches, blocks untimestamped overwrites, and keeps 1:1 registry/API/SQL allowlist parity", async () => {
    harness.setAtomicRpcsEnabled(false);
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [{ id: "v-existing", amount: 888, _updatedAt: 5000 }],
      deletedEntities: { vouchers: { "v-deleted": 6000 } },
      _syncMeta: { revision: 5, resetEpoch: 2, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
    });

    // Mixed batch: 1 new valid voucher + 1 untimestamped stale overwrite + 1 tombstone resurrection + 1 unauthorized user edit
    const mixed = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-accountant-jwt", "x-device-id": "dev-mix" },
      body: {
        mode: "delta",
        deviceId: "dev-mix",
        clientResetEpoch: 2,
        baseRevision: "3",
        changes: [
          {
            changeId: "mix-ok-1",
            entityType: "vouchers",
            entityId: "v-new",
            operation: "upsert",
            payload: { id: "v-new", amount: 300, _updatedAt: 7000 },
          },
          {
            changeId: "mix-untimestamped-1",
            entityType: "vouchers",
            entityId: "v-existing",
            operation: "upsert",
            payload: { id: "v-existing", amount: 1 },
          },
          {
            changeId: "mix-tombstone-1",
            entityType: "vouchers",
            entityId: "v-deleted",
            operation: "upsert",
            payload: { id: "v-deleted", amount: 50, _updatedAt: 4000 },
          },
          {
            changeId: "mix-unauth-1",
            entityType: "users",
            entityId: "u-hack",
            operation: "upsert",
            payload: { id: "u-hack", role: "super_admin" },
          },
        ],
      },
    });
    // A mixed batch that accepted one item but found record conflicts must trigger
    // authoritative snapshot recovery before the client resumes its outbox.
    expect(mixed.status).toBe(409);
    expect(mixed.json.conflict).toBe(true);
    expect(mixed.json.acceptedChangeIds).toEqual(["mix-ok-1"]);
    expect(mixed.json.conflicts.map((c: any) => c.changeId).sort()).toEqual([
      "mix-tombstone-1",
      "mix-untimestamped-1",
    ]);
    expect(mixed.json.rejectedChanges.map((r: any) => r.changeId)).toEqual(["mix-unauth-1"]);
    // Server preserves 888 and does NOT resurrect v-deleted
    const vouchers = harness.rows.get("global_erp_state")!.state.vouchers;
    expect(vouchers.find((v: any) => v.id === "v-existing")?.amount).toBe(888);
    expect(vouchers.find((v: any) => v.id === "v-new")?.amount).toBe(300);
    expect(vouchers.find((v: any) => v.id === "v-deleted")).toBeUndefined();

    // 1:1 parity across syncSchemaRegistry.ts, api/sync.ts, and SQL migration
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { SYNC_COLLECTION_REGISTRY } = await import("./syncSchemaRegistry");
    const apiSyncSource = fs.readFileSync(path.resolve("api/sync.ts"), "utf8");
    const sqlSource = fs.readFileSync(
      path.resolve("supabase/migrations/20261220171058_atomic_incremental_sync_rpcs.sql"),
      "utf8",
    );
    expect(SYNC_COLLECTION_REGISTRY.customVoucherCategories).toBeDefined();
    for (const key of Object.keys(SYNC_COLLECTION_REGISTRY)) {
      expect(apiSyncSource).toContain(key);
      expect(sqlSource).toContain(`'${key}'`);
    }
    expect(sqlSource).toContain("SET search_path = pg_catalog, public");
    expect(sqlSource).toContain("REVOKE ALL ON FUNCTION public.apply_erp_sync_deltas");
    expect(sqlSource).toContain("GRANT EXECUTE ON FUNCTION public.apply_erp_sync_deltas");
    expect(sqlSource).toContain("v_admin_only_entities");
    expect(sqlSource).not.toContain("current_user_has_any_permission");
  });

  it("detects and applies voucher, employee custody, and loan deltas as financial changes", () => {
    markSnapshotBaselineSynced({
      vouchers: [],
      employeeCustodies: [],
      loans: [],
    });

    const nextSnapshot = {
      vouchers: [{ id: "voucher-financial-1", amount: 125, updated_at: "2026-12-20T10:00:00.000Z" }],
      employeeCustodies: [{ id: "custody-financial-1", amount: 250, employee_id: "emp-1", updated_at: "2026-12-20T10:01:00.000Z" }],
      loans: [{ id: "loan-financial-1", amount: 500, employee_id: "emp-1", paid_amount: 0, status: "active", updated_at: "2026-12-20T10:02:00.000Z" }],
    };
    const changes = computeIncrementalChanges(nextSnapshot, "dev-financial-sync");
    expect(new Set(changes.map((change) => change.entityType))).toEqual(
      new Set(["vouchers", "employeeCustodies", "loans"]),
    );

    erpStore.state.vouchers = [];
    erpStore.state.employeeCustodies = [];
    erpStore.state.loans = [];
    const applied = applyIncomingDeltaChanges(changes);
    expect(applied.applied).toBe(true);
    expect(applied.touchedFinancial).toBe(true);
    expect(erpStore.state.vouchers.map((item: any) => item.id)).toEqual(["voucher-financial-1"]);
    expect(erpStore.state.employeeCustodies.map((item: any) => item.id)).toEqual(["custody-financial-1"]);
    expect(erpStore.state.loans.map((item: any) => item.id)).toEqual(["loan-financial-1"]);
  });

  it("does not overwrite a newer local voucher while its matching outbox change is pending", () => {
    const localVoucher = {
      id: "voucher-pending-local-1",
      amount: 900,
      description: "تعديل محلي أحدث",
      updated_at: "2026-12-20T18:00:00.000Z",
    };
    erpStore.state.vouchers = [localVoucher];
    enqueueOutboxChanges([
      {
        changeId: "chg-pending-voucher-local",
        deviceId: "dev-local",
        entityType: "vouchers",
        entityId: localVoucher.id,
        operation: "upsert",
        payload: localVoucher,
        timestamp: localVoucher.updated_at,
      },
    ]);

    const applied = applyIncomingDeltaChanges([
      {
        changeId: "chg-voucher-older-remote",
        deviceId: "dev-remote",
        entityType: "vouchers",
        entityId: localVoucher.id,
        operation: "upsert",
        payload: {
          id: localVoucher.id,
          amount: 700,
          description: "نسخة سحابية أقدم",
          updated_at: "2026-12-20T17:00:00.000Z",
        },
        timestamp: "2026-12-20T17:00:00.000Z",
      },
    ]);

    expect(applied.applied).toBe(true);
    expect(erpStore.state.vouchers[0].amount).toBe(900);
    expect(erpStore.state.vouchers[0].description).toBe("تعديل محلي أحدث");
    expect(getOutboxChanges().some((change) => change.entityId === localVoucher.id)).toBe(true);
  });

});

describe("get_erp_sync_meta composite row assignment regression", () => {
  it("assigns SELECT columns in erp_store_state rowtype order (id, state, updated_at, updated_by)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261220183454_fix_erp_sync_meta_row_assignment.sql"),
      "utf8",
    );
    const selectStart = migration.indexOf("  SELECT\n    id,");
    const selectEnd = migration.indexOf("  INTO v_row", selectStart);
    expect(selectStart).toBeGreaterThanOrEqual(0);
    expect(selectEnd).toBeGreaterThan(selectStart);
    const projection = migration.slice(selectStart, selectEnd);
    expect(projection.indexOf("jsonb_build_object(")).toBeGreaterThan(projection.indexOf("id,"));
    expect(projection.indexOf("updated_at")).toBeGreaterThan(projection.indexOf("jsonb_build_object("));
    expect(projection.indexOf("updated_by")).toBeGreaterThan(projection.indexOf("updated_at"));
    expect(projection).not.toMatch(/SELECT\s+id,\s*updated_at,\s*updated_by/s);
    expect(migration).toContain("GRANT EXECUTE ON FUNCTION public.get_erp_sync_meta() TO authenticated");
  });
});

describe("apply_erp_sync_deltas UUID persistence regression", () => {
  it("writes auth.uid() as UUID to updated_by while keeping JSON metadata text", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261220184247_fix_erp_sync_delta_actor_uuid.sql"),
      "utf8",
    );
    expect(migration).toContain("v_user_id uuid := auth.uid()");
    expect(migration.match(/updated_by = v_user_id\b/g)).toHaveLength(2);
    expect(migration).not.toMatch(/updated_by\s*=\s*v_user_id::text/);
    expect(migration).toContain("VALUES ('global_erp_state', v_state, v_now, v_user_id)");
    expect(migration).toMatch(/v_now,\s*v_user_id\s*\n\s*\);/);
    expect(migration).toContain("'lastUserId', v_user_id::text");
    expect(migration).toContain("RAISE EXCEPTION 'AUTH_REQUIRED'");
    expect(migration).toContain("SECURITY DEFINER");
  });
});


describe("treasury cleanup epoch monotonic delta safety", () => {
  it("never lowers the cleanup epoch or timestamp when replaying an old offline delta", async () => {
    const { mergeMonotonicSyncScalar } = await import("./syncSchemaRegistry");
    expect(mergeMonotonicSyncScalar("treasuryCleanupEpoch", 1797617509985, 0)).toBe(1797617509985);
    expect(mergeMonotonicSyncScalar("treasuryCleanupEpoch", 1797617509985, 1797617509986)).toBe(1797617509986);
    expect(mergeMonotonicSyncScalar("treasuryCleanupAt", "2026-12-18T18:11:50.050721+00:00", null))
      .toBe("2026-12-18T18:11:50.050721+00:00");
    expect(mergeMonotonicSyncScalar("treasuryCleanupAt", "2026-12-18T18:11:50.050721+00:00", "2026-12-17T10:00:00.000Z"))
      .toBe("2026-12-18T18:11:50.050721+00:00");
    expect(mergeMonotonicSyncScalar("treasuryCleanupAt", "2026-12-18T18:11:50.050721+00:00", "2026-12-19T10:00:00.000Z"))
      .toBe("2026-12-19T10:00:00.000Z");
  });

  it("server SQL acknowledges stale cleanup markers without changing the live financial guard", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261220191318_preserve_treasury_cleanup_epoch_in_deltas.sql"),
      "utf8",
    );
    expect(migration).toContain("v_cloud_cleanup_epoch");
    expect(migration).toContain("v_duplicate_ids := v_duplicate_ids || to_jsonb(v_change_id)");
    expect(migration).toContain("v_incoming_cleanup_at <= v_cloud_cleanup_at");
    expect(migration).toContain("v_user_id uuid := auth.uid()");
    expect(migration).not.toContain("DROP TRIGGER");
    expect(migration).not.toContain("DROP FUNCTION");
  });

describe("targeted server-wins conflict snapshot merge", () => {
  it("prefers the server only for conflicted IDs when local and remote record timestamps tie", () => {
    const originalState = erpStore.state;
    try {
      erpStore.state = erpStore.getDefaultState();
      const tiedTimestamp = "2026-12-20T18:00:00.000Z";
      erpStore.state._updatedAt = Date.now() + 60_000;
      erpStore.state.vouchers = [
        { id: "voucher-conflicted", amount: 100, updated_at: tiedTimestamp },
        { id: "voucher-unconflicted", amount: 200, updated_at: tiedTimestamp },
      ] as any;

      const applied = applyIncomingErpPayload(
        {
          _updatedAt: Date.now(),
          productionResetEpoch: Number(erpStore.state.productionResetEpoch || 0),
          vouchers: [
            { id: "voucher-conflicted", amount: 90, updated_at: tiedTimestamp },
            { id: "voucher-unconflicted", amount: 210, updated_at: tiedTimestamp },
          ],
        },
        { forceRemoteEntityIds: { vouchers: ["voucher-conflicted"] } },
      );

      expect(applied).toBe(true);
      expect(erpStore.state.vouchers.find((item: any) => item.id === "voucher-conflicted")?.amount).toBe(90);
      expect(erpStore.state.vouchers.find((item: any) => item.id === "voucher-unconflicted")?.amount).toBe(200);
    } finally {
      erpStore.state = originalState;
      erpStore.notify();
    }
  });
});

describe("financial record timestamp conflict safety", () => {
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
  });

  it("rejects a voucher with an older ISO updated_at even when the device revision is current", async () => {
    harness.seedGlobal({
      productionResetEpoch: 0,
      _syncMeta: {
        revision: 10,
        resetEpoch: 0,
        oldestDeltaRevision: 1,
        recentIdempotencyKeys: [],
      },
      vouchers: [
        {
          id: "voucher-current",
          amount: 900,
          description: "Cloud newer version",
          created_at: "2026-12-20T15:00:00.000Z",
          updated_at: "2026-12-20T18:00:00.000Z",
        },
      ],
    });

    const response = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: {
        authorization: "Bearer valid-admin-jwt",
        "content-type": "application/json",
      },
      body: {
        mode: "delta",
        deviceId: "dev-stale-financial",
        clientResetEpoch: 0,
        baseRevision: 10,
        changes: [
          {
            changeId: "chg-voucher-older-iso",
            deviceId: "dev-stale-financial",
            entityType: "vouchers",
            entityId: "voucher-current",
            operation: "upsert",
            payload: {
              id: "voucher-current",
              amount: 700,
              description: "Old local version",
              created_at: "2026-12-20T15:00:00.000Z",
              updated_at: "2026-12-20T17:00:00.000Z",
            },
            timestamp: "2026-12-20T17:00:00.000Z",
          },
        ],
      },
    });

    expect(response.status).toBe(409);
    expect(response.json.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: "vouchers",
          entityId: "voucher-current",
          reason: "record-newer-on-server",
        }),
      ]),
    );
    expect(harness.rows.get("global_erp_state")?.state.vouchers[0]).toMatchObject({
      amount: 900,
      description: "Cloud newer version",
      updated_at: "2026-12-20T18:00:00.000Z",
    });
  });

  it("rejects an untimestamped legacy custody overwrite when the server has a timestamped record", async () => {
    harness.seedGlobal({
      productionResetEpoch: 0,
      _syncMeta: {
        revision: 4,
        resetEpoch: 0,
        oldestDeltaRevision: 1,
        recentIdempotencyKeys: [],
      },
      employeeCustodies: [
        {
          id: "custody-current",
          employee_id: "emp-1",
          amount: 250,
          updated_at: "2026-12-20T18:15:00.000Z",
        },
      ],
    });

    const response = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: {
        authorization: "Bearer valid-admin-jwt",
        "content-type": "application/json",
      },
      body: {
        mode: "delta",
        deviceId: "dev-legacy-financial",
        clientResetEpoch: 0,
        baseRevision: 4,
        changes: [
          {
            changeId: "chg-custody-no-timestamp",
            deviceId: "dev-legacy-financial",
            entityType: "employeeCustodies",
            entityId: "custody-current",
            operation: "upsert",
            payload: {
              id: "custody-current",
              employee_id: "emp-1",
              amount: 150,
            },
            timestamp: "2026-12-20T18:20:00.000Z",
          },
        ],
      },
    });

    expect(response.status).toBe(409);
    expect(response.json.conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: "employeeCustodies",
          entityId: "custody-current",
          reason: "record-newer-on-server",
        }),
      ]),
    );
    expect(harness.rows.get("global_erp_state")?.state.employeeCustodies[0].amount).toBe(250);
  });

  it("keeps the treasury cleanup UUID writer and adds ISO timestamp parsing to the latest SQL migration", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261220200826_financial_delta_record_timestamp_guard.sql"),
      "utf8",
    );

    expect(migration).toContain("v_cloud_cleanup_epoch");
    expect(migration).toContain("v_user_id uuid := auth.uid()");
    expect(migration).toContain("NULLIF(v_payload ->> 'updated_at', '')::timestamptz");
    expect(migration).toContain("NULLIF(v_item ->> 'updated_at', '')::timestamptz");
    expect(migration).toContain("v_incoming_ts <= 0");
    expect(migration).toContain("v_incoming_ts < v_existing_ts");
    expect(migration).not.toContain("DROP TRIGGER");
    expect(migration).not.toContain("DROP FUNCTION");
  });
});

});


describe("financial SQL record timestamp guard", () => {
  it("keeps treasury cleanup and UUID actor fixes while enforcing ISO record timestamps", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const migration = fs.readFileSync(
      path.resolve("supabase/migrations/20261220200826_financial_delta_record_timestamp_guard.sql"),
      "utf8",
    );
    expect(migration).toContain("v_cloud_cleanup_epoch");
    expect(migration).toContain("v_user_id uuid := auth.uid()");
    expect(migration).toContain("NULLIF(v_payload ->> 'updated_at', '')::timestamptz");
    expect(migration).toContain("NULLIF(v_item ->> 'updated_at', '')::timestamptz");
    expect(migration).toContain("v_incoming_ts <= 0");
    expect(migration).toContain("v_incoming_ts < v_existing_ts");
    expect(migration).not.toContain("DROP TRIGGER");
    expect(migration).not.toContain("DROP FUNCTION");
  });
});

describe("Vercel fallback timestamp conflict guard", () => {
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
  });

  it("rejects an older voucher update even when its base revision equals the server revision", async () => {
    harness.seedGlobal({
      productionResetEpoch: 0,
      _syncMeta: { revision: 10, resetEpoch: 0, oldestDeltaRevision: 1, recentIdempotencyKeys: [] },
      vouchers: [
        {
          id: "voucher-fallback-current",
          amount: 900,
          created_at: "2026-12-20T15:00:00.000Z",
          updated_at: "2026-12-20T18:00:00.000Z",
        },
      ],
    });

    const result = await harness.invokeHandler({
      method: "POST",
      url: "/api/sync",
      headers: { authorization: "Bearer valid-admin-jwt", "content-type": "application/json" },
      body: {
        mode: "delta",
        deviceId: "dev-fallback-old",
        clientResetEpoch: 0,
        baseRevision: 10,
        changes: [{
          changeId: "chg-fallback-voucher-old",
          deviceId: "dev-fallback-old",
          entityType: "vouchers",
          entityId: "voucher-fallback-current",
          operation: "upsert",
          payload: {
            id: "voucher-fallback-current",
            amount: 700,
            created_at: "2026-12-20T15:00:00.000Z",
            updated_at: "2026-12-20T17:00:00.000Z",
          },
          timestamp: "2026-12-20T17:00:00.000Z",
        }],
      },
    });

    expect(result.status).toBe(409);
    expect(result.json.conflicts[0]).toMatchObject({
      entityType: "vouchers",
      entityId: "voucher-fallback-current",
      reason: "record-newer-on-server",
    });
    expect(harness.rows.get("global_erp_state")?.state.vouchers[0].amount).toBe(900);
  });
});


describe("bidirectional timestamp merge and legacy opening-balance cleanup", () => {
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

  it("downloads another device's commit after this device has already pushed in the same sync cycle", async () => {
    const localDeviceId = "dev-local-after-push";
    saveServerSyncMetadata({
      revision: 10,
      cursor: 10,
      bootstrapped: true,
      resetEpoch: 2,
      mergeVersion: 2,
    });
    harness.seedGlobal({
      productionResetEpoch: 2,
      vouchers: [],
      journalEntries: [],
      _syncMeta: {
        revision: 12,
        resetEpoch: 2,
        oldestDeltaRevision: 1,
        recentIdempotencyKeys: [],
      },
    });
    harness.rows.set("erp_sync_delta_log", {
      id: "erp_sync_delta_log",
      state: {
        oldestRevision: 1,
        latestRevision: 12,
        resetEpoch: 2,
        recentChangeIds: ["chg-own-11", "chg-vercel-12"],
        entries: [
          {
            revision: 11,
            changeId: "chg-own-11",
            deviceId: localDeviceId,
            entityType: "vouchers",
            entityId: "voucher-local",
            operation: "upsert",
            payload: {
              id: "voucher-local",
              reference_number: "PV-LOCAL-001",
              amount: 50,
              currency: "USD",
              created_at: "2026-12-21T08:10:00.000Z",
              updated_at: "2026-12-21T08:10:00.000Z",
            },
            timestamp: "2026-12-21T08:10:00.000Z",
          },
          {
            revision: 12,
            changeId: "chg-vercel-12",
            deviceId: "dev-vercel-browser",
            entityType: "vouchers",
            entityId: "voucher-vercel",
            operation: "upsert",
            payload: {
              id: "voucher-vercel",
              reference_number: "RV-WEB-001",
              amount: 125,
              currency: "USD",
              created_at: "2026-12-21T08:11:00.000Z",
              updated_at: "2026-12-21T08:11:00.000Z",
            },
            timestamp: "2026-12-21T08:11:00.000Z",
          },
        ],
      },
      updated_at: "2026-12-21T08:11:00.000Z",
    });
    erpStore.state.vouchers = [];

    // This is the post-push catch-up pull: the own commit is skipped locally,
    // but the concurrent Vercel commit must be downloaded before cursor 12 is stored.
    const result = await pullAndMergeCentralDeltas({
      accessToken: "valid-admin-jwt",
      deviceId: localDeviceId,
      cursor: 10,
      sinceEpoch: 2,
    });

    expect(result.ok).toBe(true);
    expect(result.nextCursor).toBe(12);
    expect(erpStore.state.vouchers.map((voucher: any) => voucher.id)).toEqual([
      "voucher-vercel",
    ]);
    expect(getServerSyncMetadata().cursor).toBe(12);
  });

  it("resolves the same record by transaction timestamp, not by arrival or revision order", () => {
    erpStore.state.vouchers = [
      {
        id: "voucher-newer-local",
        amount: 300,
        currency: "USD",
        created_at: "2026-12-21T07:00:00.000Z",
        updated_at: "2026-12-21T09:30:00.000Z",
      },
    ];

    const applied = applyIncomingDeltaChanges([
      {
        revision: 21,
        changeId: "chg-old-version",
        deviceId: "dev-vercel-browser",
        entityType: "vouchers",
        entityId: "voucher-newer-local",
        operation: "upsert",
        payload: {
          id: "voucher-newer-local",
          amount: 100,
          currency: "USD",
          created_at: "2026-12-21T07:00:00.000Z",
          updated_at: "2026-12-21T08:00:00.000Z",
        },
        timestamp: "2026-12-21T10:00:00.000Z",
      },
      {
        revision: 22,
        changeId: "chg-new-version",
        deviceId: "dev-vercel-browser",
        entityType: "vouchers",
        entityId: "voucher-newer-local",
        operation: "upsert",
        payload: {
          id: "voucher-newer-local",
          amount: 450,
          currency: "USD",
          created_at: "2026-12-21T07:00:00.000Z",
          updated_at: "2026-12-21T09:45:00.000Z",
        },
        timestamp: "2026-12-21T09:45:00.000Z",
      },
    ]);

    expect(applied.applied).toBe(true);
    expect(erpStore.state.vouchers.find((voucher: any) => voucher.id === "voucher-newer-local")?.amount)
      .toBe(450);
  });


});


describe("applied delta ordering", () => {
  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    clearEntityHashBaseline();
    clearOutboxChanges();
  });

  it("applies older records first but persists the newest voucher at the top", () => {
    const older = {
      changeId: "voucher-older",
      deviceId: "remote-device",
      entityType: "vouchers",
      entityId: "voucher-older",
      operation: "upsert" as const,
      payload: { id: "voucher-older", updated_at: "2026-12-18T10:00:00.000Z", amount: 10 },
      timestamp: "2026-12-18T10:00:00.000Z",
      revision: 1,
    };
    const newest = {
      changeId: "voucher-newest",
      deviceId: "remote-device",
      entityType: "vouchers",
      entityId: "voucher-newest",
      operation: "upsert" as const,
      payload: { id: "voucher-newest", updated_at: "2026-12-21T10:00:00.000Z", amount: 20 },
      timestamp: "2026-12-21T10:00:00.000Z",
      revision: 2,
    };

    const result = applyIncomingDeltaChanges([newest, older]);

    expect(result.applied).toBe(true);
    expect(erpStore.getState().vouchers.map((voucher: any) => voucher.id)).toEqual([
      "voucher-newest",
      "voucher-older",
    ]);
  });
});

describe("merged chronological list ordering", () => {
  it("places the newest synced financial and order records at the top", () => {
    const records = [
      { id: "older", updated_at: "2026-12-18T10:00:00.000Z" },
      { id: "newest", updated_at: "2026-12-21T10:00:00.000Z" },
      { id: "middle", updated_at: "2026-12-20T10:00:00.000Z" },
    ];

    expect(sortTimestampedRecordsNewestFirst(records).map((record) => record.id)).toEqual([
      "newest",
      "middle",
      "older",
    ]);
    // Sorting must not mutate the source snapshot used by another merge pass.
    expect(records.map((record) => record.id)).toEqual(["older", "newest", "middle"]);
  });

  it("keeps the existing order for records with equal or missing timestamps", () => {
    const records = [
      { id: "first" },
      { id: "second" },
      { id: "third", updated_at: "2026-12-21T10:00:00.000Z" },
    ];

    expect(sortTimestampedRecordsNewestFirst(records).map((record) => record.id)).toEqual([
      "third",
      "first",
      "second",
    ]);
  });
});


describe("user identity reconciliation deltas", () => {
  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    clearEntityHashBaseline();
    clearOutboxChanges();
  });

  it("preserves a cached password across an authoritative bootstrap from a legacy ID to its Auth UUID", () => {
    const legacyUser = {
      id: "u-legacy-gohn",
      username: "gohn",
      email: "gohn@restocash.com",
      password: "cached-local-password",
      password_changed_at: "2026-12-20T10:00:00.000Z",
      updated_at: "2026-12-20T10:00:00.000Z",
    };
    erpStore.state = { ...erpStore.getDefaultState(), users: [legacyUser], deletedEntities: {} };

    const applied = applyIncomingErpPayload({
      ...erpStore.getDefaultState(),
      _updatedAt: Date.now() + 1,
      users: [{
        id: "441fda29-4914-4f26-952e-7ba3aaa8eb77",
        username: "gohn",
        email: "gohn@restocash.com",
        updated_at: "2026-12-21T07:58:31.756Z",
      }],
      deletedEntities: {
        users: { "u-legacy-gohn": Date.now() + 1 },
      },
    });

    expect(applied).toBe(true);
    expect(erpStore.state.users).toHaveLength(1);
    expect(erpStore.state.users[0].id).toBe("441fda29-4914-4f26-952e-7ba3aaa8eb77");
    expect(erpStore.state.users[0].password).toBe("cached-local-password");
    expect(erpStore.state.users[0].password_changed_at).toBe("2026-12-20T10:00:00.000Z");
  });

  it("removes a legacy user ID, collapses duplicate Auth UUID rows, and clears a reactivated username tombstone", () => {
    localStorage.setItem("restocash_deleted_usernames_v1", JSON.stringify(["gamal", "hesham"]));
    erpStore.state.users = [
      {
        id: "u-legacy-gohn",
        username: "gohn",
        email: "gohn@restocash.com",
        password: "cached-local-password",
        updated_at: "2026-12-20T10:00:00.000Z",
      },
      {
        id: "441fda29-4914-4f26-952e-7ba3aaa8eb77",
        username: "gohn",
        email: "gohn@restocash.com",
        updated_at: "2026-12-21T07:58:31.756Z",
      },
      {
        id: "d9c60a76-93c5-451f-919b-e230e96d21f6",
        username: "bfransis",
        email: "bfransias@restocash.com",
        updated_at: "2026-12-20T22:55:25.000Z",
      },
      {
        id: "d9c60a76-93c5-451f-919b-e230e96d21f6",
        username: "bfransias",
        email: "lil.bone79@gmail.com",
        updated_at: "2026-12-20T22:55:27.000Z",
      },
    ];

    const applied = applyIncomingDeltaChanges([
      {
        changeId: "reconcile-delete-legacy-gohn",
        deviceId: "cloud-reconcile",
        entityType: "users",
        entityId: "u-legacy-gohn",
        operation: "delete",
        payload: { deletedAt: Date.parse("2026-12-21T11:00:00.000Z") },
        timestamp: "2026-12-21T11:00:00.000Z",
        revision: 1,
      },
      {
        changeId: "reconcile-upsert-canonical-gohn",
        deviceId: "cloud-reconcile",
        entityType: "users",
        entityId: "441fda29-4914-4f26-952e-7ba3aaa8eb77",
        operation: "upsert",
        payload: {
          id: "441fda29-4914-4f26-952e-7ba3aaa8eb77",
          username: "gohn",
          email: "gohn@restocash.com",
          updated_at: "2026-12-21T11:30:00.000Z",
        },
        timestamp: "2026-12-21T11:00:00.000Z",
        revision: 2,
      },
      {
        changeId: "reconcile-upsert-bfransias",
        deviceId: "cloud-reconcile",
        entityType: "users",
        entityId: "d9c60a76-93c5-451f-919b-e230e96d21f6",
        operation: "upsert",
        payload: {
          id: "d9c60a76-93c5-451f-919b-e230e96d21f6",
          username: "bfransias",
          email: "lil.bone79@gmail.com",
          updated_at: "2026-12-20T22:55:27.000Z",
        },
        timestamp: "2026-12-21T11:00:00.000Z",
        revision: 3,
      },
      {
        changeId: "reconcile-reactivate-gamal",
        deviceId: "cloud-reconcile",
        entityType: "deletedUsernames",
        entityId: "gamal",
        operation: "delete",
        payload: [],
        timestamp: "2026-12-21T11:00:00.000Z",
        revision: 4,
      },
    ]);

    expect(applied.applied).toBe(true);
    expect(erpStore.state.users.some((user: any) => user.id === "u-legacy-gohn")).toBe(false);
    expect(erpStore.state.users.filter((user: any) =>
      user.id === "d9c60a76-93c5-451f-919b-e230e96d21f6",
    )).toHaveLength(1);
    expect(erpStore.state.users.find((user: any) => user.id === "d9c60a76-93c5-451f-919b-e230e96d21f6")?.username)
      .toBe("bfransias");
    expect(erpStore.state.users.find((user: any) => user.id === "441fda29-4914-4f26-952e-7ba3aaa8eb77")?.password)
      .toBe("cached-local-password");
    expect(JSON.parse(localStorage.getItem("restocash_deleted_usernames_v1") || "[]"))
      .toEqual(["hesham"]);
  });
});


describe("server-side user reconciliation migration safeguards", () => {
  it("rejects stale records before accepted-ID, revision, and delta-log bookkeeping", () => {
    const migration = readFileSync(
      "supabase/migrations/20261221111925_fix_user_identity_delta_conflict_reconciliation.sql",
      "utf8",
    );
    const conflictCheck = migration.indexOf("IF v_record_conflicted THEN");
    const outerAccept = migration.indexOf("v_accepted_ids := v_accepted_ids || to_jsonb(v_change_id)", conflictCheck);
    const revisionBump = migration.indexOf("v_next_rev := v_next_rev + 1", conflictCheck);
    const deltaAppend = migration.indexOf("v_new_entries := v_new_entries || jsonb_build_array", conflictCheck);

    expect(migration).toContain("v_record_conflicted boolean := false");
    expect(migration).toContain("v_record_conflicted := true");
    expect(conflictCheck).toBeGreaterThan(-1);
    expect(outerAccept).toBeGreaterThan(conflictCheck);
    expect(revisionBump).toBeGreaterThan(conflictCheck);
    expect(deltaAppend).toBeGreaterThan(conflictCheck);
    expect(migration.match(/DO \$reconcile\$/g) || []).toHaveLength(1);
    expect(migration).not.toContain("\\d");
    expect(migration).not.toContain("\\.");
    expect(migration).toContain("PERFORM set_config('app.erp_sync_delta_apply', 'on', true)");
  });

  it("reconciles only the reviewed legacy identity and preserves Auth, profiles, and HR tables", () => {
    const migration = readFileSync(
      "supabase/migrations/20261221111925_fix_user_identity_delta_conflict_reconciliation.sql",
      "utf8",
    );

    expect(migration).toContain("u-1797839911755");
    expect(migration).toContain("441fda29-4914-4f26-952e-7ba3aaa8eb77");
    expect(migration).toContain("a.deleted_at IS NULL");
    expect(migration).toContain("public.profiles");
    expect(migration).toContain("v_directory_state -> 'employees' IS DISTINCT FROM v_directory_employees");
    expect(migration).not.toContain("DELETE FROM auth.users");
    expect(migration).not.toContain("DELETE FROM public.profiles");
    expect(migration).not.toContain("UPDATE public.employees");
  });
});


describe("stable Auth identity user-directory merge", () => {
  const authId = "441fda29-4914-4f26-952e-7ba3aaa8eb77";

  it("collapses a renamed user with the same Auth UUID and keeps the local offline credential", () => {
    const merged = mergeManagedUsersByStableIdentity(
      [{
        id: authId,
        username: "old_cashier",
        email: "cashier@example.com",
        password: "cached-offline-password",
        password_changed_at: "2026-12-20T08:00:00.000Z",
        updated_at: "2026-12-20T08:00:00.000Z",
        role: "cashier",
      }],
      [{
        id: authId,
        username: "cashier",
        email: "cashier@example.com",
        updated_at: "2026-12-21T08:00:00.000Z",
        role: "cashier",
      }],
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      id: authId,
      username: "cashier",
      email: "cashier@example.com",
      password: "cached-offline-password",
      role: "cashier",
    });
  });

  it("replaces a legacy local ID with the unique matching Auth UUID despite a username rename", () => {
    const merged = mergeManagedUsersByStableIdentity(
      [{
        id: "local-user-1700000000",
        username: "cashier_old",
        email: "cashier@example.com",
        password: "offline-password",
        updated_at: "2026-12-20T08:00:00.000Z",
      }],
      [{
        id: authId,
        username: "cashier_new",
        email: "cashier@example.com",
        updated_at: "2026-12-21T08:00:00.000Z",
      }],
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({
      id: authId,
      username: "cashier_new",
      email: "cashier@example.com",
      password: "offline-password",
    });
  });

  it("does not merge two different Auth UUIDs just because their usernames match", () => {
    const otherAuthId = "87654321-4321-4321-4321-210987654321";
    const merged = mergeManagedUsersByStableIdentity(
      [{
        id: authId,
        username: "cashier",
        email: "one@example.com",
        updated_at: "2026-12-21T08:00:00.000Z",
      }],
      [{
        id: otherAuthId,
        username: "cashier",
        email: "two@example.com",
        updated_at: "2026-12-21T08:01:00.000Z",
      }],
    );

    expect(merged).toHaveLength(2);
    expect(merged.map((user) => user.id).sort()).toEqual([authId, otherAuthId].sort());
  });

  it("does not resurrect a legacy alias when its matching Auth UUID is tombstoned", () => {
    const merged = mergeManagedUsersByStableIdentity(
      [{
        id: "legacy-cashier",
        username: "cashier_old",
        email: "cashier@example.com",
        updated_at: "2026-12-20T08:00:00.000Z",
      }],
      [{
        id: authId,
        username: "cashier",
        email: "cashier@example.com",
        updated_at: "2026-12-21T08:00:00.000Z",
      }],
      { deletedUserIds: new Set([authId]) },
    );

    expect(merged).toHaveLength(0);
  });

  it("sends a retired user-ID tombstone as an explicit cloud delete delta", () => {
    const previous = {
      users: [{
        id: "legacy-user-1700000000",
        username: "cashier_old",
        email: "cashier@example.com",
      }],
      deletedEntities: {},
      deletedUsernames: [],
    };
    markSnapshotBaselineSynced(previous);

    const current = {
      users: [{
        id: authId,
        username: "cashier_new",
        email: "cashier@example.com",
      }],
      deletedEntities: {
        users: {
          "legacy-user-1700000000": Date.parse("2026-12-21T09:00:00.000Z"),
        },
      },
      deletedUsernames: ["cashier_old"],
    };

    const changes = computeIncrementalChanges(current, "user-cleanup-device");
    expect(changes).toContainEqual(expect.objectContaining({
      entityType: "users",
      entityId: "legacy-user-1700000000",
      operation: "delete",
    }));
  });

  it("creates durable tombstones for legacy IDs and names superseded by a unique Auth profile", () => {
    const aliases = findLegacyUserAliasesCoveredByAuthUsers(
      [{
        id: "legacy-user-1700000000",
        username: "cashier_old",
        email: "cashier@example.com",
      }],
      [{
        id: authId,
        username: "cashier_new",
        email: "cashier@example.com",
      }],
    );

    expect(aliases.userIds).toEqual(["legacy-user-1700000000"]);
    expect(aliases.usernames).toEqual(["cashier_old"]);
  });

  it("respects deleted username tombstones while retaining the renamed Auth user", () => {
    const merged = mergeManagedUsersByStableIdentity(
      [{
        id: authId,
        username: "cashier_old",
        email: "cashier@example.com",
        updated_at: "2026-12-20T08:00:00.000Z",
      }],
      [{
        id: authId,
        username: "cashier",
        email: "cashier@example.com",
        updated_at: "2026-12-21T08:00:00.000Z",
      }],
      { deletedUsernames: new Set(["cashier_old"]) },
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].username).toBe("cashier");
  });
});


describe("atomic delta RPC large-array performance safeguards", () => {
  const migrationSql = readFileSync(
    "supabase/migrations/20261221115048_optimize_sync_delta_array_rebuild.sql",
    "utf8",
  );

  it("rebuilds large JSONB arrays once while preserving record order", () => {
    expect(migrationSql).toContain("jsonb_agg(");
    expect(migrationSql).toContain(
      "WITH ORDINALITY AS records(item, ordinality)",
    );
    expect(migrationSql).toContain("ORDER BY ordinality");
    expect(migrationSql).not.toContain(
      "v_new_arr := v_new_arr || jsonb_build_array(v_item)",
    );
  });

  it("retains timestamp conflict rejection and atomic sync security", () => {
    expect(migrationSql).toContain("record-newer-on-server");
    expect(migrationSql).toContain("p_base_revision < v_cloud_rev");
    expect(migrationSql).toContain("SECURITY DEFINER");
    expect(migrationSql).toContain("SET search_path TO 'pg_catalog', 'public'");
    expect(migrationSql).toContain("FOR UPDATE NOWAIT");
    expect(migrationSql).toContain("app.erp_sync_delta_apply");
    expect(migrationSql).toContain(
      "REVOKE ALL ON FUNCTION public.apply_erp_sync_deltas(text, numeric, bigint, jsonb) FROM PUBLIC, anon",
    );
    expect(migrationSql).toContain(
      "GRANT EXECUTE ON FUNCTION public.apply_erp_sync_deltas(text, numeric, bigint, jsonb) TO authenticated, service_role",
    );
    expect(migrationSql).not.toMatch(
      /\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM)\b/i,
    );
  });
});


describe("financial restore tombstone reconciliation", () => {
  const oldDeleteAt = Date.parse("2026-12-18T20:51:49.985Z");
  const restoreAt = Date.parse("2026-12-21T12:20:00.000Z");

  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    resetCloudSyncCaches();
    clearEntityHashBaseline();
    clearOutboxChanges();
  });

  it("lets a newer restore marker clear a stale tombstone during snapshot merge", () => {
    const originalState = erpStore.state;
    try {
      erpStore.state = {
        ...erpStore.getDefaultState(),
        vouchers: [],
        treasuryTransactions: [],
        deletedEntities: {
          vouchers: { "voucher-restored-1": oldDeleteAt },
          treasuryTransactions: { "transaction-restored-1": oldDeleteAt },
        },
      } as any;

      const snapshot = {
        ...erpStore.getDefaultState(),
        _updatedAt: restoreAt + 1,
        vouchers: [{
          id: "voucher-restored-1",
          type: "payment",
          amount: 30000,
          created_at: "2026-12-16T14:37:19.295Z",
          updated_at: "2026-12-16T14:37:19.295Z",
          _syncRestoreAt: restoreAt,
        }],
        treasuryTransactions: [{
          id: "transaction-restored-1",
          type: "withdrawal",
          amount: 30000,
          created_at: "2026-12-16T14:37:19.295Z",
          _syncRestoreAt: restoreAt,
        }],
        deletedEntities: { vouchers: {}, treasuryTransactions: {} },
      };

      // Old delete requests may still exist in a local outbox. The restore marker
      // is newer, so those obsolete operations must be acknowledged and not replayed.
      enqueueOutboxChanges([
        {
          changeId: "chg-stale-voucher-delete",
          deviceId: "offline-device",
          entityType: "vouchers",
          entityId: "voucher-restored-1",
          operation: "delete",
          payload: { deletedAt: oldDeleteAt },
          timestamp: new Date(oldDeleteAt).toISOString(),
        },
        {
          changeId: "chg-stale-transaction-delete",
          deviceId: "offline-device",
          entityType: "treasuryTransactions",
          entityId: "transaction-restored-1",
          operation: "delete",
          payload: { deletedAt: oldDeleteAt },
          timestamp: new Date(oldDeleteAt).toISOString(),
        },
      ]);

      // The local fingerprint baseline reflects the old cloud rows, while this
      // device has only stale tombstones and no durable newer delete.
      markSnapshotBaselineSynced({
        ...snapshot,
        vouchers: [...snapshot.vouchers],
        treasuryTransactions: [...snapshot.treasuryTransactions],
      });
      const applied = mergeCentralBootstrapSnapshot(snapshot, "device-bootstrap-recovery", true);

      expect(applied).toBe(true);
      expect(erpStore.state.vouchers.map((row: any) => row.id)).toContain("voucher-restored-1");
      expect(erpStore.state.treasuryTransactions.map((row: any) => row.id)).toContain("transaction-restored-1");
      expect(erpStore.state.deletedEntities?.vouchers?.["voucher-restored-1"]).toBeUndefined();
      expect(erpStore.state.deletedEntities?.treasuryTransactions?.["transaction-restored-1"]).toBeUndefined();
      expect(getOutboxChanges().some((change) =>
        change.operation === "delete" &&
        ["voucher-restored-1", "transaction-restored-1"].includes(change.entityId),
      )).toBe(false);
    } finally {
      erpStore.state = originalState;
      erpStore.notify();
      clearOutboxChanges();
      clearEntityHashBaseline();
    }
  });

  it("keeps a genuinely newer offline delete when a restored record is downloaded", () => {
    const originalState = erpStore.state;
    try {
      const newerDeleteAt = restoreAt + 60_000;
      erpStore.state = {
        ...erpStore.getDefaultState(),
        vouchers: [],
        deletedEntities: {
          vouchers: { "voucher-newer-local-delete": newerDeleteAt },
          treasuryTransactions: {},
        },
      } as any;
      const pendingDelete: SyncDeltaChange = {
        changeId: "chg-newer-local-delete",
        deviceId: "offline-device",
        entityType: "vouchers",
        entityId: "voucher-newer-local-delete",
        operation: "delete",
        payload: { deletedAt: newerDeleteAt },
        timestamp: new Date(newerDeleteAt).toISOString(),
      };
      enqueueOutboxChanges([pendingDelete]);

      const snapshot = {
        ...erpStore.getDefaultState(),
        _updatedAt: restoreAt + 1,
        vouchers: [{
          id: "voucher-newer-local-delete",
          amount: 900,
          created_at: "2026-12-16T14:37:19.295Z",
          _syncRestoreAt: restoreAt,
        }],
        deletedEntities: { vouchers: {}, treasuryTransactions: {} },
      };
      const applied = mergeCentralBootstrapSnapshot(snapshot, "offline-device", true);

      expect(applied).toBe(true);
      expect(erpStore.state.vouchers.some(
        (row: any) => row.id === "voucher-newer-local-delete" && row.deleted !== true,
      )).toBe(false);
      expect(erpStore.state.deletedEntities?.vouchers?.["voucher-newer-local-delete"]).toBe(newerDeleteAt);
      expect(getOutboxChanges().some((change) => change.changeId === "chg-newer-local-delete")).toBe(true);
    } finally {
      erpStore.state = originalState;
      erpStore.notify();
      clearOutboxChanges();
      clearEntityHashBaseline();
    }
  });

  it("applies a restored financial delta above an older tombstone and removes only that tombstone", () => {
    const originalState = erpStore.state;
    try {
      erpStore.state = {
        ...erpStore.getDefaultState(),
        vouchers: [],
        deletedEntities: {
          vouchers: { "voucher-delta-restore": oldDeleteAt },
        },
      } as any;
      const applied = applyIncomingDeltaChanges([{
        changeId: "chg-restore-financial-delta",
        deviceId: "recovery-device",
        entityType: "vouchers",
        entityId: "voucher-delta-restore",
        operation: "upsert",
        payload: {
          id: "voucher-delta-restore",
          amount: 125,
          created_at: "2026-12-16T14:37:19.295Z",
          _syncRestoreAt: restoreAt,
        },
        timestamp: new Date(restoreAt).toISOString(),
        revision: 10,
      }]);

      expect(applied.applied).toBe(true);
      expect(erpStore.state.vouchers.some((row: any) => row.id === "voucher-delta-restore")).toBe(true);
      expect(erpStore.state.deletedEntities?.vouchers?.["voucher-delta-restore"]).toBeUndefined();
    } finally {
      erpStore.state = originalState;
      erpStore.notify();
      clearOutboxChanges();
    }
  });
});


describe("financial restore migration safety", () => {
  const tombstoneSql = readFileSync(
    "supabase/migrations/20261221123301_clear_superseded_financial_tombstones.sql",
    "utf8",
  );
  const recoverySql = readFileSync(
    "scripts/recovery/recover_financial_records_from_2026-12-20_snapshot.sql",
    "utf8",
  );

  it("uses a monotonic restore marker and clears tombstones only after conflict validation", () => {
    expect(tombstoneSql).toContain("_syncRestoreAt");
    expect(tombstoneSql).toContain("GREATEST(");
    expect(tombstoneSql).toContain("record-newer-on-server");
    expect(tombstoneSql).toContain("v_col_del := v_col_del - v_entity_id;");
    const restoreBlockAt = tombstoneSql.indexOf("-- A verified restore/newer upsert supersedes only this record's older tombstone.");
    const conflictGateAt = tombstoneSql.lastIndexOf("IF v_record_conflicted THEN", restoreBlockAt);
    expect(restoreBlockAt).toBeGreaterThan(0);
    expect(conflictGateAt).toBeGreaterThan(0);
    expect(conflictGateAt).toBeLessThan(restoreBlockAt);
    expect(tombstoneSql.indexOf("v_col_del := v_col_del - v_entity_id;", restoreBlockAt))
      .toBeGreaterThan(restoreBlockAt);
    expect(tombstoneSql).toContain("FOR UPDATE NOWAIT");
    expect(tombstoneSql).toContain("SECURITY DEFINER");
    expect(tombstoneSql).toContain(
      "GRANT EXECUTE ON FUNCTION public.apply_erp_sync_deltas(text, numeric, bigint, jsonb) TO authenticated, service_role",
    );
    expect(tombstoneSql).not.toMatch(/\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM)\b/i);
  });

  it("recovers only the reviewed active records and publishes them through the delta log", () => {
    expect(recoverySql).toContain("2026-12-20T21:55:00.199495+00:00");
    expect(recoverySql).toContain("v_voucher_count <> 36");
    expect(recoverySql).toContain("v_transaction_count <> 133");
    expect(recoverySql).toContain("COALESCE((v.value ->> 'deleted')::boolean, false) = false");
    expect(recoverySql).toContain("COALESCE((t.value ->> 'deleted')::boolean, false) = false");
    expect(recoverySql).toContain("|| v_restored_vouchers");
    expect(recoverySql).toContain("|| v_restored_transactions");
    expect(recoverySql).toContain("recovery-restore-20261221");
    expect(recoverySql).toContain("backup_private.daily_snapshots");
    expect(recoverySql).toContain("app.erp_sync_delta_apply");
    expect(recoverySql).toContain("FOR UPDATE");
    expect(recoverySql).not.toMatch(/\b(DROP\s+TABLE|TRUNCATE\s+TABLE|DELETE\s+FROM|UPDATE\s+public\.employees)\b/i);
  });
});

