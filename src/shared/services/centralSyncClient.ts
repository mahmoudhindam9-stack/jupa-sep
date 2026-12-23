/**
 * Centralized Multi-Device Incremental Delta Sync Client
 *
 * Routes synchronization traffic from both Web and EXE installations through the
 * centralized Vercel API gateway (`/api/sync` on `https://jupa-sep.vercel.app`),
 * while keeping Supabase as the single persistent database and source of truth.
 *
 * Guarantees:
 * - Stable persistent `deviceId` per installation
 * - Durable persistent delta outbox (`restocash_sync_outbox_v1`) storing ONLY changed records
 * - Record-level change detection via compact hash baseline (missing local records NEVER delete cloud data)
 * - Lightweight revision checks (`mode=check`), paginated delta pulls (`mode=delta`),
 *   one-time empty-device bootstrap (`mode=bootstrap`), and idempotent batched delta pushes
 * - Server-generated timestamps, monotonic numeric revisions, persistent cursor, and `productionResetEpoch`
 */

import {
  SYNC_COLLECTION_REGISTRY,
  SYNC_SCHEMA_VERSION,
  listRegisteredArrayIdFields,
  listRegisteredByKind,
  sanitizeRegisteredPayload,
} from "./syncSchemaRegistry";
import { isHistoricalReferenceTreasuryTx } from "../utils/treasuryReportReconciliation";

export const CENTRAL_SYNC_DEVICE_ID_KEY = "restocash_sync_device_id_v1";
export const CENTRAL_SYNC_PENDING_QUEUE_KEY = "restocash_sync_pending_queue_v1";
export const CENTRAL_SYNC_OUTBOX_KEY = "restocash_sync_outbox_v1";
export const CENTRAL_SYNC_ENTITY_HASHES_KEY = "restocash_sync_entity_hashes_v1";
export const CENTRAL_SYNC_META_KEY = "restocash_sync_server_meta_v1";
export const DEFAULT_PRODUCTION_SYNC_GATEWAY_URL = "https://jupa-sep.vercel.app/api/sync";

const MAX_PENDING_QUEUE_ENTRIES = 50;
const MAX_OUTBOX_ENTRIES = 2000;
const DEFAULT_DELTA_PAGE_LIMIT = 100;
// Keep each transaction small: erp_store_state has a row guard and an audit-history trigger.
// The caller drains the durable outbox in successive acknowledged batches.
const MAX_DELTA_PUSH_BATCH = 25;

export { SYNC_SCHEMA_VERSION };

export const PROTECTED_MASTER_COLLECTIONS = Object.entries(SYNC_COLLECTION_REGISTRY)
  .filter(([, spec]) => spec.kind === "array" && spec.deleteRequiresAdmin)
  .map(([key]) => key);

export const USER_DIRECTORY_ENTITY_TYPES = new Set<string>([
  "users",
  "userPermissions",
  "permissionTiers",
  "employees",
  "deletedEmployeeIds",
  "deletedPermissionTierIds",
  "deletedUsernames",
]);

/**
 * Array collections synced record-by-record with their stable entity ID field.
 * Derived from the single versioned registry in `syncSchemaRegistry.ts`.
 */
export const ARRAY_COLLECTION_ID_FIELDS: Record<string, string> =
  listRegisteredArrayIdFields();

export const MAP_SYNC_KEYS = new Set<string>(listRegisteredByKind("map"));

export const SCALAR_SYNC_KEYS = new Set<string>(listRegisteredByKind("scalar"));

export const STRING_SET_SYNC_KEYS = new Set<string>(listRegisteredByKind("string_set"));

export const SYNC_ENTITY_WHITELIST = new Set<string>(Object.keys(SYNC_COLLECTION_REGISTRY));

export type SyncDeltaOperation = "upsert" | "delete" | "set";

export interface SyncDeltaChange {
  changeId: string;
  deviceId: string;
  entityType: string;
  entityId: string;
  operation: SyncDeltaOperation;
  payload?: any;
  timestamp: string;
  revision?: number;
  attemptCount?: number;
  lastError?: string;
}

export interface PendingSyncQueueEntry {
  idempotencyKey: string;
  deviceId: string;
  baseRevision: string | null;
  clientResetEpoch: number;
  createdAt: string;
  attemptCount: number;
  lastError?: string;
}

export interface ServerSyncMetadata {
  revision: number;
  cursor: number;
  bootstrapped: boolean;
  serverTime: string | null;
  updatedAt: string | null;
  resetEpoch: number;
  lastDeviceId: string | null;
  lastRevisionCheckedAt: string | null;
  /** Local protocol marker; forces one safe snapshot re-merge after older cursor logic. */
  mergeVersion: number;
}

export interface GatewayCheckResponse {
  ok: boolean;
  gatewayUnavailable?: boolean;
  exists?: boolean;
  upToDate?: boolean;
  needsBootstrap?: boolean;
  revision?: number;
  oldestDeltaRevision?: number;
  resetEpoch?: number;
  serverTime?: string;
  updatedAt?: string | null;
  error?: string;
}

export interface GatewayDeltaPullResponse {
  ok: boolean;
  gatewayUnavailable?: boolean;
  exists?: boolean;
  requiresBootstrap?: boolean;
  changes?: SyncDeltaChange[];
  nextCursor?: number;
  hasMore?: boolean;
  revision?: number;
  oldestDeltaRevision?: number;
  resetEpoch?: number;
  serverTime?: string;
  updatedAt?: string | null;
  error?: string;
}

export interface GatewayDeltaPushResponse {
  ok: boolean;
  gatewayUnavailable?: boolean;
  retryable?: boolean;
  duplicate?: boolean;
  conflict?: boolean;
  requiresBootstrap?: boolean;
  reason?: string;
  acceptedChangeIds?: string[];
  duplicateChangeIds?: string[];
  rejectedChanges?: Array<{ changeId: string; reason: string }>;
  conflicts?: Array<{
    changeId: string;
    entityType: string;
    entityId: string;
    reason: string;
    serverUpdatedAt?: number;
  }>;
  revision?: number;
  resetEpoch?: number;
  serverTime?: string;
  updatedAt?: string | null;
  error?: string;
}

