import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { normalizeManagedDigits } from "@/features/auth/services/managedUserValidation";
import {
  selectDirectoryUserByIdentity,
  selectDirectoryUserForCloudSync,
} from "@/features/auth/services/userIdentityResolver";
import { readCentralProfile } from "@/features/auth/services/centralSyncUserApi";
import { consolidateFirstAdminUsers, isFirstAdminAliasUser, isCanonicalFirstAdminCloudProfileMatch } from "./erpDefaults";
import {
  erpStore,
  LEGACY_DEFAULT_EMPLOYEE_IDS,
  MAHMOUD_HENDAM_EMPLOYEE_ID,
  PRODUCTION_GOLIVE_RESET_EPOCH,
  PRODUCTION_GOLIVE_RESET_FLAG,
} from "./erpStore";
import {
  addDeletedUsername,
  pushUsersDirectorySnapshotToSupabase,
  readDeletedUsernames,
  removeDeletedUsername,
  syncPendingUserChanges,
  syncUsersDirectoryWithDatabase,
} from "@/features/auth/services/userDirectorySync";
import { notifyPermissionsUpdated } from "./userAuthorization";
import { mergePermissionTiers } from "./permissionTiers";
import { tableOrdersStore } from "./tableOrdersStore";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import { ensureRealStocktakeSyncedToSupabase } from "@/features/inventory/services/inventoryService";
import { ensureRealMenuSyncedToSupabase } from "@/features/menu/data/realMenuCatalog";
import { mergeMonotonicSyncScalar } from "./syncSchemaRegistry";
function findActiveLocalUserForCloudSync(authUserId?: string | null) {
  if (typeof window === "undefined") return null;
  const activeIdentity = String(
    window.sessionStorage.getItem("restocash_auth_user") ||
      window.localStorage.getItem("restocash_auth_user") ||
      erpStore.getState()?.currentUser ||
      "",
  ).trim().toLowerCase();

  // Resolve the explicitly active local identity first. Only when that stored
  // alias no longer resolves (for example, its username was renamed remotely)
  // may the matching Supabase Auth UUID recover the same local Users row.
  return selectDirectoryUserForCloudSync(
    erpStore.getUsers(),
    activeIdentity,
    authUserId,
  );
}

function refreshStaleActiveLocalIdentity(localUser: any): void {
  if (typeof window === "undefined" || !localUser) return;
  const users = erpStore.getUsers();
  const activeIdentity = String(
    window.sessionStorage.getItem("restocash_auth_user") ||
      window.localStorage.getItem("restocash_auth_user") ||
      erpStore.getState()?.currentUser ||
      "",
  ).trim().toLowerCase();
  const canonicalUsername = String(localUser.username || "").trim().toLowerCase();
  if (
    !activeIdentity ||
    !canonicalUsername ||
    selectDirectoryUserByIdentity(users, activeIdentity)
  ) {
    return;
  }

  // This runs only after the existing Supabase session has been matched to the
  // local row by its stable Auth UUID. Refresh stale login aliases without
  // changing the authenticated account or touching other users' credentials.
  try {
    for (const storage of [window.sessionStorage, window.localStorage]) {
      const storedIdentity = String(storage.getItem("restocash_auth_user") || "")
        .trim()
        .toLowerCase();
      if (storedIdentity && storedIdentity === activeIdentity) {
        storage.setItem("restocash_auth_user", canonicalUsername);
      }
    }
    const currentUser = String(erpStore.getState()?.currentUser || "").trim().toLowerCase();
    if (currentUser && currentUser === activeIdentity) {
      erpStore.setCurrentUser(canonicalUsername);
    }
  } catch (error) {
    console.warn("[AppSync] Could not refresh a renamed local login alias:", error);
  }
}

/**
 * true = verified same user; false = verified different user; null = identity
 * could not be checked (offline/network issue). A transient check must never
 * sign out the active account or send its outbox under an uncertain identity.
 */
async function sessionMatchesActiveLocalUser(
  session: any,
  localUser: any,
): Promise<boolean | null> {
  if (!session?.user?.id || !localUser) return false;
  const localId = String(localUser.id || "").trim().toLowerCase();
  const localUsername = String(localUser.username || "").trim().toLowerCase();
  const localEmail = String(localUser.email || "").trim().toLowerCase();
  const cloudId = String(session.user.id || "").trim().toLowerCase();
  const cloudEmail = String(session.user.email || "").trim().toLowerCase();

  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const bothIdsAreStableUuids = uuidPattern.test(localId) && uuidPattern.test(cloudId);

  // Different Auth UUIDs identify different accounts, even when legacy rows share an email.
  if (bothIdsAreStableUuids) return localId === cloudId;
  if (localId && localId === cloudId) return true;
  if (localEmail && cloudEmail && localEmail === cloudEmail) return true;

  if (!resolveCentralSyncGatewayUrl() || !isNavigatorOnline()) return null;
  try {
    // The email can legitimately differ for consolidated/legacy login aliases.
    // Verify the UUID-bound public profile through the same Vercel gateway used
    // for ERP data; do not relax authorization based only on a display name.
    const profile = await readCentralProfile(cloudId);
    if (!profile?.id || String(profile.id).trim().toLowerCase() !== cloudId) return false;

    const profileUsername = String(profile.username || "").trim().toLowerCase();
    const profileEmail = String(profile.email || "").trim().toLowerCase();
    const localEmails = new Set(
      [
        localEmail,
        localUsername.includes("@") ? localUsername : "",
        localUsername && !localUsername.includes("@") ? `${localUsername}@restocash.com` : "",
        localUsername && !localUsername.includes("@") ? `${localUsername}@juba.com` : "",
        localUsername && !localUsername.includes("@") ? `${localUsername}@restocash.local` : "",
      ].filter(Boolean),
    );

    if (
      (!!localId && localId === cloudId) ||
      (!!localUsername && localUsername === profileUsername) ||
      (!!localEmail && localEmail === profileEmail) ||
      (!!profileEmail && localEmails.has(profileEmail))
    ) {
      return true;
    }

    // The local first-admin consolidation rule is also used for the hosted
    // profile, but only after the profile was fetched by this Auth UUID.
    // This accepts legacy Mahmoud aliases without trusting a display name alone.
    if (isCanonicalFirstAdminCloudProfileMatch(localUser, profile)) {
      return true;
    }
    return false;
  } catch {
    return null;
  }
}

/**
 * EXE logins are intentionally local-first so the app remains usable offline.
 * When the user presses Sync while online, reuse an existing matching Auth
 * session or hydrate one from that same Users-table record's locally cached
 * credentials. This is only an identity-provider login; all ERP/profile data
 * still travels through the Vercel gateway.
 */
function isInvalidSupabaseSessionError(error: any): boolean {
  const status = Number(error?.status || 0);
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  return status === 401 || status === 403 || code === "session_not_found" ||
    /session not found|invalid jwt|invalid token|token expired|refresh token.*(invalid|not found)/i.test(message);
}

/**
 * Verify a remembered Auth session before a manual cloud sync. A server-side
 * global logout on another terminal can leave this installation with a stale
 * access/refresh token pair. Recover locally without revoking other devices.
 */
async function verifyOrRefreshExistingCloudSession(session: any): Promise<{
  session: any | null;
  invalid: boolean;
}> {
  try {
    const { data, error } = await supabase.auth.getUser(session.access_token);
    if (!error && data?.user?.id === session?.user?.id) {
      return { session, invalid: false };
    }

    if (!error || !isInvalidSupabaseSessionError(error)) {
      return { session: null, invalid: false };
    }

    const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshError && refreshed?.session?.user?.id === session?.user?.id) {
      return { session: refreshed.session, invalid: false };
    }

    await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    return { session: null, invalid: true };
  } catch (error: any) {
    const invalid = isInvalidSupabaseSessionError(error);
    if (invalid) {
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    }
    return { session: null, invalid };
  }
}

async function getCloudSessionForActiveUser(options?: { allowLocalCredentialLogin?: boolean }) {
  const {
    data: { session: existingSession },
  } = await supabase.auth.getSession();
  const localUser = findActiveLocalUserForCloudSync(existingSession?.user?.id);

  if (existingSession?.user?.id) {
    if (!localUser) {
      const activeIdentity = String(
        typeof window !== "undefined"
          ? window.sessionStorage.getItem("restocash_auth_user") ||
              window.localStorage.getItem("restocash_auth_user") ||
              erpStore.getState()?.currentUser ||
              ""
          : "",
      ).trim().toLowerCase();
      if (!activeIdentity) return existingSession;
      const activeBase = activeIdentity.includes("@") ? activeIdentity.split("@")[0] : activeIdentity;
      const cloudId = String(existingSession.user.id || "").trim().toLowerCase();
      const cloudEmail = String(existingSession.user.email || "").trim().toLowerCase();
      const cloudUsername = String(
        existingSession.user.user_metadata?.username || cloudEmail.split("@")[0] || "",
      ).trim().toLowerCase();
      if (activeIdentity === cloudId || activeIdentity === cloudEmail || activeBase === cloudUsername) {
        if (options?.allowLocalCredentialLogin && isNavigatorOnline()) {
          const verified = await verifyOrRefreshExistingCloudSession(existingSession);
          return verified.session;
        }
        return existingSession;
      }
      // A signed-in session cannot authorize another local identity when its Users row is missing.
      return null;
    }
    const sessionMatch = await sessionMatchesActiveLocalUser(existingSession, localUser);
    if (sessionMatch === true) {
      // Keep the local login alias aligned when the same Auth UUID's username
      // was renamed from another client. Never use a display name as proof;
      // sessionMatchesActiveLocalUser has already verified the stable identity.
      refreshStaleActiveLocalIdentity(localUser);

      // Validate only during an explicit/manual sync; background sync keeps its
      // lightweight path. This also recovers devices whose refresh token was
      // invalidated by an older app's global sign-out behavior.
      if (!options?.allowLocalCredentialLogin || !isNavigatorOnline()) return existingSession;
      const verified = await verifyOrRefreshExistingCloudSession(existingSession);
      if (verified.session) return verified.session;
      if (!verified.invalid) return null;
      // The stale session was cleared locally; continue below and re-authenticate
      // only this installation from its cached Users-directory credentials.
    } else {
      if (sessionMatch === null) return null;
      // Never revoke other installations when this device has a mismatched identity.
      await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
    }
  }

  if (
    !options?.allowLocalCredentialLogin ||
    !resolveCentralSyncGatewayUrl() ||
    !isNavigatorOnline() ||
    !localUser ||
    !String(localUser.password || "").trim()
  ) {
    return null;
  }

  const username = String(localUser.username || "").trim().toLowerCase();
  const configuredEmail = String(localUser.email || "").trim().toLowerCase();
  const localUsername = String(localUser.username || "").trim().toLowerCase();
  const isRootAdmin = isFirstAdminAliasUser(localUser);
  const candidates = [
    configuredEmail.includes("@") ? configuredEmail : "",
    username.includes("@") ? username : "",
    ...(isRootAdmin ? ["mahmoudhindam9@gmail.com", "admin@restocash.com", "admin@juba.com"] : []),
    username && !username.includes("@") ? `${username}@restocash.com` : "",
    username && !username.includes("@") ? `${username}@juba.com` : "",
    username && !username.includes("@") ? `${username}@restocash.local` : "",
  ].filter(Boolean);
  const uniqueCandidates = Array.from(new Set(candidates)).slice(0, 6);

  for (const email of uniqueCandidates) {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: normalizeManagedDigits(String(localUser.password)),
      });
      if (error || !data?.session?.user?.id) continue;
      const match = await sessionMatchesActiveLocalUser(data.session, localUser);
      if (match === true) return data.session;
      if (match === false) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        continue;
      }
      // Keep the local login and durable outbox when identity verification times out.
      return null;
    } catch {
      // Try the next legacy email alias; failures never alter the local login.
    }
  }
  return null;
}

import {
  ARRAY_COLLECTION_ID_FIELDS,
  acknowledgeOutboxChangeIds,
  MAP_SYNC_KEYS,
  SCALAR_SYNC_KEYS,
  STRING_SET_SYNC_KEYS,
  USER_DIRECTORY_ENTITY_TYPES,
  bootstrapViaCentralSyncGateway,
  checkRevisionViaCentralSyncGateway,
  clearEntityHashBaseline,
  computeIncrementalChanges,
  enqueueOutboxChanges,
  getOrCreateSyncDeviceId,
  getOutboxChanges,
  getOutboxCount,
  getTreasuryOpeningCurrencyRepairChanges,
  getServerSyncMetadata,
  markSnapshotBaselineSynced,
  pullDeltasViaCentralSyncGateway,
  pullViaCentralSyncGateway,
  pushDeltasViaCentralSyncGateway,
  pushViaCentralSyncGateway,
  recordRealtimeBroadcastBytes,
  resolveCentralSyncGatewayUrl,
  saveServerSyncMetadata,
  updateEntityHashBaselineFromChanges,
  type SyncDeltaChange,
} from "./centralSyncClient";

const SYNC_EVENT = "restocash-data-sync";
const SYNC_STORAGE_KEY = "restocash_sync_pulse";
const LIVE_SYNC_CHANNEL_NAME = "restocash-live-sync";
const GLOBAL_ERP_STATE_ROW_ID = "global_erp_state";
const OFFLINE_PENDING_SYNC_KEY = "restocash_offline_pending_sync_v1";

let activeQueryClient: QueryClient | null = null;
let liveChannel: ReturnType<typeof supabase.channel> | null = null;
let isApplyingRemoteState = false;
let isSyncingNow = false;
let cloudGoLiveResetChecked = false;
let cloudPreDec4CleanupChecked = false;
let cloudRealStocktakeSyncChecked = false;
let cloudRealMenuSyncChecked = false;
let lastSyncAtIso: string | null = null;
let isRealtimeSubscribed = false;
let hasCloudSession = false;
let lastPushedGlobalFingerprint = "";
let lastRemoteGlobalUpdatedAt = "";
let lastRemoteGlobalStateUpdatedAt = 0;
let remoteGlobalRowExists: boolean | null = null;
let hasConfirmedRemoteSnapshot = false;
let lastCloudSessionUserId = "";
let lastLinkedProfileUserId = "";
let lastFocusCloudSyncAt = 0;
let hasLocalUnsyncedMutation = false;
let activeCloudSyncPromise: Promise<any> | null = null;
let backgroundCloudSyncQueued = false;
let manualCloudSyncQueued = false;
let consecutiveCloudSyncFailures = 0;
let nextBackgroundCloudSyncAt = 0;
const BACKGROUND_SYNC_BACKOFF_MS = [5_000, 10_000, 20_000, 30_000, 60_000] as const;

function computePayloadFingerprint(payload: Record<string, any>): string {
  try {
    const { _updatedAt: _ignoredUpdatedAt, ...stable } = payload || {};
    return JSON.stringify(stable);
  } catch {
    return `${Date.now()}`;
  }
}

export function resetCloudSyncCaches(): void {
  lastPushedGlobalFingerprint = "";
  lastRemoteGlobalUpdatedAt = "";
  lastRemoteGlobalStateUpdatedAt = 0;
  remoteGlobalRowExists = null;
  hasConfirmedRemoteSnapshot = false;
  lastCloudSessionUserId = "";
  lastLinkedProfileUserId = "";
  hasLocalUnsyncedMutation = false;
  backgroundCloudSyncQueued = false;
  manualCloudSyncQueued = false;
  consecutiveCloudSyncFailures = 0;
  nextBackgroundCloudSyncAt = 0;
  clearEntityHashBaseline();
}

function isNavigatorOnline(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine !== false;
}

function hasPendingOfflineChanges(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(OFFLINE_PENDING_SYNC_KEY) === "1";
  } catch {
    return false;
  }
}

function setPendingOfflineChanges(pending: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (pending) {
      window.localStorage.setItem(OFFLINE_PENDING_SYNC_KEY, "1");
    } else {
      window.localStorage.removeItem(OFFLINE_PENDING_SYNC_KEY);
    }
  } catch {
    // ignore
  }
}

