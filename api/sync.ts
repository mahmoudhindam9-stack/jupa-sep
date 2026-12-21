/**
 * Centralized Multi-Device Incremental Delta Synchronization API Gateway
 * (Vercel Serverless Function)
 *
 * Project: jupa-sep (https://jupa-sep.vercel.app)
 * Single persistent database: Supabase (myqtvbfibvgxkqwxvuru)
 *
 * Endpoints (single unified route):
 * - GET  /api/sync?mode=check&sinceRevision=<n>&sinceEpoch=<e>
 *        Lightweight JSON-path metadata projection (< 300 bytes from Supabase).
 * - GET  /api/sync?mode=delta&cursor=<n>&limit=<pageSize>&sinceEpoch=<e>
 *        Paginated incremental change feed after the caller's cursor.
 * - GET  /api/sync?mode=bootstrap
 *        Explicit one-time bootstrap download for new/empty EXE installations only.
 * - POST /api/sync { mode: "delta", deviceId, clientResetEpoch, baseRevision, changes[] }
 *        Whitelist-validated, idempotent, atomic incremental delta write.
 *        Never echoes the full ERP state back.
 * - Legacy GET / POST without `mode` remain supported strictly for backward
 *   compatibility (empty-cloud seed or older clients checking `sinceRevision`).
 *
 * Security & Governance:
 * - Authenticates every request via Supabase Auth Bearer JWT (RLS stays enforced).
 * - Strict server-side entity whitelist & field sanitization (strips credentials from `users`).
 * - Admin RBAC required for protected master-data deletions & `productionResetEpoch` advances.
 * - Absent/missing local records are never treated as deletions.
 * - Quiet production logging: only logs errors, auth rejections, and security events.
 */

import type { IncomingMessage, ServerResponse } from "node:http";

const GLOBAL_ROW_ID = "global_erp_state";
const DELTA_LOG_ROW_ID = "erp_sync_delta_log";
const MAX_IDEMPOTENCY_KEYS = 200;
const MAX_DELTA_LOG_ENTRIES = 500;
const MAX_DELTA_BATCH_SIZE = 250;
const MAX_BODY_BYTES = 12 * 1024 * 1024; // 12 MB safety ceiling

const PROTECTED_MASTER_COLLECTIONS = new Set<string>([
  "accounts",
  "treasuries",
  "suppliers",
  "employees",
  "users",
  "permissionTiers",
  "userPermissions",
]);
const ADMIN_ONLY_ENTITIES = new Set<string>([
  "users",
  "userPermissions",
  "permissionTiers",
  "deletedPermissionTierIds",
  "deletedUsernames",
  "production_golive_reset_2026_12_06",
  "pre_dec4_cleanup_2026_12_04",
  "treasuryCleanupEpoch",
  "treasuryCleanupAt",
]);
// Strictly aligned with live public.is_admin(): ordinary manager, owner, and general_manager
// are NOT treated as administrators.
const ADMIN_ROLES = new Set(["admin", "super_admin"]);

const ARRAY_COLLECTION_ID_FIELDS: Record<string, string> = {
  accounts: "code",
  treasuries: "id",
  treasuryTransactions: "id",
  employees: "id",
  users: "id",
  permissionTiers: "id",
  attendance: "id",
  loans: "id",
  payrolls: "id",
  restaurantShifts: "id",
  restaurantRefundRecords: "id",
  restaurantOperationalTreasuries: "id",
  parkShifts: "id",
  parkTicketTransactions: "id",
  parkTicketItems: "id",
  parkCustomers: "id",
  parkOperationalTreasuries: "id",
  parkGames: "id",
  vouchers: "id",
  customVoucherCategories: "id",
  employeeCustodies: "id",
  reservations: "id",
  gateScanLogs: "id",
  journalEntries: "id",
  deletedJournalEntries: "id",
  suppliers: "id",
  purchaseOrders: "id",
  inventoryDocuments: "id",
  reconciliations: "id",
  mallShops: "id",
  mallPayments: "id",
  mallGardenRevenues: "id",
  mallGardenExpenses: "id",
  mallTerminatedContractsArchive: "id",
  orders: "id",
  sales_invoices: "id",
  salesInvoices: "id",
  purchaseInvoices: "id",
  inventoryItems: "id",
  menuRecipes: "id",
  auditLogs: "id",
  localTables: "id",
  localOrders: "id",
  warehouses: "id",
  warehouseInventory: "id",
  warehouseInventoryItems: "id",
  warehouseTransfers: "id",
  warehouseTransactions: "id",
};

const MAP_SYNC_KEYS = new Set<string>([
  "userPermissions",
  "extendedInventoryItems",
  "deletedWarehouseIds",
  "deletedInventoryItemIds",
]);

const SCALAR_SYNC_KEYS = new Set<string>([
  "restaurantActiveShift",
  "parkActiveShift",
  "ordersClearedBeforeTs",
  "treasuryCleanupEpoch",
  "treasuryCleanupAt",
  "production_golive_reset_2026_12_06",
  "pre_dec4_cleanup_2026_12_04",
]);

const STRING_SET_SYNC_KEYS = new Set<string>([
  "cancelledOrderIds",
  "paidCashierIds",
  "deletedEmployeeIds",
  "deletedPermissionTierIds",
  "deletedUsernames",
]);

const SYNC_ENTITY_WHITELIST = new Set<string>([
  ...Object.keys(ARRAY_COLLECTION_ID_FIELDS),
  ...MAP_SYNC_KEYS,
  ...SCALAR_SYNC_KEYS,
  ...STRING_SET_SYNC_KEYS,
]);

const VALID_OPERATIONS = new Set<string>(["upsert", "delete", "set"]);

interface SyncMeta {
  revision: number;
  serverTime: string;
  lastDeviceId: string;
  lastUserId: string;
  resetEpoch: number;
  oldestDeltaRevision: number;
  recentIdempotencyKeys: string[];
}

interface IncomingDeltaChange {
  changeId?: string;
  deviceId?: string;
  entityType?: string;
  entityId?: string;
  operation?: string;
  payload?: any;
  timestamp?: string;
}

interface DeltaLogEntry {
  revision: number;
  changeId: string;
  deviceId: string;
  entityType: string;
  entityId: string;
  operation: "upsert" | "delete" | "set";
  payload?: any;
  timestamp: string;
}

interface DeltaLogState {
  oldestRevision: number;
  latestRevision: number;
  resetEpoch: number;
  recentChangeIds: string[];
  entries: DeltaLogEntry[];
}

interface SyncRequestBody {
  mode?: string;
  deviceId?: string;
  idempotencyKey?: string;
  baseRevision?: string | null;
  clientResetEpoch?: number;
  state?: Record<string, any>;
  changes?: IncomingDeltaChange[];
  rpcName?: string;
  rpcArgs?: Record<string, any>;
  userId?: string;
  email?: string;
}

function getEnv(name: string): string {
  return String(process.env[name] || "").trim();
}

function getSupabaseConfig(): { url: string; anonKey: string } {
  const url = (getEnv("SUPABASE_URL") || getEnv("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const anonKey =
    getEnv("SUPABASE_ANON_KEY") ||
    getEnv("VITE_SUPABASE_ANON_KEY") ||
    getEnv("VITE_SUPABASE_PUBLISHABLE_KEY");
  return { url, anonKey };
}

function isAllowedOrigin(origin: string, host: string): boolean {
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.host === host) return true;
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === "jupa-sep.vercel.app" || hostname.endsWith(".jupa-sep.vercel.app")) {
      return true;
    }
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".local")) {
      return true;
    }
    if (hostname.startsWith("192.168.") || hostname.startsWith("10.")) {
      return true;
    }
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function setCorsHeaders(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = String(req.headers.origin || "").trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").trim();
  if (origin && !isAllowedOrigin(origin, host)) {
    return false;
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Authorization, Content-Type, X-Device-Id, X-Idempotency-Key",
  );
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("X-Content-Type-Options", "nosniff");
  return true;
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, any>) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function extractBearerToken(req: IncomingMessage): string {
  const auth = String(req.headers.authorization || "").trim();
  if (!auth.toLowerCase().startsWith("bearer ")) return "";
  return auth.slice(7).trim();
}