export interface GatewayPullResponse {
  ok: boolean;
  gatewayUnavailable?: boolean;
  exists?: boolean;
  upToDate?: boolean;
  serverTime?: string;
  updatedAt?: string | null;
  revision?: number;
  resetEpoch?: number;
  state?: Record<string, any> | null;
  error?: string;
}

export interface GatewayPushResponse {
  ok: boolean;
  gatewayUnavailable?: boolean;
  duplicate?: boolean;
  conflict?: boolean;
  reason?: string;
  serverTime?: string;
  updatedAt?: string | null;
  revision?: number;
  resetEpoch?: number;
  state?: Record<string, any> | null;
  error?: string;
}

export interface SyncMetricsSnapshot {
  requests: number;
  checkRequests: number;
  deltaPullRequests: number;
  deltaPushRequests: number;
  bootstrapRequests: number;
  bytesUploaded: number;
  bytesDownloaded: number;
  dbWrites: number;
  fullSnapshotDownloads: number;
  duplicateOps: number;
  realtimeBroadcastCount: number;
  realtimePayloadBytes: number;
  lastUpdatedAt: string | null;
}

const syncMetrics: SyncMetricsSnapshot = {
  requests: 0,
  checkRequests: 0,
  deltaPullRequests: 0,
  deltaPushRequests: 0,
  bootstrapRequests: 0,
  bytesUploaded: 0,
  bytesDownloaded: 0,
  dbWrites: 0,
  fullSnapshotDownloads: 0,
  duplicateOps: 0,
  realtimeBroadcastCount: 0,
  realtimePayloadBytes: 0,
  lastUpdatedAt: null,
};

function measureUtf8Bytes(input: string): number {
  if (!input) return 0;
  try {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(input).byteLength;
    }
  } catch {
    // fallback below
  }
  return input.length;
}

export function getSyncMetrics(): SyncMetricsSnapshot {
  return { ...syncMetrics };
}

export function resetSyncMetrics(): void {
  syncMetrics.requests = 0;
  syncMetrics.checkRequests = 0;
  syncMetrics.deltaPullRequests = 0;
  syncMetrics.deltaPushRequests = 0;
  syncMetrics.bootstrapRequests = 0;
  syncMetrics.bytesUploaded = 0;
  syncMetrics.bytesDownloaded = 0;
  syncMetrics.dbWrites = 0;
  syncMetrics.fullSnapshotDownloads = 0;
  syncMetrics.duplicateOps = 0;
  syncMetrics.realtimeBroadcastCount = 0;
  syncMetrics.realtimePayloadBytes = 0;
  syncMetrics.lastUpdatedAt = null;
}

export function recordRealtimeBroadcastBytes(payload: Record<string, any> | string): number {
  const raw = typeof payload === "string" ? payload : JSON.stringify(payload || {});
  const bytes = measureUtf8Bytes(raw);
  syncMetrics.realtimeBroadcastCount += 1;
  syncMetrics.realtimePayloadBytes += bytes;
  syncMetrics.lastUpdatedAt = new Date().toISOString();
  return bytes;
}

let testGatewayOverride: string | null = null;

export function setCentralSyncGatewayOverrideForTesting(url: string | null): void {
  testGatewayOverride = url;
}

export function getOrCreateSyncDeviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const existing = window.localStorage.getItem(CENTRAL_SYNC_DEVICE_ID_KEY);
    if (existing && existing.trim().length >= 6) {
      return existing.trim();
    }
    const rand =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const generated = `dev-${rand}`;
    window.localStorage.setItem(CENTRAL_SYNC_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `dev-ephemeral-${Date.now().toString(36)}`;
  }
}

export function generateSyncIdempotencyKey(deviceId?: string): string {
  const cleanDevice = String(deviceId || getOrCreateSyncDeviceId())
    .replace(/[^a-zA-Z0-9._:-]/g, "")
    .slice(0, 32);
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 10);
  return `op-${cleanDevice}-${Date.now().toString(36)}-${rand}`;
}

export function generateSyncChangeId(deviceId?: string): string {
  const cleanDevice = String(deviceId || getOrCreateSyncDeviceId())
    .replace(/[^a-zA-Z0-9._:-]/g, "")
    .slice(0, 24);
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 10)
      : Math.random().toString(36).slice(2, 9);
  return `chg-${cleanDevice}-${Date.now().toString(36)}-${rand}`;
}

export function getServerSyncMetadata(): ServerSyncMetadata {
  const empty: ServerSyncMetadata = {
    revision: 0,
    cursor: 0,
    bootstrapped: false,
    serverTime: null,
    updatedAt: null,
    resetEpoch: 0,
    lastDeviceId: null,
    lastRevisionCheckedAt: null,
    mergeVersion: 0,
  };
  if (typeof window === "undefined") return empty;
  try {
    const raw = window.localStorage.getItem(CENTRAL_SYNC_META_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      revision: Number.isFinite(Number(parsed?.revision)) ? Math.max(0, Number(parsed.revision)) : 0,
      cursor: Number.isFinite(Number(parsed?.cursor)) ? Math.max(0, Number(parsed.cursor)) : 0,
      bootstrapped: Boolean(parsed?.bootstrapped),
      serverTime: typeof parsed?.serverTime === "string" ? parsed.serverTime : null,
      updatedAt: typeof parsed?.updatedAt === "string" ? parsed.updatedAt : null,
      resetEpoch: Number.isFinite(Number(parsed?.resetEpoch))
        ? Math.max(0, Number(parsed.resetEpoch))
        : 0,
      lastDeviceId: typeof parsed?.lastDeviceId === "string" ? parsed.lastDeviceId : null,
      lastRevisionCheckedAt:
        typeof parsed?.lastRevisionCheckedAt === "string" ? parsed.lastRevisionCheckedAt : null,
      mergeVersion: Number.isFinite(Number(parsed?.mergeVersion))
        ? Math.max(0, Number(parsed.mergeVersion))
        : 0,
    };
  } catch {
    return empty;
  }
}