const CLIENT_INSTANCE_ID =
  typeof window !== "undefined"
    ? `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    : "server";

export interface AppSyncStatus {
  connected: boolean;
  isOnline: boolean;
  pendingOfflineSync: boolean;
  hasCloudSession: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  mode: "cloud+realtime" | "cloud" | "realtime" | "local" | "offline";
}

function emitSyncStatusChanged() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("restocash-sync-status", {
      detail: getAppSyncStatus(),
    }),
  );
}

export function getAppSyncStatus(): AppSyncStatus {
  const online = isNavigatorOnline();
  const pendingOfflineSync = hasPendingOfflineChanges();
  return {
    connected: online && hasCloudSession && isRealtimeSubscribed,
    isOnline: online,
    pendingOfflineSync,
    hasCloudSession,
    isSyncing: isSyncingNow,
    lastSyncAt: lastSyncAtIso,
    mode: !online
      ? "offline"
      : !hasCloudSession
        ? "local"
        : isRealtimeSubscribed
          ? "cloud+realtime"
          : "cloud",
  };
}

function extractRecordTimestamp(item: any): number {
  if (!item || typeof item !== "object") return 0;
  const candidate =
    item.updated_at_ms ||
    item.updated_at ||
    item.updatedAt ||
    item.deleted_at ||
    item.deletedAt ||
    item.settled_at ||
    item.closed_at ||
    item.end_at ||
    item._updatedAt ||
    item.modified_at ||
    item.created_at ||
    item.createdAt ||
    item.timestamp ||
    item.date ||
    0;
  if (typeof candidate === "number") {
    return Number.isFinite(candidate) ? candidate : 0;
  }
  const parsed = new Date(candidate).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * A recovery marker is a conflict-resolution floor, not a business date.
 * It must never affect the chronological ordering shown in the ERP UI.
 */
function extractRecordConflictTimestamp(item: any): number {
  const restoreAt = Number(item?._syncRestoreAt || 0);
  return Math.max(Number.isFinite(restoreAt) ? restoreAt : 0, extractRecordTimestamp(item));
}

const TIMESTAMP_ORDERED_SYNC_COLLECTIONS = [
  "vouchers",
  "treasuryTransactions",
  "journalEntries",
  "employeeCustodies",
  "attendance",
  "loans",
  "payrolls",
  "restaurantShifts",
  "restaurantRefundRecords",
  "orders",
  "localOrders",
  "sales_invoices",
  "salesInvoices",
  "parkShifts",
  "parkTicketTransactions",
  "gateScanLogs",
  "reservations",
  "purchaseOrders",
  "purchaseInvoices",
  "inventoryDocuments",
  "reconciliations",
  "warehouseTransfers",
  "warehouseTransactions",
  "mallPayments",
  "mallGardenRevenues",
  "mallGardenExpenses",
  "mallTerminatedContractsArchive",
  "auditLogs",
] as const;

/** Sort chronological activity lists newest-first without changing equal-time order. */
export function sortTimestampedRecordsNewestFirst<T>(records: readonly T[]): T[] {
  return records
    .map((record, originalIndex) => ({
      record,
      originalIndex,
      timestamp: extractRecordTimestamp(record),
    }))
    .sort((left, right) => {
      const timestampDifference = right.timestamp - left.timestamp;
      return timestampDifference || left.originalIndex - right.originalIndex;
    })
    .map(({ record }) => record);
}

function sortTimestampOrderedStateCollections(state: Record<string, any>): void {
  if (!state || typeof state !== "object") return;
  for (const collection of TIMESTAMP_ORDERED_SYNC_COLLECTIONS) {
    if (Array.isArray(state[collection])) {
      state[collection] = sortTimestampedRecordsNewestFirst(state[collection]);
    }
  }
}

function mergeDeletedEntitiesMap(
  localMap?: Record<string, Record<string, number>> | null,
  remoteMap?: Record<string, Record<string, number>> | null,
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  const applySource = (src?: Record<string, Record<string, number>> | null) => {
    if (!src || typeof src !== "object") return;
    for (const [collection, idMap] of Object.entries(src)) {
      if (!collection || !idMap || typeof idMap !== "object") continue;
      if (!result[collection]) result[collection] = {};
      for (const [id, rawTs] of Object.entries(idMap)) {
        const cleanId = String(id || "").trim();
        const ts = Number(rawTs || 0);
        if (cleanId && Number.isFinite(ts) && ts > 0) {
          result[collection][cleanId] = Math.max(Number(result[collection][cleanId] || 0), ts);
        }
      }
    }
  };
  applySource(localMap);
  applySource(remoteMap);
  return result;
}

interface MergeByIdOptions<T> {
  preferLocalOnTie?: boolean;
  deletedTimestamps?: Record<string, number>;
  idExtractor?: (item: T) => string;
  preserveSoftDeleted?: boolean;
  /** Only an explicit restore watermark may supersede tombstones for protected entities. */
  requireExplicitRestore?: boolean;
  forceRemoteIds?: Set<string>;
}

export function mergeById<T extends Record<string, any>>(
  localList: T[] = [],
  remoteList: T[] = [],
  deletedIds: Set<string> = new Set(),
  timestampExtractor?: (item: T) => number,
  options?: MergeByIdOptions<T>,
): T[] {
  const getId = options?.idExtractor || ((item: T) => (item?.id ? String(item.id) : ""));
  const getTs = timestampExtractor || extractRecordTimestamp;
  const deletedTimestamps = options?.deletedTimestamps || {};
  const preferLocalOnTie = Boolean(options?.preferLocalOnTie);
  const preserveSoftDeleted = Boolean(options?.preserveSoftDeleted);

  const isTombstoned = (id: string, item: T): boolean => {
    if (deletedIds.has(id)) return true;
    const delTs = Number(deletedTimestamps[id] || 0);
    if (delTs <= 0) return false;
    // A verified restore marker (or a later real edit) supersedes an older
    // timestamp tombstone. Clear the merged tombstone so it cannot re-hide
    // the record on the next bootstrap.
    const explicitRestoreAt = Number(item?._syncRestoreAt || 0);
    const itemTs = options?.requireExplicitRestore
      ? (Number.isFinite(explicitRestoreAt) ? explicitRestoreAt : 0)
      : Math.max(getTs(item), extractRecordConflictTimestamp(item));
    if (itemTs > delTs) {
      delete deletedTimestamps[id];
      return false;
    }
    return true;
  };

  const map = new Map<string, T>();
  for (const item of localList) {
    if (!item) continue;
    const id = getId(item);
    if (!id) continue;
    if (isTombstoned(id, item)) {
      if (preserveSoftDeleted) {
        map.set(id, { ...item, deleted: true });
      }
      continue;
    }
    map.set(id, item);
  }
  for (const item of remoteList) {
    if (!item) continue;
    const id = getId(item);
    if (!id) continue;
    if (isTombstoned(id, item)) {
      if (preserveSoftDeleted) {
        const existing = map.get(id);
        map.set(id, existing ? { ...item, ...existing, deleted: true } : { ...item, deleted: true });
      }
      continue;
    }
    const existing = map.get(id);
    if (!existing) {
      map.set(id, item);
      continue;
    }
    // _syncRestoreAt is a conflict-resolution watermark. It is deliberately
    // separate from created_at so a restore never changes the business date.
    const localTs = Math.max(getTs(existing), extractRecordConflictTimestamp(existing));
    const remoteTs = Math.max(getTs(item), extractRecordConflictTimestamp(item));
    const localDeleted = existing.deleted === true || String(existing.deleted || "").toLowerCase() === "true";
    const remoteDeleted = item.deleted === true || String(item.deleted || "").toLowerCase() === "true";

    // A stale offline copy must never re-apply a soft delete after a verified restore.
    // Conversely, a genuinely newer delete remains authoritative.
    if (localDeleted !== remoteDeleted) {
      if (remoteTs > localTs) {
        map.set(id, { ...existing, ...item, deleted: remoteDeleted });
      } else {
        map.set(id, existing);
      }
      continue;
    }

    if (remoteTs > localTs) {
      map.set(id, { ...existing, ...item });
    } else if (localTs > remoteTs) {
      map.set(id, existing);
    } else if (options?.forceRemoteIds?.has(id) || !preferLocalOnTie) {
      // A server-reported conflict makes the cloud record authoritative for this
      // exact entity, even when its timestamp ties the local copy.
      map.set(id, { ...existing, ...item });
    }
  }
  return Array.from(map.values());
}

function isPendingOrderStatusForSync(status?: string | null): boolean {
  const normalized = String(status || "").toLowerCase().trim();
  return (
    !normalized ||
    normalized === "pending" ||
    normalized === "preparing" ||
    normalized === "in_kitchen" ||
    normalized === "ready" ||
    normalized === "draft" ||
    normalized === "sent_to_cashier" ||
    normalized === "in_checkout"
  );
}

function filterClearedLocalOrders(
  orders: any[],
  clearedBeforeTs: number,
  cancelledIds: Set<string>,
): any[] {
  return orders.filter((order: any) => {
    if (!order || !order.id) return false;
    const id = String(order.id);
    const pending = isPendingOrderStatusForSync(order.status);
    if (pending && cancelledIds.has(id)) return false;
    if (pending && clearedBeforeTs > 0) {
      const ts = new Date(order.created_at || order.updated_at || 0).getTime();
      if (!isNaN(ts) && ts > 0 && ts <= clearedBeforeTs) return false;
    }
    return true;
  });
}

export function buildCompactErpPayload() {
  const state = erpStore.getState() as any;
  const ordersClearedBeforeTs = tableOrdersStore.getClearedBeforeTs();
  const cancelledOrderIds = Array.from(tableOrdersStore.getCancelledIds());
  const paidCashierIds = Array.from(tableOrdersStore.getPaidCashierIds());
  const cancelledSet = new Set<string>(cancelledOrderIds);

  let localOrders: any[] = [];
  let localTables: any[] = [];
  if (typeof window !== "undefined") {
    try {
      const parsedOrders = JSON.parse(window.localStorage.getItem("pos_local_orders") || "[]");
      localOrders = Array.isArray(parsedOrders)
        ? filterClearedLocalOrders(parsedOrders, ordersClearedBeforeTs, cancelledSet)
        : [];
    } catch {
      localOrders = [];
    }
    try {
      const parsedTables = JSON.parse(
        window.localStorage.getItem("restocash_local_tables_v1") || "[]",
      );
      localTables = Array.isArray(parsedTables) ? parsedTables : [];
    } catch {
      localTables = [];
    }
  }

  const warehouseSnapshot = localWarehouseStore.getSyncSnapshot();

  return {
    _updatedAt: state._updatedAt || Date.now(),
    production_golive_reset_2026_12_06: Boolean(state.production_golive_reset_2026_12_06),
    productionResetEpoch: Number(state.productionResetEpoch || PRODUCTION_GOLIVE_RESET_EPOCH),
    treasuryCleanupEpoch: Number(state.treasuryCleanupEpoch || 0),
    treasuryCleanupAt: state.treasuryCleanupAt || null,
    pre_dec4_cleanup_2026_12_04: Boolean(state.pre_dec4_cleanup_2026_12_04),
    ordersClearedBeforeTs,
    cancelledOrderIds,
    paidCashierIds,
    localTables,
    warehouses: warehouseSnapshot.warehouses,
    warehouseInventory: warehouseSnapshot.warehouseInventory,
    warehouseInventoryItems: warehouseSnapshot.warehouseInventoryItems,
    warehouseTransfers: warehouseSnapshot.warehouseTransfers,
    warehouseTransactions: warehouseSnapshot.warehouseTransactions,
    deletedWarehouseIds: warehouseSnapshot.deletedWarehouseIds,
    deletedInventoryItemIds: warehouseSnapshot.deletedInventoryItemIds,
    deletedEntities: state.deletedEntities || {},
    accounts: state.accounts || [],
    employees: state.employees || [],
    deletedEmployeeIds: state.deletedEmployeeIds || LEGACY_DEFAULT_EMPLOYEE_IDS,
    users: state.users || [],
    userPermissions: state.userPermissions || {},
    permissionTiers: erpStore.getPermissionTiers(),
    deletedPermissionTierIds: state.deletedPermissionTierIds || [],
    deletedUsernames: Array.from(readDeletedUsernames()),
    attendance: state.attendance || [],
    loans: state.loans || [],
    payrolls: state.payrolls || [],
    restaurantShifts: state.restaurantShifts || [],
    restaurantActiveShift: state.restaurantActiveShift || null,
    restaurantRefundRecords: state.restaurantRefundRecords || [],
    restaurantOperationalTreasuries: state.restaurantOperationalTreasuries || [],
    parkShifts: state.parkShifts || [],
    parkActiveShift: state.parkActiveShift || null,
    parkTicketTransactions: state.parkTicketTransactions || [],
    parkTicketItems: state.parkTicketItems || [],
    parkCustomers: state.parkCustomers || [],
    parkOperationalTreasuries: state.parkOperationalTreasuries || [],
    parkGames: state.parkGames || [],
    vouchers: state.vouchers || [],
    customVoucherCategories: Array.isArray(state.customVoucherCategories)
      ? state.customVoucherCategories
      : [],
    employeeCustodies: state.employeeCustodies || [],
    reservations: state.reservations || [],
    gateScanLogs: (state.gateScanLogs || []).slice(0, 150),
    journalEntries: state.journalEntries || [],
    deletedJournalEntries: state.deletedJournalEntries || [],
    treasuries: state.treasuries || [],
    treasuryTransactions: state.treasuryTransactions || [],
    suppliers: state.suppliers || [],
    purchaseOrders: state.purchaseOrders || [],
    inventoryDocuments: state.inventoryDocuments || [],
    extendedInventoryItems: { ...(state.extendedInventoryItems || {}) },
    reconciliations: state.reconciliations || [],
    mallShops: state.mallShops || [],
    mallPayments: state.mallPayments || [],
    mallGardenRevenues: state.mallGardenRevenues || [],
    mallGardenExpenses: state.mallGardenExpenses || [],
    mallTerminatedContractsArchive: state.mallTerminatedContractsArchive || [],
    orders: state.orders || [],
    sales_invoices: state.sales_invoices || [],
    auditLogs: (state.auditLogs || []).slice(0, 150),
    salesInvoices: state.salesInvoices || [],
    purchaseInvoices: state.purchaseInvoices || [],
    inventoryItems: state.inventoryItems || [],
    menuRecipes: state.menuRecipes || [],
    localOrders: Array.isArray(localOrders) ? localOrders.slice(0, 100) : [],
  };
}



/**
 * Find obsolete local-ID aliases that are superseded by one unambiguous Auth
 * UUID. The caller converts these IDs/names into durable deletion tombstones
 * so other devices cannot replay the same stale aliases indefinitely.
 */
export function findLegacyUserAliasesCoveredByAuthUsers(
  currentUsers: any[],
  incomingUsers: any[],
): { userIds: string[]; usernames: string[] } {
  const records = [
    ...(Array.isArray(currentUsers) ? currentUsers : []),
    ...(Array.isArray(incomingUsers) ? incomingUsers : []),
  ].filter(Boolean);
  const idsByEmail = new Map<string, Set<string>>();
  const activeCloudNames = new Set<string>();

  for (const user of records) {
    const id = String(user?.id || "").trim().toLowerCase();
    if (!STABLE_AUTH_USER_ID_REGEX.test(id) || user?.is_active === false || user?.deleted === true) continue;
    const email = String(user?.email || "").trim().toLowerCase();
    const username = String(user?.username || "").trim().toLowerCase();
    if (email) {
      const ids = idsByEmail.get(email) || new Set<string>();
      ids.add(id);
      idsByEmail.set(email, ids);
      if (email.includes("@")) activeCloudNames.add(email.split("@")[0]);
    }
    if (username) activeCloudNames.add(username);
  }

  const userIds = new Set<string>();
  const usernames = new Set<string>();
  for (const user of records) {
    const id = String(user?.id || "").trim().toLowerCase();
    if (!id || STABLE_AUTH_USER_ID_REGEX.test(id)) continue;
    const email = String(user?.email || "").trim().toLowerCase();
    const matchingIds = email ? idsByEmail.get(email) : undefined;
    if (matchingIds?.size !== 1) continue;

    userIds.add(id);
    const username = String(user?.username || "").trim().toLowerCase();
    if (username && !activeCloudNames.has(username)) usernames.add(username);
  }

  return {
    userIds: Array.from(userIds),
    usernames: Array.from(usernames),
  };
}

const STABLE_AUTH_USER_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Merge directory records by immutable Auth UUID, not mutable username.
 * Legacy local rows are attached to a UUID row only when their email uniquely
 * identifies that UUID. This prevents a username rename from creating a second
 * user while avoiding accidental merges of two separate Auth accounts.
 */
export function mergeManagedUsersByStableIdentity(
  currentUsers: any[],
  incomingUsers: any[],
  options?: {
    deletedUsernames?: Set<string>;
    deletedUserIds?: Set<string>;
    preferLocalOnTie?: boolean;
  },
): any[] {
  const currentList = Array.isArray(currentUsers) ? currentUsers.filter(Boolean) : [];
  const incomingList = Array.isArray(incomingUsers) ? incomingUsers.filter(Boolean) : [];
  const allRecords = [...currentList, ...incomingList];
  const deletedNames = options?.deletedUsernames || new Set<string>();
  const deletedIds = options?.deletedUserIds || new Set<string>();
  const preferLocalOnTie = Boolean(options?.preferLocalOnTie);

  const uuidIdsByEmail = new Map<string, Set<string>>();
  for (const user of allRecords) {
    const id = String(user?.id || "").trim().toLowerCase();
    const email = String(user?.email || "").trim().toLowerCase();
    if (!STABLE_AUTH_USER_ID_REGEX.test(id) || !email) continue;
    const ids = uuidIdsByEmail.get(email) || new Set<string>();
    ids.add(id);
    uuidIdsByEmail.set(email, ids);
  }

  const identityKey = (user: any): string => {
    const id = String(user?.id || "").trim().toLowerCase();
    if (STABLE_AUTH_USER_ID_REGEX.test(id)) return "auth:" + id;

    const email = String(user?.email || "").trim().toLowerCase();
    const matchingIds = email ? uuidIdsByEmail.get(email) : undefined;
    // A unique Auth email is the safe bridge from an old local ID to its
    // current Supabase UUID, even when the username has since changed.
    if (matchingIds?.size === 1) return "auth:" + Array.from(matchingIds)[0];
    if (email) return "email:" + email;
    if (id) return "legacy:" + id;
    const username = String(user?.username || "").trim().toLowerCase();
    return username ? "username:" + username : "";
  };

  // Keep cached local credentials indexed before applying user-deletion tombstones.
  // A legacy local ID may be tombstoned precisely because its UUID-backed cloud
  // replacement exists; its password is still needed for offline login on this device.
  const localCredentialByIdentity = new Map<string, { user: any; timestamp: number }>();
  for (const user of currentList) {
    const password = typeof user?.password === "string" ? user.password.trim() : "";
    const key = identityKey(user);
    if (!password || !key) continue;
    const raw = user?.password_changed_at || user?.updated_at || user?.created_at || 0;
    const timestamp = typeof raw === "number"
      ? raw
      : Date.parse(String(raw || "")) || 0;
    const previous = localCredentialByIdentity.get(key);
    if (!previous || timestamp >= previous.timestamp) {
      localCredentialByIdentity.set(key, { user, timestamp });
    }
  }

  const groups = new Map<string, Array<{ user: any; incoming: boolean }>>();
  const addRecords = (records: any[], incoming: boolean) => {
    for (const user of records) {
      const username = String(user?.username || "").trim().toLowerCase();
      const id = String(user?.id || "").trim().toLowerCase();
      const key = identityKey(user);
      if (!key || !username) continue;
      if (deletedNames.has(username) || (id && deletedIds.has(id))) continue;
      const canonicalId = key.startsWith("auth:") ? key.slice(5) : "";
      if (canonicalId && deletedIds.has(canonicalId)) continue;
      const items = groups.get(key) || [];
      items.push({ user, incoming });
      groups.set(key, items);
    }
  };
  addRecords(currentList, false);
  addRecords(incomingList, true);

  const merged: any[] = [];
  for (const [key, entries] of groups) {
    let selected: any = {};
    let selectedTimestamp = -1;
    let selectedIsIncoming = false;
    let bestAuthRecord: any = null;
    let bestAuthTimestamp = -1;
    let bestCredential: any = null;
    let bestCredentialTimestamp = -1;

    for (const entry of entries) {
      const user = entry.user;
      const timestamp = extractRecordTimestamp(user);
      const remoteWins = timestamp > selectedTimestamp ||
        (timestamp === selectedTimestamp && entry.incoming && !preferLocalOnTie) ||
        (timestamp === selectedTimestamp && !entry.incoming && preferLocalOnTie && selectedIsIncoming);

      if (timestamp > bestAuthTimestamp &&
          STABLE_AUTH_USER_ID_REGEX.test(String(user?.id || "").trim())) {
        bestAuthRecord = user;
        bestAuthTimestamp = timestamp;
      } else if (
        bestAuthRecord &&
        timestamp === bestAuthTimestamp &&
        STABLE_AUTH_USER_ID_REGEX.test(String(user?.id || "").trim()) &&
        entry.incoming &&
        !preferLocalOnTie
      ) {
        bestAuthRecord = user;
      }

      const password = typeof user?.password === "string" ? user.password.trim() : "";
      if (password) {
        const credentialRaw = user?.password_changed_at || user?.updated_at || user?.created_at || 0;
        const credentialTimestamp = typeof credentialRaw === "number"
          ? credentialRaw
          : Date.parse(String(credentialRaw || "")) || 0;
        if (!bestCredential || credentialTimestamp >= bestCredentialTimestamp) {
          bestCredential = user;
          bestCredentialTimestamp = credentialTimestamp;
        }
      }

      if (remoteWins || selectedTimestamp < 0) {
        selected = { ...selected, ...user };
        selectedTimestamp = timestamp;
        selectedIsIncoming = entry.incoming;
      } else {
        selected = { ...user, ...selected };
      }
    }

    // The Auth-backed row is canonical for mutable identity fields. Other
    // fields still merge by timestamp and cached local credentials are retained.
    if (bestAuthRecord) {
      selected.id = bestAuthRecord.id;
      if (String(bestAuthRecord.username || "").trim()) selected.username = bestAuthRecord.username;
      if (String(bestAuthRecord.email || "").trim()) selected.email = bestAuthRecord.email;
    } else if (key.startsWith("auth:")) {
      selected.id = key.slice(5);
    }

    if (bestCredential) {
      selected.password = bestCredential.password;
      if (bestCredential.password_changed_at) {
        selected.password_changed_at = bestCredential.password_changed_at;
      }
      if (bestCredential.must_change_password !== undefined) {
        selected.must_change_password = bestCredential.must_change_password;
      }
    } else {
      delete selected.password;
    }

    const cachedLocal = localCredentialByIdentity.get(key)?.user;
    const cachedPassword = typeof cachedLocal?.password === "string" ? cachedLocal.password.trim() : "";
    if (cachedPassword) {
      selected.password = cachedPassword;
      if (cachedLocal.password_changed_at) {
        selected.password_changed_at = cachedLocal.password_changed_at;
      }
      if (cachedLocal.must_change_password !== undefined) {
        selected.must_change_password = cachedLocal.must_change_password;
      }
    }

    const finalUsername = String(selected.username || "").trim().toLowerCase();
    const finalId = String(selected.id || "").trim().toLowerCase();
    if (!finalUsername || deletedNames.has(finalUsername) || (finalId && deletedIds.has(finalId))) {
      continue;
    }
    merged.push(selected);
  }

  return merged;
}

export function applyIncomingErpPayload(
  incoming: Record<string, any> | null | undefined,
  options?: {
    persistToCloudIfAuthenticated?: boolean;
    forceRemoteEntityIds?: Record<string, string[]>;
  },
): boolean {
  if (!incoming || typeof incoming !== "object") return false;
  if (typeof window === "undefined") return false;

  isApplyingRemoteState = true;
  try {
    const current = erpStore.getState() as any;
    const localResetEpoch = Number(current.productionResetEpoch || 0);
    const incomingResetEpoch = Number(incoming.productionResetEpoch || 0);

    // Reject stale pre-reset payloads from older browsers/tabs/Supabase rows so deleted shifts/orders/employees never resurrect
    if (localResetEpoch > 0 && incomingResetEpoch < localResetEpoch) {
      if (options?.persistToCloudIfAuthenticated) {
        void pushGlobalErpStateToSupabase();
      }
      return false;
    }

    const isAuthoritativeResetOverride = incomingResetEpoch > localResetEpoch;
    const localStateUpdatedAt = Number(current._updatedAt || 0);
    const remoteStateUpdatedAt = Number(incoming._updatedAt || 0);
    // Being offline is not proof of a local edit: on reconnect, a stale offline
    // snapshot must not win ties over the newer cloud state. Prefer local only when
    // the local snapshot itself is newer or this client has a real unsynced mutation.
    const preferLocalOnTie =
      !isAuthoritativeResetOverride &&
      (localStateUpdatedAt > remoteStateUpdatedAt || hasLocalUnsyncedMutation);

    // 0. Apply pending-order clear watermark & cancelled/paid tombstones FIRST so cleared orders NEVER resurrect
    tableOrdersStore.applyRemoteClearedBeforeTs(
      incoming.ordersClearedBeforeTs,
      incoming.cancelledOrderIds,
      incoming.paidCashierIds,
    );
    const effectiveOrdersClearedBeforeTs = tableOrdersStore.getClearedBeforeTs();
    const effectiveCancelledOrderIds = tableOrdersStore.getCancelledIds();

    // 0b. Merge universal deletion tombstones across all ERP collections (Union + Max timestamp)
    const mergedDeletedEntities = mergeDeletedEntitiesMap(
      current.deletedEntities,
      incoming.deletedEntities,
    );
    // Legacy snapshots may retain a soft-deleted treasury row without a matching
    // deletedEntities marker. Promote that archival flag before merge so a stale
    // device cannot revive it merely because its cached updated_at is newer.
    const softDeletedTreasuryRows = [
      ...(Array.isArray(current.treasuries) ? current.treasuries : []),
      ...(Array.isArray(incoming.treasuries) ? incoming.treasuries : []),
    ];
    for (const treasury of softDeletedTreasuryRows) {
      const treasuryId = String(treasury?.id || "").trim();
      const isSoftDeleted =
        treasury?.deleted === true || String(treasury?.deleted || "").trim().toLowerCase() === "true";
      if (!treasuryId || !isSoftDeleted) continue;
      if (!mergedDeletedEntities.treasuries) mergedDeletedEntities.treasuries = {};
      const deletedAt = extractRecordTimestamp(treasury) || Date.now();
      mergedDeletedEntities.treasuries[treasuryId] = Math.max(
        Number(mergedDeletedEntities.treasuries[treasuryId] || 0),
        deletedAt,
      );
    }
    const forceRemoteIdsFor = (entityType: string) =>
      new Set((options?.forceRemoteEntityIds?.[entityType] || []).map((id) => String(id)));

    // 1. Deleted tombstones (Users & Employees & Journal Entries)
    const deletedUsernames = new Set<string>(readDeletedUsernames());
    if (Array.isArray(incoming.deletedUsernames)) {
      for (const uname of incoming.deletedUsernames) {
        if (typeof uname === "string" && uname.trim()) {
          addDeletedUsername(uname);
          deletedUsernames.add(uname.trim().toLowerCase());
        }
      }
    }

    const deletedUserIds = new Set<string>([
      ...Object.keys(mergedDeletedEntities?.users || {}),
    ]);
    // A cloud-confirmed active Auth UUID is authoritative over an old local username
    // tombstone. This repairs historical username rename/delete markers without
    // reviving genuinely deleted Auth identities.
    if (Array.isArray(incoming.users)) {
      const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const activeCloudNames = new Set<string>();
      for (const user of incoming.users) {
        const id = String(user?.id || "").trim();
        if (!uuidPattern.test(id) || deletedUserIds.has(id) || user?.is_active === false || user?.deleted === true) {
          continue;
        }
        const username = String(user?.username || "").trim().toLowerCase();
        const email = String(user?.email || "").trim().toLowerCase();
        if (username) activeCloudNames.add(username);
        if (email.includes("@")) activeCloudNames.add(email.split("@")[0]);
      }
      for (const activeName of activeCloudNames) {
        deletedUsernames.delete(activeName);
        removeDeletedUsername(activeName);
      }
    }

    const deletedEmpIds = new Set<string>([
      ...LEGACY_DEFAULT_EMPLOYEE_IDS,
      ...(Array.isArray(current.deletedEmployeeIds) ? current.deletedEmployeeIds : []),
      ...(Array.isArray(incoming.deletedEmployeeIds) ? incoming.deletedEmployeeIds : []),
    ]);

    const deletedJournalIds = new Set<string>([
      ...(Array.isArray(current.deletedJournalEntries)
        ? current.deletedJournalEntries.map((e: any) => String(e.id))
        : []),
      ...(Array.isArray(incoming.deletedJournalEntries)
        ? incoming.deletedJournalEntries.map((e: any) => String(e.id))
        : []),
    ]);

    // 2. Merge or Replace Employees (HR)
    const mergedEmployees = isAuthoritativeResetOverride
      ? Array.isArray(incoming.employees)
        ? incoming.employees.filter((e: any) => e && !deletedEmpIds.has(String(e.id)))
        : current.employees || []
      : Array.isArray(incoming.employees)
        ? mergeById(
            current.employees || [],
            incoming.employees,
            deletedEmpIds,
            (e: any) => new Date(e?.updated_at || e?.hire_date || 0).getTime() || 0,
            { preferLocalOnTie },
          )
        : (current.employees || []).filter((e: any) => !deletedEmpIds.has(String(e.id)));

    // 3. Merge Users & Permissions
    // Stable Auth UUIDs prevent renamed users and stale local aliases from
    // being treated as separate accounts or reintroduced by older snapshots.
    let mergedUsers = mergeManagedUsersByStableIdentity(
      Array.isArray(current.users) ? current.users : [],
      Array.isArray(incoming.users) ? incoming.users : [],
      { deletedUsernames, deletedUserIds, preferLocalOnTie },
    );

    // Turn superseded legacy local aliases into durable tombstones. This is
    // the cleanup barrier that prevents an older device/outbox from replaying
    // the same synthetic user row on the next synchronization.
    const legacyUserAliases = findLegacyUserAliasesCoveredByAuthUsers(
      Array.isArray(current.users) ? current.users : [],
      Array.isArray(incoming.users) ? incoming.users : [],
    );
    if (legacyUserAliases.userIds.length > 0) {
      if (!mergedDeletedEntities.users) mergedDeletedEntities.users = {};
      const deletedAt = Date.now();
      for (const legacyId of legacyUserAliases.userIds) {
        mergedDeletedEntities.users[legacyId] = Math.max(
          Number(mergedDeletedEntities.users[legacyId] || 0),
          deletedAt,
        );
        deletedUserIds.add(legacyId);
      }
    }
    for (const oldUsername of legacyUserAliases.usernames) {
      deletedUsernames.add(oldUsername);
      addDeletedUsername(oldUsername);
    }

    const consolidatedAppSyncUsers = consolidateFirstAdminUsers(mergedUsers);
    mergedUsers = consolidatedAppSyncUsers.users;
    if (consolidatedAppSyncUsers.keptAdmin) {
      const keptUname = String(consolidatedAppSyncUsers.keptAdmin.username || "")
        .trim()
        .toLowerCase();
      for (const removed of consolidatedAppSyncUsers.removedAdmins) {
        const dupUname = String(removed.username || "").trim().toLowerCase();
        if (dupUname && dupUname !== keptUname) {
          deletedUsernames.add(dupUname);
        }
      }
      deletedUsernames.delete(keptUname);
    }

    const mergedUserPermissions: Record<string, any> = preferLocalOnTie
      ? {
          ...(incoming.userPermissions || {}),
          ...(current.userPermissions || {}),
        }
      : {
          ...(current.userPermissions || {}),
          ...(incoming.userPermissions || {}),
        };
    for (const user of mergedUsers) {
      const uname = String(user?.username || "").trim().toLowerCase();
      if (uname && user?.permissions && Object.keys(user.permissions).length > 0) {
        mergedUserPermissions[uname] = { ...user.permissions };
      }
    }
    for (const uname of deletedUsernames) {
      delete mergedUserPermissions[uname];
    }

    // 4. Merge or Replace Shifts, Tickets, Vouchers, Journals, Treasuries, Accounts, Mall, Park, AuditLogs
    const mergedRestaurantShifts = isAuthoritativeResetOverride
      ? Array.isArray(incoming.restaurantShifts)
        ? incoming.restaurantShifts
        : []
      : mergeById(
          current.restaurantShifts || [],
          Array.isArray(incoming.restaurantShifts) ? incoming.restaurantShifts : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.restaurantShifts },
        );

    const mergedParkShifts = isAuthoritativeResetOverride
      ? Array.isArray(incoming.parkShifts)
        ? incoming.parkShifts
        : []
      : mergeById(
          current.parkShifts || [],
          Array.isArray(incoming.parkShifts) ? incoming.parkShifts : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.parkShifts },
        );

    const voidedTargetIds = new Set<string>();
    const combinedAuditLogs = isAuthoritativeResetOverride
      ? Array.isArray(incoming.auditLogs)
        ? incoming.auditLogs
        : []
      : mergeById(
          current.auditLogs || [],
          Array.isArray(incoming.auditLogs) ? incoming.auditLogs : [],
          new Set(),
          undefined,
          { preferLocalOnTie },
        ).sort(
          (a: any, b: any) =>
            new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime(),
        );

    for (const log of combinedAuditLogs) {
      if ((log as any)?.actionType === "VOID" && (log as any)?.targetId) {
        voidedTargetIds.add(String((log as any).targetId));
      }
    }

    const mergedParkTickets = isAuthoritativeResetOverride
      ? Array.isArray(incoming.parkTicketTransactions)
        ? incoming.parkTicketTransactions
        : []
      : mergeById(
          current.parkTicketTransactions || [],
          Array.isArray(incoming.parkTicketTransactions) ? incoming.parkTicketTransactions : [],
          voidedTargetIds,
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.parkTicketTransactions },
        );

    const mergedVouchers = isAuthoritativeResetOverride
      ? Array.isArray(incoming.vouchers)
        ? incoming.vouchers
        : []
      : mergeById(
          current.vouchers || [],
          Array.isArray(incoming.vouchers) ? incoming.vouchers : [],
          new Set(),
          undefined,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.vouchers,
            preserveSoftDeleted: true,
            forceRemoteIds: forceRemoteIdsFor("vouchers"),
          },
        );

    const normalizeVoucherCategoryList = (items: any[]): any[] => {
      const bySemanticKey = new Map<string, any>();
      for (const raw of items || []) {
        if (!raw || typeof raw !== "object") continue;
        const type = raw.type === "receipt" ? "receipt" : "payment";
        const department = String(raw.department || "general").trim().toLowerCase();
        const name = String(raw.name || "").trim();
        if (!name) continue;
        const normName = name.toLowerCase().replace(/\s+/g, " ");
        const semanticKey = `${type}::${department}::${normName}`;
        const existing = bySemanticKey.get(semanticKey);
        if (!existing) {
          bySemanticKey.set(semanticKey, { ...raw, type, department, name });
        } else {
          const existingCreated = Date.parse(String(existing.created_at || "")) || 0;
          const incomingCreated = Date.parse(String(raw.created_at || "")) || 0;
          const existingUpdated = Number(existing._updatedAt || existing.updated_at_ms || 0);
          const incomingUpdated = Number(raw._updatedAt || raw.updated_at_ms || 0);
          const newer = incomingUpdated > existingUpdated ? raw : existing;
          const older = newer === raw ? existing : raw;
          const stableId =
            existingCreated && (!incomingCreated || existingCreated <= incomingCreated)
              ? existing.id || raw.id
              : raw.id || existing.id;
          const stableCreatedAt =
            existingCreated && (!incomingCreated || existingCreated <= incomingCreated)
              ? existing.created_at || raw.created_at
              : raw.created_at || existing.created_at;
          bySemanticKey.set(semanticKey, {
            ...older,
            ...newer,
            id: stableId,
            type,
            department,
            name: newer.name || older.name,
            account_code: newer.account_code || older.account_code || undefined,
            created_at: stableCreatedAt,
            _updatedAt: Math.max(existingUpdated, incomingUpdated) || undefined,
          });
        }
      }
      return Array.from(bySemanticKey.values());
    };

    const mergedCustomVoucherCategories = normalizeVoucherCategoryList(
      isAuthoritativeResetOverride
        ? Array.isArray(incoming.customVoucherCategories)
          ? incoming.customVoucherCategories
          : []
        : mergeById(
            Array.isArray(current.customVoucherCategories) ? current.customVoucherCategories : [],
            Array.isArray(incoming.customVoucherCategories) ? incoming.customVoucherCategories : [],
            new Set(),
            undefined,
            {
              preferLocalOnTie,
              deletedTimestamps: mergedDeletedEntities.customVoucherCategories,
            },
          ),
    );

    const mergedEmployeeCustodies = isAuthoritativeResetOverride
      ? Array.isArray(incoming.employeeCustodies)
        ? incoming.employeeCustodies
        : []
      : mergeById(
          current.employeeCustodies || [],
          Array.isArray(incoming.employeeCustodies) ? incoming.employeeCustodies : [],
          new Set(),
          (c: any) => new Date(c?.updated_at || c?.settled_at || c?.created_at || 0).getTime() || 0,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.employeeCustodies,
            forceRemoteIds: forceRemoteIdsFor("employeeCustodies"),
          },
        );

    const mergedReservations = isAuthoritativeResetOverride
      ? Array.isArray(incoming.reservations)
        ? incoming.reservations
        : []
      : mergeById(
          current.reservations || [],
          Array.isArray(incoming.reservations) ? incoming.reservations : [],
          new Set(),
          (r: any) => new Date(r?.updated_at || r?.created_at || 0).getTime() || 0,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.reservations },
        );

    const mergedGateScanLogs = isAuthoritativeResetOverride
      ? Array.isArray(incoming.gateScanLogs)
        ? incoming.gateScanLogs
        : []
      : mergeById(
          current.gateScanLogs || [],
          Array.isArray(incoming.gateScanLogs) ? incoming.gateScanLogs : [],
          new Set(),
          (s: any) => new Date(s?.scanned_at || 0).getTime() || 0,
          { preferLocalOnTie },
        ).slice(0, 500);

    const mergedDeletedJournalEntries = isAuthoritativeResetOverride
      ? Array.isArray(incoming.deletedJournalEntries)
        ? incoming.deletedJournalEntries
        : []
      : mergeById(
          current.deletedJournalEntries || [],
          Array.isArray(incoming.deletedJournalEntries) ? incoming.deletedJournalEntries : [],
          new Set(),
          undefined,
          { preferLocalOnTie },
        );

    const mergedJournalEntries = isAuthoritativeResetOverride
      ? Array.isArray(incoming.journalEntries)
        ? incoming.journalEntries
        : []
      : mergeById(
          current.journalEntries || [],
          Array.isArray(incoming.journalEntries) ? incoming.journalEntries : [],
          deletedJournalIds,
          undefined,
          {
            preferLocalOnTie,
            forceRemoteIds: forceRemoteIdsFor("journalEntries"),
          },
        );

    const mergedAttendance = isAuthoritativeResetOverride
      ? Array.isArray(incoming.attendance)
        ? incoming.attendance
        : []
      : mergeById(
          current.attendance || [],
          Array.isArray(incoming.attendance) ? incoming.attendance : [],
          new Set(),
          undefined,
          { preferLocalOnTie },
        );

    const mergedLoans = isAuthoritativeResetOverride
      ? Array.isArray(incoming.loans)
        ? incoming.loans
        : []
      : mergeById(
          current.loans || [],
          Array.isArray(incoming.loans) ? incoming.loans : [],
          new Set(),
          undefined,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.loans,
            forceRemoteIds: forceRemoteIdsFor("loans"),
          },
        );

    const mergedPayrolls = isAuthoritativeResetOverride
      ? Array.isArray(incoming.payrolls)
        ? incoming.payrolls
        : []
      : mergeById(
          current.payrolls || [],
          Array.isArray(incoming.payrolls) ? incoming.payrolls : [],
          new Set(),
          undefined,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.payrolls,
            forceRemoteIds: forceRemoteIdsFor("payrolls"),
          },
        );

    const mergedTreasuryTransactions = isAuthoritativeResetOverride
      ? Array.isArray(incoming.treasuryTransactions)
        ? incoming.treasuryTransactions
        : []
      : mergeById(
          current.treasuryTransactions || [],
          Array.isArray(incoming.treasuryTransactions) ? incoming.treasuryTransactions : [],
          new Set(),
          undefined,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.treasuryTransactions,
            forceRemoteIds: forceRemoteIdsFor("treasuryTransactions"),
          },
        );

    const mergedTreasuries = isAuthoritativeResetOverride
      ? Array.isArray(incoming.treasuries)
        ? incoming.treasuries.filter(
            (t: any) =>
              t?.id &&
              (!mergedDeletedEntities.treasuries?.[String(t.id)] || Boolean(t.deleted)),
          )
        : current.treasuries || []
      : mergeById(
          current.treasuries || [],
          Array.isArray(incoming.treasuries) ? incoming.treasuries : [],
          new Set(),
          undefined,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.treasuries,
            // Keep archived soft-deleted treasury rows in the snapshot while keeping them inactive.
            // A stale local updated_at must never restore a treasury after a cleanup tombstone.
            preserveSoftDeleted: true,
            requireExplicitRestore: true,
          },
        );

    const mergedAccounts = isAuthoritativeResetOverride
      ? Array.isArray(incoming.accounts)
        ? incoming.accounts.filter(
            (a: any) => a?.code && !mergedDeletedEntities.accounts?.[String(a.code)],
          )
        : current.accounts || []
      : Array.isArray(incoming.accounts)
        ? mergeById(
            current.accounts || [],
            incoming.accounts,
            new Set(),
            undefined,
            {
              preferLocalOnTie,
              deletedTimestamps: mergedDeletedEntities.accounts,
              idExtractor: (a: any) => (a?.code ? String(a.code) : ""),
              // Only an explicit restore watermark may revive a deleted ledger account.
              requireExplicitRestore: true,
            },
          )
        : (current.accounts || []).filter(
            (a: any) => a?.code && !mergedDeletedEntities.accounts?.[String(a.code)],
          );

    const archivedTreasuryAccountCodes = new Set(
      (mergedTreasuries || [])
        .filter(
          (treasury: any) =>
            treasury?.deleted &&
            treasury?.account_code &&
            !(mergedTreasuries || []).some(
              (candidate: any) =>
                candidate?.account_code === treasury.account_code && !candidate?.deleted,
            ),
        )
        .map((treasury: any) => String(treasury.account_code)),
    );
    const normalizedAccounts = (mergedAccounts || []).map((account: any) =>
      archivedTreasuryAccountCodes.has(String(account?.code || ""))
        ? { ...account, status: "inactive" }
        : account,
    );

    const mergedSuppliers = isAuthoritativeResetOverride
      ? Array.isArray(incoming.suppliers)
        ? incoming.suppliers
        : current.suppliers || []
      : mergeById(
          current.suppliers || [],
          Array.isArray(incoming.suppliers) ? incoming.suppliers : [],
          new Set(),
          undefined,
          {
            preferLocalOnTie,
            deletedTimestamps: mergedDeletedEntities.suppliers,
            preserveSoftDeleted: true,
          },
        );

    const mergedSalesInvoices = isAuthoritativeResetOverride
      ? Array.isArray(incoming.salesInvoices)
        ? incoming.salesInvoices
        : []
      : mergeById(
          current.salesInvoices || [],
          Array.isArray(incoming.salesInvoices) ? incoming.salesInvoices : [],
          voidedTargetIds,
          undefined,
          { preferLocalOnTie },
        );

    const mergedOrders = isAuthoritativeResetOverride
      ? Array.isArray(incoming.orders)
        ? incoming.orders
        : []
      : mergeById(
          current.orders || [],
          Array.isArray(incoming.orders) ? incoming.orders : [],
          voidedTargetIds,
          undefined,
          { preferLocalOnTie },
        );

    const mergedSalesInvoicesLegacy = isAuthoritativeResetOverride
      ? Array.isArray(incoming.sales_invoices)
        ? incoming.sales_invoices
        : []
      : mergeById(
          current.sales_invoices || [],
          Array.isArray(incoming.sales_invoices) ? incoming.sales_invoices : [],
          voidedTargetIds,
          undefined,
          { preferLocalOnTie },
        );

    const mergedMallShops = mergeById(
      current.mallShops || [],
      Array.isArray(incoming.mallShops) ? incoming.mallShops : [],
      new Set(),
      undefined,
      { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.mallShops },
    );

    const mergedMallPayments = isAuthoritativeResetOverride
      ? Array.isArray(incoming.mallPayments)
        ? incoming.mallPayments
        : []
      : mergeById(
          current.mallPayments || [],
          Array.isArray(incoming.mallPayments) ? incoming.mallPayments : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.mallPayments },
        );

    const mergedMallGardenRevenues = isAuthoritativeResetOverride
      ? Array.isArray(incoming.mallGardenRevenues)
        ? incoming.mallGardenRevenues
        : []
      : mergeById(
          current.mallGardenRevenues || [],
          Array.isArray(incoming.mallGardenRevenues) ? incoming.mallGardenRevenues : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.mallGardenRevenues },
        );

    const mergedMallGardenExpenses = isAuthoritativeResetOverride
      ? Array.isArray(incoming.mallGardenExpenses)
        ? incoming.mallGardenExpenses
        : []
      : mergeById(
          current.mallGardenExpenses || [],
          Array.isArray(incoming.mallGardenExpenses) ? incoming.mallGardenExpenses : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.mallGardenExpenses },
        );

    const mergedPurchaseOrders = isAuthoritativeResetOverride
      ? Array.isArray(incoming.purchaseOrders)
        ? incoming.purchaseOrders
        : []
      : mergeById(
          current.purchaseOrders || [],
          Array.isArray(incoming.purchaseOrders) ? incoming.purchaseOrders : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.purchaseOrders },
        );

    const mergedInventoryDocuments = isAuthoritativeResetOverride
      ? Array.isArray(incoming.inventoryDocuments)
        ? incoming.inventoryDocuments
        : []
      : mergeById(
          current.inventoryDocuments || [],
          Array.isArray(incoming.inventoryDocuments) ? incoming.inventoryDocuments : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.inventoryDocuments },
        );

    const mergedReconciliations = isAuthoritativeResetOverride
      ? Array.isArray(incoming.reconciliations)
        ? incoming.reconciliations
        : []
      : mergeById(
          current.reconciliations || [],
          Array.isArray(incoming.reconciliations) ? incoming.reconciliations : [],
          new Set(),
          undefined,
          { preferLocalOnTie },
        );

    const mergedRestaurantRefundRecords = isAuthoritativeResetOverride
      ? Array.isArray(incoming.restaurantRefundRecords)
        ? incoming.restaurantRefundRecords
        : []
      : mergeById(
          current.restaurantRefundRecords || [],
          Array.isArray(incoming.restaurantRefundRecords) ? incoming.restaurantRefundRecords : [],
          new Set(),
          undefined,
          { preferLocalOnTie },
        );

    // Merge or reset pos_local_orders while strictly enforcing ordersClearedBeforeTs & cancelledOrderIds
    if (isAuthoritativeResetOverride) {
      try {
        const cleanedIncoming = Array.isArray(incoming.localOrders)
          ? filterClearedLocalOrders(
              incoming.localOrders,
              effectiveOrdersClearedBeforeTs,
              effectiveCancelledOrderIds,
            )
          : [];
        window.localStorage.setItem("pos_local_orders", JSON.stringify(cleanedIncoming));
        window.localStorage.removeItem("pos_held_orders");
        window.localStorage.removeItem("pending_cashier_order");
        window.localStorage.removeItem("restocash_table_orders_v1");
        window.localStorage.removeItem("restocash_table_payment_notifications_v1");
      } catch {
        // ignore
      }
    } else if (Array.isArray(incoming.localOrders)) {
      try {
        const existingLocalOrders = JSON.parse(
          window.localStorage.getItem("pos_local_orders") || "[]",
        );
        const filteredExisting = filterClearedLocalOrders(
          Array.isArray(existingLocalOrders) ? existingLocalOrders : [],
          effectiveOrdersClearedBeforeTs,
          effectiveCancelledOrderIds,
        );
        const filteredIncoming = filterClearedLocalOrders(
          incoming.localOrders,
          effectiveOrdersClearedBeforeTs,
          effectiveCancelledOrderIds,
        );
        const mergedOrdersLocal = mergeById(
          filteredExisting,
          filteredIncoming,
          voidedTargetIds,
          (o: any) => new Date(o?.updated_at || o?.created_at || 0).getTime() || 0,
          { preferLocalOnTie },
        );
        window.localStorage.setItem("pos_local_orders", JSON.stringify(mergedOrdersLocal));
      } catch {
        // ignore
      }
    }

    // Merge local tables state respecting status_updated_at timestamps
    if (Array.isArray(incoming.localTables) && incoming.localTables.length > 0) {
      try {
        const existingTables = JSON.parse(
          window.localStorage.getItem("restocash_local_tables_v1") || "[]",
        );
        const mergedTables = mergeById(
          Array.isArray(existingTables) ? existingTables : [],
          incoming.localTables,
          new Set(),
          (t: any) => Number(t?.status_updated_at || 0),
          { preferLocalOnTie },
        );
        window.localStorage.setItem("restocash_local_tables_v1", JSON.stringify(mergedTables));
      } catch {
        // ignore
      }
    }

    // Merge Warehouses & Inventory store live across devices (including deletion tombstones, without echo loop)
    localWarehouseStore.applyRemoteSnapshot({
      warehouses: incoming.warehouses,
      warehouseInventory: incoming.warehouseInventory,
      warehouseInventoryItems: incoming.warehouseInventoryItems,
      warehouseTransfers: incoming.warehouseTransfers,
      warehouseTransactions: incoming.warehouseTransactions,
      deletedWarehouseIds: incoming.deletedWarehouseIds,
      deletedInventoryItemIds: incoming.deletedInventoryItemIds,
      preferLocalOnTie,
    });

    const deletedTierIds = Array.from(
      new Set([
        ...(Array.isArray(current.deletedPermissionTierIds)
          ? current.deletedPermissionTierIds
          : []),
        ...(Array.isArray(incoming.deletedPermissionTierIds)
          ? incoming.deletedPermissionTierIds
          : []),
      ]),
    ).filter((id: string) => id && id !== "super_admin");

    const mergedPermissionTiers = mergePermissionTiers(
      current.permissionTiers,
      Array.isArray(incoming.permissionTiers) ? incoming.permissionTiers : undefined,
      deletedTierIds,
    );

    const mergedParkTicketItems = mergeById(
      current.parkTicketItems || [],
      Array.isArray(incoming.parkTicketItems) ? incoming.parkTicketItems : [],
      new Set(),
      undefined,
      { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.parkTicketItems },
    );

    const mergedParkCustomers = mergeById(
      current.parkCustomers || [],
      Array.isArray(incoming.parkCustomers) ? incoming.parkCustomers : [],
      new Set(),
      undefined,
      { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.parkCustomers },
    );

    const mergedParkGames = mergeById(
      current.parkGames || [],
      Array.isArray(incoming.parkGames) ? incoming.parkGames : [],
      new Set(),
      undefined,
      { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.parkGames },
    );

    const mergedMallTerminatedArchive = mergeById(
      current.mallTerminatedContractsArchive || [],
      Array.isArray(incoming.mallTerminatedContractsArchive)
        ? incoming.mallTerminatedContractsArchive
        : [],
      new Set(),
      undefined,
      { preferLocalOnTie },
    );

    const mergedPurchaseInvoices = isAuthoritativeResetOverride
      ? Array.isArray(incoming.purchaseInvoices)
        ? incoming.purchaseInvoices
        : []
      : mergeById(
          current.purchaseInvoices || [],
          Array.isArray(incoming.purchaseInvoices) ? incoming.purchaseInvoices : [],
          new Set(),
          undefined,
          { preferLocalOnTie },
        );

    const mergedInventoryItems = mergeById(
      current.inventoryItems || [],
      Array.isArray(incoming.inventoryItems) ? incoming.inventoryItems : [],
      new Set(),
      undefined,
      { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.inventoryItems },
    );

    const mergedMenuRecipes = mergeById(
      current.menuRecipes || [],
      Array.isArray(incoming.menuRecipes) ? incoming.menuRecipes : [],
      new Set(),
      undefined,
      { preferLocalOnTie },
    );

    // Resolve active shifts against the merged shifts lists so closed/deleted shifts propagate everywhere
    const resolveActiveShift = (localActive: any, remoteActive: any, mergedList: any[]) => {
      const candidate = isAuthoritativeResetOverride
        ? remoteActive
        : preferLocalOnTie
          ? localActive || remoteActive
          : remoteActive || localActive;
      if (!candidate?.id) return null;
      const canonical = mergedList.find((s: any) => s?.id === candidate.id);
      if (!canonical || canonical.status !== "open") {
        return mergedList.find((s: any) => s?.status === "open") || null;
      }
      return canonical;
    };

    const resolvedRestaurantActiveShift = resolveActiveShift(
      current.restaurantActiveShift,
      incoming.restaurantActiveShift,
      mergedRestaurantShifts,
    );
    const resolvedParkActiveShift = resolveActiveShift(
      current.parkActiveShift,
      incoming.parkActiveShift,
      mergedParkShifts,
    );

    const nextState = {
      ...current,
      _updatedAt: Math.max(
        localStateUpdatedAt,
        remoteStateUpdatedAt,
      ) || Date.now(),
      production_golive_reset_2026_12_06: Boolean(
        current.production_golive_reset_2026_12_06 || incoming.production_golive_reset_2026_12_06,
      ),
      productionResetEpoch: Math.max(localResetEpoch, incomingResetEpoch),
      treasuryCleanupEpoch: Math.max(Number(current.treasuryCleanupEpoch || 0), Number(incoming.treasuryCleanupEpoch || 0)),
      treasuryCleanupAt:
        Number(incoming.treasuryCleanupEpoch || 0) >= Number(current.treasuryCleanupEpoch || 0)
          ? incoming.treasuryCleanupAt || current.treasuryCleanupAt || null
          : current.treasuryCleanupAt || null,
      pre_dec4_cleanup_2026_12_04: Boolean(
        current.pre_dec4_cleanup_2026_12_04 || incoming.pre_dec4_cleanup_2026_12_04,
      ),
      deletedEntities: mergedDeletedEntities,
      accounts: normalizedAccounts,
      employees: mergedEmployees,
      deletedEmployeeIds: Array.from(deletedEmpIds),
      users: mergedUsers,
      userPermissions: mergedUserPermissions,
      permissionTiers: mergedPermissionTiers,
      deletedPermissionTierIds: deletedTierIds,
      attendance: mergedAttendance,
      loans: mergedLoans,
      payrolls: mergedPayrolls,
      restaurantShifts: mergedRestaurantShifts,
      restaurantActiveShift: resolvedRestaurantActiveShift,
      restaurantRefundRecords: mergedRestaurantRefundRecords,
      restaurantOperationalTreasuries: (() => {
        const rawMerged =
          isAuthoritativeResetOverride && Array.isArray(incoming.restaurantOperationalTreasuries)
            ? incoming.restaurantOperationalTreasuries
            : mergeById(
                current.restaurantOperationalTreasuries || [],
                Array.isArray(incoming.restaurantOperationalTreasuries)
                  ? incoming.restaurantOperationalTreasuries
                  : [],
                new Set(),
                undefined,
                { preferLocalOnTie },
              );
        const activeIds = new Set(
          (mergedTreasuries || []).filter((t: any) => t && !t.deleted).map((t: any) => t.id),
        );
        return (rawMerged || []).map((w: any) =>
          w && w.linked_real_treasury_id && activeIds.size > 0 && !activeIds.has(w.linked_real_treasury_id)
            ? { ...w, linked_real_treasury_id: "" }
            : w,
        );
      })(),
      parkShifts: mergedParkShifts,
      parkActiveShift: resolvedParkActiveShift,
      parkTicketTransactions: mergedParkTickets,
      parkTicketItems: mergedParkTicketItems,
      parkCustomers: mergedParkCustomers,
      parkGames: mergedParkGames,
      parkOperationalTreasuries: (() => {
        const rawMerged =
          isAuthoritativeResetOverride && Array.isArray(incoming.parkOperationalTreasuries)
            ? incoming.parkOperationalTreasuries
            : mergeById(
                current.parkOperationalTreasuries || [],
                Array.isArray(incoming.parkOperationalTreasuries)
                  ? incoming.parkOperationalTreasuries
                  : [],
                new Set(),
                undefined,
                { preferLocalOnTie },
              );
        const activeIds = new Set(
          (mergedTreasuries || []).filter((t: any) => t && !t.deleted).map((t: any) => t.id),
        );
        return (rawMerged || []).map((w: any) =>
          w && w.linked_real_treasury_id && activeIds.size > 0 && !activeIds.has(w.linked_real_treasury_id)
            ? { ...w, linked_real_treasury_id: "" }
            : w,
        );
      })(),
      vouchers: mergedVouchers,
      customVoucherCategories: mergedCustomVoucherCategories,
      employeeCustodies: mergedEmployeeCustodies,
      reservations: mergedReservations,
      gateScanLogs: mergedGateScanLogs,
      journalEntries: mergedJournalEntries,
      deletedJournalEntries: mergedDeletedJournalEntries,
      treasuries: mergedTreasuries,
      treasuryTransactions: mergedTreasuryTransactions,
      suppliers: mergedSuppliers,
      purchaseOrders: mergedPurchaseOrders,
      inventoryDocuments: mergedInventoryDocuments,
      reconciliations: mergedReconciliations,
      mallShops: mergedMallShops,
      mallPayments: mergedMallPayments,
      mallGardenRevenues: mergedMallGardenRevenues,
      mallGardenExpenses: mergedMallGardenExpenses,
      mallTerminatedContractsArchive: mergedMallTerminatedArchive,
      orders: mergedOrders,
      sales_invoices: mergedSalesInvoicesLegacy,
      auditLogs: combinedAuditLogs.slice(0, 500),
      salesInvoices: mergedSalesInvoices,
      purchaseInvoices: mergedPurchaseInvoices,
      inventoryItems: mergedInventoryItems,
      extendedInventoryItems: (() => {
        const localMap =
          current.extendedInventoryItems && typeof current.extendedInventoryItems === "object"
            ? current.extendedInventoryItems
            : {};
        const remoteMap =
          incoming.extendedInventoryItems && typeof incoming.extendedInventoryItems === "object"
            ? incoming.extendedInventoryItems
            : {};
        const merged: Record<string, any> = { ...localMap };
        for (const [itemId, remoteExt] of Object.entries(remoteMap)) {
          if (!remoteExt || typeof remoteExt !== "object") continue;
          if (String(itemId).startsWith("inv-seed-")) continue;
          const localExt = localMap[itemId];
          if (!localExt) {
            merged[itemId] = remoteExt;
            continue;
          }
          const localTs = extractRecordTimestamp(localExt);
          const remoteTs = extractRecordTimestamp(remoteExt);
          const winner =
            remoteTs > localTs || (remoteTs === localTs && !preferLocalOnTie)
              ? remoteExt
              : localExt;
          const loser = winner === remoteExt ? localExt : remoteExt;
          merged[itemId] = {
            ...loser,
            ...winner,
            name_en: winner.name_en || loser.name_en || "",
            image_url: winner.image_url !== undefined ? winner.image_url : loser.image_url,
          };
        }
        for (const key of Object.keys(merged)) {
          if (key.startsWith("inv-seed-")) {
            delete merged[key];
          }
        }
        return merged;
      })(),
      menuRecipes: mergedMenuRecipes,
    };

    sortTimestampOrderedStateCollections(nextState);
    erpStore.state = nextState;
    if (typeof erpStore.recalculateAccountBalances === "function") {
      erpStore.recalculateAccountBalances();
    }
    window.localStorage.setItem("erp_store_state", JSON.stringify(erpStore.state));
    erpStore.saveToIDB?.(erpStore.state);
    erpStore.notify();
    notifyPermissionsUpdated();
    window.dispatchEvent(new Event("erp-state-updated"));
    window.dispatchEvent(new Event("restocash-user-sync-updated"));
    if (activeQueryClient) {
      activeQueryClient.invalidateQueries();
    }

    if (options?.persistToCloudIfAuthenticated) {
      void syncNowWithCloud().catch((error) => {
        console.warn("[AppSync] Queued protected sync after remote merge failed:", error);
        setPendingOfflineChanges(true);
      });
    }

    return true;
  } catch (err) {
    console.warn("[AppSync] Failed to apply incoming ERP payload:", err);
    return false;
  } finally {
    isApplyingRemoteState = false;
  }
}

type GlobalPullResult = {
  ok: boolean;
  applied: boolean;
  exists: boolean;
  updatedAt: string | null;
  reason?: string;
};

type GlobalPushResult = {
  ok: boolean;
  conflict: boolean;
  skipped?: boolean;
  reason?: string;
};

export async function pushGlobalErpStateToSupabase(
  options?: { force?: boolean },
): Promise<GlobalPushResult> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    hasCloudSession = Boolean(session?.user?.id);
    if (!session?.user?.id) {
      return { ok: false, conflict: false, reason: "missing-session" };
    }

    // A device may never write a global snapshot until it has successfully read the current
    // cloud revision (or confirmed that no global row exists). This blocks empty/stale startup
    // snapshots from replacing a populated database.
    if (!hasConfirmedRemoteSnapshot || remoteGlobalRowExists === null) {
      return { ok: false, conflict: false, reason: "cloud-snapshot-not-confirmed" };
    }
    if (lastCloudSessionUserId && lastCloudSessionUserId !== session.user.id) {
      return { ok: false, conflict: false, reason: "cloud-session-changed" };
    }

    const payload = buildCompactErpPayload();
    const fingerprint = computePayloadFingerprint(payload);
    if (!options?.force && fingerprint === lastPushedGlobalFingerprint && !hasLocalUnsyncedMutation) {
      return { ok: true, conflict: false, skipped: true };
    }

    // Ensure _updatedAt strictly advances past the last confirmed cloud snapshot revision
    // so desktop PCs with slight clock skew are not permanently rejected by the DB trigger.
    const nextStateUpdatedAt = Math.max(
      Number(payload._updatedAt || 0),
      Date.now(),
      lastRemoteGlobalStateUpdatedAt > 0 ? lastRemoteGlobalStateUpdatedAt + 1 : 0,
    );
    payload._updatedAt = nextStateUpdatedAt;

    // Centralized Vercel sync API gateway (/api/sync): NEVER fall back to direct
    // device-to-Supabase writes when the gateway URL is configured.
    const centralGatewayUrl = resolveCentralSyncGatewayUrl();
    if (centralGatewayUrl) {
      if (!session.access_token) {
        return { ok: false, conflict: false, reason: "missing-session-token" };
      }
      const gatewayResult = await pushViaCentralSyncGateway({
        accessToken: session.access_token,
        baseRevision: remoteGlobalRowExists ? lastRemoteGlobalUpdatedAt || null : null,
        clientResetEpoch: Number(payload.productionResetEpoch || 0),
        state: payload,
      });
      if (gatewayResult.ok) {
        lastRemoteGlobalUpdatedAt = String(gatewayResult.updatedAt || gatewayResult.serverTime || new Date().toISOString());
        lastRemoteGlobalStateUpdatedAt = nextStateUpdatedAt;
        remoteGlobalRowExists = true;
        hasConfirmedRemoteSnapshot = true;
        lastPushedGlobalFingerprint = fingerprint;
        const currentFingerprint = computePayloadFingerprint(buildCompactErpPayload());
        hasLocalUnsyncedMutation = currentFingerprint !== fingerprint;
        if (hasLocalUnsyncedMutation) {
          setPendingOfflineChanges(true);
        }
        return { ok: true, conflict: false };
      }
      // If server rejected due to a newer reset epoch, immediately hydrate authoritative cloud state
      if (gatewayResult.reason === "stale-reset-epoch" && gatewayResult.state) {
        applyIncomingErpPayload(gatewayResult.state);
        lastRemoteGlobalUpdatedAt = String(gatewayResult.updatedAt || "");
        remoteGlobalRowExists = true;
        hasConfirmedRemoteSnapshot = true;
      }
      return {
        ok: false,
        conflict: Boolean(gatewayResult.conflict),
        reason: gatewayResult.gatewayUnavailable
          ? "central-gateway-unavailable"
          : gatewayResult.reason || gatewayResult.error || "central-gateway-push-failed",
      };
    }

    const priorRevisionMs = lastRemoteGlobalUpdatedAt
      ? Date.parse(lastRemoteGlobalUpdatedAt)
      : 0;
    const revisionMs = Math.max(Date.now(), Number.isFinite(priorRevisionMs) ? priorRevisionMs + 1 : 0);
    const nowIso = new Date(revisionMs).toISOString();
    const row = {
      id: GLOBAL_ERP_STATE_ROW_ID,
      state: payload,
      updated_at: nowIso,
      updated_by: session.user.id,
    };

    if (remoteGlobalRowExists) {
      let updateQuery = (supabase as any)
        .from("erp_store_state")
        .update({
          state: row.state,
          updated_at: row.updated_at,
          updated_by: row.updated_by,
        })
        .eq("id", GLOBAL_ERP_STATE_ROW_ID);

      // Compare-and-swap: the update can only succeed against the exact revision we pulled.
      updateQuery = lastRemoteGlobalUpdatedAt
        ? updateQuery.eq("updated_at", lastRemoteGlobalUpdatedAt)
        : updateQuery.is("updated_at", null);

      const { data, error } = await updateQuery.select("id, updated_at").maybeSingle();
      if (error) {
        const errorMessage = String(error.message || "");
        const isStaleSnapshotConflict =
          error.code === "23505" ||
          error.code === "PGRST116" ||
          error.code === "40001" ||
          errorMessage.includes("ERP_SYNC_STALE_SNAPSHOT_REJECTED") ||
          errorMessage.includes("ERP_SYNC_EMPTY_SNAPSHOT_REJECTED") ||
          // The database retention guard also signals a stale/truncated full snapshot with 23514.
          errorMessage.includes("Blocked possible stale/full-state overwrite");
        console.warn("[AppSync] Conditional cloud ERP update failed:", error.message || error.code || "Unknown Supabase error");
        return {
          ok: false,
          conflict: isStaleSnapshotConflict,
          reason: error.message || "conditional-update-failed",
        };
      }
      if (!data?.id) {
        // Another device wrote after our pull. Do not retry with this stale payload.
        return { ok: false, conflict: true, reason: "cloud-revision-changed" };
      }
      lastRemoteGlobalUpdatedAt = String(data.updated_at || nowIso);
      lastRemoteGlobalStateUpdatedAt = nextStateUpdatedAt;
    } else {
      // If no global row existed when we pulled, INSERT rather than UPSERT. A concurrent
      // first writer wins; the loser must pull and merge before trying again.
      const { data, error } = await (supabase as any)
        .from("erp_store_state")
        .insert(row)
        .select("id, updated_at")
        .maybeSingle();
      if (error) {
        const conflict = error.code === "23505";
        return {
          ok: false,
          conflict,
          reason: error.message || "initial-insert-failed",
        };
      }
      if (!data?.id) {
        return { ok: false, conflict: true, reason: "initial-insert-not-confirmed" };
      }
      lastRemoteGlobalUpdatedAt = String(data.updated_at || nowIso);
      lastRemoteGlobalStateUpdatedAt = nextStateUpdatedAt;
    }

    remoteGlobalRowExists = true;
    hasConfirmedRemoteSnapshot = true;
    lastPushedGlobalFingerprint = fingerprint;

    // Keep edits made while the network request was in flight queued for the next protected sync.
    const currentFingerprint = computePayloadFingerprint(buildCompactErpPayload());
    hasLocalUnsyncedMutation = currentFingerprint !== fingerprint;
    if (hasLocalUnsyncedMutation) {
      setPendingOfflineChanges(true);
    }
    return { ok: true, conflict: false };
  } catch (error: any) {
    return {
      ok: false,
      conflict: false,
      reason: String(error?.message || "cloud-write-exception"),
    };
  }
}

export async function pullGlobalErpStateFromSupabase(
  options?: { force?: boolean },
): Promise<GlobalPullResult> {
  try {
    // Centralized Vercel sync API gateway (/api/sync): NEVER fall back to direct
    // device-to-Supabase reads when the gateway URL is configured.
    const centralGatewayUrl = resolveCentralSyncGatewayUrl();
    if (centralGatewayUrl) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token) {
          return {
            ok: false,
            applied: false,
            exists: false,
            updatedAt: null,
            reason: "missing-session",
          };
        }
        const localEpoch = Number((erpStore.getState() as any)?.productionResetEpoch || 0);
        const gatewayPull = await pullViaCentralSyncGateway({
          accessToken: session.access_token,
          sinceRevision:
            !options?.force && hasConfirmedRemoteSnapshot && remoteGlobalRowExists && lastRemoteGlobalUpdatedAt
              ? lastRemoteGlobalUpdatedAt
              : null,
          sinceEpoch: localEpoch,
        });
        if (!gatewayPull.ok || gatewayPull.gatewayUnavailable) {
          hasConfirmedRemoteSnapshot = false;
          remoteGlobalRowExists = null;
          return {
            ok: false,
            applied: false,
            exists: false,
            updatedAt: null,
            reason: gatewayPull.gatewayUnavailable
              ? "central-gateway-unavailable"
              : gatewayPull.error || "central-gateway-read-failed",
          };
        }
        if (!gatewayPull.exists) {
          remoteGlobalRowExists = false;
          lastRemoteGlobalUpdatedAt = "";
          hasConfirmedRemoteSnapshot = true;
          return { ok: true, applied: false, exists: false, updatedAt: null };
        }
        if (gatewayPull.upToDate) {
          return {
            ok: true,
            applied: false,
            exists: true,
            updatedAt: gatewayPull.updatedAt || lastRemoteGlobalUpdatedAt,
          };
        }
        if (gatewayPull.state && typeof gatewayPull.state === "object") {
          const revision = gatewayPull.updatedAt ? String(gatewayPull.updatedAt) : "";
          const parsedStateUpdatedAt = Number(gatewayPull.state?._updatedAt);
          lastRemoteGlobalStateUpdatedAt =
            Number.isFinite(parsedStateUpdatedAt) && parsedStateUpdatedAt > 0
              ? parsedStateUpdatedAt
              : 0;
          const applied = applyIncomingErpPayload(gatewayPull.state);
          remoteGlobalRowExists = true;
          lastRemoteGlobalUpdatedAt = revision;
          hasConfirmedRemoteSnapshot = true;
          if (applied && !hasLocalUnsyncedMutation) {
            lastPushedGlobalFingerprint = computePayloadFingerprint(buildCompactErpPayload());
          }
          return {
            ok: true,
            applied,
            exists: true,
            updatedAt: revision || null,
          };
        }
        return {
          ok: false,
          applied: false,
          exists: true,
          updatedAt: null,
          reason: "central-gateway-empty-state",
        };
      } catch (err: any) {
        hasConfirmedRemoteSnapshot = false;
        remoteGlobalRowExists = null;
        return {
          ok: false,
          applied: false,
          exists: false,
          updatedAt: null,
          reason: String(err?.message || "central-gateway-unavailable"),
        };
      }
    }

    // The metadata shortcut is valid only after this client has confirmed a full cloud read.
    if (
      !options?.force &&
      hasConfirmedRemoteSnapshot &&
      remoteGlobalRowExists &&
      lastRemoteGlobalUpdatedAt
    ) {
      const { data: metaRow, error: metaErr } = await (supabase as any)
        .from("erp_store_state")
        .select("id, updated_at")
        .eq("id", GLOBAL_ERP_STATE_ROW_ID)
        .maybeSingle();

      if (
        !metaErr &&
        metaRow?.id === GLOBAL_ERP_STATE_ROW_ID &&
        String(metaRow.updated_at || "") === lastRemoteGlobalUpdatedAt
      ) {
        return {
          ok: true,
          applied: false,
          exists: true,
          updatedAt: lastRemoteGlobalUpdatedAt,
        };
      }
    }

    const { data: globalRow, error } = await (supabase as any)
      .from("erp_store_state")
      .select("id, state, updated_at")
      .eq("id", GLOBAL_ERP_STATE_ROW_ID)
      .maybeSingle();

    if (error) {
      hasConfirmedRemoteSnapshot = false;
      remoteGlobalRowExists = null;
      return { ok: false, applied: false, exists: false, updatedAt: null, reason: error.message || "cloud-read-failed" };
    }

    let resolvedRow = globalRow;
    if (!resolvedRow) {
      // Legacy fallback only when global_erp_state does not exist yet.
      const { data: fallbackRow, error: fallbackError } = await (supabase as any)
        .from("erp_store_state")
        .select("id, state, updated_at")
        .eq("id", "default")
        .maybeSingle();
      if (fallbackError) {
        hasConfirmedRemoteSnapshot = false;
        remoteGlobalRowExists = null;
        return { ok: false, applied: false, exists: false, updatedAt: null, reason: fallbackError.message || "legacy-cloud-read-failed" };
      }
      resolvedRow = fallbackRow;
    }

    if (!resolvedRow) {
      // A genuinely empty cloud is different from a failed read. Record the confirmed absence;
      // the next writer may INSERT once, but never UPSERT over an unknown row.
      remoteGlobalRowExists = false;
      lastRemoteGlobalUpdatedAt = "";
      hasConfirmedRemoteSnapshot = true;
      return { ok: true, applied: false, exists: false, updatedAt: null };
    }

    if (!resolvedRow.state || typeof resolvedRow.state !== "object") {
      hasConfirmedRemoteSnapshot = false;
      remoteGlobalRowExists = null;
      return { ok: false, applied: false, exists: true, updatedAt: null, reason: "invalid-cloud-state" };
    }

    const revision = resolvedRow.updated_at ? String(resolvedRow.updated_at) : "";
    const parsedStateUpdatedAt = Number(resolvedRow.state?._updatedAt);
    lastRemoteGlobalStateUpdatedAt = Number.isFinite(parsedStateUpdatedAt) && parsedStateUpdatedAt > 0
      ? parsedStateUpdatedAt
      : 0;
    const applied = applyIncomingErpPayload(resolvedRow.state);
    // A false return can mean a deliberately rejected stale pre-reset payload. The read itself
    // still succeeded and its revision is safe for compare-and-swap.
    remoteGlobalRowExists = resolvedRow.id === GLOBAL_ERP_STATE_ROW_ID;
    lastRemoteGlobalUpdatedAt = revision;
    hasConfirmedRemoteSnapshot = true;
    if (applied && !hasLocalUnsyncedMutation) {
      lastPushedGlobalFingerprint = computePayloadFingerprint(buildCompactErpPayload());
    }
    return {
      ok: true,
      applied,
      exists: remoteGlobalRowExists,
      updatedAt: revision || null,
    };
  } catch (error: any) {
    hasConfirmedRemoteSnapshot = false;
    remoteGlobalRowExists = null;
    return {
      ok: false,
      applied: false,
      exists: false,
      updatedAt: null,
      reason: String(error?.message || "cloud-read-exception"),
    };
  }
}

const WAREHOUSE_SYNC_KEYS = new Set<string>([
  "warehouses",
  "warehouseInventory",
  "warehouseInventoryItems",
  "warehouseTransfers",
  "warehouseTransactions",
]);

const FINANCIAL_SYNC_KEYS = new Set<string>([
  "accounts",
  "treasuries",
  "treasuryTransactions",
  "vouchers",
  "employeeCustodies",
  "loans",
  "payrolls",
  "journalEntries",
  "deletedJournalEntries",
  "suppliers",
  "purchaseOrders",
  "purchaseInvoices",
  "salesInvoices",
  "sales_invoices",
]);

/**
 * Applies ONLY received incremental delta changes locally without re-queuing or
 * re-broadcasting them back to Supabase.
 */
export function applyIncomingDeltaChanges(changes: SyncDeltaChange[]): {
  applied: boolean;
  touchedUsers: boolean;
  touchedFinancial: boolean;
  touchedOrders: boolean;
  touchedWarehouse: boolean;
} {
  if (!Array.isArray(changes) || changes.length === 0 || typeof window === "undefined") {
    return {
      applied: false,
      touchedUsers: false,
      touchedFinancial: false,
      touchedOrders: false,
      touchedWarehouse: false,
    };
  }

  let touchedUsers = false;
  let touchedFinancial = false;
  let touchedOrders = false;
  let touchedWarehouse = false;
  const deletedLegacyUserCredentials = new Map<string, {
    password: string;
    password_changed_at?: string;
    must_change_password?: boolean;
  }>();

  isApplyingRemoteState = true;
  try {
    const state = erpStore.getState() as any;
    // Keep a newer local financial edit when its matching outbox item is still waiting
    // for Vercel acknowledgement. A later remote revision is still allowed to win.
    const pendingLocalEntityKeys = new Set(
      getOutboxChanges().map((item) => `${item.entityType}::${item.entityId}`),
    );
    const warehousePatch: Record<string, any> = {};
    let warehouseBase: ReturnType<typeof localWarehouseStore.getSyncSnapshot> | null = null;
    let localOrders: any[] | null = null;
    let localTables: any[] | null = null;

    const getWarehouseBase = () => {
      if (!warehouseBase) {
        warehouseBase = localWarehouseStore.getSyncSnapshot();
      }
      return warehouseBase;
    };

    const ensureLocalOrders = () => {
      if (localOrders === null) {
        try {
          const parsed = JSON.parse(window.localStorage.getItem("pos_local_orders") || "[]");
          localOrders = Array.isArray(parsed) ? parsed : [];
        } catch {
          localOrders = [];
        }
      }
      return localOrders;
    };

    const ensureLocalTables = () => {
      if (localTables === null) {
        try {
          const parsed = JSON.parse(
            window.localStorage.getItem("restocash_local_tables_v1") || "[]",
          );
          localTables = Array.isArray(parsed) ? parsed : [];
        } catch {
          localTables = [];
        }
      }
      return localTables;
    };

    const orderedChanges = [...changes].sort((left, right) => {
      const getOrderingTs = (change: SyncDeltaChange) =>
        extractRecordTimestamp(change.payload) ||
        Number(change.payload?.deletedAt || 0) ||
        Date.parse(String(change.timestamp || "")) ||
        0;
      const timestampDifference = getOrderingTs(left) - getOrderingTs(right);
      if (timestampDifference !== 0) return timestampDifference;
      return Number(left.revision || 0) - Number(right.revision || 0);
    });

    for (const chg of orderedChanges) {
      if (!chg || !chg.entityType || !chg.entityId) continue;
      const { entityType, entityId, operation, payload } = chg;

      if (USER_DIRECTORY_ENTITY_TYPES.has(entityType)) touchedUsers = true;
      if (FINANCIAL_SYNC_KEYS.has(entityType)) touchedFinancial = true;
      if (
        entityType === "orders" ||
        entityType === "localOrders" ||
        entityType === "localTables" ||
        entityType === "cancelledOrderIds" ||
        entityType === "paidCashierIds" ||
        entityType === "ordersClearedBeforeTs"
      ) {
        touchedOrders = true;
      }

      if (SCALAR_SYNC_KEYS.has(entityType)) {
        if (entityType === "ordersClearedBeforeTs") {
          tableOrdersStore.applyRemoteClearedBeforeTs(Number(payload || 0));
        } else if (entityType === "treasuryCleanupEpoch" || entityType === "treasuryCleanupAt") {
          state[entityType] = mergeMonotonicSyncScalar(
            entityType,
            state[entityType],
            operation === "delete" ? null : payload,
          );
        } else {
          state[entityType] = operation === "delete" ? null : (payload ?? null);
        }
        continue;
      }

      if (STRING_SET_SYNC_KEYS.has(entityType)) {
        const incomingArr = Array.isArray(payload) ? payload : [];
        if (entityType === "cancelledOrderIds") {
          tableOrdersStore.applyRemoteClearedBeforeTs(undefined, incomingArr);
        } else if (entityType === "paidCashierIds") {
          tableOrdersStore.applyRemoteClearedBeforeTs(undefined, undefined, incomingArr);
        } else if (entityType === "deletedUsernames") {
          if (operation === "delete") {
            const deletedName = String(entityId || "").trim().toLowerCase();
            if (deletedName) {
              removeDeletedUsername(deletedName);
              state.deletedUsernames = (Array.isArray(state.deletedUsernames) ? state.deletedUsernames : [])
                .filter((uname: any) => String(uname || "").trim().toLowerCase() !== deletedName);
            }
          } else {
            const mergedNames = new Set<string>(
              (Array.isArray(state.deletedUsernames) ? state.deletedUsernames : [])
                .map((uname: any) => String(uname || "").trim().toLowerCase())
                .filter(Boolean),
            );
            for (const uname of incomingArr) {
              const normalized = String(uname || "").trim().toLowerCase();
              if (!normalized) continue;
              addDeletedUsername(normalized);
              mergedNames.add(normalized);
            }
            state.deletedUsernames = Array.from(mergedNames);
          }
        } else {
          const cur = new Set<string>([
            ...(Array.isArray(state[entityType]) ? state[entityType] : []),
            ...incomingArr,
          ]);
          state[entityType] = Array.from(cur);
        }
        continue;
      }

      if (MAP_SYNC_KEYS.has(entityType)) {
        if (entityType === "deletedWarehouseIds" || entityType === "deletedInventoryItemIds") {
          touchedWarehouse = true;
          const wb = getWarehouseBase();
          const currentDelMap: Record<string, number> = {
            ...(wb[entityType] || {}),
            ...(warehousePatch[entityType] || {}),
          };
          if (operation === "delete") {
            delete currentDelMap[entityId];
          } else {
            const ts = Number(payload || Date.now());
            currentDelMap[entityId] = Math.max(Number(currentDelMap[entityId] || 0), ts);
          }
          warehousePatch[entityType] = currentDelMap;
          continue;
        }
        const currentMap =
          state[entityType] && typeof state[entityType] === "object"
            ? { ...state[entityType] }
            : {};
        if (operation === "delete") {
          delete currentMap[entityId];
        } else if (payload !== undefined) {
          currentMap[entityId] = payload;
        }
        state[entityType] = currentMap;
        continue;
      }

      if (WAREHOUSE_SYNC_KEYS.has(entityType)) {
        touchedWarehouse = true;
        const wb = getWarehouseBase();
        const list = [...(warehousePatch[entityType] || wb[entityType as keyof typeof wb] || [])];
        if (operation === "delete") {
          warehousePatch[entityType] = list.filter((item: any) => String(item?.id || "") !== entityId);
        } else if (payload && typeof payload === "object") {
          const idx = list.findIndex((item: any) => String(item?.id || "") === entityId);
          if (idx >= 0) list[idx] = { ...list[idx], ...payload };
          else list.push(payload);
          warehousePatch[entityType] = list;
        }
        continue;
      }

      if (entityType === "localOrders") {
        const list = ensureLocalOrders();
        if (operation === "delete") {
          localOrders = list.filter((item: any) => String(item?.id || "") !== entityId);
        } else if (payload && typeof payload === "object") {
          const idx = list.findIndex((item: any) => String(item?.id || "") === entityId);
          if (idx >= 0) list[idx] = { ...list[idx], ...payload };
          else list.push(payload);
        }
        continue;
      }

      if (entityType === "localTables") {
        const list = ensureLocalTables();
        if (operation === "delete") {
          localTables = list.filter((item: any) => String(item?.id || "") !== entityId);
        } else if (payload && typeof payload === "object") {
          const idx = list.findIndex((item: any) => String(item?.id || "") === entityId);
          if (idx >= 0) list[idx] = { ...list[idx], ...payload };
          else list.push(payload);
        }
        continue;
      }

      const idField = ARRAY_COLLECTION_ID_FIELDS[entityType];
      if (!idField) continue;

      const list = Array.isArray(state[entityType]) ? [...state[entityType]] : [];
      state.deletedEntities =
        state.deletedEntities && typeof state.deletedEntities === "object"
          ? { ...state.deletedEntities }
          : {};
      const colDeleted =
        state.deletedEntities[entityType] && typeof state.deletedEntities[entityType] === "object"
          ? { ...state.deletedEntities[entityType] }
          : {};

      if (operation === "delete") {
        const delTs = Number(payload?.deletedAt || Date.parse(chg.timestamp) || Date.now());
        colDeleted[entityId] = Math.max(Number(colDeleted[entityId] || 0), delTs);
        state.deletedEntities[entityType] = colDeleted;

        if (entityType === "users") {
          const removedUser = list.find((item: any) => String(item?.id || "") === entityId);
          const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const removedId = String(removedUser?.id || "").trim();
          const removedUsername = String(removedUser?.username || "").trim().toLowerCase();
          const removedEmail = String(removedUser?.email || "").trim().toLowerCase();

          // When a temporary local ID is replaced with the Auth UUID for the same
          // username+email, migrate its cached password locally before deleting it.
          // Never transfer credentials across distinct UUIDs or merely similar names.
          if (removedUser && !uuidPattern.test(removedId) && removedUsername && removedEmail) {
            const canonicalIndex = list.findIndex((item: any) =>
              uuidPattern.test(String(item?.id || "").trim()) &&
              String(item?.username || "").trim().toLowerCase() === removedUsername &&
              String(item?.email || "").trim().toLowerCase() === removedEmail
            );
            const credentialKey = `${removedUsername}::${removedEmail}`;
            if (String(removedUser.password || "").trim()) {
              deletedLegacyUserCredentials.set(credentialKey, {
                password: String(removedUser.password),
                password_changed_at: removedUser.password_changed_at,
                must_change_password: removedUser.must_change_password,
              });
            }
            if (canonicalIndex >= 0) {
              const canonical = { ...list[canonicalIndex] };
              if (!String(canonical.password || "").trim() && String(removedUser.password || "").trim()) {
                canonical.password = removedUser.password;
                canonical.password_changed_at = removedUser.password_changed_at || canonical.password_changed_at;
              }
              if (canonical.must_change_password === undefined && removedUser.must_change_password !== undefined) {
                canonical.must_change_password = removedUser.must_change_password;
              }
              list[canonicalIndex] = canonical;
            }
          }
        }

        state[entityType] = list.filter((item: any) => {
          const recId = String(item?.[idField] ?? item?.id ?? item?.code ?? item?.username ?? "");
          return recId !== entityId;
        });
      } else if (payload && typeof payload === "object") {
        const existingDelTs = Number(colDeleted[entityId] || 0);
        const payloadTs = extractRecordConflictTimestamp(payload);
        const requiresExplicitRestore = entityType === "treasuries" || entityType === "accounts";
        const explicitRestoreAt = Number(payload?._syncRestoreAt || 0);
        const incomingTs = requiresExplicitRestore
          ? (Number.isFinite(explicitRestoreAt) ? explicitRestoreAt : 0)
          : payloadTs || Date.parse(String(chg.timestamp || "")) || 0;
        if (existingDelTs > 0 && (!incomingTs || incomingTs <= existingDelTs)) {
          continue;
        }
        if (existingDelTs > 0 && incomingTs > existingDelTs) {
          // A server-authoritative restore/newer upsert clears only the stale
          // per-record tombstone; unrelated deletes remain untouched.
          delete colDeleted[entityId];
          state.deletedEntities[entityType] = colDeleted;
        }
        let safePayload =
          entityType === "users"
            ? (() => {
                const {
                  password: _p,
                  password_hash: _ph,
                  hashed_password: _hp,
                  access_token: _at,
                  refresh_token: _rt,
                  ...rest
                } = payload;
                return rest;
              })()
            : payload;

        if (entityType === "users") {
          const payloadId = String(safePayload?.id || entityId || "").trim();
          const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const username = String(safePayload?.username || "").trim().toLowerCase();
          const email = String(safePayload?.email || "").trim().toLowerCase();
          const cachedCredential = username && email
            ? deletedLegacyUserCredentials.get(`${username}::${email}`)
            : undefined;
          // A server deletion may precede the canonical UUID upsert in the same
          // downloaded page. Transfer the old offline password only when both
          // normalized username and email match exactly and the target is a UUID.
          if (uuidPattern.test(payloadId) && cachedCredential && !String(safePayload.password || "").trim()) {
            safePayload = {
              ...safePayload,
              password: cachedCredential.password,
              ...(cachedCredential.password_changed_at
                ? { password_changed_at: cachedCredential.password_changed_at }
                : {}),
              ...(cachedCredential.must_change_password !== undefined
                ? { must_change_password: cachedCredential.must_change_password }
                : {}),
            };
          }
        }

        const idx = list.findIndex((item: any) => {
          const recId = String(item?.[idField] ?? item?.id ?? item?.code ?? item?.username ?? "");
          return recId === entityId;
        });
        if (idx >= 0) {
          const existing = list[idx];
          const existingTs = extractRecordTimestamp(existing);
          const safePayloadTs =
            extractRecordTimestamp(safePayload) || Date.parse(String(chg.timestamp || "")) || 0;
          const hasPendingLocalEdit = pendingLocalEntityKeys.has(`${entityType}::${entityId}`);
          const keepLocal =
            existingTs > safePayloadTs ||
            (existingTs === safePayloadTs && hasPendingLocalEdit);
          list[idx] = keepLocal
            ? { ...safePayload, ...existing }
            : { ...existing, ...safePayload };
        } else {
          list.push(safePayload);
        }
        state[entityType] = list;
      }
    }

    // Deduplicate customVoucherCategories semantically across devices on (type, department, normalizedName)
    if (Array.isArray(state.customVoucherCategories) && state.customVoucherCategories.length > 1) {
      const seen = new Map<string, any>();
      for (const raw of state.customVoucherCategories) {
        if (!raw || typeof raw !== "object") continue;
        const type = raw.type === "receipt" ? "receipt" : "payment";
        const department = String(raw.department || "general").trim().toLowerCase();
        const name = String(raw.name || "").trim();
        if (!name) continue;
        const key = `${type}::${department}::${name.toLowerCase().replace(/\s+/g, " ")}`;
        const prev = seen.get(key);
        if (!prev) {
          seen.set(key, { ...raw, type, department, name });
        } else {
          const prevTs = Number(prev._updatedAt || prev.updated_at_ms || 0);
          const nextTs = Number(raw._updatedAt || raw.updated_at_ms || 0);
          const winner = nextTs > prevTs ? raw : prev;
          const loser = winner === raw ? prev : raw;
          seen.set(key, {
            ...loser,
            ...winner,
            id: prev.id || raw.id,
            account_code: winner.account_code || loser.account_code || undefined,
            created_at: prev.created_at || raw.created_at,
          });
        }
      }
      state.customVoucherCategories = Array.from(seen.values());
    }

    sortTimestampOrderedStateCollections(state);
    if (localOrders !== null) {
      localOrders = sortTimestampedRecordsNewestFirst(localOrders);
    }

    if (touchedUsers && Array.isArray(state.users)) {
      // Deltas can include historical duplicate UUID rows from older directories.
      // Collapse only identical stable IDs, selecting the newest timestamp while
      // preserving any locally cached password needed for offline sign-in.
      const usersById = new Map<string, any>();
      for (const user of state.users) {
        if (!user || typeof user !== "object") continue;
        const id = String(user.id || "").trim().toLowerCase();
        const username = String(user.username || "").trim().toLowerCase();
        const key = id ? `id:${id}` : username ? `username:${username}` : "";
        if (!key) continue;
        const previous = usersById.get(key);
        if (!previous) {
          usersById.set(key, user);
          continue;
        }
        const previousTs = extractRecordTimestamp(previous);
        const nextTs = extractRecordTimestamp(user);
        const winner = nextTs >= previousTs ? user : previous;
        const loser = winner === user ? previous : user;
        const merged = { ...loser, ...winner };
        if (!String(merged.password || "").trim() && String(loser.password || "").trim()) {
          merged.password = loser.password;
          merged.password_changed_at = loser.password_changed_at || merged.password_changed_at;
        }
        usersById.set(key, merged);
      }
      state.users = Array.from(usersById.values());
    }

    if (touchedFinancial && typeof erpStore.recalculateAccountBalances === "function") {
      erpStore.recalculateAccountBalances();
    }

    if (localOrders !== null) {
      try {
        window.localStorage.setItem("pos_local_orders", JSON.stringify(localOrders));
      } catch {
        // ignore
      }
    }
    if (localTables !== null) {
      try {
        window.localStorage.setItem("restocash_local_tables_v1", JSON.stringify(localTables));
      } catch {
        // ignore
      }
    }
    if (touchedWarehouse && warehouseBase !== null) {
      const baseSnapshot: Record<string, any> = warehouseBase;
      localWarehouseStore.applyRemoteSnapshot({
        ...baseSnapshot,
        ...warehousePatch,
      } as any);
    }

    try {
      window.localStorage.setItem("erp_store_state", JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
    updateEntityHashBaselineFromChanges(changes);
    erpStore.notify();

    return { applied: true, touchedUsers, touchedFinancial, touchedOrders, touchedWarehouse };
  } catch (err) {
    console.warn("[AppSync] Failed to apply incoming delta changes:", err);
    return {
      applied: false,
      touchedUsers: false,
      touchedFinancial: false,
      touchedOrders: false,
      touchedWarehouse: false,
    };
  } finally {
    isApplyingRemoteState = false;
  }
}

async function sendRealtimeBroadcast(
  event:
    | "erp_sync"
    | "sync_revision"
    | "hr_users_sync"
    | "sync_request"
    | "pending_orders_cleared",
  payload: Record<string, any>,
): Promise<boolean> {
  if (!liveChannel || !isRealtimeSubscribed) return false;
  const envelope = {
    ...payload,
    clientId: CLIENT_INSTANCE_ID,
    deviceId: getOrCreateSyncDeviceId(),
    sentAt: new Date().toISOString(),
  };
  recordRealtimeBroadcastBytes(envelope);
  try {
    const resp = await liveChannel.send({
      type: "broadcast",
      event,
      payload: envelope,
    });
    return resp === "ok";
  } catch {
    return false;
  }
}

/**
 * Fetches the single active/primary real user profile from Supabase and binds Mahmoud Hendam's
 * employee record (25,000 EGP) to that exact user account.
 */
async function resolveAndLinkSingleCloudUser(sessionUserId?: string | null): Promise<{
  id: string;
  full_name?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  employee_code?: string | null;
} | null> {
  try {
    const { data: profiles, error } = await (supabase as any)
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: true });

    if (error || !Array.isArray(profiles) || profiles.length === 0) {
      return null;
    }

    const activeProfiles = profiles.filter((p: any) => p && p.is_active !== false);
    const pool = activeProfiles.length > 0 ? activeProfiles : profiles;
    const primaryProfile = (pool.find(
      (p: any) => sessionUserId && String(p.id) === String(sessionUserId),
    ) ||
      pool.find((p: any) =>
        String(p.email || "")
          .toLowerCase()
          .includes("mahmoud"),
      ) ||
      pool[0]) as {
      id: string;
      full_name?: string | null;
      username?: string | null;
      email?: string | null;
      phone?: string | null;
      role?: string | null;
      employee_code?: string | null;
    } | null;

    if (primaryProfile) {
      erpStore.linkPrimaryEmployeeToUser(
        {
          id: primaryProfile.id,
          username: primaryProfile.username || undefined,
          email: primaryProfile.email || undefined,
          full_name: primaryProfile.full_name || undefined,
          phone: primaryProfile.phone || undefined,
          employee_code: primaryProfile.employee_code || "1000",
        },
        false,
      );
    }

    return primaryProfile;
  } catch {
    return null;
  }
}

/**
 * Executes the one-time Go-Live production cleanup in Supabase:
 * - Deletes all open/historical orders, shift audit logs, and inventory movements
 * - Resets all dining tables to "available"
 * - Replaces employees with ONLY Mahmoud Hendam (25,000 EGP) linked to the current user
 * - Overwrites Supabase erp_store_state & broadcasts clean state to all connected Vercel/Preview clients
 */
/**
 * Production Go-Live was completed on 2026-12-06.
 * This legacy entry point is retained for compatibility, but it must never
 * reset local or cloud business data again (even when an old client passes force=true).
 * It may only refresh the primary employee/user link.
 */
export async function executeCloudGoLiveReset(_options?: { force?: boolean }): Promise<{
  executed: boolean;
  linkedUserEmail?: string | null;
}> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user?.id) return { executed: false };

    const primaryProfile = await resolveAndLinkSingleCloudUser(session.user.id);
    cloudGoLiveResetChecked = true;
    return {
      executed: false,
      linkedUserEmail: primaryProfile?.email || session.user.email || null,
    };
  } catch (err) {
    console.warn("[AppSync] Retired Go-Live reset was safely skipped:", err);
    return { executed: false };
  }
}

/**
 * The historical pre-Dec-04 purge is retired. This compatibility export is a no-op;
 * automatic synchronization must never purge historical orders, inventory, HR, or financial records.
 */
export async function executeCloudPreDec4Cleanup(options?: {
  cutoffDate?: string;
  force?: boolean;
}): Promise<{
  executed: boolean;
  cutoffDate: string;
  localRemoved: number;
  cloudPurged: boolean;
}> {
  const cutoffDate = /^\d{4}-\d{2}-\d{2}$/.test(String(options?.cutoffDate || "").trim())
    ? String(options?.cutoffDate).trim()
    : "2026-12-04";
  cloudPreDec4CleanupChecked = true;
  return {
    executed: false,
    cutoffDate,
    localRemoved: 0,
    cloudPurged: false,
  };
}

/**
 * Performs an immediate full bidirectional synchronization across:
 * 1. One-time Cloud Go-Live production reset & single-user employee linking
 * 2. Pending user queue -> Supabase RPCs & profiles
 * 3. Users Directory & HR Employees -> Supabase `profiles` & `erp_store_state`
 * 4. Full ERP Store State -> Supabase `erp_store_state`
 * 5. Instant Realtime Broadcast (`restocash-live-sync`) to all open Vercel / Preview tabs
 */

type CentralDeltaMergeResult = {
  ok: boolean;
  applied: boolean;
  touchedUsers: boolean;
  nextCursor: number;
  revision: number;
  reason?: string;
};

/**
 * Rebase a device onto a complete gateway snapshot without dropping local-only work.
 * Local pending edits are captured first, then merged by record timestamp, then any
 * local records absent from the snapshot are queued against that snapshot as baseline.
 */
function clearSupersededFinancialTombstonesFromBootstrap(
  snapshot: Record<string, any>,
): Set<string> {
  const restoredKeys = new Set<string>();
  const current = erpStore.getState() as any;
  const localDeleted = current.deletedEntities && typeof current.deletedEntities === "object"
    ? current.deletedEntities
    : {};
  const pendingDeletes = getOutboxChanges().filter((change) => change.operation === "delete");
  const collections = ["vouchers", "treasuryTransactions"] as const;
  const staleDeleteChangeIds: string[] = [];

  for (const entityType of collections) {
    const remoteRows = Array.isArray(snapshot[entityType]) ? snapshot[entityType] : [];
    const remoteById = new Map<string, any>();
    for (const row of remoteRows) {
      const id = String(row?.id || "").trim();
      const softDeleted = row?.deleted === true || String(row?.deleted || "").trim().toLowerCase() === "true";
      if (id && !softDeleted) remoteById.set(id, row);
    }

    const localMap = localDeleted[entityType] && typeof localDeleted[entityType] === "object"
      ? { ...localDeleted[entityType] }
      : {};
    const remoteTombstones = snapshot.deletedEntities?.[entityType] &&
      typeof snapshot.deletedEntities[entityType] === "object"
      ? snapshot.deletedEntities[entityType]
      : {};

    for (const [entityId, rawDeletedAt] of Object.entries(localMap)) {
      const localDeletedAt = Number(rawDeletedAt || 0);
      const remoteDeletedAt = Number(remoteTombstones[entityId] || 0);
      if (remoteDeletedAt > 0) continue;

      const remoteRecord = remoteById.get(entityId);
      if (!remoteRecord) continue;
      const restoreAt = extractRecordConflictTimestamp(remoteRecord);
      if (restoreAt <= 0 || restoreAt <= localDeletedAt) continue;

      const entityKey = `${entityType}::${entityId}`;
      const pendingForEntity = pendingDeletes.filter(
        (change) => change.entityType === entityType && String(change.entityId) === entityId,
      );
      const newerPendingDelete = pendingForEntity.some((change) => {
        const deletedAt = Number(change.payload?.deletedAt || 0) ||
          Date.parse(String(change.timestamp || "")) || 0;
        return deletedAt > restoreAt;
      });
      if (newerPendingDelete) continue;

      delete localMap[entityId];
      restoredKeys.add(entityKey);
      for (const change of pendingForEntity) {
        const deletedAt = Number(change.payload?.deletedAt || 0) ||
          Date.parse(String(change.timestamp || "")) || 0;
        if (deletedAt <= restoreAt) staleDeleteChangeIds.push(change.changeId);
      }
    }

    localDeleted[entityType] = localMap;
  }

  current.deletedEntities = localDeleted;
  if (staleDeleteChangeIds.length > 0) {
    acknowledgeOutboxChangeIds(staleDeleteChangeIds);
  }
  return restoredKeys;
}

export function mergeCentralBootstrapSnapshot(
  snapshot: Record<string, any>,
  deviceId: string,
  preserveLocal: boolean = true,
): boolean {
  if (!snapshot || typeof snapshot !== "object") return false;

  // The cloud's explicit restore marker is newer than the old local tombstone.
  // Prune only these superseded voucher/treasury-transaction markers; preserve
  // a newer local delete that is still in the durable outbox.
  const restoredFinancialKeys = clearSupersededFinancialTombstonesFromBootstrap(snapshot);

  if (preserveLocal) {
    const alreadyPendingDeleteKeys = new Set(
      getOutboxChanges()
        .filter((change) => change.operation === "delete")
        .map((change) => `${change.entityType}::${change.entityId}`),
    );
    const localBefore = computeIncrementalChanges(buildCompactErpPayload(), deviceId)
      .filter((change) => {
        const entityKey = `${change.entityType}::${change.entityId}`;
        // Never let an upsert diff coalesce over an explicit pending offline delete.
        // A stale delete is first acknowledged by the restore helper, so only
        // genuinely pending/newer deletes reach this filter.
        return !restoredFinancialKeys.has(entityKey) && !alreadyPendingDeleteKeys.has(entityKey);
      });
    if (localBefore.length > 0) enqueueOutboxChanges(localBefore);
    if (hasLocalUnsyncedMutation || getOutboxCount() > 0 || localBefore.length > 0) {
      hasLocalUnsyncedMutation = true;
    }
  } else {
    hasLocalUnsyncedMutation = false;
  }

  const applied = applyIncomingErpPayload(snapshot);
  if (!applied) return false;

  // Compare the merged result against the downloaded snapshot, not the old local baseline.
  markSnapshotBaselineSynced(snapshot);
  if (preserveLocal) {
    const pendingDeleteKeys = new Set(
      getOutboxChanges()
        .filter((change) => change.operation === "delete")
        .map((change) => `${change.entityType}::${change.entityId}`),
    );
    const mergedLocalChanges = computeIncrementalChanges(buildCompactErpPayload(), deviceId)
      .filter((change) => !pendingDeleteKeys.has(`${change.entityType}::${change.entityId}`));
    if (mergedLocalChanges.length > 0) enqueueOutboxChanges(mergedLocalChanges);
  }

  hasLocalUnsyncedMutation = false;
  // The durable outbox now owns every local-only difference.
  markSnapshotBaselineSynced(buildCompactErpPayload());
  return true;
}

/**
 * Pull and apply every delta page from the last confirmed cursor.
 * The cursor advances ONLY to the last page actually downloaded and applied.
 * It must never be advanced from a push response: that revision may include another
 * device's concurrent writes which this device has not downloaded yet.
 */
export async function pullAndMergeCentralDeltas(params: {
  accessToken: string;
  deviceId?: string;
  cursor?: number;
  sinceEpoch?: number | null;
}): Promise<CentralDeltaMergeResult> {
  const deviceId = params.deviceId || getOrCreateSyncDeviceId();
  const cursor = Math.max(
    0,
    Number(params.cursor !== undefined ? params.cursor : getServerSyncMetadata().cursor),
  );
  const deltaRes = await pullDeltasViaCentralSyncGateway({
    accessToken: params.accessToken,
    cursor,
    sinceEpoch: params.sinceEpoch,
  });

  if (!deltaRes.ok) {
    return {
      ok: false,
      applied: false,
      touchedUsers: false,
      nextCursor: cursor,
      revision: getServerSyncMetadata().revision,
      reason: deltaRes.error || (deltaRes.gatewayUnavailable ? "central-gateway-unavailable" : "delta-pull-failed"),
    };
  }

  if (deltaRes.requiresBootstrap) {
    const boot = await bootstrapViaCentralSyncGateway({ accessToken: params.accessToken });
    if (!boot.ok || !boot.state) {
      return {
        ok: false,
        applied: false,
        touchedUsers: false,
        nextCursor: cursor,
        revision: getServerSyncMetadata().revision,
        reason: boot.error || "delta-bootstrap-failed",
      };
    }
    const localEpoch = Number(params.sinceEpoch ?? (erpStore.getState() as any)?.productionResetEpoch ?? 0);
    const remoteEpoch = Number(boot.resetEpoch || boot.state.productionResetEpoch || 0);
    const preserveLocal = remoteEpoch <= localEpoch;
    const applied = mergeCentralBootstrapSnapshot(boot.state, deviceId, preserveLocal);
    if (!applied) {
      return {
        ok: false,
        applied: false,
        touchedUsers: false,
        nextCursor: cursor,
        revision: getServerSyncMetadata().revision,
        reason: "delta-bootstrap-snapshot-not-applied",
      };
    }
    const revision = Math.max(0, Number(boot.revision || deltaRes.revision || cursor));
    saveServerSyncMetadata({
      revision,
      cursor: revision,
      bootstrapped: true,
      updatedAt: boot.updatedAt || deltaRes.updatedAt || null,
      resetEpoch: remoteEpoch,
      mergeVersion: 2,
    });
    return {
      ok: true,
      applied: true,
      touchedUsers: true,
      nextCursor: revision,
      revision,
    };
  }

  const incoming = Array.isArray(deltaRes.changes) ? deltaRes.changes : [];
  const remoteOnly = incoming
    .filter((change) => String(change.deviceId || "") !== deviceId)
    .sort((left, right) => {
      const getOrderingTs = (change: SyncDeltaChange) =>
        extractRecordTimestamp(change.payload) ||
        Number(change.payload?.deletedAt || 0) ||
        Date.parse(String(change.timestamp || "")) ||
        0;
      const timestampDifference = getOrderingTs(left) - getOrderingTs(right);
      if (timestampDifference !== 0) return timestampDifference;
      return Number(left.revision || 0) - Number(right.revision || 0);
    });

  let applied = false;
  let touchedUsers = false;
  if (remoteOnly.length > 0) {
    const result = applyIncomingDeltaChanges(remoteOnly);
    applied = result.applied;
    touchedUsers = result.touchedUsers;
  }

  // nextCursor is the only safe cursor source. deltaRes.revision can be newer than the
  // last downloaded page when writes arrive during pagination, so it is metadata only.
  const nextCursor = Math.max(cursor, Number(deltaRes.nextCursor ?? cursor));
  const revision = Math.max(
    getServerSyncMetadata().revision,
    Number(deltaRes.revision || nextCursor),
    nextCursor,
  );
  saveServerSyncMetadata({
    cursor: nextCursor,
    revision,
    updatedAt: deltaRes.updatedAt || getServerSyncMetadata().updatedAt || null,
  });

  return { ok: true, applied, touchedUsers, nextCursor, revision };
}

async function performCloudSync(options?: { manual?: boolean }) {
  if (isSyncingNow && !options?.manual) {
    // A concurrent edit remains queued; never report it as synchronized just because
    // another request is currently running.
    setPendingOfflineChanges(true);
    return {
      ok: false,
      syncing: true,
      mode: getAppSyncStatus().mode,
      usersCount: erpStore.getUsers().length,
      employeesCount: (erpStore.getState().employees || []).length,
      syncedPendingUsers: 0,
      timestamp: lastSyncAtIso || new Date().toISOString(),
    };
  }

  if (!isNavigatorOnline()) {
    // Offline status alone is not a data change. Preserve an existing pending marker,
    // and create one only when this device actually has local edits queued.
    if (hasLocalUnsyncedMutation || hasPendingOfflineChanges()) {
      setPendingOfflineChanges(true);
    }
    emitSyncStatusChanged();
    return {
      ok: false,
      mode: "offline" as const,
      usersCount: erpStore.getUsers().length,
      employeesCount: (erpStore.getState().employees || []).length,
      syncedPendingUsers: 0,
      timestamp: lastSyncAtIso || new Date().toISOString(),
    };
  }

  isSyncingNow = true;
  emitSyncStatusChanged();

  try {
    const session = await getCloudSessionForActiveUser({
      allowLocalCredentialLogin: Boolean(options?.manual),
    });
    hasCloudSession = Boolean(session?.user?.id);

    // A verified local Users-table login remains sufficient to use the EXE offline.
    // Cloud sync, however, starts only after a matching Supabase Auth identity is
    // available; manual sync may re-authenticate that same user from its local record.
    if (!hasCloudSession || !session?.user?.id) {
      const hasLocalChangesWaiting = hasLocalUnsyncedMutation || hasPendingOfflineChanges();
      if (hasLocalChangesWaiting) setPendingOfflineChanges(true);
      emitSyncStatusChanged();
      return {
        ok: false,
        requiresAuthentication: true,
        message: "سجّل الدخول إلى حساب Supabase نفسه المستخدم على بقية الأجهزة لإكمال المزامنة.",
        mode: "local" as const,
        usersCount: erpStore.getUsers().length,
        employeesCount: (erpStore.getState().employees || []).length,
        syncedPendingUsers: 0,
        timestamp: lastSyncAtIso || new Date().toISOString(),
      };
    }

    // Reset only the remote revision cache when the authenticated account changes.
    // Local pending work is deliberately retained and merged with the newly-read cloud copy.
    if (lastCloudSessionUserId && lastCloudSessionUserId !== session.user.id) {
      lastPushedGlobalFingerprint = "";
      lastRemoteGlobalUpdatedAt = "";
      lastRemoteGlobalStateUpdatedAt = 0;
      remoteGlobalRowExists = null;
      hasConfirmedRemoteSnapshot = false;
      lastLinkedProfileUserId = "";
    }
    lastCloudSessionUserId = session.user.id;

    // PREFERRED CENTRALIZED INCREMENTAL DELTA PATH (Web & EXE -> Vercel /api/sync)
    // Uses: lightweight revision check -> one-time bootstrap (if empty/reset) ->
    // batched delta outbox push -> paginated delta pull -> lightweight Realtime notification.
    if (session.access_token && resolveCentralSyncGatewayUrl()) {
      const deviceId = getOrCreateSyncDeviceId();
      const localState = erpStore.getState() as any;
      const localEpoch = Number(localState?.productionResetEpoch || 0);
      const metaBefore = getServerSyncMetadata();

      const checkRes = await checkRevisionViaCentralSyncGateway({
        accessToken: session.access_token,
        sinceRevision: metaBefore.bootstrapped ? metaBefore.cursor : null,
        sinceEpoch: localEpoch,
      });

      if (!checkRes.gatewayUnavailable) {
        if (!checkRes.ok) {
          setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
          emitSyncStatusChanged();
          return {
            ok: false,
            syncFailed: true,
            message: "تعذر فحص أحدث نسخة من بوابة المزامنة المركزية. احتفظنا بالتعديلات محليًا.",
            mode: getAppSyncStatus().mode,
            usersCount: erpStore.getUsers().length,
            employeesCount: (erpStore.getState().employees || []).length,
            syncedPendingUsers: 0,
            timestamp: lastSyncAtIso || new Date().toISOString(),
          };
        }

        let didPullDelta = false;
        let didPushDelta = false;
        let touchedUserDir = false;
        const serverRevision = Number(checkRes.revision || 0);
        const serverEpoch = Number(checkRes.resetEpoch || 0);

        // First-time seed when cloud has no `global_erp_state` row yet
        if (!checkRes.exists) {
          remoteGlobalRowExists = false;
          hasConfirmedRemoteSnapshot = true;
          const seedPayload = buildCompactErpPayload();
          const hasMeaningfulLocalData =
            (Array.isArray(seedPayload.users) && seedPayload.users.length > 0) ||
            (Array.isArray(seedPayload.accounts) && seedPayload.accounts.length > 0) ||
            (Array.isArray(seedPayload.treasuries) && seedPayload.treasuries.length > 0);
          if (hasMeaningfulLocalData) {
            const seedRes = await pushViaCentralSyncGateway({
              accessToken: session.access_token,
              baseRevision: null,
              clientResetEpoch: localEpoch,
              state: seedPayload,
            });
            if (seedRes.ok) {
              remoteGlobalRowExists = true;
              lastRemoteGlobalUpdatedAt = String(seedRes.updatedAt || seedRes.serverTime || "");
              saveServerSyncMetadata({
                revision: seedRes.revision,
                cursor: seedRes.revision,
                bootstrapped: true,
                updatedAt: seedRes.updatedAt || null,
                resetEpoch: seedRes.resetEpoch,
                mergeVersion: 2,
              });
              markSnapshotBaselineSynced(seedPayload);
              hasLocalUnsyncedMutation = false;
              didPushDelta = true;
            }
          }
          setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
          lastSyncAtIso = new Date().toISOString();
          emitSyncStatusChanged();
          return {
            ok: true,
            mode: getAppSyncStatus().mode,
            usersCount: erpStore.getUsers().length,
            employeesCount: (erpStore.getState().employees || []).length,
            syncedPendingUsers: 0,
            didPull: false,
            didPush: didPushDelta,
            timestamp: lastSyncAtIso,
          };
        }

        // Empty/new EXE bootstrap OR reset-epoch barrier: ALWAYS download centralized state FIRST
        const mustBootstrap =
          !metaBefore.bootstrapped ||
          Number(metaBefore.mergeVersion || 0) < 2 ||
          Boolean(checkRes.needsBootstrap) ||
          (serverEpoch > 0 && serverEpoch > localEpoch);

        if (mustBootstrap) {
          const boot = await bootstrapViaCentralSyncGateway({ accessToken: session.access_token });
          if (!boot.ok) {
            setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
            emitSyncStatusChanged();
            return {
              ok: false,
              syncFailed: true,
              message: "تعذر تحميل النسخة المركزية الأولية. لم نرفع أي بيانات من هذا الجهاز.",
              mode: getAppSyncStatus().mode,
              usersCount: erpStore.getUsers().length,
              employeesCount: (erpStore.getState().employees || []).length,
              syncedPendingUsers: 0,
              timestamp: lastSyncAtIso || new Date().toISOString(),
            };
          }
          if (boot.state && typeof boot.state === "object") {
            const preserveLocal = !(serverEpoch > localEpoch);
            const appliedBoot = mergeCentralBootstrapSnapshot(boot.state, deviceId, preserveLocal);
            if (!appliedBoot) {
              setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
              emitSyncStatusChanged();
              return {
                ok: false,
                syncFailed: true,
                message: "تعذر دمج النسخة المركزية مع الحركات المحلية بأمان.",
                mode: getAppSyncStatus().mode,
                usersCount: erpStore.getUsers().length,
                employeesCount: (erpStore.getState().employees || []).length,
                syncedPendingUsers: 0,
                timestamp: lastSyncAtIso || new Date().toISOString(),
              };
            }
            remoteGlobalRowExists = true;
            lastRemoteGlobalUpdatedAt = String(boot.updatedAt || "");
            hasConfirmedRemoteSnapshot = true;
            saveServerSyncMetadata({
              revision: Number(boot.revision || serverRevision),
              cursor: Number(boot.revision || serverRevision),
              bootstrapped: true,
              updatedAt: boot.updatedAt || null,
              resetEpoch: Number(boot.resetEpoch || serverEpoch),
              mergeVersion: 2,
            });
            if (appliedBoot) didPullDelta = true;
          }
        } else {
          remoteGlobalRowExists = true;
          hasConfirmedRemoteSnapshot = true;
          if (checkRes.updatedAt) lastRemoteGlobalUpdatedAt = String(checkRes.updatedAt);
        }

        // 1. PULL & MERGE remote changes before pushing local edits.
        // Keep this cursor tied to downloaded/applied pages only.
        const cursorBeforePull = getServerSyncMetadata().cursor;
        if (serverRevision > cursorBeforePull) {
          const pullResult = await pullAndMergeCentralDeltas({
            accessToken: session.access_token,
            deviceId,
            cursor: cursorBeforePull,
            sinceEpoch: Number((erpStore.getState() as any)?.productionResetEpoch || localEpoch),
          });
          if (!pullResult.ok) {
            setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
            emitSyncStatusChanged();
            return {
              ok: false,
              syncFailed: true,
              message: "تعذر سحب ودمج التحديثات المركزية قبل الرفع. احتفظنا بالتعديلات المحلية بأمان.",
              mode: getAppSyncStatus().mode,
              usersCount: erpStore.getUsers().length,
              employeesCount: (erpStore.getState().employees || []).length,
              syncedPendingUsers: 0,
              timestamp: lastSyncAtIso || new Date().toISOString(),
            };
          }
          if (pullResult.applied) didPullDelta = true;
          if (pullResult.touchedUsers) touchedUserDir = true;
        }

        // Replay queued POS orders idempotently after remote changes have been merged
        if (isNavigatorOnline()) {
          await tableOrdersStore.flushOfflineOrderQueue();
        }

        // Flush pending Supabase Auth user changes only when the auth queue has items
        const pendingSummary = await syncPendingUserChanges({ skipDirectorySnapshotPush: true }).catch(() => ({
          pendingCount: 0,
          syncedCount: 0,
          errorCount: 0,
        }));
        if (pendingSummary.syncedCount > 0) {
          touchedUserDir = true;
        }

        // 2. Capture any unsynced local mutations as record-level incremental deltas.
        // On upgraded EXEs the constructor may have repaired a legacy opening currency
        // before this sync listener was attached. In that case enqueue only linked active
        // treasury account records whose currency differs from the confirmed baseline.
        const currentPayloadForDeltaSync = buildCompactErpPayload();
        const deltaDiff = computeIncrementalChanges(currentPayloadForDeltaSync, deviceId);
        if (hasLocalUnsyncedMutation) {
          if (deltaDiff.length > 0) enqueueOutboxChanges(deltaDiff);
          hasLocalUnsyncedMutation = false;
        } else {
          const treasuryOpeningCurrencyRepairs = getTreasuryOpeningCurrencyRepairChanges(
            currentPayloadForDeltaSync,
            deltaDiff,
          );
          if (treasuryOpeningCurrencyRepairs.length > 0) {
            enqueueOutboxChanges(treasuryOpeningCurrencyRepairs);
          }
        }

        // 3. Push durable outbox in bounded delta batches (NEVER full snapshot).
        // Paper voucher references may collide across offline devices; each voucher is
        // independently identified by its device-scoped internal ID.
        const pushedEntityTypes = new Set<string>();
        let pushRevision = Math.max(serverRevision, getServerSyncMetadata().revision);
        let pushFailed: { conflict?: boolean; retryable?: boolean; reason?: string } | null = null;

        while (getOutboxCount() > 0) {
          const batch = getOutboxChanges();
          if (batch.length === 0) break;
          const currentEpoch = Number((erpStore.getState() as any)?.productionResetEpoch || localEpoch);
          const knownNumericRev = getServerSyncMetadata().revision;
          const pushRes = await pushDeltasViaCentralSyncGateway({
            accessToken: session.access_token,
            changes: batch,
            clientResetEpoch: currentEpoch,
            baseRevision: String(Math.max(0, knownNumericRev)),
          });
          if (pushRes.ok) {
            const acceptedCount = Array.isArray(pushRes.acceptedChangeIds)
              ? pushRes.acceptedChangeIds.length
              : 0;
            if (acceptedCount > 0) {
              didPushDelta = true;
              const acceptedSet = new Set(pushRes.acceptedChangeIds || []);
              for (const c of batch) {
                if (acceptedSet.has(c.changeId)) {
                  pushedEntityTypes.add(c.entityType);
                  if (USER_DIRECTORY_ENTITY_TYPES.has(c.entityType)) touchedUserDir = true;
                }
              }
            }
            if (pushRes.updatedAt) lastRemoteGlobalUpdatedAt = String(pushRes.updatedAt);
            if (Number.isFinite(Number(pushRes.revision))) {
              pushRevision = Math.max(pushRevision, Number(pushRes.revision));
            }
            const rejectedChanges = Array.isArray(pushRes.rejectedChanges) ? pushRes.rejectedChanges : [];
            if (rejectedChanges.length > 0) {
              const rejectedReason = String(rejectedChanges[0]?.reason || "server-rejected-change");
              pushFailed = {
                reason: `delta-change-rejected:${rejectedReason}`,
              };
              break;
            }
            if (Array.isArray(pushRes.conflicts) && pushRes.conflicts.length > 0) {
              // A partial commit can contain stale record conflicts even when some other
              // changes were accepted. Hydrate the central row before acknowledging them.
              const conflictBootstrap = await bootstrapViaCentralSyncGateway({
                accessToken: session.access_token,
              });
              if (!conflictBootstrap.ok || !conflictBootstrap.state) {
                pushFailed = { conflict: true, reason: "conflict-bootstrap-failed" };
                break;
              }
              const forceRemoteEntityIds = (pushRes.conflicts || []).reduce(
                (groups, conflict) => {
                  const entityType = String(conflict.entityType || "");
                  const entityId = String(conflict.entityId || "");
                  if (!entityType || !entityId) return groups;
                  if (!groups[entityType]) groups[entityType] = [];
                  groups[entityType].push(entityId);
                  return groups;
                },
                {} as Record<string, string[]>,
              );
              const appliedConflictSnapshot = applyIncomingErpPayload(
                conflictBootstrap.state,
                { forceRemoteEntityIds },
              );
              if (!appliedConflictSnapshot) {
                pushFailed = { conflict: true, reason: "conflict-snapshot-not-applied" };
                break;
              }
              const conflictedIds = pushRes.conflicts
                .map((conflict) => String(conflict.changeId || ""))
                .filter(Boolean);
              acknowledgeOutboxChangeIds(conflictedIds);
              markSnapshotBaselineSynced(buildCompactErpPayload());
              remoteGlobalRowExists = true;
              hasConfirmedRemoteSnapshot = true;
              lastRemoteGlobalUpdatedAt = String(conflictBootstrap.updatedAt || "");
              lastRemoteGlobalStateUpdatedAt = Number(
                (conflictBootstrap.state as any)?._updatedAt || 0,
              );
              pushRevision = Math.max(
                pushRevision,
                Number(conflictBootstrap.revision || pushRevision),
              );
              saveServerSyncMetadata({
                revision: pushRevision,
                cursor: pushRevision,
                bootstrapped: true,
                updatedAt: conflictBootstrap.updatedAt || null,
                resetEpoch: Number(conflictBootstrap.resetEpoch || currentEpoch),
              });
              didPullDelta = true;
            } else if (
              acceptedCount === 0 &&
              (!pushRes.duplicateChangeIds || pushRes.duplicateChangeIds.length === 0)
            ) {
              pushFailed = { reason: "delta-changes-rejected" };
              break;
            }
          } else {
            if (pushRes.requiresBootstrap) {
              const reboot = await bootstrapViaCentralSyncGateway({
                accessToken: session.access_token,
              });
              if (reboot.ok && reboot.state) {
                const appliedReboot = mergeCentralBootstrapSnapshot(reboot.state, deviceId, true);
                if (appliedReboot) {
                  const rebootRevision = Number(reboot.revision || serverRevision);
                  saveServerSyncMetadata({
                    revision: rebootRevision,
                    cursor: rebootRevision,
                    bootstrapped: true,
                    updatedAt: reboot.updatedAt || null,
                    resetEpoch: Number(reboot.resetEpoch || currentEpoch),
                    mergeVersion: 2,
                  });
                  didPullDelta = true;
                  continue;
                }
                pushFailed = { conflict: true, reason: "delta-window-bootstrap-not-applied" };
                break;
              }
            } else if (pushRes.conflict) {
              // Pull notifications first, then fetch authoritative global state. A stale
              // record can conflict even when this device's cursor is already current.
              const refreshDelta = await pullDeltasViaCentralSyncGateway({
                accessToken: session.access_token,
                cursor: getServerSyncMetadata().cursor,
                sinceEpoch: currentEpoch,
              });
              if (refreshDelta.ok && Array.isArray(refreshDelta.changes)) {
                const remoteOnly = refreshDelta.changes.filter((c) => c.deviceId !== deviceId);
                if (remoteOnly.length > 0) {
                  applyIncomingDeltaChanges(remoteOnly);
                  didPullDelta = true;
                }
              }

              const conflictBootstrap = await bootstrapViaCentralSyncGateway({
                accessToken: session.access_token,
              });
              if (conflictBootstrap.ok && conflictBootstrap.state) {
                const forceRemoteEntityIds = (pushRes.conflicts || []).reduce(
                (groups, conflict) => {
                  const entityType = String(conflict.entityType || "");
                  const entityId = String(conflict.entityId || "");
                  if (!entityType || !entityId) return groups;
                  if (!groups[entityType]) groups[entityType] = [];
                  groups[entityType].push(entityId);
                  return groups;
                },
                {} as Record<string, string[]>,
              );
              const appliedConflictSnapshot = applyIncomingErpPayload(
                conflictBootstrap.state,
                { forceRemoteEntityIds },
              );
                if (appliedConflictSnapshot) {
                  const confirmedIds = [
                    ...(pushRes.acceptedChangeIds || []),
                    ...(pushRes.duplicateChangeIds || []),
                    ...(pushRes.conflicts || []).map((conflict) => String(conflict.changeId || "")),
                  ].filter(Boolean);
                  acknowledgeOutboxChangeIds(confirmedIds);
                  markSnapshotBaselineSynced(buildCompactErpPayload());
                  remoteGlobalRowExists = true;
                  hasConfirmedRemoteSnapshot = true;
                  lastRemoteGlobalUpdatedAt = String(conflictBootstrap.updatedAt || "");
                  lastRemoteGlobalStateUpdatedAt = Number(
                    (conflictBootstrap.state as any)?._updatedAt || 0,
                  );
                  pushRevision = Math.max(
                    pushRevision,
                    Number(conflictBootstrap.revision || pushRevision),
                  );
                  saveServerSyncMetadata({
                    revision: pushRevision,
                    cursor: pushRevision,
                    bootstrapped: true,
                    updatedAt: conflictBootstrap.updatedAt || null,
                    resetEpoch: Number(conflictBootstrap.resetEpoch || currentEpoch),
                  });
                  didPullDelta = true;
                  continue;
                }
              }
              pushFailed = { conflict: true, reason: "conflict-bootstrap-failed" };
              break;
            }
            pushFailed = {
              conflict: pushRes.conflict,
              retryable: Boolean(pushRes.retryable),
              reason: pushRes.reason || pushRes.error,
            };
            break;
          }
        }

        // Keep the server revision for the next push's baseRevision, but do NOT move
        // the download cursor here. Only pullAndMergeCentralDeltas may advance that cursor.
        if (didPushDelta && pushRevision > getServerSyncMetadata().revision) {
          saveServerSyncMetadata({ revision: pushRevision });
        }

        // Catch up again after a successful push. Another device may have committed between
        // our initial pull and this push; only a second download may move our cursor past it.
        let postPushPullFailed: string | null = null;
        if (didPushDelta) {
          const catchUp = await pullAndMergeCentralDeltas({
            accessToken: session.access_token,
            deviceId,
            cursor: getServerSyncMetadata().cursor,
            sinceEpoch: Number((erpStore.getState() as any)?.productionResetEpoch || localEpoch),
          });
          if (!catchUp.ok) {
            postPushPullFailed = catchUp.reason || "post-push-delta-pull-failed";
          } else {
            if (catchUp.applied) didPullDelta = true;
            if (catchUp.touchedUsers) touchedUserDir = true;
            pushRevision = Math.max(pushRevision, catchUp.revision);
          }
        }

        // Lightweight Realtime revision notification (< 220 bytes — NEVER a full snapshot)
        if (didPushDelta) {
          await sendRealtimeBroadcast("sync_revision", {
            type: "sync_revision",
            revision: pushRevision,
            resetEpoch: Number((erpStore.getState() as any)?.productionResetEpoch || localEpoch),
            entityTypes: Array.from(pushedEntityTypes).slice(0, 12),
          });
        }

        if (postPushPullFailed) {
          setPendingOfflineChanges(true);
          emitSyncStatusChanged();
          return {
            ok: false,
            syncFailed: true,
            partialSync: true,
            didPush: true,
            didPull: didPullDelta,
            reason: postPushPullFailed,
            message: "تم رفع حركات هذا الجهاز، لكن تعذر تنزيل حركات الجهاز الآخر في نفس الدورة. لم نتقدم بمؤشر السحب؛ ستُعاد محاولة الدمج بأمان.",
            mode: getAppSyncStatus().mode,
            usersCount: erpStore.getUsers().length,
            employeesCount: (erpStore.getState().employees || []).length,
            syncedPendingUsers: pendingSummary.syncedCount,
            timestamp: lastSyncAtIso || new Date().toISOString(),
          };
        }

        if (pushFailed) {
          setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
          emitSyncStatusChanged();
          return {
            ok: false,
            syncFailed: true,
            partialSync: didPushDelta,
            didPush: didPushDelta,
            retryable: Boolean(pushFailed.retryable),
            conflict: Boolean(pushFailed.conflict),
            message: pushFailed.retryable
              ? "هناك جهاز آخر ينفذ المزامنة الآن. احتفظنا بالحركات المتبقية محليًا وسنعيد المحاولة تلقائيًا."
              : pushFailed.conflict
                ? "تغيرت قاعدة البيانات أثناء المزامنة. سحبنا أحدث نسخة واحتفظنا بالتعديلات المتعارضة محليًا."
                : didPushDelta
                  ? "تم تأكيد بعض الحركات فقط. بقيت حركات أخرى محفوظة محليًا ولم نعلن اكتمال المزامنة."
                  : "تعذر تأكيد حفظ التغييرات. احتفظنا بها في قائمة المزامنة وسنعيد المحاولة.",
            mode: getAppSyncStatus().mode,
            usersCount: erpStore.getUsers().length,
            employeesCount: (erpStore.getState().employees || []).length,
            syncedPendingUsers: pendingSummary.syncedCount,
            timestamp: lastSyncAtIso || new Date().toISOString(),
          };
        }

        setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
        lastSyncAtIso = new Date().toISOString();
        if (didPullDelta || didPushDelta || options?.manual || pendingSummary.syncedCount > 0) {
          broadcastAppSync();
          if (touchedUserDir) notifyPermissionsUpdated();
          if (activeQueryClient && (didPullDelta || options?.manual)) {
            activeQueryClient.invalidateQueries();
          }
        }

        if (getOutboxCount() > 0 || hasLocalUnsyncedMutation) {
          setPendingOfflineChanges(true);
          emitSyncStatusChanged();
          return {
            ok: false,
            syncFailed: true,
            message: "لم يتم تأكيد جميع تغييرات هذا الجهاز من الخادم. احتفظنا بالتغييرات المتبقية محليًا ولم نعلن نجاح المزامنة.",
            mode: getAppSyncStatus().mode,
            usersCount: erpStore.getUsers().length,
            employeesCount: (erpStore.getState().employees || []).length,
            syncedPendingUsers: pendingSummary.syncedCount,
            timestamp: lastSyncAtIso || new Date().toISOString(),
          };
        }

        return {
          ok: true,
          mode: getAppSyncStatus().mode,
          usersCount: erpStore.getUsers().length,
          employeesCount: (erpStore.getState().employees || []).length,
          syncedPendingUsers: pendingSummary.syncedCount,
          didPull: didPullDelta,
          didPush: didPushDelta,
          revision: getServerSyncMetadata().revision,
          timestamp: lastSyncAtIso,
        };
      }

      // NO DIRECT-SUPABASE FALLBACK when centralized gateway is configured!
      // Preserve any local mutations safely in the durable outbox and retry when gateway returns.
      if (hasLocalUnsyncedMutation) {
        const deltaDiff = computeIncrementalChanges(buildCompactErpPayload(), deviceId);
        if (deltaDiff.length > 0) {
          enqueueOutboxChanges(deltaDiff);
        }
        hasLocalUnsyncedMutation = false;
      }
      setPendingOfflineChanges(getOutboxCount() > 0 || hasPendingOfflineChanges());
      emitSyncStatusChanged();
      return {
        ok: false,
        syncFailed: true,
        gatewayUnavailable: true,
        pendingCount: getOutboxCount(),
        message: "بوابة المزامنة المركزية غير متاحة حاليًا. تم حفظ جميع التعديلات محليًا في قائمة الانتظار بأمان.",
        mode: getAppSyncStatus().mode,
        usersCount: erpStore.getUsers().length,
        employeesCount: (erpStore.getState().employees || []).length,
        syncedPendingUsers: 0,
        timestamp: lastSyncAtIso || new Date().toISOString(),
      };
    }

    // LEGACY TEST-ONLY PATH (only reached when resolveCentralSyncGatewayUrl() is null in isolated unit tests)
    // CRITICAL SAFETY BARRIER:
    // Always read and merge the authoritative cloud snapshot BEFORE any automatic cleanup,
    // local-directory upload, maintenance task, or global ERP write. If the read fails,
    // fail closed and leave all local edits queued.
    const initialPull = await pullGlobalErpStateFromSupabase({
      force: Boolean(options?.manual) || !hasConfirmedRemoteSnapshot,
    });
    if (!initialPull.ok) {
      setPendingOfflineChanges(true);
      emitSyncStatusChanged();
      return {
        ok: false,
        syncFailed: true,
        message: "تعذر قراءة أحدث نسخة من قاعدة البيانات. لم نرفع أي بيانات من هذا الجهاز حتى لا نستبدل البيانات الموجودة.",
        mode: getAppSyncStatus().mode,
        usersCount: erpStore.getUsers().length,
        employeesCount: (erpStore.getState().employees || []).length,
        syncedPendingUsers: 0,
        timestamp: lastSyncAtIso || new Date().toISOString(),
      };
    }
    const didPull = initialPull.applied;

    // Replay queued POS orders only after the newest cloud snapshot has been read.
    // Each operation is idempotent by order ID and remains queued when not confirmed.
    if (isNavigatorOnline()) {
      await tableOrdersStore.flushOfflineOrderQueue();
    }

    // 0. One-time cleanup runs only after the current cloud snapshot has been merged locally.
    if (!cloudGoLiveResetChecked) {
      await executeCloudGoLiveReset({ force: false });
    }
    if (!cloudPreDec4CleanupChecked) {
      await executeCloudPreDec4Cleanup({ cutoffDate: "2026-12-04", force: false });
    }
    if (!cloudRealStocktakeSyncChecked) {
      await ensureRealStocktakeSyncedToSupabase().catch(() => false);
      cloudRealStocktakeSyncChecked = true;
    }
    if (!cloudRealMenuSyncChecked) {
      await ensureRealMenuSyncedToSupabase().catch(() => false);
      cloudRealMenuSyncChecked = true;
    }

    // 1. Flush pending user changes only after the cloud snapshot is known.
    const pendingSummary = await syncPendingUserChanges().catch(() => ({
      pendingCount: 0,
      syncedCount: 0,
      errorCount: 0,
    }));

    // 2. Reconcile Users Directory & HR Employees from their cloud-backed source.
    if (
      options?.manual ||
      !lastLinkedProfileUserId ||
      pendingSummary.syncedCount > 0 ||
      pendingSummary.pendingCount > 0
    ) {
      await syncUsersDirectoryWithDatabase().catch(() => null);
    }
    if (session?.user?.id && (options?.manual || !lastLinkedProfileUserId)) {
      await resolveAndLinkSingleCloudUser(session.user.id);
      lastLinkedProfileUserId = session.user.id;
    }

    // 3. Conditional full-state write. On a revision conflict, pull/merge the latest
    // cloud state and retry; never retry the same stale snapshot.
    const shouldPush =
      hasLocalUnsyncedMutation ||
      hasPendingOfflineChanges() ||
      pendingSummary.syncedCount > 0;
    let pushedState = false;
    let lastPushFailure: GlobalPushResult | null = null;

    if (shouldPush) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const pushResult = await pushGlobalErpStateToSupabase({
          force: Boolean(options?.manual),
        });
        lastPushFailure = pushResult;
        if (pushResult.ok) {
          pushedState = true;
          break;
        }
        if (!pushResult.conflict) break;

        const refreshed = await pullGlobalErpStateFromSupabase({ force: true });
        if (!refreshed.ok) break;
      }
    }

    if (shouldPush && !pushedState) {
      setPendingOfflineChanges(true);
      emitSyncStatusChanged();
      return {
        ok: false,
        syncFailed: true,
        conflict: Boolean(lastPushFailure?.conflict),
        message: lastPushFailure?.conflict
          ? "تغيرت قاعدة البيانات أثناء المزامنة. احتفظنا بالتعديلات محليًا ولم نستبدل النسخة الأحدث."
          : "تعذر تأكيد حفظ التغييرات في قاعدة البيانات. احتفظنا بها محليًا وسنعيد المحاولة.",
        mode: getAppSyncStatus().mode,
        usersCount: erpStore.getUsers().length,
        employeesCount: (erpStore.getState().employees || []).length,
        syncedPendingUsers: pendingSummary.syncedCount,
        timestamp: lastSyncAtIso || new Date().toISOString(),
      };
    }

    if (pushedState) {
      await pushUsersDirectorySnapshotToSupabase(
        erpStore.getUsers(),
        erpStore.getState().userPermissions,
      ).catch(() => false);
    }

    // Lightweight Realtime revision notification instead of broadcasting full ERP state
    if (pushedState) {
      const meta = getServerSyncMetadata();
      await sendRealtimeBroadcast("sync_revision", {
        type: "sync_revision",
        revision: meta.revision,
        resetEpoch: Number((erpStore.getState() as any)?.productionResetEpoch || 0),
        updatedAt: lastRemoteGlobalUpdatedAt || null,
      });
    }

    if (pushedState) {
      const currentFingerprint = computePayloadFingerprint(buildCompactErpPayload());
      const moreLocalWorkRemains =
        hasLocalUnsyncedMutation || currentFingerprint !== lastPushedGlobalFingerprint;
      setPendingOfflineChanges(moreLocalWorkRemains);
    } else if (!shouldPush) {
      setPendingOfflineChanges(false);
    }

    lastSyncAtIso = new Date().toISOString();
    if (didPull || pushedState || options?.manual || pendingSummary.syncedCount > 0) {
      broadcastAppSync();
      notifyPermissionsUpdated();
      if (activeQueryClient) {
        activeQueryClient.invalidateQueries();
      }
    }

    return {
      ok: true,
      mode: getAppSyncStatus().mode,
      usersCount: erpStore.getUsers().length,
      employeesCount: (erpStore.getState().employees || []).length,
      syncedPendingUsers: pendingSummary.syncedCount,
      timestamp: lastSyncAtIso,
    };
  } catch (err) {
    setPendingOfflineChanges(true);
    throw err;
  } finally {
    isSyncingNow = false;
    emitSyncStatusChanged();
  }
}


/**
 * Serialize every cloud sync request, including manual requests.
 *
 * A manual request arriving during an automatic pass is coalesced into one
 * follow-up pass after the active pass completes. This prevents parallel
 * Supabase reads/writes while preserving the user's explicit sync action.
 */
export function syncNowWithCloud(options?: { manual?: boolean; followUpIfRunning?: boolean }): Promise<any> {
  if (activeCloudSyncPromise) {
    if (options?.manual) {
      manualCloudSyncQueued = true;
      backgroundCloudSyncQueued = true;
    } else if (options?.followUpIfRunning || hasLocalUnsyncedMutation || hasPendingOfflineChanges()) {
      // A remote revision notification received during an active pass must not be lost.
      // Coalesce all such notifications into one serialized follow-up delta pass.
      backgroundCloudSyncQueued = true;
    }
    return activeCloudSyncPromise;
  }

  if (!options?.manual && Date.now() < nextBackgroundCloudSyncAt) {
    return Promise.resolve({
      ok: false,
      skipped: true,
      retryBackoff: true,
      retryAt: new Date(nextBackgroundCloudSyncAt).toISOString(),
      mode: getAppSyncStatus().mode,
      usersCount: erpStore.getUsers().length,
      employeesCount: (erpStore.getState().employees || []).length,
      syncedPendingUsers: 0,
      timestamp: lastSyncAtIso || new Date().toISOString(),
    });
  }

  const run = async () => {
    let nextOptions = options;
    let result: any;
    do {
      backgroundCloudSyncQueued = false;
      manualCloudSyncQueued = false;
      try {
        result = await performCloudSync(nextOptions);
      } catch (error) {
        consecutiveCloudSyncFailures += 1;
        const delay =
          BACKGROUND_SYNC_BACKOFF_MS[
            Math.min(consecutiveCloudSyncFailures - 1, BACKGROUND_SYNC_BACKOFF_MS.length - 1)
          ];
        nextBackgroundCloudSyncAt = Date.now() + delay;
        throw error;
      }

      if (result?.ok) {
        consecutiveCloudSyncFailures = 0;
        nextBackgroundCloudSyncAt = 0;
      } else if (result?.syncFailed) {
        consecutiveCloudSyncFailures += 1;
        const delay =
          BACKGROUND_SYNC_BACKOFF_MS[
            Math.min(consecutiveCloudSyncFailures - 1, BACKGROUND_SYNC_BACKOFF_MS.length - 1)
          ];
        nextBackgroundCloudSyncAt = Date.now() + delay;
      }

      nextOptions = manualCloudSyncQueued ? { manual: true } : undefined;
    } while (backgroundCloudSyncQueued);

    return result;
  };

  const tracked = run().finally(() => {
    activeCloudSyncPromise = null;
    // Cover a manual click at the completion boundary without starting parallel work.
    if (backgroundCloudSyncQueued || manualCloudSyncQueued) {
      const queuedAsManual = manualCloudSyncQueued;
      backgroundCloudSyncQueued = false;
      manualCloudSyncQueued = false;
      void syncNowWithCloud({ manual: queuedAsManual }).catch((error) => {
        console.warn("[AppSync] Queued follow-up cloud sync failed:", error);
      });
    }
  });
  activeCloudSyncPromise = tracked;
  return tracked;
}

/**
 * One lightweight synchronization bridge for every screen in the ERP.
 * It keeps React Query, the local ERP store, Supabase PostgreSQL, and Realtime Broadcast in step.
 */
export function createAppSync(queryClient: QueryClient) {
  if (typeof window === "undefined") return () => {};

  activeQueryClient = queryClient;
  let lastPulse = "";
  let pushDebounceTimer: number | null = null;

  const reloadLocalErpState = () => {
    if (isApplyingRemoteState) return;
    try {
      const raw = window.localStorage.getItem("erp_store_state");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        const memoryUpdated = (erpStore.state as any)?._updatedAt || 0;
        const parsedUpdated = parsed._updatedAt || 0;

        if (memoryUpdated > parsedUpdated) {
          return;
        }

        erpStore.state = {
          ...erpStore.getDefaultState(),
          ...parsed,
          auditLogs:
            (erpStore.state?.auditLogs?.length || 0) > (parsed.auditLogs?.length || 0)
              ? erpStore.state.auditLogs
              : parsed.auditLogs || [],
        };
        if (typeof erpStore.recalculateAccountBalances === "function") {
          erpStore.recalculateAccountBalances();
        }
        erpStore.notify();
      }
    } catch (error) {
      console.warn("[AppSync] ERP state refresh failed", error);
    }
  };

  const refresh = () => {
    reloadLocalErpState();
    queryClient.invalidateQueries();
    window.dispatchEvent(new Event("erp-state-updated"));
  };

  const scheduleCloudAndRealtimePush = () => {
    if (isApplyingRemoteState) return;
    // Mark local changes pending immediately so any concurrent pull prefers local edits & tombstones
    hasLocalUnsyncedMutation = true;
    setPendingOfflineChanges(true);
    if (pushDebounceTimer !== null) {
      window.clearTimeout(pushDebounceTimer);
    }
    if (tableRefreshTimer !== null) {
      window.clearTimeout(tableRefreshTimer);
      tableRefreshTimer = null;
    }
    pushDebounceTimer = window.setTimeout(async () => {
      pushDebounceTimer = null;
      // Durably enqueue ONLY changed records into the persistent delta outbox immediately
      // (even while offline so edits survive reloads & EXE restarts).
      if (resolveCentralSyncGatewayUrl() && getServerSyncMetadata().bootstrapped) {
        const deltaDiff = computeIncrementalChanges(
          buildCompactErpPayload(),
          getOrCreateSyncDeviceId(),
        );
        if (deltaDiff.length > 0) {
          enqueueOutboxChanges(deltaDiff);
          hasLocalUnsyncedMutation = false;
        }
      }
      // Always persist a rolling disk backup outside the app folder on standalone desktop installs
      void backupLocalStateToDesktopVault();
      if (!isNavigatorOnline()) {
        setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
        emitSyncStatusChanged();
        return;
      }
      // Every automatic local write uses the single-flight incremental delta sync path.
      const result = await syncNowWithCloud();
      if (!result.ok) {
        setPendingOfflineChanges(getOutboxCount() > 0 || hasLocalUnsyncedMutation);
        emitSyncStatusChanged();
        if ((result as any).syncing && isNavigatorOnline()) {
          pushDebounceTimer = window.setTimeout(() => {
            pushDebounceTimer = null;
            scheduleCloudAndRealtimePush();
          }, 1200);
        }
        return;
      }
      lastSyncAtIso = new Date().toISOString();
      emitSyncStatusChanged();
    }, 800);
  };

  const onUsersDirectoryBroadcast = (event: Event) => {
    if (isApplyingRemoteState) return;
    const customEvent = event as CustomEvent;
    const detail = customEvent?.detail;
    if (detail && typeof detail === "object") {
      void sendRealtimeBroadcast("hr_users_sync", detail);
    }
  };

  const onPendingOrdersCleared = (event: Event) => {
    const detail = (event as CustomEvent)?.detail;
    if (isApplyingRemoteState || detail?.__fromRemote) return;
    void sendRealtimeBroadcast("pending_orders_cleared", {
      clearedBeforeTs: detail?.clearedBeforeTs || tableOrdersStore.getClearedBeforeTs(),
      cancelledIds: Array.isArray(detail?.cancelledIds)
        ? detail.cancelledIds
        : Array.from(tableOrdersStore.getCancelledIds()),
    });
    scheduleCloudAndRealtimePush();
  };

  const onStorage = (event: StorageEvent) => {
    if (
      event.key === "erp_store_state" ||
      event.key === "restocash_sync_pulse" ||
      event.key === "pos_local_orders" ||
      event.key === "restocash_orders_cleared_before_ts_v1" ||
      event.key === "restocash_cancelled_order_ids_v1" ||
      event.key === "ydb_warehouses_v2" ||
      event.key === "ydb_warehouse_inventory_v2" ||
      event.key === "ydb_inventory_items_v2" ||
      event.key === "ydb_warehouse_transfers_v2" ||
      event.key === "ydb_inventory_transactions_v2"
    ) {
      refresh();
    }
  };

  const onCustomSync = () => refresh();
  const triggerThrottledFocusSync = () => {
    if (!isNavigatorOnline()) return;
    const now = Date.now();
    if (now - lastFocusCloudSyncAt < 60_000 && !hasPendingOfflineChanges() && getOutboxCount() === 0) {
      return;
    }
    lastFocusCloudSyncAt = now;
    void syncNowWithCloud();
  };
  const onFocus = () => {
    refresh();
    triggerThrottledFocusSync();
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      refresh();
      triggerThrottledFocusSync();
    }
  };
  const onOnline = () => {
    emitSyncStatusChanged();
    window.dispatchEvent(new Event("restocash-flush-menu-sync"));
    if (!isRealtimeSubscribed) {
      scheduleRealtimeReconnect("network restored");
    }
    void syncNowWithCloud({ manual: true }).catch(() => {
      setPendingOfflineChanges(true);
      emitSyncStatusChanged();
    });
  };
  const onOffline = () => {
    // Simply losing connectivity must not make a stale snapshot look like a local edit.
    if (hasLocalUnsyncedMutation || hasPendingOfflineChanges()) {
      setPendingOfflineChanges(true);
    }
    emitSyncStatusChanged();
  };

  // Resume cloud sync immediately after authentication is restored. Supabase invokes
  // auth callbacks synchronously, so defer the follow-up request to avoid callback deadlocks.
  const {
    data: { subscription: authSubscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    hasCloudSession = Boolean(session?.user?.id);
    emitSyncStatusChanged();

    const hasQueuedLocalWork = hasLocalUnsyncedMutation || hasPendingOfflineChanges();
    if (session?.user?.id && (event === "INITIAL_SESSION" || event === "SIGNED_IN" || hasQueuedLocalWork)) {
      window.setTimeout(() => {
        window.dispatchEvent(new Event("restocash-flush-menu-sync"));
        void syncNowWithCloud().catch((error) => {
          console.warn("[AppSync] Sync after authentication restoration failed:", error);
          setPendingOfflineChanges(true);
          emitSyncStatusChanged();
        });
      }, 0);
    } else if (!session?.user?.id && hasQueuedLocalWork) {
      setPendingOfflineChanges(true);
      emitSyncStatusChanged();
    }
  });

  const onBeforeUnloadOrPageHide = () => {
    if (isStandaloneDesktopOrigin()) {
      void backupLocalStateToDesktopVault({ keepalive: true });
    }
  };

  window.addEventListener("storage", onStorage);
  window.addEventListener(SYNC_EVENT, onCustomSync);
  window.addEventListener("erp-store-saved", scheduleCloudAndRealtimePush);
  window.addEventListener("warehouse-store-saved", scheduleCloudAndRealtimePush);
  window.addEventListener("restocash-pending-orders-cleared", onPendingOrdersCleared);
  window.addEventListener("restocash-users-directory-broadcast", onUsersDirectoryBroadcast);
  window.addEventListener("focus", onFocus);
  window.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  window.addEventListener("pagehide", onBeforeUnloadOrPageHide);
  window.addEventListener("beforeunload", onBeforeUnloadOrPageHide);

  // On standalone desktop app, restore from external disk vault if browser storage was ever cleared,
  // and immediately back up current local state so updates never lose entered data
  void restoreFromDesktopVaultIfNeeded().then(() => {
    void backupLocalStateToDesktopVault();
  });

  let realtimeDisposed = false;
  let realtimeReconnectTimer: number | null = null;
  let realtimeReconnectAttempt = 0;
  let liveChannelGeneration = 0;

  const scheduleRealtimeReconnect = (reason: string) => {
    if (realtimeDisposed || !isNavigatorOnline()) return;

    isRealtimeSubscribed = false;
    emitSyncStatusChanged();
    if (realtimeReconnectTimer !== null) return;

    const delayMs = Math.min(60_000, 1_500 * 2 ** Math.min(realtimeReconnectAttempt, 5));
    realtimeReconnectAttempt += 1;
    // Log only on first failure and every 5th retry to keep console/log ingestion quiet
    if (realtimeReconnectAttempt === 1 || realtimeReconnectAttempt % 5 === 0) {
      console.warn(
        `[AppSync] Realtime reconnect #${realtimeReconnectAttempt} in ${delayMs}ms: ${reason}`,
      );
    }

    realtimeReconnectTimer = window.setTimeout(() => {
      realtimeReconnectTimer = null;
      if (realtimeDisposed || !isNavigatorOnline()) return;

      const previousChannel = liveChannel;
      liveChannel = null;
      isRealtimeSubscribed = false;
      // Ignore delayed callbacks from a channel that is being replaced.
      liveChannelGeneration += 1;

      const reconnect = () => {
        if (!realtimeDisposed && isNavigatorOnline()) {
          createLiveChannel();
        }
      };

      if (previousChannel) {
        void supabase.removeChannel(previousChannel).then(reconnect).catch(reconnect);
      } else {
        reconnect();
      }
    }, delayMs);
  };

  // Set up Supabase Realtime Broadcast + Postgres Changes channel
  if (liveChannel) {
    void supabase.removeChannel(liveChannel);
  }

  let tableRefreshTimer: number | null = null;
  const scheduleTableRefresh = () => {
    if (tableRefreshTimer !== null) return;
    tableRefreshTimer = window.setTimeout(() => {
      tableRefreshTimer = null;
      refresh();
    }, 400);
  };

  const createLiveChannel = () => {
    const channelGeneration = ++liveChannelGeneration;
    const myDeviceId = getOrCreateSyncDeviceId();
    liveChannel = supabase
      .channel(LIVE_SYNC_CHANNEL_NAME, {
        config: {
          broadcast: { self: false },
        },
      })
      // Lightweight revision notification: triggers ONLY an incremental delta pull when behind
      .on("broadcast", { event: "sync_revision" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
        if (payload.deviceId && payload.deviceId === myDeviceId) return;
        const incomingRev = Number(payload.revision || 0);
        const localCursor = getServerSyncMetadata().cursor;
        if (incomingRev > 0 && incomingRev <= localCursor) {
          return;
        }
        void syncNowWithCloud({ followUpIfRunning: true });
      })
      // Lightweight app-only update notification forwarded to the lifecycle updater
      .on("broadcast", { event: "app_update_available" }, ({ payload }) => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("restocash-app-update-available", { detail: payload || {} }),
          );
        }
      })
      // Backward compatibility for older peers sending `erp_sync` (never re-broadcasts!)
      .on("broadcast", { event: "erp_sync" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
        if (resolveCentralSyncGatewayUrl()) {
          // Centralized delta mode: treat as a lightweight nudge instead of blindly applying a stale blob
          void syncNowWithCloud({ followUpIfRunning: true });
          return;
        }
        applyIncomingErpPayload(payload, { persistToCloudIfAuthenticated: false });
        lastPushedGlobalFingerprint = computePayloadFingerprint(buildCompactErpPayload());
        lastSyncAtIso = new Date().toISOString();
        emitSyncStatusChanged();
      })
      .on("broadcast", { event: "hr_users_sync" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
        if (resolveCentralSyncGatewayUrl()) {
          void syncNowWithCloud({ followUpIfRunning: true });
          return;
        }
        applyIncomingErpPayload(payload, { persistToCloudIfAuthenticated: false });
        lastSyncAtIso = new Date().toISOString();
        emitSyncStatusChanged();
      })
      .on("broadcast", { event: "pending_orders_cleared" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
        tableOrdersStore.applyRemoteClearedBeforeTs(
          payload.clearedBeforeTs,
          payload.cancelledIds,
        );
        window.dispatchEvent(
          new CustomEvent("restocash-pending-orders-cleared", {
            detail: { ...payload, __fromRemote: true },
          }),
        );
        if (activeQueryClient) {
          activeQueryClient.invalidateQueries();
        }
        lastSyncAtIso = new Date().toISOString();
        emitSyncStatusChanged();
      })
      .on("broadcast", { event: "sync_request" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
        // Respond strictly with lightweight revision metadata (never blast full ERP snapshots!)
        const meta = getServerSyncMetadata();
        if (meta.revision > 0) {
          void sendRealtimeBroadcast("sync_revision", {
            type: "sync_revision",
            revision: meta.revision,
            resetEpoch: meta.resetEpoch,
          });
        }
      })
      // NOTE: Full-row `postgres_changes` subscription on `public.erp_store_state` was
      // deliberately removed because Supabase Realtime broadcasts the ENTIRE multi-MB
      // `global_erp_state` JSONB blob to every connected device on every write.
      // Multi-device ERP changes now flow via lightweight `sync_revision` notifications
      // + paginated incremental deltas through `/api/sync`.
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => {
        void syncUsersDirectoryWithDatabase().then(() => {
          scheduleTableRefresh();
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "shift_audit_logs" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "tables" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "warehouses" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "warehouse_inventory" }, scheduleTableRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_transactions" }, scheduleTableRefresh)
      .subscribe((status, error) => {
        if (realtimeDisposed || channelGeneration !== liveChannelGeneration) return;

        isRealtimeSubscribed = status === "SUBSCRIBED";
        emitSyncStatusChanged();

        if (isRealtimeSubscribed) {
          if (realtimeReconnectTimer !== null) {
            window.clearTimeout(realtimeReconnectTimer);
            realtimeReconnectTimer = null;
          }
          realtimeReconnectAttempt = 0;
          // One lightweight revision check on connect; queue it if another pass is still running.
          void syncNowWithCloud({ followUpIfRunning: true });
          return;
        }

        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          scheduleRealtimeReconnect(
            error instanceof Error ? error.message : String(status),
          );
        }
      });
  };
  createLiveChannel();

  // Periodic local tab pulse check (localStorage only — zero network traffic)
  const pulse = window.setInterval(() => {
    const current = window.localStorage.getItem(SYNC_STORAGE_KEY) || "";
    if (current && current !== lastPulse) {
      lastPulse = current;
      refresh();
    }
  }, 1500);

  // Realtime `sync_revision` remains the primary transport. This 15-second watchdog
  // uses only mode=check + paginated deltas (never a full snapshot) to recover missed
  // broadcasts or suspended desktop WebSockets without waiting several minutes.
  const SYNC_WATCHDOG_INTERVAL_MS = 15_000;
  const cloudInterval = window.setInterval(() => {
    if (document.visibilityState === "visible" && isNavigatorOnline() && isRealtimeSubscribed) {
      void syncNowWithCloud();
    }
  }, SYNC_WATCHDOG_INTERVAL_MS);

  // Keep the same bounded cadence when Realtime is unavailable; built-in backoff
  // prevents repeated retries during gateway/database outages.
  const degradedCloudInterval = window.setInterval(() => {
    if (
      document.visibilityState === "visible" &&
      isNavigatorOnline() &&
      hasCloudSession &&
      !isRealtimeSubscribed
    ) {
      void syncNowWithCloud().catch(() => {
        // Backoff is already managed by syncNowWithCloud; avoid log floods during outages.
      });
    }
  }, SYNC_WATCHDOG_INTERVAL_MS);

  // Live Offline LAN sync: keep all phones/PCs connected to the local LAN server synchronized every 3s
  const lanSyncInterval = window.setInterval(() => {
    if (document.visibilityState === "visible" && isStandaloneDesktopOrigin()) {
      void restoreFromDesktopVaultIfNeeded();
    }
  }, 3000);

  return () => {
    realtimeDisposed = true;
    liveChannelGeneration += 1;
    if (realtimeReconnectTimer !== null) {
      window.clearTimeout(realtimeReconnectTimer);
      realtimeReconnectTimer = null;
    }
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SYNC_EVENT, onCustomSync);
    window.removeEventListener("erp-store-saved", scheduleCloudAndRealtimePush);
    window.removeEventListener("warehouse-store-saved", scheduleCloudAndRealtimePush);
    window.removeEventListener("restocash-pending-orders-cleared", onPendingOrdersCleared);
    window.removeEventListener("restocash-users-directory-broadcast", onUsersDirectoryBroadcast);
    window.removeEventListener("focus", onFocus);
    window.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("pagehide", onBeforeUnloadOrPageHide);
    window.removeEventListener("beforeunload", onBeforeUnloadOrPageHide);
    authSubscription?.unsubscribe();
    window.clearInterval(pulse);
    window.clearInterval(cloudInterval);
    window.clearInterval(degradedCloudInterval);
    window.clearInterval(lanSyncInterval);
    if (pushDebounceTimer !== null) {
      window.clearTimeout(pushDebounceTimer);
    }
    if (liveChannel) {
      void supabase.removeChannel(liveChannel);
      liveChannel = null;
      isRealtimeSubscribed = false;
    }
  };
}