async function readJsonBody(req: IncomingMessage): Promise<SyncRequestBody> {
  const rawBody = (req as any).body;
  if (rawBody && typeof rawBody === "object" && !Buffer.isBuffer(rawBody)) {
    return rawBody as SyncRequestBody;
  }
  if (typeof rawBody === "string" && rawBody.trim()) {
    return JSON.parse(rawBody) as SyncRequestBody;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("PAYLOAD_TOO_LARGE");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as SyncRequestBody;
}

function buildSupabaseHeaders(anonKey: string, bearer: string, extra?: Record<string, string>) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${bearer}`,
    "Content-Type": "application/json",
    ...(extra || {}),
  };
}

function sanitizeId(value: unknown, maxLen = 128): string {
  return String(value || "")
    .replace(/[^a-zA-Z0-9._:-]/g, "")
    .slice(0, maxLen);
}

function sanitizeEntityPayload(entityType: string, payload: any): any {
  if (!payload || typeof payload !== "object") return payload;
  if (entityType === "users") {
    const {
      password: _password,
      password_hash: _passwordHash,
      hashed_password: _hashedPassword,
      access_token: _accessToken,
      refresh_token: _refreshToken,
      ...safe
    } = payload;
    return safe;
  }
  return payload;
}

async function verifySupabaseUser(
  url: string,
  anonKey: string,
  bearer: string,
): Promise<{ id: string; email?: string } | null> {
  try {
    const resp = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      headers: buildSupabaseHeaders(anonKey, bearer),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as any;
    if (!data?.id) return null;
    return { id: String(data.id), email: data.email ? String(data.email) : undefined };
  } catch {
    return null;
  }
}

interface ActorProfile {
  exists: boolean;
  isActive: boolean;
  isAdmin: boolean;
  role: string;
  permissions: Record<string, any>;
}

function hasPerm(perms: Record<string, any>, key: string): boolean {
  const val = perms?.[key];
  return val === true || val === "true";
}

async function loadActorProfile(
  url: string,
  anonKey: string,
  bearer: string,
  userId: string,
): Promise<ActorProfile> {
  const denied: ActorProfile = {
    exists: false,
    isActive: false,
    isAdmin: false,
    role: "",
    permissions: {},
  };
  try {
    const qs = new URLSearchParams({
      id: `eq.${userId}`,
      select: "id,role,permissions,is_active",
    });
    let resp = await fetch(`${url}/rest/v1/profiles?${qs.toString()}`, {
      method: "GET",
      headers: buildSupabaseHeaders(anonKey, bearer),
    });
    if (!resp.ok && resp.status === 400) {
      // Legacy schema fallback when `is_active` column is absent
      const fallbackQs = new URLSearchParams({
        id: `eq.${userId}`,
        select: "id,role,permissions",
      });
      resp = await fetch(`${url}/rest/v1/profiles?${fallbackQs.toString()}`, {
        method: "GET",
        headers: buildSupabaseHeaders(anonKey, bearer),
      });
    }
    if (!resp.ok) return denied;
    const rows = (await resp.json()) as any[];
    const profile = Array.isArray(rows) ? rows[0] : null;
    if (!profile) return denied;
    const isActive = profile.is_active !== false;
    const role = String(profile.role || "").toLowerCase().trim();
    const permissions =
      profile.permissions && typeof profile.permissions === "object" && !Array.isArray(profile.permissions)
        ? (profile.permissions as Record<string, any>)
        : {};
    const isAdmin =
      isActive && (ADMIN_ROLES.has(role) || hasPerm(permissions, "super_admin_full_access"));
    return { exists: true, isActive, isAdmin, role, permissions };
  } catch {
    return denied;
  }
}

async function isAdminUser(
  url: string,
  anonKey: string,
  bearer: string,
  userId: string,
): Promise<boolean> {
  const actor = await loadActorProfile(url, anonKey, bearer, userId);
  return actor.exists && actor.isActive && actor.isAdmin;
}

/**
 * Exact mirror of PostgreSQL `apply_erp_sync_deltas` authorization matrix.
 * Enforces permissions on BOTH upsert/set AND delete operations.
 */
function evaluateDeltaAuthorization(
  actor: ActorProfile,
  entityType: string,
  operation: "upsert" | "delete" | "set",
): string | null {
  if (!actor.exists || !actor.isActive) {
    return "inactive-or-missing-profile";
  }
  if (entityType === "auditLogs" && operation === "delete") {
    return "operation-not-allowed";
  }
  if (actor.isAdmin) {
    return null;
  }
  const p = actor.permissions;

  if (ADMIN_ONLY_ENTITIES.has(entityType)) {
    return "admin-required-for-identity-or-security-change";
  }
  if (
    operation === "delete" &&
    (PROTECTED_MASTER_COLLECTIONS.has(entityType) ||
      entityType === "journalEntries" ||
      entityType === "deletedJournalEntries")
  ) {
    return "admin-required-for-master-deletion";
  }
  if (entityType === "deletedEmployeeIds") {
    return "admin-required-for-master-deletion";
  }
  if (entityType === "employees") {
    return hasPerm(p, "hr") || hasPerm(p, "hr_manage_payroll_loans")
      ? null
      : "permission-required:hr";
  }
  if (entityType === "attendance") {
    return hasPerm(p, "hr") || hasPerm(p, "hr_view_attendance") || hasPerm(p, "hr_manage_payroll_loans")
      ? null
      : "permission-required:hr";
  }
  if (entityType === "loans" || entityType === "payrolls") {
    return hasPerm(p, "hr") || hasPerm(p, "hr_manage_payroll_loans")
      ? null
      : "permission-required:hr_manage_payroll_loans";
  }
  if (entityType === "accounts") {
    return hasPerm(p, "accounting") ||
      hasPerm(p, "accounting_post_journal") ||
      hasPerm(p, "accounting_lock_period") ||
      hasPerm(p, "journal_approval")
      ? null
      : "permission-required:accounting";
  }
  if (entityType === "treasuries") {
    return hasPerm(p, "treasury") ||
      hasPerm(p, "treasury_open_close") ||
      hasPerm(p, "treasury_transfer_reconcile")
      ? null
      : "permission-required:treasury";
  }
  if (entityType === "suppliers") {
    return hasPerm(p, "purchasing") ||
      hasPerm(p, "purchasing_add_invoice") ||
      hasPerm(p, "purchasing_returns")
      ? null
      : "permission-required:purchasing";
  }
  if (
    entityType === "vouchers" ||
    entityType === "customVoucherCategories" ||
    entityType === "treasuryTransactions" ||
    entityType === "employeeCustodies"
  ) {
    if (operation === "delete") {
      return hasPerm(p, "treasury_transfer_reconcile") ||
        hasPerm(p, "expense_approval") ||
        hasPerm(p, "revenue_approval")
        ? null
        : "permission-required:treasury-approval";
    }
    return hasPerm(p, "treasury") ||
      hasPerm(p, "treasury_open_close") ||
      hasPerm(p, "treasury_transfer_reconcile") ||
      hasPerm(p, "accounting") ||
      hasPerm(p, "accounting_post_journal") ||
      hasPerm(p, "expense_approval") ||
      hasPerm(p, "revenue_approval") ||
      hasPerm(p, "mall_garden_finance")
      ? null
      : "permission-required:treasury-or-accounting";
  }
  if (entityType === "journalEntries" || entityType === "deletedJournalEntries") {
    return hasPerm(p, "accounting") ||
      hasPerm(p, "accounting_post_journal") ||
      hasPerm(p, "journal_approval") ||
      hasPerm(p, "treasury") ||
      hasPerm(p, "treasury_open_close") ||
      hasPerm(p, "treasury_transfer_reconcile") ||
      hasPerm(p, "mall_garden_finance")
      ? null
      : "permission-required:accounting";
  }
  if (
    entityType === "mallShops" ||
    entityType === "mallPayments" ||
    entityType === "mallGardenRevenues" ||
    entityType === "mallGardenExpenses" ||
    entityType === "mallTerminatedContractsArchive"
  ) {
    return hasPerm(p, "mall_manage_shops") ||
      hasPerm(p, "mall_garden_finance") ||
      hasPerm(p, "treasury") ||
      hasPerm(p, "treasury_open_close") ||
      hasPerm(p, "accounting")
      ? null
      : "permission-required:mall";
  }
  return null;
}

/**
 * Narrow JSON-path projection so revision checks transfer ~200 bytes from Supabase
 * instead of the entire multi-megabyte `global_erp_state` JSONB blob.
 */
async function fetchGlobalStateMetadata(
  url: string,
  anonKey: string,
  bearer: string,
): Promise<{
  exists: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  revision: number;
  resetEpoch: number;
  oldestDeltaRevision: number;
  error?: string;
}> {
  const qs = new URLSearchParams({
    id: `eq.${GLOBAL_ROW_ID}`,
    select:
      "id,updated_at,updated_by,syncMeta:state->_syncMeta,resetEpoch:state->productionResetEpoch",
  });
  const resp = await fetch(`${url}/rest/v1/erp_store_state?${qs.toString()}`, {
    method: "GET",
    headers: buildSupabaseHeaders(anonKey, bearer),
  });
  if (!resp.ok) {
    return {
      exists: false,
      updatedAt: null,
      updatedBy: null,
      revision: 0,
      resetEpoch: 0,
      oldestDeltaRevision: 0,
      error: `CLOUD_META_${resp.status}`,
    };
  }
  const rows = (await resp.json()) as any[];
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) {
    return {
      exists: false,
      updatedAt: null,
      updatedBy: null,
      revision: 0,
      resetEpoch: 0,
      oldestDeltaRevision: 0,
    };
  }
  const meta = row.syncMeta && typeof row.syncMeta === "object" ? row.syncMeta : {};
  return {
    exists: true,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    revision: Number.isFinite(Number(meta.revision)) ? Math.max(0, Number(meta.revision)) : 0,
    resetEpoch: Number.isFinite(Number(row.resetEpoch)) ? Math.max(0, Number(row.resetEpoch)) : 0,
    oldestDeltaRevision: Number.isFinite(Number(meta.oldestDeltaRevision))
      ? Math.max(0, Number(meta.oldestDeltaRevision))
      : 0,
  };
}

async function fetchGlobalStateRow(
  url: string,
  anonKey: string,
  bearer: string,
): Promise<{
  exists: boolean;
  row: { id: string; state: Record<string, any>; updated_at: string; updated_by?: string | null } | null;
  error?: string;
}> {
  const qs = new URLSearchParams({
    id: `eq.${GLOBAL_ROW_ID}`,
    select: "id,state,updated_at,updated_by",
  });
  const resp = await fetch(`${url}/rest/v1/erp_store_state?${qs.toString()}`, {
    method: "GET",
    headers: buildSupabaseHeaders(anonKey, bearer),
  });
  if (!resp.ok) {
    return { exists: false, row: null, error: `CLOUD_READ_${resp.status}` };
  }
  const rows = (await resp.json()) as any[];
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) return { exists: false, row: null };
  return { exists: true, row };
}

async function fetchDeltaLogRow(
  url: string,
  anonKey: string,
  bearer: string,
): Promise<{
  exists: boolean;
  updatedAt: string | null;
  log: DeltaLogState;
  error?: string;
}> {
  const empty: DeltaLogState = {
    oldestRevision: 0,
    latestRevision: 0,
    resetEpoch: 0,
    recentChangeIds: [],
    entries: [],
  };
  const qs = new URLSearchParams({
    id: `eq.${DELTA_LOG_ROW_ID}`,
    select: "id,state,updated_at",
  });
  const resp = await fetch(`${url}/rest/v1/erp_store_state?${qs.toString()}`, {
    method: "GET",
    headers: buildSupabaseHeaders(anonKey, bearer),
  });
  if (!resp.ok) {
    return { exists: false, updatedAt: null, log: empty, error: `DELTA_LOG_READ_${resp.status}` };
  }
  const rows = (await resp.json()) as any[];
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || !row.state || typeof row.state !== "object") {
    return { exists: false, updatedAt: null, log: empty };
  }
  const raw = row.state;
  const entries = Array.isArray(raw.entries) ? (raw.entries as DeltaLogEntry[]) : [];
  const recentChangeIds = Array.isArray(raw.recentChangeIds)
    ? raw.recentChangeIds.filter((k: unknown) => typeof k === "string" && k.trim()).slice(-MAX_IDEMPOTENCY_KEYS)
    : [];
  return {
    exists: true,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    log: {
      oldestRevision: Number.isFinite(Number(raw.oldestRevision)) ? Math.max(0, Number(raw.oldestRevision)) : 0,
      latestRevision: Number.isFinite(Number(raw.latestRevision)) ? Math.max(0, Number(raw.latestRevision)) : 0,
      resetEpoch: Number.isFinite(Number(raw.resetEpoch)) ? Math.max(0, Number(raw.resetEpoch)) : 0,
      recentChangeIds,
      entries,
    },
  };
}

async function callSupabaseRpc(
  url: string,
  anonKey: string,
  bearer: string,
  fnName: string,
  args: Record<string, any>,
): Promise<{ ok: boolean; rpcUnavailable?: boolean; status: number; data?: any; error?: string }> {
  try {
    const resp = await fetch(`${url}/rest/v1/rpc/${fnName}`, {
      method: "POST",
      headers: buildSupabaseHeaders(anonKey, bearer),
      body: JSON.stringify(args),
    });
    const text = await resp.text().catch(() => "");
    if (!resp.ok) {
      const rpcUnavailable =
        resp.status === 404 || text.includes("PGRST202") || text.includes("Could not find the function");
      return {
        ok: false,
        rpcUnavailable,
        status: resp.status,
        error: text.slice(0, 240) || `RPC_${fnName}_${resp.status}`,
      };
    }
    const data = text ? JSON.parse(text) : null;
    return { ok: true, status: resp.status, data };
  } catch (err: any) {
    return {
      ok: false,
      status: 502,
      error: String(err?.message || `RPC_${fnName}_NETWORK_ERROR`),
    };
  }
}

async function saveDeltaLogRow(
  url: string,
  anonKey: string,
  bearer: string,
  exists: boolean,
  nextLog: DeltaLogState,
  serverTime: string,
  updatedBy: string,
): Promise<{ ok: boolean; status: number; error?: string }> {
  const payload = {
    state: nextLog,
    updated_at: serverTime,
    updated_by: updatedBy,
  };
  try {
    let resp: Response;
    if (exists) {
      const qs = new URLSearchParams({ id: `eq.${DELTA_LOG_ROW_ID}` });
      resp = await fetch(`${url}/rest/v1/erp_store_state?${qs.toString()}`, {
        method: "PATCH",
        headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=minimal" }),
        body: JSON.stringify(payload),
      });
    } else {
      resp = await fetch(`${url}/rest/v1/erp_store_state`, {
        method: "POST",
        headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=minimal" }),
        body: JSON.stringify({ id: DELTA_LOG_ROW_ID, ...payload }),
      });
    }
    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return {
        ok: false,
        status: resp.status,
        error: errText.slice(0, 240) || `DELTA_LOG_WRITE_${resp.status}`,
      };
    }
    return { ok: true, status: resp.status };
  } catch (err: any) {
    return {
      ok: false,
      status: 502,
      error: String(err?.message || "DELTA_LOG_WRITE_NETWORK_ERROR"),
    };
  }
}

function readSyncMeta(state: Record<string, any> | null | undefined): SyncMeta {
  const raw = state?._syncMeta && typeof state._syncMeta === "object" ? state._syncMeta : {};
  const recent = Array.isArray(raw.recentIdempotencyKeys)
    ? raw.recentIdempotencyKeys
        .filter((k: unknown) => typeof k === "string" && k.trim())
        .slice(-MAX_IDEMPOTENCY_KEYS)
    : [];
  return {
    revision: Number.isFinite(Number(raw.revision)) ? Math.max(0, Number(raw.revision)) : 0,
    serverTime: typeof raw.serverTime === "string" ? raw.serverTime : "",
    lastDeviceId: typeof raw.lastDeviceId === "string" ? raw.lastDeviceId : "",
    lastUserId: typeof raw.lastUserId === "string" ? raw.lastUserId : "",
    resetEpoch: Number.isFinite(Number(state?.productionResetEpoch))
      ? Math.max(0, Number(state?.productionResetEpoch))
      : 0,
    oldestDeltaRevision: Number.isFinite(Number(raw.oldestDeltaRevision))
      ? Math.max(0, Number(raw.oldestDeltaRevision))
      : 0,
    recentIdempotencyKeys: recent,
  };
}

function hasNewMasterTombstones(
  existingState: Record<string, any>,
  incomingState: Record<string, any>,
): boolean {
  const prevDel =
    existingState?.deletedEntities && typeof existingState.deletedEntities === "object"
      ? existingState.deletedEntities
      : {};
  const nextDel =
    incomingState?.deletedEntities && typeof incomingState.deletedEntities === "object"
      ? incomingState.deletedEntities
      : {};

  for (const collection of PROTECTED_MASTER_COLLECTIONS) {
    const prevIds = prevDel[collection] && typeof prevDel[collection] === "object" ? prevDel[collection] : {};
    const nextIds = nextDel[collection] && typeof nextDel[collection] === "object" ? nextDel[collection] : {};
    for (const [id, ts] of Object.entries(nextIds)) {
      const nextTs = Number(ts || 0);
      const prevTs = Number(prevIds[id] || 0);
      if (nextTs > 0 && prevTs <= 0) {
        return true;
      }
    }
  }
  return false;
}

function hasUnexpectedCollectionShrink(
  existingState: Record<string, any>,
  incomingState: Record<string, any>,
): string | null {
  for (const collection of PROTECTED_MASTER_COLLECTIONS) {
    const prevList = Array.isArray(existingState?.[collection]) ? existingState[collection] : [];
    const nextList = Array.isArray(incomingState?.[collection]) ? incomingState[collection] : [];
    if (prevList.length > 0 && nextList.length === 0) {
      return collection;
    }
  }
  return null;
}

function syncRecordTimestampMs(item: any): number {
  if (!item || typeof item !== "object") return 0;
  // A verified restore watermark must outrank the original business date on old EXE copies.
  for (const key of ["_syncRestoreAt", "updated_at_ms", "_updatedAt"]) {
    const numeric = Number(item[key] || 0);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
  }
  for (const key of ["updated_at", "settled_at", "created_at", "modified_at", "timestamp", "date"]) {
    const raw = item[key];
    if (raw === undefined || raw === null || raw === "") continue;
    const parsed = Date.parse(String(raw));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

function applySingleChangeToState(
  state: Record<string, any>,
  change: {
    entityType: string;
    entityId: string;
    operation: "upsert" | "delete" | "set";
    payload?: any;
  },
  serverTs: number,
): void {
  const { entityType, entityId, operation } = change;
  const payload = sanitizeEntityPayload(entityType, change.payload);

  if (SCALAR_SYNC_KEYS.has(entityType)) {
    if (operation === "delete") {
      state[entityType] = null;
    } else {
      state[entityType] = payload ?? null;
    }
    return;
  }

  if (STRING_SET_SYNC_KEYS.has(entityType)) {
    const currentSet = new Set<string>(
      Array.isArray(state[entityType])
        ? state[entityType].map((v: any) => String(v || "")).filter(Boolean)
        : [],
    );
    if (Array.isArray(payload)) {
      for (const v of payload) {
        const clean = String(v || "").trim();
        if (clean) currentSet.add(clean);
      }
    }
    state[entityType] = Array.from(currentSet).sort();
    return;
  }

  if (MAP_SYNC_KEYS.has(entityType)) {
    const currentMap =
      state[entityType] && typeof state[entityType] === "object" && !Array.isArray(state[entityType])
        ? { ...state[entityType] }
        : {};
    if (operation === "delete") {
      delete currentMap[entityId];
    } else if (payload !== undefined) {
      currentMap[entityId] = payload;
    }
    state[entityType] = currentMap;
    return;
  }

  const idField = ARRAY_COLLECTION_ID_FIELDS[entityType];
  if (!idField) return;

  const list = Array.isArray(state[entityType]) ? [...state[entityType]] : [];
  const deletedEntities =
    state.deletedEntities && typeof state.deletedEntities === "object"
      ? { ...state.deletedEntities }
      : {};
  const colDeleted =
    deletedEntities[entityType] && typeof deletedEntities[entityType] === "object"
      ? { ...deletedEntities[entityType] }
      : {};

  if (operation === "delete") {
    const deletedAt = Number(payload?.deletedAt || serverTs);
    colDeleted[entityId] = Math.max(Number(colDeleted[entityId] || 0), deletedAt);
    deletedEntities[entityType] = colDeleted;
    state.deletedEntities = deletedEntities;
    state[entityType] = list.filter((item) => {
      const recId = String(item?.[idField] ?? item?.id ?? item?.code ?? item?.username ?? "");
      return recId !== entityId;
    });
    return;
  }

  // Upsert: never resurrect a record whose tombstone is newer than the incoming record
  const existingTombstoneTs = Number(colDeleted[entityId] || 0);
  const incomingUpdatedAt = Number(payload?.updated_at_ms || payload?._updatedAt || 0);
  if (existingTombstoneTs > 0 && incomingUpdatedAt > 0 && incomingUpdatedAt <= existingTombstoneTs) {
    return;
  }

  const idx = list.findIndex((item) => {
    const recId = String(item?.[idField] ?? item?.id ?? item?.code ?? item?.username ?? "");
    return recId === entityId;
  });
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...(payload && typeof payload === "object" ? payload : {}) };
  } else if (payload && typeof payload === "object") {
    list.push(payload);
  }
  state[entityType] = list;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!setCorsHeaders(req, res)) {
    console.warn("[SyncGateway] Blocked request from disallowed origin");
    sendJson(res, 403, { ok: false, error: "origin-not-allowed" });
    return;
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "GET" && req.method !== "POST") {
    sendJson(res, 405, { ok: false, error: "method-not-allowed" });
    return;
  }

  const { url: supabaseUrl, anonKey } = getSupabaseConfig();
  if (!supabaseUrl || !anonKey) {
    sendJson(res, 503, { ok: false, error: "sync-gateway-unconfigured" });
    return;
  }

  const bearer = extractBearerToken(req);
  if (!bearer) {
    sendJson(res, 401, { ok: false, error: "missing-auth-token" });
    return;
  }

  const user = await verifySupabaseUser(supabaseUrl, anonKey, bearer);
  if (!user) {
    console.warn("[SyncGateway] Rejected invalid auth token");
    sendJson(res, 401, { ok: false, error: "invalid-auth-token" });
    return;
  }

  const serverTime = new Date().toISOString();

  // =========================================================================
  // GET: check (lightweight) | delta (paginated) | bootstrap (one-time)
  // =========================================================================
  if (req.method === "GET") {
    const reqUrl = new URL(req.url || "/api/sync", "https://jupa-sep.vercel.app");
    const mode = String(reqUrl.searchParams.get("mode") || "").trim().toLowerCase();

    // User/profile reads are also proxied through Vercel. Supabase RLS still
    // evaluates the caller's original Bearer JWT; the client never queries PostgREST.
    if (mode === "profile" || mode === "profiles") {
      const userId = String(reqUrl.searchParams.get("userId") || "").trim();
      if (mode === "profile" && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
        sendJson(res, 400, { ok: false, error: "invalid-profile-user-id", serverTime });
        return;
      }
      const profileQuery = new URLSearchParams({
        select: "*",
        order: "created_at.asc",
      });
      if (mode === "profile") {
        profileQuery.set("id", `eq.${userId}`);
        profileQuery.set("limit", "1");
      }
      try {
        const profileResp = await fetch(`${supabaseUrl}/rest/v1/profiles?${profileQuery.toString()}`, {
          method: "GET",
          headers: buildSupabaseHeaders(anonKey, bearer),
        });
        const profileText = await profileResp.text().catch(() => "");
        if (!profileResp.ok) {
          console.error("[SyncGateway] Profile read failed:", profileText.slice(0, 240));
          sendJson(res, 502, {
            ok: false,
            error: `PROFILE_READ_${profileResp.status}`,
            serverTime,
          });
          return;
        }
        const rows = profileText ? JSON.parse(profileText) : [];
        sendJson(res, 200, {
          ok: true,
          data: Array.isArray(rows) ? rows : [],
          serverTime,
        });
      } catch (error: any) {
        console.error("[SyncGateway] Profile read exception:", error?.message || error);
        sendJson(res, 502, { ok: false, error: "profile-read-failed", serverTime });
      }
      return;
    }

    // 1. Lightweight revision check (< 300 bytes from Supabase)
    if (mode === "check") {
      const sinceRevRaw = reqUrl.searchParams.get("sinceRevision");
      const sinceRevision = sinceRevRaw !== null ? Number(sinceRevRaw) : null;
      const sinceEpochRaw = reqUrl.searchParams.get("sinceEpoch");
      const sinceEpoch = sinceEpochRaw !== null ? Number(sinceEpochRaw) : null;

      // Prefer database-side metadata RPC (transfers ~180 bytes only)
      const metaRpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, "get_erp_sync_meta", {});
      let meta: Awaited<ReturnType<typeof fetchGlobalStateMetadata>>;
      if (metaRpc.ok && metaRpc.data && typeof metaRpc.data === "object") {
        meta = {
          exists: Boolean(metaRpc.data.exists),
          updatedAt: metaRpc.data.updatedAt ? String(metaRpc.data.updatedAt) : null,
          updatedBy: null,
          revision: Number.isFinite(Number(metaRpc.data.revision))
            ? Math.max(0, Number(metaRpc.data.revision))
            : 0,
          resetEpoch: Number.isFinite(Number(metaRpc.data.resetEpoch))
            ? Math.max(0, Number(metaRpc.data.resetEpoch))
            : 0,
          oldestDeltaRevision: Number.isFinite(Number(metaRpc.data.oldestDeltaRevision))
            ? Math.max(0, Number(metaRpc.data.oldestDeltaRevision))
            : 0,
        };
      } else if (metaRpc.rpcUnavailable) {
        meta = await fetchGlobalStateMetadata(supabaseUrl, anonKey, bearer);
      } else {
        console.error("[SyncGateway] Metadata RPC failed:", metaRpc.error);
        sendJson(res, 502, { ok: false, error: metaRpc.error || "CLOUD_META_RPC_FAILED", serverTime });
        return;
      }
      if (meta.error) {
        console.error("[SyncGateway] Metadata check failed:", meta.error);
        sendJson(res, 502, { ok: false, error: meta.error, serverTime });
        return;
      }

      if (!meta.exists) {
        sendJson(res, 200, {
          ok: true,
          exists: false,
          upToDate: true,
          needsBootstrap: false,
          revision: 0,
          oldestDeltaRevision: 0,
          resetEpoch: 0,
          serverTime,
          updatedAt: null,
        });
        return;
      }

      const epochChanged = sinceEpoch !== null && sinceEpoch < meta.resetEpoch;
      const needsBootstrap =
        epochChanged ||
        (sinceRevision !== null &&
          sinceRevision > 0 &&
          meta.oldestDeltaRevision > 0 &&
          sinceRevision < meta.oldestDeltaRevision - 1);
      const upToDate =
        !epochChanged &&
        sinceRevision !== null &&
        Number.isFinite(sinceRevision) &&
        sinceRevision >= meta.revision;

      sendJson(res, 200, {
        ok: true,
        exists: true,
        upToDate,
        needsBootstrap,
        revision: meta.revision,
        oldestDeltaRevision: meta.oldestDeltaRevision,
        resetEpoch: meta.resetEpoch,
        serverTime,
        updatedAt: meta.updatedAt,
      });
      return;
    }

    // 2. Paginated incremental delta download
    if (mode === "delta") {
      const cursor = Math.max(0, Number(reqUrl.searchParams.get("cursor") || 0));
      const limit = Math.min(200, Math.max(1, Number(reqUrl.searchParams.get("limit") || 100)));
      const sinceEpochRaw = reqUrl.searchParams.get("sinceEpoch");
      const sinceEpoch = sinceEpochRaw !== null ? Number(sinceEpochRaw) : null;

      // Prefer database-side paginated delta RPC so only the requested page leaves PostgreSQL
      const deltaRpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, "read_erp_sync_deltas", {
        p_cursor: cursor,
        p_limit: limit,
        p_since_epoch: sinceEpoch !== null && Number.isFinite(sinceEpoch) ? sinceEpoch : null,
      });
      if (deltaRpc.ok && deltaRpc.data && typeof deltaRpc.data === "object") {
        sendJson(res, 200, {
          ...deltaRpc.data,
          ok: true,
          serverTime,
          atomicRpc: true,
        });
        return;
      }
      if (!deltaRpc.rpcUnavailable) {
        console.error("[SyncGateway] Delta read RPC failed:", deltaRpc.error);
        sendJson(res, 502, {
          ok: false,
          error: deltaRpc.error || "CLOUD_DELTA_RPC_FAILED",
          serverTime,
        });
        return;
      }

      const meta = await fetchGlobalStateMetadata(supabaseUrl, anonKey, bearer);
      if (meta.error) {
        console.error("[SyncGateway] Delta meta check failed:", meta.error);
        sendJson(res, 502, { ok: false, error: meta.error, serverTime });
        return;
      }
      if (!meta.exists) {
        sendJson(res, 200, {
          ok: true,
          exists: false,
          requiresBootstrap: false,
          changes: [],
          nextCursor: 0,
          hasMore: false,
          revision: 0,
          resetEpoch: 0,
          serverTime,
          updatedAt: null,
        });
        return;
      }

      // Reset-epoch advance requires a fresh one-time bootstrap
      if (sinceEpoch !== null && sinceEpoch < meta.resetEpoch) {
        sendJson(res, 200, {
          ok: true,
          exists: true,
          requiresBootstrap: true,
          changes: [],
          nextCursor: cursor,
          hasMore: false,
          revision: meta.revision,
          oldestDeltaRevision: meta.oldestDeltaRevision,
          resetEpoch: meta.resetEpoch,
          serverTime,
          updatedAt: meta.updatedAt,
        });
        return;
      }

      // Already up to date -> zero delta-log read needed!
      if (cursor > 0 && cursor >= meta.revision) {
        sendJson(res, 200, {
          ok: true,
          exists: true,
          requiresBootstrap: false,
          changes: [],
          nextCursor: meta.revision,
          hasMore: false,
          revision: meta.revision,
          oldestDeltaRevision: meta.oldestDeltaRevision,
          resetEpoch: meta.resetEpoch,
          serverTime,
          updatedAt: meta.updatedAt,
        });
        return;
      }

      const deltaRow = await fetchDeltaLogRow(supabaseUrl, anonKey, bearer);
      if (deltaRow.error) {
        sendJson(res, 502, { ok: false, error: deltaRow.error, serverTime });
        return;
      }

      // Cursor predates the retained delta window -> caller must do one-time bootstrap
      if (
        !deltaRow.exists ||
        (cursor === 0 && meta.revision > 0 && deltaRow.log.oldestRevision > 1) ||
        (cursor > 0 &&
          deltaRow.log.oldestRevision > 0 &&
          cursor < deltaRow.log.oldestRevision - 1)
      ) {
        sendJson(res, 200, {
          ok: true,
          exists: true,
          requiresBootstrap: true,
          changes: [],
          nextCursor: cursor,
          hasMore: false,
          revision: meta.revision,
          oldestDeltaRevision: deltaRow.log.oldestRevision,
          resetEpoch: meta.resetEpoch,
          serverTime,
          updatedAt: meta.updatedAt,
        });
        return;
      }

      const pending = deltaRow.log.entries
        .filter((entry) => entry && Number(entry.revision) > cursor)
        .sort((a, b) => Number(a.revision) - Number(b.revision));

      const page = pending.slice(0, limit);
      const hasMore = pending.length > limit;
      const nextCursor =
        page.length > 0 ? Number(page[page.length - 1].revision) : Math.max(cursor, meta.revision);

      sendJson(res, 200, {
        ok: true,
        exists: true,
        requiresBootstrap: false,
        changes: page,
        nextCursor,
        hasMore,
        revision: meta.revision,
        oldestDeltaRevision: deltaRow.log.oldestRevision,
        resetEpoch: meta.resetEpoch,
        serverTime,
        updatedAt: meta.updatedAt,
      });
      return;
    }

    // 3. Explicit one-time bootstrap for empty/new EXE devices
    if (mode === "bootstrap") {
      const fetched = await fetchGlobalStateRow(supabaseUrl, anonKey, bearer);
      if (fetched.error) {
        console.error("[SyncGateway] Bootstrap read failed:", fetched.error);
        sendJson(res, 502, { ok: false, error: fetched.error, serverTime });
        return;
      }
      if (!fetched.exists || !fetched.row) {
        sendJson(res, 200, {
          ok: true,
          exists: false,
          serverTime,
          updatedAt: null,
          revision: 0,
          resetEpoch: 0,
          state: null,
        });
        return;
      }
      const meta = readSyncMeta(fetched.row.state);
      sendJson(res, 200, {
        ok: true,
        exists: true,
        serverTime,
        updatedAt: fetched.row.updated_at,
        updatedBy: fetched.row.updated_by || null,
        revision: meta.revision,
        resetEpoch: meta.resetEpoch,
        state: fetched.row.state,
      });
      return;
    }

    // 4. Legacy GET compatibility (checks lightweight metadata FIRST before downloading full row)
    const sinceRevision = reqUrl.searchParams.get("sinceRevision") || "";
    const sinceEpochRaw = reqUrl.searchParams.get("sinceEpoch");
    const sinceEpoch = sinceEpochRaw !== null ? Number(sinceEpochRaw) : null;

    const meta = await fetchGlobalStateMetadata(supabaseUrl, anonKey, bearer);
    if (meta.error) {
      sendJson(res, 502, { ok: false, error: meta.error, serverTime });
      return;
    }
    if (!meta.exists) {
      sendJson(res, 200, {
        ok: true,
        exists: false,
        upToDate: false,
        serverTime,
        updatedAt: null,
        revision: 0,
        resetEpoch: 0,
        state: null,
      });
      return;
    }
    if (
      sinceRevision &&
      sinceRevision === String(meta.updatedAt || "") &&
      (sinceEpoch === null || sinceEpoch === meta.resetEpoch)
    ) {
      sendJson(res, 200, {
        ok: true,
        exists: true,
        upToDate: true,
        serverTime,
        updatedAt: meta.updatedAt,
        revision: meta.revision,
        resetEpoch: meta.resetEpoch,
      });
      return;
    }

    const fetched = await fetchGlobalStateRow(supabaseUrl, anonKey, bearer);
    if (fetched.error) {
      sendJson(res, 502, { ok: false, error: fetched.error, serverTime });
      return;
    }
    const row = fetched.row!;
    const fullMeta = readSyncMeta(row.state);
    sendJson(res, 200, {
      ok: true,
      exists: true,
      upToDate: false,
      serverTime,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by || null,
      revision: fullMeta.revision,
      resetEpoch: fullMeta.resetEpoch,
      state: row.state,
    });
    return;
  }

  // =========================================================================
  // POST: Incremental delta write (preferred) | legacy snapshot write
  // =========================================================================
  let body: SyncRequestBody;
  try {
    body = await readJsonBody(req);
  } catch (err: any) {
    const status = err?.message === "PAYLOAD_TOO_LARGE" ? 413 : 400;
    sendJson(res, status, {
      ok: false,
      error: err?.message === "PAYLOAD_TOO_LARGE" ? "payload-too-large" : "invalid-json",
    });
    return;
  }

  // Managed-user RPCs are allow-listed and executed by Vercel using the
  // caller's JWT. The database functions retain their existing authorization/RLS rules.
  if (body.mode === "user_rpc") {
    const allowedUserRpcs = new Set([
      "upsert_managed_user_profile",
      "create_managed_user_account",
      "update_managed_user_password",
      "delete_managed_user",
      "complete_own_password_reset",
    ]);
    const rpcName = String(body.rpcName || "").trim();
    const rpcArgs =
      body.rpcArgs && typeof body.rpcArgs === "object" && !Array.isArray(body.rpcArgs)
        ? body.rpcArgs
        : null;
    if (!allowedUserRpcs.has(rpcName) || !rpcArgs) {
      sendJson(res, 400, { ok: false, error: "managed-user-rpc-not-allowed", serverTime });
      return;
    }
    const rpcResult = await callSupabaseRpc(supabaseUrl, anonKey, bearer, rpcName, rpcArgs);
    if (!rpcResult.ok) {
      const status = rpcResult.status === 401 || rpcResult.status === 403 ? rpcResult.status : 502;
      console.error("[SyncGateway] Managed-user RPC failed:", rpcName, rpcResult.error);
      sendJson(res, status, {
        ok: false,
        error: rpcResult.error || `MANAGED_USER_RPC_${rpcName}_FAILED`,
        serverTime,
      });
      return;
    }
    sendJson(res, 200, { ok: true, data: rpcResult.data, serverTime });
    return;
  }

  // Profile email changes use the same authenticated PostgREST/RLS request, but
  // the browser sends it only to Vercel rather than contacting Supabase directly.
  if (body.mode === "profile_email") {
    const userId = String(body.userId || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      sendJson(res, 400, { ok: false, error: "invalid-profile-email-update", serverTime });
      return;
    }
    try {
      const profileQuery = new URLSearchParams({
        id: `eq.${userId}`,
        select: "id,email,updated_at",
      });
      const profileResp = await fetch(`${supabaseUrl}/rest/v1/profiles?${profileQuery.toString()}`, {
        method: "PATCH",
        headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=representation" }),
        body: JSON.stringify({ email, updated_at: serverTime }),
      });
      const profileText = await profileResp.text().catch(() => "");
      if (!profileResp.ok) {
        console.error("[SyncGateway] Profile email update failed:", profileText.slice(0, 240));
        sendJson(res, 502, { ok: false, error: `PROFILE_EMAIL_UPDATE_${profileResp.status}`, serverTime });
        return;
      }
      const rows = profileText ? JSON.parse(profileText) : [];
      const updatedProfile = Array.isArray(rows) ? rows[0] || null : null;
      if (!updatedProfile?.id) {
        sendJson(res, 409, { ok: false, error: "profile-email-update-not-confirmed", serverTime });
        return;
      }
      sendJson(res, 200, { ok: true, data: updatedProfile, serverTime });
    } catch (error: any) {
      console.error("[SyncGateway] Profile email update exception:", error?.message || error);
      sendJson(res, 502, { ok: false, error: "profile-email-update-failed", serverTime });
    }
    return;
  }

  const deviceId = sanitizeId(body.deviceId || req.headers["x-device-id"]);
  if (!deviceId) {
    sendJson(res, 400, { ok: false, error: "missing-device-id" });
    return;
  }

  // --- Incremental Delta Mode ---
  if (body.mode === "delta") {
    const incomingChanges = Array.isArray(body.changes) ? body.changes : [];
    if (incomingChanges.length === 0) {
      sendJson(res, 400, { ok: false, error: "empty-delta-changes" });
      return;
    }
    if (incomingChanges.length > MAX_DELTA_BATCH_SIZE) {
      sendJson(res, 413, { ok: false, error: "delta-batch-too-large" });
      return;
    }

    const clientResetEpoch = Number(body.clientResetEpoch ?? 0);
    const parsedNumericBaseRev = (() => {
      if (typeof body.baseRevision === "number" && Number.isFinite(body.baseRevision)) {
        return Math.max(0, Math.floor(body.baseRevision));
      }
      if (typeof body.baseRevision === "string" && /^\d+$/.test(body.baseRevision.trim())) {
        return Math.max(0, Number(body.baseRevision.trim()));
      }
      return null;
    })();

    // Prefer the single-transaction PostgreSQL RPC (never transfers full global_erp_state over HTTP).
    // A newly-added voucher can be rejected by the database uniqueness guard. Because the
    // transaction is atomic, retry the remaining changes without only those duplicate vouchers
    // so one invalid paper reference cannot block unrelated records in the same batch.
    const sanitizeDeltaChanges = (changes: IncomingDeltaChange[]) =>
      changes.map((raw) => ({
        ...raw,
        payload:
          raw?.entityType && raw?.payload !== undefined
            ? sanitizeEntityPayload(String(raw.entityType), raw.payload)
            : raw?.payload,
      }));
    let changesToApply = incomingChanges;
    const duplicateVoucherRejections: Array<{ changeId: string; reason: string }> = [];
    let applyRpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, "apply_erp_sync_deltas", {
      p_device_id: deviceId,
      p_client_reset_epoch: clientResetEpoch,
      p_base_revision: parsedNumericBaseRev,
      p_changes: sanitizeDeltaChanges(changesToApply),
    });

    // Each failed RPC is atomic and writes nothing. Isolate the exact duplicate voucher
    // change(s), then retry the rest. Bound retries by the original batch size.
    for (let attempt = 0; !applyRpc.ok && !applyRpc.rpcUnavailable && attempt < incomingChanges.length; attempt += 1) {
      const applyErrorText = typeof applyRpc.error === "string"
        ? applyRpc.error
        : JSON.stringify(applyRpc.error || "CLOUD_DELTA_APPLY_RPC_FAILED");
      let applyErrorMessage = applyErrorText;
      try {
        const parsedError = JSON.parse(applyErrorText);
        if (parsedError && typeof parsedError === "object") {
          applyErrorMessage = [
            parsedError.message,
            parsedError.details,
            parsedError.hint,
            parsedError.code,
          ].filter(Boolean).join(" ");
        }
      } catch {
        // Some PostgREST/proxy errors are plain text rather than JSON.
      }
      if (!applyErrorMessage.includes("ERP_DUPLICATE_VOUCHER_REFERENCE")) break;

      // Extract from the parsed PostgreSQL message where possible. The fallback also
      // excludes JSON quotes/braces so a JSON-encoded error cannot corrupt the reference.
      const match = applyErrorMessage.match(/ERP_DUPLICATE_VOUCHER_REFERENCE:\\s*([^\\s"'\\]},;]+)/i);
      const duplicateReference = String(match?.[1] || "").trim().toLowerCase();
      const duplicateChanges = changesToApply.filter((change) => {
        if (String(change?.entityType || "") !== "vouchers" || String(change?.operation || "") !== "upsert") {
          return false;
        }
        const reference = String(
          change?.payload?.reference_number ?? change?.payload?.reference ?? "",
        ).trim().toLowerCase();
        return !duplicateReference || reference === duplicateReference;
      });
      if (duplicateChanges.length === 0) break;

      duplicateVoucherRejections.push(
        ...duplicateChanges.map((change) => ({
          changeId: sanitizeId(change?.changeId),
          reason: "duplicate-voucher-reference",
        })),
      );
      const rejectedIds = new Set(duplicateChanges.map((change) => String(change?.changeId || "")));
      changesToApply = changesToApply.filter((change) => !rejectedIds.has(String(change?.changeId || "")));

      if (changesToApply.length === 0) {
        sendJson(res, 200, {
          ok: true,
          conflict: false,
          acceptedChangeIds: [],
          duplicateChangeIds: [],
          rejectedChanges: duplicateVoucherRejections,
          reason: "duplicate-voucher-reference",
          serverTime,
          atomicRpc: true,
        });
        return;
      }

      applyRpc = await callSupabaseRpc(supabaseUrl, anonKey, bearer, "apply_erp_sync_deltas", {
        p_device_id: deviceId,
        p_client_reset_epoch: clientResetEpoch,
        p_base_revision: parsedNumericBaseRev,
        p_changes: sanitizeDeltaChanges(changesToApply),
      });
    }

    if (applyRpc.ok && applyRpc.data && typeof applyRpc.data === "object") {
      const rpcData = applyRpc.data as Record<string, any>;
      const acceptedCount = Array.isArray(rpcData.acceptedChangeIds)
        ? rpcData.acceptedChangeIds.length
        : 0;
      const duplicateCount = Array.isArray(rpcData.duplicateChangeIds)
        ? rpcData.duplicateChangeIds.length
        : 0;
      const conflictCount = Array.isArray(rpcData.conflicts) ? rpcData.conflicts.length : 0;
      const serverRejectedChanges = Array.isArray(rpcData.rejectedChanges) ? rpcData.rejectedChanges : [];
      const rejectedChanges = [...serverRejectedChanges, ...duplicateVoucherRejections];
      const rejectedCount = rejectedChanges.length;
      // Any record-level conflict requires the client to hydrate the current authoritative
      // snapshot before it can acknowledge the stale local outbox item.
      const isConflict = Boolean(rpcData.conflict) || conflictCount > 0;
      const isSyncBusy = rpcData.busy === true || rpcData.reason === "sync-busy";
      const isAllRejected =
        acceptedCount === 0 && duplicateCount === 0 && conflictCount === 0 && rejectedCount > 0;
      const status = isSyncBusy ? 429 : isConflict ? 409 : isAllRejected ? 403 : rpcData.ok ? 200 : 400;
      sendJson(res, status, {
        ...rpcData,
        ok: status === 200,
        conflict: isConflict,
        conflicts: Array.isArray(rpcData.conflicts) ? rpcData.conflicts : [],
        rejectedChanges,
        ...(duplicateVoucherRejections.length > 0 ? { reason: "duplicate-voucher-reference" } : {}),
        serverTime,
        atomicRpc: true,
      });
      return;
    }
    if (!applyRpc.rpcUnavailable) {
      console.error("[SyncGateway] Atomic delta apply RPC failed:", applyRpc.error);
      sendJson(res, applyRpc.status === 409 ? 409 : 502, {
        ok: false,
        conflict: applyRpc.status === 409,
        error: applyRpc.error || "CLOUD_DELTA_APPLY_RPC_FAILED",
        rejectedChanges: duplicateVoucherRejections,
        ...(duplicateVoucherRejections.length > 0 ? { reason: "duplicate-voucher-reference" } : {}),
        serverTime,
      });
      return;
    }

    if (applyRpc.rpcUnavailable && duplicateVoucherRejections.length > 0) {
      // The atomic RPC was available for the original request, so never fall back to a
      // legacy full-state write after isolating a duplicate voucher.
      sendJson(res, 502, {
        ok: false,
        error: applyRpc.error || "CLOUD_DELTA_RPC_UNAVAILABLE_AFTER_VOUCHER_ISOLATION",
        rejectedChanges: duplicateVoucherRejections,
        reason: "duplicate-voucher-reference",
        serverTime,
      });
      return;
    }

    // Pre-migration fallback path (strictly verifies CAS + delta log HTTP responses)
    const [fetched, deltaRow] = await Promise.all([
      fetchGlobalStateRow(supabaseUrl, anonKey, bearer),
      fetchDeltaLogRow(supabaseUrl, anonKey, bearer),
    ]);
    if (fetched.error) {
      sendJson(res, 502, { ok: false, error: fetched.error, serverTime });
      return;
    }
    if (deltaRow.error) {
      sendJson(res, 502, { ok: false, error: deltaRow.error, serverTime });
      return;
    }

    const currentRow = fetched.row;
    const currentMeta = readSyncMeta(currentRow?.state);
    const cloudResetEpoch = currentMeta.resetEpoch;

    // Reset-generation barrier: block stale pre-reset devices without dumping full state
    if (fetched.exists && cloudResetEpoch > 0 && clientResetEpoch < cloudResetEpoch) {
      console.warn(
        `[SyncGateway] Blocked stale-reset-epoch delta from device=${deviceId} client=${clientResetEpoch} cloud=${cloudResetEpoch}`,
      );
      sendJson(res, 409, {
        ok: false,
        conflict: true,
        requiresBootstrap: true,
        reason: "stale-reset-epoch",
        serverTime,
        updatedAt: currentRow?.updated_at || null,
        revision: currentMeta.revision,
        resetEpoch: cloudResetEpoch,
      });
      return;
    }

    // Validate whitelist, operations, idempotency, and server-side RBAC on BOTH upsert/set and delete
    const seenChangeIds = new Set<string>([
      ...currentMeta.recentIdempotencyKeys,
      ...deltaRow.log.recentChangeIds,
    ]);
    const actor = await loadActorProfile(supabaseUrl, anonKey, bearer, user.id);
    const acceptedChanges: Array<{
      changeId: string;
      deviceId: string;
      entityType: string;
      entityId: string;
      operation: "upsert" | "delete" | "set";
      payload?: any;
      timestamp: string;
    }> = [];
    const duplicateChangeIds: string[] = [];
    const rejectedChanges: Array<{ changeId: string; reason: string }> = [];

    for (const raw of incomingChanges) {
      const changeId = sanitizeId(raw?.changeId);
      const entityType = String(raw?.entityType || "").trim();
      const entityId = String(raw?.entityId || "").trim().slice(0, 160);
      const operation = String(raw?.operation || "").trim() as "upsert" | "delete" | "set";

      if (!changeId) {
        rejectedChanges.push({ changeId: "", reason: "missing-change-id" });
        continue;
      }
      if (seenChangeIds.has(changeId)) {
        duplicateChangeIds.push(changeId);
        continue;
      }
      if (!SYNC_ENTITY_WHITELIST.has(entityType)) {
        rejectedChanges.push({ changeId, reason: "entity-type-not-allowed" });
        continue;
      }
      if (!entityId) {
        rejectedChanges.push({ changeId, reason: "missing-entity-id" });
        continue;
      }
      if (!VALID_OPERATIONS.has(operation)) {
        rejectedChanges.push({ changeId, reason: "invalid-operation" });
        continue;
      }
      const authError = evaluateDeltaAuthorization(actor, entityType, operation);
      if (authError) {
        console.warn(
          `[SyncGateway] Blocked unauthorized ${operation} on ${entityType} from user=${user.id} (${authError})`,
        );
        rejectedChanges.push({ changeId, reason: authError });
        continue;
      }
      seenChangeIds.add(changeId);
      acceptedChanges.push({
        changeId,
        deviceId: sanitizeId(raw?.deviceId || deviceId) || deviceId,
        entityType,
        entityId,
        operation,
        ...(raw?.payload !== undefined
          ? { payload: sanitizeEntityPayload(entityType, raw.payload) }
          : {}),
        timestamp: serverTime,
      });
    }

    // Pure idempotent retry or all rejected -> ZERO DB writes!
    if (acceptedChanges.length === 0) {
      const allRejectedOnly = duplicateChangeIds.length === 0 && rejectedChanges.length > 0;
      sendJson(res, allRejectedOnly ? 403 : 200, {
        ok: !allRejectedOnly,
        duplicate: duplicateChangeIds.length > 0,
        acceptedChangeIds: [],
        duplicateChangeIds,
        rejectedChanges,
        revision: currentMeta.revision,
        resetEpoch: cloudResetEpoch,
        serverTime,
        updatedAt: currentRow?.updated_at || serverTime,
      });
      return;
    }

    const baseState: Record<string, any> =
      fetched.exists && currentRow?.state && typeof currentRow.state === "object"
        ? JSON.parse(JSON.stringify(currentRow.state))
        : { productionResetEpoch: Math.max(0, clientResetEpoch) };

    const serverTs = Math.max(Date.now(), Number(baseState._updatedAt || 0) + 1);
    const nextRevisionBase = currentMeta.revision;
    const newLogEntries: DeltaLogEntry[] = [];
    const conflicts: Array<{
      changeId: string;
      entityType: string;
      entityId: string;
      reason: string;
      serverUpdatedAt?: number;
    }> = [];
    const committedChanges: typeof acceptedChanges = [];

    for (let i = 0; i < acceptedChanges.length; i += 1) {
      const chg = acceptedChanges[i];
      // Enforce record-level conflict check when client supplied an older base revision
      const idField = ARRAY_COLLECTION_ID_FIELDS[chg.entityType];
      if (idField && chg.operation === "upsert" && chg.payload && typeof chg.payload === "object") {
        const list = Array.isArray(baseState[chg.entityType]) ? baseState[chg.entityType] : [];
        const existingRec = list.find((item: any) => {
          const recId = String(item?.[idField] ?? item?.id ?? item?.code ?? item?.username ?? "");
          return recId === chg.entityId;
        });
        const delTs = Number(baseState?.deletedEntities?.[chg.entityType]?.[chg.entityId] || 0);
        const incomingTs = syncRecordTimestampMs(chg.payload);
        if (delTs > 0 && (incomingTs <= 0 || incomingTs <= delTs)) {
          conflicts.push({
            changeId: chg.changeId,
            entityType: chg.entityType,
            entityId: chg.entityId,
            reason: "tombstone-newer",
            serverUpdatedAt: delTs,
          });
          continue;
        }
        const existingTs = syncRecordTimestampMs(existingRec);
        const baseRevOlder =
          parsedNumericBaseRev !== null && parsedNumericBaseRev < currentMeta.revision;
        const baseTsOlder =
          typeof body.baseRevision === "string" &&
          body.baseRevision.trim() !== "" &&
          !/^\d+$/.test(body.baseRevision.trim()) &&
          Boolean(currentRow?.updated_at) &&
          body.baseRevision.trim() !== String(currentRow?.updated_at || "");
        if (
          existingTs > 0 &&
          (
            incomingTs <= 0 ||
            incomingTs < existingTs ||
            ((baseRevOlder || baseTsOlder) && incomingTs <= existingTs)
          )
        ) {
          conflicts.push({
            changeId: chg.changeId,
            entityType: chg.entityType,
            entityId: chg.entityId,
            reason: "record-newer-on-server",
            serverUpdatedAt: existingTs,
          });
          continue;
        }
      }

      const entryRev = nextRevisionBase + committedChanges.length + 1;
      applySingleChangeToState(baseState, chg, serverTs);
      committedChanges.push(chg);
      newLogEntries.push({
        revision: entryRev,
        changeId: chg.changeId,
        deviceId: chg.deviceId,
        entityType: chg.entityType,
        entityId: chg.entityId,
        operation: chg.operation,
        ...(chg.payload !== undefined ? { payload: chg.payload } : {}),
        timestamp: serverTime,
      });
    }

    if (committedChanges.length === 0 && conflicts.length > 0) {
      sendJson(res, 409, {
        ok: false,
        conflict: true,
        reason: "record-level-conflict",
        acceptedChangeIds: [],
        duplicateChangeIds,
        conflicts,
        rejectedChanges,
        revision: currentMeta.revision,
        resetEpoch: cloudResetEpoch,
        serverTime,
        updatedAt: currentRow?.updated_at || serverTime,
      });
      return;
    }

    acceptedChanges.length = 0;
    acceptedChanges.push(...committedChanges);

    const finalRevision = nextRevisionBase + acceptedChanges.length;
    const mergedEntries = [...deltaRow.log.entries, ...newLogEntries].slice(-MAX_DELTA_LOG_ENTRIES);
    const oldestDeltaRevision =
      mergedEntries.length > 0 ? Number(mergedEntries[0].revision) : finalRevision;
    const nextRecentIds = [
      ...deltaRow.log.recentChangeIds,
      ...acceptedChanges.map((c) => c.changeId),
    ].slice(-MAX_IDEMPOTENCY_KEYS);
    const nextResetEpoch = Math.max(cloudResetEpoch, clientResetEpoch);

    const nextSyncMeta: SyncMeta = {
      revision: finalRevision,
      serverTime,
      lastDeviceId: deviceId,
      lastUserId: user.id,
      resetEpoch: nextResetEpoch,
      oldestDeltaRevision,
      recentIdempotencyKeys: [
        ...currentMeta.recentIdempotencyKeys,
        ...acceptedChanges.map((c) => c.changeId),
      ].slice(-MAX_IDEMPOTENCY_KEYS),
    };

    baseState.productionResetEpoch = nextResetEpoch;
    baseState._updatedAt = serverTs;
    baseState._syncMeta = nextSyncMeta;

    const updatedBy = user.email || user.id;

    if (fetched.exists && currentRow) {
      const qs = new URLSearchParams({
        id: `eq.${GLOBAL_ROW_ID}`,
        updated_at: `eq.${currentRow.updated_at}`,
        select: "id,updated_at",
      });
      const updateResp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?${qs.toString()}`, {
        method: "PATCH",
        headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=representation" }),
        body: JSON.stringify({
          state: baseState,
          updated_at: serverTime,
          updated_by: updatedBy,
        }),
      });
      if (!updateResp.ok) {
        const errText = await updateResp.text().catch(() => "");
        const conflict =
          updateResp.status === 409 ||
          errText.includes("40001") ||
          errText.includes("ERP_SYNC_STALE_SNAPSHOT_REJECTED");
        if (!conflict) {
          console.error("[SyncGateway] Delta state PATCH failed:", updateResp.status);
        }
        sendJson(res, conflict ? 409 : 502, {
          ok: false,
          conflict,
          reason: errText.slice(0, 200) || `CLOUD_WRITE_${updateResp.status}`,
          serverTime,
        });
        return;
      }
      const updatedRows = (await updateResp.json()) as any[];
      if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
        sendJson(res, 409, {
          ok: false,
          conflict: true,
          reason: "cloud-revision-changed",
          serverTime,
        });
        return;
      }

      // Persist bounded delta log AFTER CAS succeeds and STRICTLY verify HTTP response
      const logResult = await saveDeltaLogRow(
        supabaseUrl,
        anonKey,
        bearer,
        deltaRow.exists,
        {
          oldestRevision: oldestDeltaRevision,
          latestRevision: finalRevision,
          resetEpoch: nextResetEpoch,
          recentChangeIds: nextRecentIds,
          entries: mergedEntries,
        },
        serverTime,
        updatedBy,
      );
      if (!logResult.ok) {
        console.error("[SyncGateway] Delta log PATCH failed:", logResult.error);
        sendJson(res, 502, {
          ok: false,
          error: logResult.error || "DELTA_LOG_WRITE_FAILED",
          reason: "delta-log-append-failed",
          serverTime,
        });
        return;
      }

      sendJson(res, conflicts.length > 0 ? 409 : 200, {
        ok: conflicts.length === 0,
        conflict: conflicts.length > 0,
        reason: conflicts.length > 0 ? "record-level-conflict" : undefined,
        serverTime,
        updatedAt: String(updatedRows[0].updated_at || serverTime),
        revision: finalRevision,
        resetEpoch: nextResetEpoch,
        deviceId,
        acceptedChangeIds: acceptedChanges.map((c) => c.changeId),
        duplicateChangeIds,
        conflicts,
        rejectedChanges,
      });
      return;
    }

    // First-time insert if global_erp_state does not exist yet
    const insertResp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?select=id,updated_at`, {
      method: "POST",
      headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=representation" }),
      body: JSON.stringify({
        id: GLOBAL_ROW_ID,
        state: baseState,
        updated_at: serverTime,
        updated_by: updatedBy,
      }),
    });
    if (!insertResp.ok) {
      const errText = await insertResp.text().catch(() => "");
      const conflict = insertResp.status === 409 || errText.includes("23505");
      sendJson(res, conflict ? 409 : 502, {
        ok: false,
        conflict,
        reason: errText.slice(0, 200) || `CLOUD_INSERT_${insertResp.status}`,
        serverTime,
      });
      return;
    }
    const insertedRows = (await insertResp.json()) as any[];

    const insertLogResult = await saveDeltaLogRow(
      supabaseUrl,
      anonKey,
      bearer,
      deltaRow.exists,
      {
        oldestRevision: oldestDeltaRevision,
        latestRevision: finalRevision,
        resetEpoch: nextResetEpoch,
        recentChangeIds: nextRecentIds,
        entries: mergedEntries,
      },
      serverTime,
      updatedBy,
    );
    if (!insertLogResult.ok) {
      console.error("[SyncGateway] Delta log POST failed:", insertLogResult.error);
      sendJson(res, 502, {
        ok: false,
        error: insertLogResult.error || "DELTA_LOG_WRITE_FAILED",
        reason: "delta-log-append-failed",
        serverTime,
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      serverTime,
      updatedAt: String(insertedRows?.[0]?.updated_at || serverTime),
      revision: finalRevision,
      resetEpoch: nextResetEpoch,
      deviceId,
      acceptedChangeIds: acceptedChanges.map((c) => c.changeId),
      duplicateChangeIds,
      conflicts,
      rejectedChanges,
    });
    return;
  }

  // --- Legacy Full-Snapshot POST (strictly for initial empty-cloud seeding / backward compat) ---
  const idempotencyKey = sanitizeId(body.idempotencyKey || req.headers["x-idempotency-key"]);
  const incomingState = body.state;
  const clientResetEpoch = Number(body.clientResetEpoch ?? incomingState?.productionResetEpoch ?? 0);

  if (!idempotencyKey) {
    sendJson(res, 400, { ok: false, error: "missing-idempotency-key" });
    return;
  }
  if (!incomingState || typeof incomingState !== "object" || Array.isArray(incomingState)) {
    sendJson(res, 400, { ok: false, error: "invalid-state-payload" });
    return;
  }

  const fetched = await fetchGlobalStateRow(supabaseUrl, anonKey, bearer);
  if (fetched.error) {
    sendJson(res, 502, { ok: false, error: fetched.error, serverTime });
    return;
  }

  const currentRow = fetched.row;
  const currentMeta = readSyncMeta(currentRow?.state);
  const cloudResetEpoch = currentMeta.resetEpoch;

  if (currentMeta.recentIdempotencyKeys.includes(idempotencyKey)) {
    sendJson(res, 200, {
      ok: true,
      duplicate: true,
      serverTime,
      updatedAt: currentRow?.updated_at || serverTime,
      revision: currentMeta.revision,
      resetEpoch: cloudResetEpoch,
    });
    return;
  }

  if (fetched.exists) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      requiresDeltaSync: true,
      reason: "full-snapshot-write-disabled",
      message: "Existing ERP data can only be changed through acknowledged incremental deltas.",
      serverTime,
      updatedAt: currentRow?.updated_at || null,
      revision: currentMeta.revision,
      resetEpoch: cloudResetEpoch,
    });
    return;
  }

  if (fetched.exists && cloudResetEpoch > 0 && clientResetEpoch < cloudResetEpoch) {
    console.warn(`[SyncGateway] Blocked stale-reset-epoch legacy push from device=${deviceId}`);
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      reason: "stale-reset-epoch",
      serverTime,
      updatedAt: currentRow?.updated_at || null,
      revision: currentMeta.revision,
      resetEpoch: cloudResetEpoch,
      state: currentRow?.state || null,
    });
    return;
  }

  const isAdvancingEpoch = fetched.exists && clientResetEpoch > cloudResetEpoch;
  const addsMasterTombstone =
    fetched.exists && currentRow?.state
      ? hasNewMasterTombstones(currentRow.state, incomingState)
      : false;

  if (isAdvancingEpoch || addsMasterTombstone) {
    const adminAllowed = await isAdminUser(supabaseUrl, anonKey, bearer, user.id);
    if (!adminAllowed) {
      sendJson(res, 403, {
        ok: false,
        error: isAdvancingEpoch
          ? "admin-required-for-reset-epoch"
          : "admin-required-for-master-deletion",
        serverTime,
        resetEpoch: cloudResetEpoch,
      });
      return;
    }
  }

  if (fetched.exists && currentRow?.state && !isAdvancingEpoch) {
    const shrunk = hasUnexpectedCollectionShrink(currentRow.state, incomingState);
    if (shrunk) {
      sendJson(res, 409, {
        ok: false,
        conflict: true,
        reason: `empty-collection-rejected:${shrunk}`,
        serverTime,
        updatedAt: currentRow.updated_at,
        revision: currentMeta.revision,
        resetEpoch: cloudResetEpoch,
        state: currentRow.state,
      });
      return;
    }
  }

  const baseRevision = typeof body.baseRevision === "string" ? body.baseRevision.trim() : "";
  if (fetched.exists && currentRow && baseRevision !== String(currentRow.updated_at || "")) {
    sendJson(res, 409, {
      ok: false,
      conflict: true,
      reason: "cloud-revision-changed",
      serverTime,
      updatedAt: currentRow.updated_at,
      revision: currentMeta.revision,
      resetEpoch: cloudResetEpoch,
      state: currentRow.state,
    });
    return;
  }

  const nextRevision = currentMeta.revision + 1;
  const nextResetEpoch = Math.max(cloudResetEpoch, clientResetEpoch);
  const nextSyncMeta: SyncMeta = {
    revision: nextRevision,
    serverTime,
    lastDeviceId: deviceId,
    lastUserId: user.id,
    resetEpoch: nextResetEpoch,
    oldestDeltaRevision: isAdvancingEpoch ? nextRevision : currentMeta.oldestDeltaRevision,
    recentIdempotencyKeys: [...currentMeta.recentIdempotencyKeys, idempotencyKey].slice(
      -MAX_IDEMPOTENCY_KEYS,
    ),
  };

  const persistedState = {
    ...incomingState,
    productionResetEpoch: nextResetEpoch,
    _updatedAt: Math.max(Date.now(), Number(currentRow?.state?._updatedAt || 0) + 1),
    _syncMeta: nextSyncMeta,
  };

  const rowPayload = {
    id: GLOBAL_ROW_ID,
    state: persistedState,
    updated_at: serverTime,
    updated_by: user.email || user.id,
  };

  if (fetched.exists && currentRow) {
    const qs = new URLSearchParams({
      id: `eq.${GLOBAL_ROW_ID}`,
      updated_at: `eq.${currentRow.updated_at}`,
      select: "id,updated_at",
    });
    const updateResp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?${qs.toString()}`, {
      method: "PATCH",
      headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=representation" }),
      body: JSON.stringify({
        state: rowPayload.state,
        updated_at: rowPayload.updated_at,
        updated_by: rowPayload.updated_by,
      }),
    });

    if (!updateResp.ok) {
      const errText = await updateResp.text().catch(() => "");
      const conflict =
        updateResp.status === 409 ||
        errText.includes("40001") ||
        errText.includes("ERP_SYNC_STALE_SNAPSHOT_REJECTED");
      sendJson(res, conflict ? 409 : 502, {
        ok: false,
        conflict,
        reason: errText.slice(0, 240) || `CLOUD_WRITE_${updateResp.status}`,
        serverTime,
      });
      return;
    }

    const updatedRows = (await updateResp.json()) as any[];
    if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
      sendJson(res, 409, {
        ok: false,
        conflict: true,
        reason: "cloud-revision-changed",
        serverTime,
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      serverTime,
      updatedAt: String(updatedRows[0].updated_at || serverTime),
      revision: nextRevision,
      resetEpoch: nextResetEpoch,
      deviceId,
      idempotencyKey,
    });
    return;
  }

  const insertResp = await fetch(`${supabaseUrl}/rest/v1/erp_store_state?select=id,updated_at`, {
    method: "POST",
    headers: buildSupabaseHeaders(anonKey, bearer, { Prefer: "return=representation" }),
    body: JSON.stringify(rowPayload),
  });
  if (!insertResp.ok) {
    const errText = await insertResp.text().catch(() => "");
    const conflict = insertResp.status === 409 || errText.includes("23505");
    sendJson(res, conflict ? 409 : 502, {
      ok: false,
      conflict,
      reason: errText.slice(0, 240) || `CLOUD_INSERT_${insertResp.status}`,
      serverTime,
    });
    return;
  }

  const insertedRows = (await insertResp.json()) as any[];
  sendJson(res, 200, {
    ok: true,
    serverTime,
    updatedAt: String(insertedRows?.[0]?.updated_at || serverTime),
    revision: nextRevision,
    resetEpoch: nextResetEpoch,
    deviceId,
    idempotencyKey,
  });
}