export function saveServerSyncMetadata(meta: Partial<ServerSyncMetadata>): void {
  if (typeof window === "undefined") return;
  try {
    const current = getServerSyncMetadata();
    const next: ServerSyncMetadata = {
      revision:
        meta.revision !== undefined ? Math.max(0, Number(meta.revision) || 0) : current.revision,
      cursor: meta.cursor !== undefined ? Math.max(0, Number(meta.cursor) || 0) : current.cursor,
      bootstrapped: meta.bootstrapped !== undefined ? Boolean(meta.bootstrapped) : current.bootstrapped,
      serverTime: meta.serverTime !== undefined ? meta.serverTime : current.serverTime,
      updatedAt: meta.updatedAt !== undefined ? meta.updatedAt : current.updatedAt,
      resetEpoch:
        meta.resetEpoch !== undefined
          ? Math.max(0, Number(meta.resetEpoch) || 0)
          : current.resetEpoch,
      lastDeviceId: meta.lastDeviceId !== undefined ? meta.lastDeviceId : current.lastDeviceId,
      lastRevisionCheckedAt:
        meta.lastRevisionCheckedAt !== undefined
          ? meta.lastRevisionCheckedAt
          : current.lastRevisionCheckedAt,
      mergeVersion:
        meta.mergeVersion !== undefined
          ? Math.max(0, Number(meta.mergeVersion) || 0)
          : current.mergeVersion,
    };
    window.localStorage.setItem(CENTRAL_SYNC_META_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function getPendingSyncQueue(): PendingSyncQueueEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CENTRAL_SYNC_PENDING_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingSyncQueue(entries: PendingSyncQueueEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(CENTRAL_SYNC_PENDING_QUEUE_KEY);
    } else {
      window.localStorage.setItem(
        CENTRAL_SYNC_PENDING_QUEUE_KEY,
        JSON.stringify(entries.slice(-MAX_PENDING_QUEUE_ENTRIES)),
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function enqueuePendingSyncOp(params: {
  idempotencyKey?: string;
  baseRevision: string | null;
  clientResetEpoch: number;
}): PendingSyncQueueEntry {
  const deviceId = getOrCreateSyncDeviceId();
  const queue = getPendingSyncQueue();
  const idempotencyKey = params.idempotencyKey || generateSyncIdempotencyKey(deviceId);
  const existingIdx = queue.findIndex((entry) => entry.idempotencyKey === idempotencyKey);
  if (existingIdx >= 0) {
    queue[existingIdx] = {
      ...queue[existingIdx],
      baseRevision: params.baseRevision,
      clientResetEpoch: params.clientResetEpoch,
      attemptCount: queue[existingIdx].attemptCount + 1,
    };
    savePendingSyncQueue(queue);
    return queue[existingIdx];
  }
  const entry: PendingSyncQueueEntry = {
    idempotencyKey,
    deviceId,
    baseRevision: params.baseRevision,
    clientResetEpoch: params.clientResetEpoch,
    createdAt: new Date().toISOString(),
    attemptCount: 1,
  };
  queue.push(entry);
  savePendingSyncQueue(queue);
  return entry;
}

export function recordPendingSyncError(idempotencyKey: string, errorMessage: string): void {
  const queue = getPendingSyncQueue();
  const idx = queue.findIndex((entry) => entry.idempotencyKey === idempotencyKey);
  if (idx >= 0) {
    queue[idx] = { ...queue[idx], lastError: errorMessage.slice(0, 200) };
    savePendingSyncQueue(queue);
  }
}

export function acknowledgePendingSyncOp(idempotencyKey: string): void {
  const queue = getPendingSyncQueue().filter((entry) => entry.idempotencyKey !== idempotencyKey);
  savePendingSyncQueue(queue);
}

// ============================================================================
// Durable Incremental Delta Outbox & Compact Entity Hash Baseline
// ============================================================================

export function getOutboxChanges(): SyncDeltaChange[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CENTRAL_SYNC_OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (item) =>
            item &&
            typeof item.changeId === "string" &&
            typeof item.entityType === "string" &&
            typeof item.entityId === "string" &&
            (item.operation === "upsert" || item.operation === "delete" || item.operation === "set") &&
            !(
              item.entityType === "treasuryTransactions" &&
              item.operation === "upsert" &&
              isHistoricalReferenceTreasuryTx(item.payload)
            ),
        )
      : [];
  } catch {
    return [];
  }
}

export function getOutboxCount(): number {
  return getOutboxChanges().length;
}

function saveOutboxChanges(changes: SyncDeltaChange[]): void {
  if (typeof window === "undefined") return;
  try {
    if (changes.length === 0) {
      window.localStorage.removeItem(CENTRAL_SYNC_OUTBOX_KEY);
    } else {
      window.localStorage.setItem(
        CENTRAL_SYNC_OUTBOX_KEY,
        JSON.stringify(changes.slice(-MAX_OUTBOX_ENTRIES)),
      );
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Enqueues incremental delta operations into the durable outbox.
 * Coalesces repeated edits to the same (entityType, entityId) in place while
 * keeping explicit deletions and assigning a fresh changeId when payloads change.
 */
export function enqueueOutboxChanges(incoming: SyncDeltaChange[]): SyncDeltaChange[] {
  if (!Array.isArray(incoming) || incoming.length === 0) {
    return getOutboxChanges();
  }
  const existing = getOutboxChanges();
  const byKey = new Map<string, number>();
  for (let i = 0; i < existing.length; i += 1) {
    const item = existing[i];
    byKey.set(`${item.entityType}::${item.entityId}`, i);
  }

  for (const chg of incoming) {
    if (!chg || !SYNC_ENTITY_WHITELIST.has(chg.entityType)) continue;
    const entityId = String(chg.entityId || "").trim();
    if (!entityId) continue;
    const key = `${chg.entityType}::${entityId}`;
    const normalized: SyncDeltaChange = {
      changeId: chg.changeId || generateSyncChangeId(chg.deviceId),
      deviceId: chg.deviceId || getOrCreateSyncDeviceId(),
      entityType: chg.entityType,
      entityId,
      operation: chg.operation,
      ...(chg.payload !== undefined ? { payload: chg.payload } : {}),
      timestamp: chg.timestamp || new Date().toISOString(),
      attemptCount: Number(chg.attemptCount || 0),
    };
    const existingIdx = byKey.get(key);
    if (existingIdx !== undefined) {
      const prev = existing[existingIdx];
      // Preserve existing changeId ONLY when operation & payload are identical (idempotent retry)
      const sameContent =
        prev.operation === normalized.operation &&
        stableStringify(prev.payload) === stableStringify(normalized.payload);
      existing[existingIdx] = sameContent
        ? prev
        : { ...normalized, attemptCount: 0, lastError: undefined };
    } else {
      byKey.set(key, existing.length);
      existing.push(normalized);
    }
  }

  saveOutboxChanges(existing);
  return existing;
}

export function acknowledgeOutboxChangeIds(changeIds: string[]): void {
  if (!Array.isArray(changeIds) || changeIds.length === 0) return;
  const ackSet = new Set(changeIds);
  const remaining = getOutboxChanges().filter((item) => !ackSet.has(item.changeId));
  saveOutboxChanges(remaining);
}

export function recordOutboxError(changeIds: string[], errorMessage: string): void {
  if (!Array.isArray(changeIds) || changeIds.length === 0) return;
  const errSet = new Set(changeIds);
  const msg = String(errorMessage || "").slice(0, 200);
  const updated = getOutboxChanges().map((item) =>
    errSet.has(item.changeId)
      ? {
          ...item,
          attemptCount: Number(item.attemptCount || 0) + 1,
          lastError: msg,
        }
      : item,
  );
  saveOutboxChanges(updated);
}

export function clearOutboxChanges(): void {
  saveOutboxChanges([]);
}

type EntityHashMap = Record<string, Record<string, string>>;

function stableStringify(value: any): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
}

function hashValue(value: any): string {
  const str = stableStringify(value);
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${(h >>> 0).toString(36)}-${str.length.toString(36)}`;
}

function getEntityRecordId(entityType: string, record: any): string {
  if (!record || typeof record !== "object") return "";
  const idField = ARRAY_COLLECTION_ID_FIELDS[entityType] || "id";
  const primary = record[idField];
  if (primary !== undefined && primary !== null && String(primary).trim()) {
    return String(primary).trim();
  }
  if (entityType === "users" && record.username) {
    return String(record.username).trim().toLowerCase();
  }
  if (record.id !== undefined && record.id !== null && String(record.id).trim()) {
    return String(record.id).trim();
  }
  if (record.code !== undefined && record.code !== null && String(record.code).trim()) {
    return String(record.code).trim();
  }
  return "";
}

function sanitizeEntityPayload(entityType: string, payload: any): any {
  return sanitizeRegisteredPayload(entityType, payload);
}

function readEntityHashBaseline(): EntityHashMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(CENTRAL_SYNC_ENTITY_HASHES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as EntityHashMap) : {};
  } catch {
    return {};
  }
}

function writeEntityHashBaseline(map: EntityHashMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CENTRAL_SYNC_ENTITY_HASHES_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function clearEntityHashBaseline(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(CENTRAL_SYNC_ENTITY_HASHES_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Builds the compact per-entity hash map for a full snapshot (used strictly once
 * on initial bootstrap or after a confirmed baseline sync).
 */
export function buildEntityHashMap(snapshot: Record<string, any>): EntityHashMap {
  const map: EntityHashMap = {};
  if (!snapshot || typeof snapshot !== "object") return map;

  for (const collection of Object.keys(ARRAY_COLLECTION_ID_FIELDS)) {
    const list = snapshot[collection];
    if (!Array.isArray(list)) continue;
    const colMap: Record<string, string> = {};
    for (const item of list) {
      if (collection === "treasuryTransactions" && isHistoricalReferenceTreasuryTx(item)) continue;
      const id = getEntityRecordId(collection, item);
      if (!id) continue;
      colMap[id] = hashValue(sanitizeEntityPayload(collection, item));
    }
    map[collection] = colMap;
  }

  for (const mapKey of MAP_SYNC_KEYS) {
    const obj = snapshot[mapKey];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    const colMap: Record<string, string> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (!k) continue;
      colMap[k] = hashValue(v);
    }
    map[mapKey] = colMap;
  }

  const scalarMap: Record<string, string> = {};
  for (const key of SCALAR_SYNC_KEYS) {
    if (snapshot[key] !== undefined) {
      scalarMap[key] = hashValue(snapshot[key]);
    }
  }
  map.__scalars = scalarMap;

  const setMap: Record<string, string> = {};
  for (const key of STRING_SET_SYNC_KEYS) {
    if (Array.isArray(snapshot[key])) {
      const sorted = Array.from(new Set(snapshot[key].map((v: any) => String(v || "")).filter(Boolean))).sort();
      setMap[key] = hashValue(sorted);
    }
  }
  map.__sets = setMap;

  // Track known tombstones so we only emit each delete once
  const tombMap: Record<string, string> = {};
  const deletedEntities = snapshot.deletedEntities;
  if (deletedEntities && typeof deletedEntities === "object") {
    for (const [collection, entries] of Object.entries(deletedEntities)) {
      if (!entries || typeof entries !== "object") continue;
      for (const [id, ts] of Object.entries(entries as Record<string, any>)) {
        const numTs = Number(ts || 0);
        if (id && numTs > 0) {
          tombMap[`${collection}::${id}`] = String(numTs);
        }
      }
    }
  }
  map.__tombstones = tombMap;

  return map;
}

export function markSnapshotBaselineSynced(snapshot: Record<string, any>): void {
  writeEntityHashBaseline(buildEntityHashMap(snapshot));
}

export function updateEntityHashBaselineFromChanges(changes: SyncDeltaChange[]): void {
  if (!Array.isArray(changes) || changes.length === 0) return;
  const baseline = readEntityHashBaseline();
  for (const chg of changes) {
    if (!chg || !chg.entityType || !chg.entityId) continue;
    if (SCALAR_SYNC_KEYS.has(chg.entityType)) {
      baseline.__scalars = baseline.__scalars || {};
      baseline.__scalars[chg.entityType] = hashValue(chg.payload ?? null);
      continue;
    }
    if (STRING_SET_SYNC_KEYS.has(chg.entityType)) {
      baseline.__sets = baseline.__sets || {};
      const sorted = Array.isArray(chg.payload)
        ? Array.from(new Set(chg.payload.map((v: any) => String(v || "")).filter(Boolean))).sort()
        : [];
      baseline.__sets[chg.entityType] = hashValue(sorted);
      continue;
    }
    baseline[chg.entityType] = baseline[chg.entityType] || {};
    if (chg.operation === "delete") {
      delete baseline[chg.entityType][chg.entityId];
      baseline.__tombstones = baseline.__tombstones || {};
      const ts = chg.payload?.deletedAt ? String(chg.payload.deletedAt) : String(Date.parse(chg.timestamp) || Date.now());
      baseline.__tombstones[`${chg.entityType}::${chg.entityId}`] = ts;
    } else {
      baseline[chg.entityType][chg.entityId] = hashValue(
        sanitizeEntityPayload(chg.entityType, chg.payload),
      );
    }
  }
  writeEntityHashBaseline(baseline);
}

/**
 * Computes ONLY the actual added, modified, or explicitly tombstoned records
 * between the last confirmed entity-hash baseline and the current local snapshot.
 * Absent/missing local records NEVER produce `delete` operations.
 */
export function computeIncrementalChanges(
  currentSnapshot: Record<string, any>,
  deviceId?: string,
): SyncDeltaChange[] {
  if (!currentSnapshot || typeof currentSnapshot !== "object") return [];
  const effectiveDeviceId = deviceId || getOrCreateSyncDeviceId();
  const baseline = readEntityHashBaseline();
  const hasBaseline = Object.keys(baseline).length > 0;
  if (!hasBaseline) {
    // Unbootstrapped client must download authoritative cloud state first before generating deltas.
    return [];
  }

  const nowIso = new Date().toISOString();
  const changes: SyncDeltaChange[] = [];

  for (const collection of Object.keys(ARRAY_COLLECTION_ID_FIELDS)) {
    const list = currentSnapshot[collection];
    if (!Array.isArray(list)) continue;
    const prevHashes = baseline[collection] || {};
    for (const item of list) {
      if (collection === "treasuryTransactions" && isHistoricalReferenceTreasuryTx(item)) continue;
      const id = getEntityRecordId(collection, item);
      if (!id) continue;
      const safePayload = sanitizeEntityPayload(collection, item);
      const nextHash = hashValue(safePayload);
      if (prevHashes[id] !== nextHash) {
        changes.push({
          changeId: generateSyncChangeId(effectiveDeviceId),
          deviceId: effectiveDeviceId,
          entityType: collection,
          entityId: id,
          operation: "upsert",
          payload: safePayload,
          timestamp: nowIso,
        });
      }
    }
  }

  for (const mapKey of MAP_SYNC_KEYS) {
    const obj = currentSnapshot[mapKey];
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
    const prevHashes = baseline[mapKey] || {};
    for (const [k, v] of Object.entries(obj)) {
      if (!k) continue;
      const nextHash = hashValue(v);
      if (prevHashes[k] !== nextHash) {
        changes.push({
          changeId: generateSyncChangeId(effectiveDeviceId),
          deviceId: effectiveDeviceId,
          entityType: mapKey,
          entityId: k,
          operation: "upsert",
          payload: v,
          timestamp: nowIso,
        });
      }
    }
  }

  const prevScalars = baseline.__scalars || {};
  for (const key of SCALAR_SYNC_KEYS) {
    if (currentSnapshot[key] === undefined) continue;
    const nextHash = hashValue(currentSnapshot[key]);
    if (prevScalars[key] !== nextHash) {
      changes.push({
        changeId: generateSyncChangeId(effectiveDeviceId),
        deviceId: effectiveDeviceId,
        entityType: key,
        entityId: key,
        operation: "set",
        payload: currentSnapshot[key],
        timestamp: nowIso,
      });
    }
  }

  const prevSets = baseline.__sets || {};
  for (const key of STRING_SET_SYNC_KEYS) {
    if (!Array.isArray(currentSnapshot[key])) continue;
    const sorted = Array.from(
      new Set(currentSnapshot[key].map((v: any) => String(v || "")).filter(Boolean)),
    ).sort();
    const nextHash = hashValue(sorted);
    if (prevSets[key] !== nextHash) {
      changes.push({
        changeId: generateSyncChangeId(effectiveDeviceId),
        deviceId: effectiveDeviceId,
        entityType: key,
        entityId: key,
        operation: "set",
        payload: sorted,
        timestamp: nowIso,
      });
    }
  }

  // Emit explicit deletions ONLY when a new tombstone timestamp is present in `deletedEntities`.
  const prevTombs = baseline.__tombstones || {};
  const deletedEntities = currentSnapshot.deletedEntities;
  if (deletedEntities && typeof deletedEntities === "object") {
    for (const [collection, entries] of Object.entries(deletedEntities)) {
      if (!SYNC_ENTITY_WHITELIST.has(collection) || !entries || typeof entries !== "object") continue;
      for (const [id, ts] of Object.entries(entries as Record<string, any>)) {
        const numTs = Number(ts || 0);
        const tombKey = `${collection}::${id}`;
        const prevTs = Number(prevTombs[tombKey] || 0);
        if (id && numTs > 0 && numTs > prevTs) {
          changes.push({
            changeId: generateSyncChangeId(effectiveDeviceId),
            deviceId: effectiveDeviceId,
            entityType: collection,
            entityId: String(id),
            operation: "delete",
            payload: { deletedAt: numTs },
            timestamp: nowIso,
          });
        }
      }
    }
  }

  return changes;
}

/**
 * Select only account upserts that persist a legacy treasury's original opening currency.
 * This is used after remote merge so a local repair discovered before sync initialization
 * is still sent as an ordinary record-level delta, never as a full ERP snapshot.
 */
export function getTreasuryOpeningCurrencyRepairChanges(
  snapshot: Record<string, any>,
  candidateChanges: SyncDeltaChange[],
): SyncDeltaChange[] {
  if (!snapshot || !Array.isArray(candidateChanges) || candidateChanges.length === 0) return [];
  const deletedTreasuries = snapshot.deletedEntities?.treasuries || {};
  const activeTreasuryAccountCodes = new Set<string>(
    (Array.isArray(snapshot.treasuries) ? snapshot.treasuries : [])
      .filter((treasury: any) => {
        const id = String(treasury?.id || "").trim();
        return (
          treasury &&
          !treasury.deleted &&
          id &&
          !deletedTreasuries[id] &&
          String(treasury.account_code || "").trim()
        );
      })
      .map((treasury: any) => String(treasury.account_code).trim()),
  );

  return candidateChanges.filter((change) => {
    if (change.entityType !== "accounts" || change.operation !== "upsert") return false;
    if (!activeTreasuryAccountCodes.has(String(change.entityId || "").trim())) return false;
    const currency = String(change.payload?.initial_balance_currency || "").trim().toUpperCase();
    return Boolean(currency && currency !== "MULTI");
  });
}

// ============================================================================
// Gateway URL Resolution & Incremental HTTP Transport
// ============================================================================

export function resolveCentralSyncGatewayUrl(): string | null {
  if (testGatewayOverride !== null) {
    return testGatewayOverride || null;
  }
  if (typeof window === "undefined") return null;
  if (typeof process !== "undefined" && (process.env?.VITEST || process.env?.NODE_ENV === "test")) {
    return null;
  }
  const configured =
    typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_SYNC_GATEWAY_URL
      ? String((import.meta as any).env.VITE_SYNC_GATEWAY_URL).trim()
      : "";
  if (configured) return configured;

  const host = String(window.location?.hostname || "").toLowerCase();
  if (host === "jupa-sep.vercel.app" || host.endsWith(".jupa-sep.vercel.app")) {
    return "/api/sync";
  }
  // Standalone EXE installations running on localhost/LAN sync through the central Vercel API gateway
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".local") ||
    host.startsWith("192.168.") ||
    host.startsWith("10.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return DEFAULT_PRODUCTION_SYNC_GATEWAY_URL;
  }
  // Production clients on custom domains, Electron origins, or file-like shells
  // must still use the central incremental gateway. Do not fall through to direct
  // full-state Supabase writes merely because their hostname is unfamiliar.
  return DEFAULT_PRODUCTION_SYNC_GATEWAY_URL;
}

/**
 * Lightweight revision check (`GET /api/sync?mode=check`).
 * Returns < 300 bytes; never downloads the full ERP state.
 */
export async function checkRevisionViaCentralSyncGateway(params: {
  accessToken: string;
  sinceRevision?: number | null;
  sinceEpoch?: number | null;
}): Promise<GatewayCheckResponse> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    return { ok: false, gatewayUnavailable: true, error: "gateway-disabled" };
  }
  if (!params.accessToken) {
    return { ok: false, error: "missing-access-token" };
  }
  try {
    const qs = new URLSearchParams({ mode: "check" });
    if (params.sinceRevision !== null && params.sinceRevision !== undefined) {
      qs.set("sinceRevision", String(params.sinceRevision));
    }
    if (params.sinceEpoch !== null && params.sinceEpoch !== undefined) {
      qs.set("sinceEpoch", String(params.sinceEpoch));
    }
    const resp = await fetch(`${gatewayUrl}?${qs.toString()}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "X-Device-Id": getOrCreateSyncDeviceId(),
      },
      cache: "no-store",
    });
    syncMetrics.requests += 1;
    syncMetrics.checkRequests += 1;
    syncMetrics.lastUpdatedAt = new Date().toISOString();

    if (resp.status === 404 || resp.status === 503) {
      return { ok: false, gatewayUnavailable: true, error: `gateway-http-${resp.status}` };
    }
    const text = await resp.text().catch(() => "");
    syncMetrics.bytesDownloaded += measureUtf8Bytes(text);
    const data = text ? (JSON.parse(text) as GatewayCheckResponse) : null;
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.error || `gateway-http-${resp.status}` };
    }
    saveServerSyncMetadata({
      revision: data.revision,
      serverTime: data.serverTime || null,
      updatedAt: data.updatedAt || null,
      resetEpoch: data.resetEpoch,
      lastRevisionCheckedAt: data.serverTime || new Date().toISOString(),
    });
    return data;
  } catch (err: any) {
    return {
      ok: false,
      gatewayUnavailable: true,
      error: String(err?.message || "gateway-network-error"),
    };
  }
}