export function broadcastAppSync() {
  if (typeof window === "undefined") return;
  const pulse = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.localStorage.setItem(SYNC_STORAGE_KEY, pulse);
  window.dispatchEvent(new Event(SYNC_EVENT));
}

function isPrivateLanHost(host: string): boolean {
  if (!host) return false;
  if (host === "127.0.0.1" || host === "localhost" || host.endsWith(".local")) return true;
  if (host.startsWith("192.168.") || host.startsWith("10.")) return true;
  return /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

function isStandaloneDesktopOrigin(): boolean {
  if (typeof window === "undefined") return false;
  return isPrivateLanHost(window.location.hostname);
}

export const DESKTOP_VAULT_EXTRA_KEYS = [
  "pos_local_orders",
  "restocash_table_orders_v1",
  "restocash_local_tables_v1",
  "restocash_orders_cleared_before_ts_v1",
  "restocash_cancelled_order_ids_v1",
  "restocash_offline_pending_sync_v1",
  "restocash_pending_user_sync_v1",
  "local_system_users",
  "ydb_warehouses_v2",
  "ydb_warehouse_inventory_v2",
  "ydb_inventory_items_v2",
  "ydb_warehouse_transfers_v2",
  "ydb_inventory_transactions_v2",
  "restocash_users_directory_v1",
  "restocash_deleted_usernames_v1",
  "restocash_settings_v1",
  "local_custom_menu_items",
  "local_deleted_menu_items",
  "local_custom_categories",
  "local_deleted_categories",
  "local_menu_ingredients",
  "local_inventory_tracking",
  "restocash_offline_menu_sync_v1",
];

/**
 * Persists a rolling backup snapshot of all user-entered ERP/POS/Warehouse data
 * to the standalone desktop server's external disk vault (~/.restocash-erp-data/),
 * completely outside the app folder so software updates can NEVER wipe user data.
 */
export async function backupLocalStateToDesktopVault(options?: {
  keepalive?: boolean;
}): Promise<boolean> {
  if (typeof window === "undefined" || !isStandaloneDesktopOrigin()) return false;
  try {
    const compactPayload = buildCompactErpPayload();
    const extraLocalStorage: Record<string, string> = {};
    for (const key of DESKTOP_VAULT_EXTRA_KEYS) {
      const val = window.localStorage.getItem(key);
      if (val !== null) {
        extraLocalStorage[key] = val;
      }
    }
    const res = await fetch("/api/local-vault", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: Boolean(options?.keepalive),
      body: JSON.stringify({
        updatedAt: (erpStore.getState() as any)?._updatedAt || Date.now(),
        erpState: compactPayload,
        extraLocalStorage,
      }),
    });
    return res.ok;
  } catch {
    // Non-desktop dev/web environment — ignore silently
    return false;
  }
}