/**
 * Paginated incremental delta download (`GET /api/sync?mode=delta&cursor=...&limit=...`).
 * Automatically follows `hasMore` pages and persists the cursor after every page.
 */
export async function pullDeltasViaCentralSyncGateway(params: {
  accessToken: string;
  cursor: number;
  limit?: number;
  sinceEpoch?: number | null;
  maxPages?: number;
}): Promise<GatewayDeltaPullResponse> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    return { ok: false, gatewayUnavailable: true, error: "gateway-disabled" };
  }
  if (!params.accessToken) {
    return { ok: false, error: "missing-access-token" };
  }
  const limit = Math.min(200, Math.max(1, Number(params.limit || DEFAULT_DELTA_PAGE_LIMIT)));
  const maxPages = Math.min(50, Math.max(1, Number(params.maxPages || 20)));
  let cursor = Math.max(0, Number(params.cursor || 0));
  const collected: SyncDeltaChange[] = [];
  let lastMeta: Partial<GatewayDeltaPullResponse> = {};

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const qs = new URLSearchParams({
        mode: "delta",
        cursor: String(cursor),
        limit: String(limit),
      });
      if (params.sinceEpoch !== null && params.sinceEpoch !== undefined) {
        qs.set("sinceEpoch", String(params.sinceEpoch));
      }
      const resp = await fetch(`${gatewayUrl}?${qs.toString()}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          "X-Device-Id": getOrCreateSyncDeviceId(),
        },
        cache: "no-store",
      });
      syncMetrics.requests += 1;
      syncMetrics.deltaPullRequests += 1;
      syncMetrics.lastUpdatedAt = new Date().toISOString();

      if (resp.status === 404 || resp.status === 503) {
        return { ok: false, gatewayUnavailable: true, error: `gateway-http-${resp.status}` };
      }
      const text = await resp.text().catch(() => "");
      syncMetrics.bytesDownloaded += measureUtf8Bytes(text);
      const data = text ? (JSON.parse(text) as GatewayDeltaPullResponse) : null;
      if (!resp.ok || !data?.ok) {
        return { ok: false, error: data?.error || `gateway-http-${resp.status}` };
      }

      lastMeta = data;
      if (data.requiresBootstrap) {
        return {
          ...data,
          changes: collected,
          nextCursor: cursor,
        };
      }

      const pageChanges = Array.isArray(data.changes) ? data.changes : [];
      collected.push(...pageChanges);
      cursor = Number.isFinite(Number(data.nextCursor)) ? Number(data.nextCursor) : cursor;

      if (!data.hasMore || pageChanges.length === 0) {
        break;
      }
    }

    return {
      ok: true,
      exists: lastMeta.exists ?? true,
      requiresBootstrap: false,
      changes: collected,
      nextCursor: cursor,
      hasMore: Boolean(lastMeta.hasMore && maxPages === 1),
      revision: lastMeta.revision ?? cursor,
      oldestDeltaRevision: lastMeta.oldestDeltaRevision,
      resetEpoch: lastMeta.resetEpoch,
      serverTime: lastMeta.serverTime,
      updatedAt: lastMeta.updatedAt ?? null,
    };
  } catch (err: any) {
    return {
      ok: false,
      gatewayUnavailable: true,
      error: String(err?.message || "gateway-network-error"),
    };
  }
}

/**
 * Explicit one-time bootstrap download (`GET /api/sync?mode=bootstrap`).
 * Used ONLY by empty/new EXE installations or when recovering from a reset epoch bump.
 */
export async function bootstrapViaCentralSyncGateway(params: {
  accessToken: string;
}): Promise<GatewayPullResponse> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    return { ok: false, gatewayUnavailable: true, error: "gateway-disabled" };
  }
  if (!params.accessToken) {
    return { ok: false, error: "missing-access-token" };
  }
  try {
    const resp = await fetch(`${gatewayUrl}?mode=bootstrap`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "X-Device-Id": getOrCreateSyncDeviceId(),
      },
      cache: "no-store",
    });
    syncMetrics.requests += 1;
    syncMetrics.bootstrapRequests += 1;
    syncMetrics.lastUpdatedAt = new Date().toISOString();

    if (resp.status === 404 || resp.status === 503) {
      return { ok: false, gatewayUnavailable: true, error: `gateway-http-${resp.status}` };
    }
    const text = await resp.text().catch(() => "");
    syncMetrics.bytesDownloaded += measureUtf8Bytes(text);
    const data = text ? (JSON.parse(text) as GatewayPullResponse) : null;
    if (!resp.ok || !data?.ok) {
      return { ok: false, error: data?.error || `gateway-http-${resp.status}` };
    }
    if (data.state) {
      syncMetrics.fullSnapshotDownloads += 1;
    }
    saveServerSyncMetadata({
      revision: data.revision,
      cursor: data.revision,
      bootstrapped: true,
      serverTime: data.serverTime || null,
      updatedAt: data.updatedAt || null,
      resetEpoch: data.resetEpoch,
    });
    return data;
  } catch (err: any) {
    return {
      ok: false,
      gatewayUnavailable: true,
      error: String(err?.message || "gateway-network-error"),
    };
  }
}

/**
 * Uploads ONLY queued incremental delta changes (`POST /api/sync` with `mode: "delta"`).
 * Keeps unconfirmed operations durably queued until acknowledged or marked duplicate by the server.
 */
export async function pushDeltasViaCentralSyncGateway(params: {
  accessToken: string;
  changes: SyncDeltaChange[];
  clientResetEpoch: number;
  baseRevision?: string | null;
}): Promise<GatewayDeltaPushResponse> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    return { ok: false, gatewayUnavailable: true, error: "gateway-disabled" };
  }
  if (!params.accessToken) {
    return { ok: false, error: "missing-access-token" };
  }
  // The database has an intentional 20% anti-shrink guard on every protected
  // collection. Never combine multiple deletes for the same collection in one
  // transaction; drain those durable deletes one-by-one across acknowledged calls.
  // This still lets unrelated upserts/deletes share the same bounded request.
  const batch: SyncDeltaChange[] = [];
  const deleteEntityTypesInBatch = new Set<string>();
  for (const change of params.changes || []) {
    if (batch.length >= MAX_DELTA_PUSH_BATCH) break;
    if (change.operation === "delete") {
      if (deleteEntityTypesInBatch.has(change.entityType)) continue;
      deleteEntityTypesInBatch.add(change.entityType);
    }
    batch.push(change);
  }
  if (batch.length === 0) {
    return { ok: true, acceptedChangeIds: [], duplicateChangeIds: [], rejectedChanges: [] };
  }
  const deviceId = getOrCreateSyncDeviceId();
  const bodyStr = JSON.stringify({
    mode: "delta",
    deviceId,
    clientResetEpoch: params.clientResetEpoch,
    baseRevision: params.baseRevision || null,
    changes: batch,
  });
  const sentIds = batch.map((c) => c.changeId);

  try {
    syncMetrics.bytesUploaded += measureUtf8Bytes(bodyStr);
    const resp = await fetch(gatewayUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
        "X-Device-Id": deviceId,
      },
      body: bodyStr,
    });
    syncMetrics.requests += 1;
    syncMetrics.deltaPushRequests += 1;
    syncMetrics.lastUpdatedAt = new Date().toISOString();

    if (resp.status === 404 || resp.status === 503) {
      return { ok: false, gatewayUnavailable: true, error: `gateway-http-${resp.status}` };
    }
    const text = await resp.text().catch(() => "");
    syncMetrics.bytesDownloaded += measureUtf8Bytes(text);
    const data = text ? (JSON.parse(text) as GatewayDeltaPushResponse) : null;

    if (resp.ok && data?.ok) {
      const accepted = Array.isArray(data.acceptedChangeIds) ? data.acceptedChangeIds : [];
      const duplicates = Array.isArray(data.duplicateChangeIds) ? data.duplicateChangeIds : [];
      const confirmed = [...accepted, ...duplicates];
      if (accepted.length > 0) syncMetrics.dbWrites += 1;
      if (duplicates.length > 0) syncMetrics.duplicateOps += duplicates.length;
      if (confirmed.length > 0) {
        acknowledgeOutboxChangeIds(confirmed);
        const confirmedSet = new Set(confirmed);
        updateEntityHashBaselineFromChanges(batch.filter((c) => confirmedSet.has(c.changeId)));
      }
      saveServerSyncMetadata({
        revision: data.revision,
        serverTime: data.serverTime || null,
        updatedAt: data.updatedAt || null,
        resetEpoch: data.resetEpoch,
        lastDeviceId: deviceId,
      });
      return data;
    }

    const errorMsg = data?.reason || data?.error || `gateway-http-${resp.status}`;
    recordOutboxError(sentIds, errorMsg);
    return {
      ok: false,
      conflict: resp.status === 409 || Boolean(data?.conflict),
      retryable: resp.status === 429 || Boolean(data?.retryable),
      requiresBootstrap: Boolean(data?.requiresBootstrap),
      conflicts: Array.isArray(data?.conflicts) ? data.conflicts : [],
      rejectedChanges: Array.isArray(data?.rejectedChanges) ? data.rejectedChanges : [],
      reason: errorMsg,
      error: data?.error || errorMsg,
      revision: data?.revision,
      resetEpoch: data?.resetEpoch,
      serverTime: data?.serverTime,
      updatedAt: data?.updatedAt || null,
    };
  } catch (err: any) {
    const errorMsg = String(err?.message || "gateway-network-error");
    recordOutboxError(sentIds, errorMsg);
    return {
      ok: false,
      gatewayUnavailable: true,
      conflict: false,
      error: errorMsg,
    };
  }
}

/**
 * Legacy compatibility wrapper (used for initial empty-cloud seeding and existing tests).
 */
export async function pullViaCentralSyncGateway(params: {
  accessToken: string;
  sinceRevision?: string | null;
  sinceEpoch?: number | null;
}): Promise<GatewayPullResponse> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    return { ok: false, gatewayUnavailable: true, error: "gateway-disabled" };
  }
  if (!params.accessToken) {
    return { ok: false, error: "missing-access-token" };
  }
  try {
    const qs = new URLSearchParams();
    if (params.sinceRevision) qs.set("sinceRevision", params.sinceRevision);
    if (params.sinceEpoch !== null && params.sinceEpoch !== undefined) {
      qs.set("sinceEpoch", String(params.sinceEpoch));
    }
    const url = qs.toString() ? `${gatewayUrl}?${qs.toString()}` : gatewayUrl;
    const resp = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "X-Device-Id": getOrCreateSyncDeviceId(),
      },
      cache: "no-store",
    });
    syncMetrics.requests += 1;
    syncMetrics.lastUpdatedAt = new Date().toISOString();
    if (resp.status === 404 || resp.status === 503) {
      return { ok: false, gatewayUnavailable: true, error: `gateway-http-${resp.status}` };
    }
    const text = await resp.text().catch(() => "");
    syncMetrics.bytesDownloaded += measureUtf8Bytes(text);
    const data = text ? (JSON.parse(text) as GatewayPullResponse) : null;
    if (!resp.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `gateway-http-${resp.status}`,
      };
    }
    if (data.state) syncMetrics.fullSnapshotDownloads += 1;
    saveServerSyncMetadata({
      revision: data.revision,
      serverTime: data.serverTime || null,
      updatedAt: data.updatedAt || null,
      resetEpoch: data.resetEpoch,
    });
    return data;
  } catch (err: any) {
    return {
      ok: false,
      gatewayUnavailable: true,
      error: String(err?.message || "gateway-network-error"),
    };
  }
}

export async function pushViaCentralSyncGateway(params: {
  accessToken: string;
  baseRevision: string | null;
  clientResetEpoch: number;
  state: Record<string, any>;
  idempotencyKey?: string;
}): Promise<GatewayPushResponse> {
  const gatewayUrl = resolveCentralSyncGatewayUrl();
  if (!gatewayUrl) {
    return { ok: false, gatewayUnavailable: true, error: "gateway-disabled" };
  }
  if (!params.accessToken) {
    return { ok: false, error: "missing-access-token" };
  }
  const queued = enqueuePendingSyncOp({
    idempotencyKey: params.idempotencyKey,
    baseRevision: params.baseRevision,
    clientResetEpoch: params.clientResetEpoch,
  });
  const bodyStr = JSON.stringify({
    deviceId: queued.deviceId,
    idempotencyKey: queued.idempotencyKey,
    baseRevision: params.baseRevision,
    clientResetEpoch: params.clientResetEpoch,
    state: params.state,
  });
  try {
    syncMetrics.bytesUploaded += measureUtf8Bytes(bodyStr);
    const resp = await fetch(gatewayUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        "Content-Type": "application/json",
        "X-Device-Id": queued.deviceId,
        "X-Idempotency-Key": queued.idempotencyKey,
      },
      body: bodyStr,
    });
    syncMetrics.requests += 1;
    syncMetrics.lastUpdatedAt = new Date().toISOString();
    if (resp.status === 404 || resp.status === 503) {
      return { ok: false, gatewayUnavailable: true, error: `gateway-http-${resp.status}` };
    }
    const text = await resp.text().catch(() => "");
    syncMetrics.bytesDownloaded += measureUtf8Bytes(text);
    const data = text ? (JSON.parse(text) as GatewayPushResponse) : null;
    if (resp.ok && data?.ok) {
      acknowledgePendingSyncOp(queued.idempotencyKey);
      if (data.duplicate) syncMetrics.duplicateOps += 1;
      else syncMetrics.dbWrites += 1;
      saveServerSyncMetadata({
        revision: data.revision,
        serverTime: data.serverTime || null,
        updatedAt: data.updatedAt || null,
        resetEpoch: data.resetEpoch,
        lastDeviceId: queued.deviceId,
      });
      return data;
    }
    const errorMsg = data?.reason || data?.error || `gateway-http-${resp.status}`;
    recordPendingSyncError(queued.idempotencyKey, errorMsg);
    return {
      ok: false,
      conflict: resp.status === 409 || Boolean(data?.conflict),
      reason: errorMsg,
      error: data?.error || errorMsg,
      serverTime: data?.serverTime,
      updatedAt: data?.updatedAt || null,
      revision: data?.revision,
      resetEpoch: data?.resetEpoch,
      state: data?.state || null,
    };
  } catch (err: any) {
    const errorMsg = String(err?.message || "gateway-network-error");
    recordPendingSyncError(queued.idempotencyKey, errorMsg);
    return {
      ok: false,
      gatewayUnavailable: true,
      conflict: false,
      error: errorMsg,
    };
  }
}