/**
 * On standalone desktop startup, if browser localStorage was cleared or reset
 * while ~/.restocash-erp-data/vault-snapshot.json still holds user data,
 * safely merges it back in before syncing with Supabase.
 */
export async function restoreFromDesktopVaultIfNeeded(): Promise<boolean> {
  if (typeof window === "undefined" || !isStandaloneDesktopOrigin()) return false;
  try {
    const res = await fetch(`/api/local-vault?_t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json();
    const snapshot = data?.snapshot;
    if (!data?.exists || !snapshot?.erpState) return false;

    // Restore any missing auxiliary keys (POS local orders, warehouse data, etc.) without overwriting existing ones
    if (snapshot.extraLocalStorage && typeof snapshot.extraLocalStorage === "object") {
      for (const [key, val] of Object.entries(snapshot.extraLocalStorage)) {
        if (typeof val === "string" && !window.localStorage.getItem(key)) {
          window.localStorage.setItem(key, val);
        }
      }
    }

    const localUpdatedAt = Number((erpStore.getState() as any)?._updatedAt || 0);
    const vaultUpdatedAt = Number(snapshot.updatedAt || snapshot.erpState?._updatedAt || 0);
    const hasLocalRaw = Boolean(window.localStorage.getItem("erp_store_state"));

    // Only merge from disk vault if local storage was wiped or the vault has newer persisted data
    if (!hasLocalRaw || (vaultUpdatedAt > localUpdatedAt && !hasPendingOfflineChanges())) {
      applyIncomingErpPayload(snapshot.erpState, { persistToCloudIfAuthenticated: false });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Guaranteed pre-update safety barrier:
 * 1. Saves current in-memory ERP state to localStorage (never clears user data)
 * 2. Saves a disk backup to the desktop external vault (~/.restocash-erp-data/)
 * 3. Flushes all pending local edits & deletions to Supabase before any page reload
 */
export async function flushAllLocalDataBeforeUpdate(): Promise<{
  savedLocally: boolean;
  savedToVault: boolean;
  syncedToCloud: boolean;
}> {
  let savedLocally = false;
  let savedToVault = false;
  let syncedToCloud = false;

  try {
    if (typeof erpStore.saveState === "function") {
      erpStore.saveState();
      savedLocally = true;
    }
  } catch {
    // ignore
  }

  try {
    savedToVault = await backupLocalStateToDesktopVault();
  } catch {
    savedToVault = false;
  }

  if (isNavigatorOnline()) {
    try {
      await Promise.race([
        syncNowWithCloud({ manual: true }),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
      syncedToCloud = !hasPendingOfflineChanges();
    } catch {
      syncedToCloud = false;
    }
  }

  return { savedLocally, savedToVault, syncedToCloud };
}
