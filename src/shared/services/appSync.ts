import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { consolidateFirstAdminUsers } from "./erpDefaults";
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
  syncPendingUserChanges,
  syncUsersDirectoryWithDatabase,
} from "@/features/auth/services/userDirectorySync";
import { notifyPermissionsUpdated } from "./userAuthorization";
import { mergePermissionTiers } from "./permissionTiers";
import { tableOrdersStore } from "./tableOrdersStore";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import {
  REAL_STOCKTAKE_CLOUD_MARKER_ID,
  REAL_STOCKTAKE_QTY_CLOUD_MARKER_ID,
} from "@/features/inventory/data/realStocktakeInventory";
import { ensureRealStocktakeSyncedToSupabase } from "@/features/inventory/services/inventoryService";
import { ensureRealMenuSyncedToSupabase } from "@/features/menu/data/realMenuCatalog";

const SYNC_EVENT = "restocash-data-sync";
const SYNC_STORAGE_KEY = "restocash_sync_pulse";
const LIVE_SYNC_CHANNEL_NAME = "restocash-live-sync";
const GLOBAL_ERP_STATE_ROW_ID = "global_erp_state";
const GOLIVE_RESET_CLOUD_MARKER_ID = PRODUCTION_GOLIVE_RESET_FLAG;
const PRE_DEC4_CLEANUP_CLOUD_MARKER_ID = "pre_dec4_cleanup_2026_12_04";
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
    item.updated_at ||
    item.deleted_at ||
    item.settled_at ||
    item.closed_at ||
    item.end_at ||
    item._updatedAt ||
    item.modified_at ||
    item.created_at ||
    item.timestamp ||
    item.date ||
    0;
  if (typeof candidate === "number") {
    return Number.isFinite(candidate) ? candidate : 0;
  }
  const parsed = new Date(candidate).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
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
}

function mergeById<T extends Record<string, any>>(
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
    const itemTs = getTs(item);
    return delTs >= itemTs;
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
    const localTs = getTs(existing);
    const remoteTs = getTs(item);

    // Soft-delete flag protection: never let an older non-deleted copy resurrect a soft-deleted record
    if (existing.deleted && !item.deleted && localTs >= remoteTs) {
      map.set(id, existing);
      continue;
    }
    if (item.deleted && !existing.deleted && remoteTs >= localTs) {
      map.set(id, { ...existing, ...item, deleted: true });
      continue;
    }

    if (remoteTs > localTs) {
      map.set(id, { ...existing, ...item });
    } else if (localTs > remoteTs) {
      map.set(id, existing);
    } else if (!preferLocalOnTie) {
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

export function applyIncomingErpPayload(
  incoming: Record<string, any> | null | undefined,
  options?: { persistToCloudIfAuthenticated?: boolean },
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
    let mergedUsers = Array.isArray(current.users) ? [...current.users] : [];
    if (Array.isArray(incoming.users)) {
      const byUsername = new Map<string, any>();
      for (const u of mergedUsers) {
        const uname = String(u?.username || "").trim().toLowerCase();
        if (!uname || deletedUsernames.has(uname)) continue;
        byUsername.set(uname, u);
      }
      for (const u of incoming.users) {
        const uname = String(u?.username || "").trim().toLowerCase();
        if (!uname || deletedUsernames.has(uname)) continue;
        const existing = byUsername.get(uname);
        const resolvedPassword =
          typeof u?.password === "string" && u.password.trim().length > 0
            ? u.password.trim()
            : typeof existing?.password === "string" && existing.password.trim().length > 0
              ? existing.password.trim()
              : undefined;
        if (!existing) {
          byUsername.set(uname, resolvedPassword ? { ...u, password: resolvedPassword } : { ...u });
        } else {
          const localTs = extractRecordTimestamp(existing);
          const remoteTs = extractRecordTimestamp(u);
          const remoteWins = remoteTs > localTs || (remoteTs === localTs && !preferLocalOnTie);
          const nextPwd =
            existing.password && (!remoteWins || !(typeof u?.password === "string" && u.password.trim().length > 0))
              ? existing.password
              : resolvedPassword;
          const baseRecord = remoteWins ? { ...existing, ...u } : { ...u, ...existing };
          byUsername.set(
            uname,
            nextPwd ? { ...baseRecord, password: nextPwd } : baseRecord,
          );
        }
      }
      mergedUsers = Array.from(byUsername.values());
    } else {
      mergedUsers = mergedUsers.filter(
        (u: any) => !deletedUsernames.has(String(u?.username || "").trim().toLowerCase()),
      );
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
          },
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
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.employeeCustodies },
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
          { preferLocalOnTie },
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
          { preferLocalOnTie },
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
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.payrolls },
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
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.treasuryTransactions },
        );

    const mergedTreasuries = isAuthoritativeResetOverride
      ? Array.isArray(incoming.treasuries)
        ? incoming.treasuries.filter(
            (t: any) => t?.id && !mergedDeletedEntities.treasuries?.[String(t.id)],
          )
        : current.treasuries || []
      : mergeById(
          current.treasuries || [],
          Array.isArray(incoming.treasuries) ? incoming.treasuries : [],
          new Set(),
          undefined,
          { preferLocalOnTie, deletedTimestamps: mergedDeletedEntities.treasuries },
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
            },
          )
        : (current.accounts || []).filter(
            (a: any) => a?.code && !mergedDeletedEntities.accounts?.[String(a.code)],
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
      accounts: mergedAccounts,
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
          errorMessage.includes("ERP_SYNC_EMPTY_SNAPSHOT_REJECTED");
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

async function sendRealtimeBroadcast(
  event: "erp_sync" | "hr_users_sync" | "sync_request" | "pending_orders_cleared",
  payload: Record<string, any>,
): Promise<boolean> {
  if (!liveChannel || !isRealtimeSubscribed) return false;
  try {
    const resp = await liveChannel.send({
      type: "broadcast",
      event,
      payload: {
        ...payload,
        clientId: CLIENT_INSTANCE_ID,
        sentAt: new Date().toISOString(),
      },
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
export async function executeCloudGoLiveReset(options?: { force?: boolean }): Promise<{
  executed: boolean;
  linkedUserEmail?: string | null;
}> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user?.id) {
      return { executed: false };
    }

    if (options?.force && !hasConfirmedRemoteSnapshot) {
      const confirmed = await pullGlobalErpStateFromSupabase({ force: true });
      if (!confirmed.ok) return { executed: false };
    }

    if (!options?.force) {
      const localState = erpStore.getState() as any;
      const hasLocalOperationalData =
        Boolean(localState?.production_golive_reset_2026_12_06) &&
        ((localState?.vouchers?.length || 0) > 0 ||
          (localState?.employeeCustodies?.length || 0) > 0 ||
          (localState?.reservations?.length || 0) > 0 ||
          (localState?.restaurantShifts?.length || 0) > 0 ||
          (localState?.parkShifts?.length || 0) > 0 ||
          (localState?.journalEntries?.length || 0) > 0 ||
          (localState?.employees?.length || 0) > 1 ||
          (localState?.users?.length || 0) > 1);

      const [markerResult, globalResult, legacyResult] = await Promise.all([
        (supabase as any)
          .from("erp_store_state")
          .select("id, state")
          .eq("id", GOLIVE_RESET_CLOUD_MARKER_ID)
          .maybeSingle(),
        (supabase as any)
          .from("erp_store_state")
          .select("id, state")
          .eq("id", GLOBAL_ERP_STATE_ROW_ID)
          .maybeSingle(),
        (supabase as any)
          .from("erp_store_state")
          .select("id, state")
          .eq("id", "default")
          .maybeSingle(),
      ]);

      if (markerResult.error || globalResult.error || legacyResult.error) {
        // A failed cloud read must never be mistaken for an empty/new database.
        return { executed: false };
      }

      const markerRow = markerResult.data;
      const cloudStateRow = globalResult.data || legacyResult.data;
      const hasConfirmedCloudSnapshot = Boolean(
        cloudStateRow?.state && typeof cloudStateRow.state === "object",
      );

      if (
        markerRow?.id === GOLIVE_RESET_CLOUD_MARKER_ID ||
        hasLocalOperationalData ||
        hasConfirmedCloudSnapshot ||
        Boolean(localState?.production_golive_reset_2026_12_06)
      ) {
        cloudGoLiveResetChecked = true;
        if (markerRow?.id !== GOLIVE_RESET_CLOUD_MARKER_ID) {
          const nowIso = new Date().toISOString();
          await (supabase as any)
            .from("erp_store_state")
            .upsert(
              {
                id: GOLIVE_RESET_CLOUD_MARKER_ID,
                state: {
                  executed: true,
                  executed_at: nowIso,
                  executed_by: session.user.id,
                  productionResetEpoch:
                    cloudStateRow?.state?.productionResetEpoch ||
                    localState?.productionResetEpoch ||
                    PRODUCTION_GOLIVE_RESET_EPOCH,
                  primaryEmployeeId: MAHMOUD_HENDAM_EMPLOYEE_ID,
                  linkedUserId: session.user.id,
                },
                updated_at: nowIso,
                updated_by: session.user.id,
              },
              { onConflict: "id" },
            )
            .catch(() => undefined);
        }
        const linkedProfile = await resolveAndLinkSingleCloudUser(session.user.id);
        return { executed: false, linkedUserEmail: linkedProfile?.email || null };
      }
    }

    const primaryProfile = await resolveAndLinkSingleCloudUser(session.user.id);
    const stateBeforeReset = JSON.parse(JSON.stringify(erpStore.getState()));

    // Only a confirmed empty cloud reaches this first-run reset path. The resulting
    // reset snapshot must pass the same compare-and-swap barrier as every other write.
    const resetResult = erpStore.applyProductionGoLiveReset({
      save: true,
      linkedUser: primaryProfile
        ? {
            id: primaryProfile.id,
            username: primaryProfile.username || undefined,
            email: primaryProfile.email || undefined,
            full_name: primaryProfile.full_name || undefined,
            phone: primaryProfile.phone || undefined,
            employee_code: primaryProfile.employee_code || "1000",
          }
        : null,
    });

    const protectedWrite = await pushGlobalErpStateToSupabase({ force: true });
    if (!protectedWrite.ok) {
      // Restore the prior local snapshot; do not delete operational SQL rows or stamp
      // a marker when the protected global snapshot write did not succeed.
      erpStore.state = stateBeforeReset;
      try {
        window.localStorage.setItem("erp_store_state", JSON.stringify(stateBeforeReset));
      } catch {
        // IndexedDB backup remains available.
      }
      await erpStore.saveToIDB?.(stateBeforeReset);
      erpStore.notify();
      const latest = await pullGlobalErpStateFromSupabase({ force: true });
      if (latest.ok) setPendingOfflineChanges(true);
      return { executed: false };
    }

    // Global reset snapshot is committed against the exact cloud revision. Only now
    // clean the legacy transactional tables and stamp the one-time marker.
    const NIL_UUID = "00000000-0000-0000-0000-000000000000";
    await Promise.allSettled([
      supabase.from("orders").delete().neq("id", NIL_UUID),
      supabase.from("shift_audit_logs").delete().neq("id", NIL_UUID),
      supabase.from("inventory_transactions").delete().neq("id", NIL_UUID),
      supabase.from("tables").update({ status: "available" } as any).neq("id", NIL_UUID),
    ]);

    const cleanPayload = buildCompactErpPayload();
    const nowIso = new Date().toISOString();
    await Promise.allSettled([
      (supabase as any).from("erp_store_state").delete().eq("id", "default"),
      (supabase as any).from("erp_store_state").upsert(
        {
          id: GOLIVE_RESET_CLOUD_MARKER_ID,
          state: {
            executed: true,
            executed_at: nowIso,
            executed_by: session.user.id,
            productionResetEpoch: resetResult.productionResetEpoch,
            primaryEmployeeId: MAHMOUD_HENDAM_EMPLOYEE_ID,
            linkedUserId: primaryProfile?.id || session.user.id,
          },
          updated_at: nowIso,
          updated_by: session.user.id,
        },
        { onConflict: "id" },
      ),
      pushUsersDirectorySnapshotToSupabase(
        erpStore.getUsers(),
        erpStore.getState().userPermissions,
      ),
    ]);

    // 4. Broadcast clean Go-Live payload to all open Vercel / AI Studio tabs immediately
    await sendRealtimeBroadcast("erp_sync", cleanPayload);
    cloudGoLiveResetChecked = true;
    broadcastAppSync();
    if (activeQueryClient) {
      activeQueryClient.invalidateQueries();
    }

    return {
      executed: true,
      linkedUserEmail: primaryProfile?.email || session.user.email || null,
    };
  } catch (err) {
    console.warn("[AppSync] Cloud Go-Live reset notice:", err);
    return { executed: false };
  }
}

/**
 * Purges ALL bloated users-directory sync rows from `shift_audit_logs` AND deletes all
 * test operations, orders, inventory transactions, shifts, vouchers, journals, and shift_logs
 * strictly prior to `cutoffDate` (default `2026-12-04`) across both local storage and Supabase.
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
  const cutoffIso = `${cutoffDate}T00:00:00.000Z`;

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!options?.force) {
      const localState = erpStore.getState() as any;
      if (localState?.pre_dec4_cleanup_2026_12_04 && cloudPreDec4CleanupChecked) {
        return { executed: false, cutoffDate, localRemoved: 0, cloudPurged: false };
      }
      if (session?.user?.id) {
        const { data: markerRow } = await (supabase as any)
          .from("erp_store_state")
          .select("id")
          .eq("id", PRE_DEC4_CLEANUP_CLOUD_MARKER_ID)
          .maybeSingle();
        if (markerRow?.id === PRE_DEC4_CLEANUP_CLOUD_MARKER_ID) {
          cloudPreDec4CleanupChecked = true;
          if (!localState?.pre_dec4_cleanup_2026_12_04) {
            erpStore.purgeOperationsBeforeDate(cutoffDate, { save: true });
          }
          return { executed: false, cutoffDate, localRemoved: 0, cloudPurged: false };
        }
      }
    }

    // 1. Purge local operational records prior to cutoffDate + legacy shift_log bloat
    const localSummary = erpStore.purgeOperationsBeforeDate(cutoffDate, { save: true });

    let cloudPurged = false;
    if (session?.user?.id) {
      // 2. Commit the purged snapshot using the same revision guard. If another device
      // changes the cloud while cleanup is running, re-read and merge before retrying.
      let protectedWrite: GlobalPushResult | null = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        protectedWrite = await pushGlobalErpStateToSupabase({ force: true });
        if (protectedWrite.ok) break;
        if (!protectedWrite.conflict) break;

        const refreshed = await pullGlobalErpStateFromSupabase({ force: true });
        if (!refreshed.ok) break;
        erpStore.purgeOperationsBeforeDate(cutoffDate, { save: true });
      }

      if (!protectedWrite?.ok) {
        setPendingOfflineChanges(true);
        emitSyncStatusChanged();
        return {
          executed: false,
          cutoffDate,
          localRemoved: localSummary.totalRemoved,
          cloudPurged: false,
        };
      }

      // The shared ERP snapshot is now safely committed. Apply the legacy SQL cleanup
      // and marker only after that confirmation.
      const results = await Promise.allSettled([
        supabase
          .from("shift_audit_logs")
          .delete()
          .eq("shift_id", "GLOBAL_USERS_DIRECTORY_SYNC_V1"),
        supabase
          .from("shift_audit_logs")
          .delete()
          .eq("shift_number", "USERS_DIRECTORY_SYNC"),
        supabase
          .from("shift_audit_logs")
          .delete()
          .eq("cashier_name", "UsersDirectorySync"),
        supabase.from("shift_audit_logs").delete().lt("created_at", cutoffIso),
        supabase.from("orders").delete().lt("created_at", cutoffIso),
        supabase.from("inventory_transactions").delete().lt("created_at", cutoffIso),
      ]);

      cloudPurged = results.some(
        (r) => r.status === "fulfilled" && !(r.value as any)?.error,
      );

      const cleanPayload = buildCompactErpPayload();
      const nowIso = new Date().toISOString();
      await Promise.allSettled([
        (supabase as any).from("erp_store_state").delete().eq("id", "default"),
        (supabase as any).from("erp_store_state").upsert(
          {
            id: PRE_DEC4_CLEANUP_CLOUD_MARKER_ID,
            state: {
              executed: true,
              cutoffDate,
              cutoffIso,
              executed_at: nowIso,
              executed_by: session.user.id,
              localRemoved: localSummary.totalRemoved,
            },
            updated_at: nowIso,
            updated_by: session.user.id,
          },
          { onConflict: "id" },
        ),
        pushUsersDirectorySnapshotToSupabase(
          erpStore.getUsers(),
          erpStore.getState().userPermissions,
        ),
      ]);

      await sendRealtimeBroadcast("erp_sync", cleanPayload);
    }

    cloudPreDec4CleanupChecked = true;
    broadcastAppSync();
    if (activeQueryClient) {
      activeQueryClient.invalidateQueries();
    }

    return {
      executed: true,
      cutoffDate,
      localRemoved: localSummary.totalRemoved,
      cloudPurged,
    };
  } catch (err) {
    console.warn("[AppSync] Pre-Dec4 cleanup notice:", err);
    return { executed: false, cutoffDate, localRemoved: 0, cloudPurged: false };
  }
}

/**
 * Performs an immediate full bidirectional synchronization across:
 * 1. One-time Cloud Go-Live production reset & single-user employee linking
 * 2. Pending user queue -> Supabase RPCs & profiles
 * 3. Users Directory & HR Employees -> Supabase `shift_audit_logs` & `erp_store_state`
 * 4. Full ERP Store State -> Supabase `erp_store_state`
 * 5. Instant Realtime Broadcast (`restocash-live-sync`) to all open Vercel / Preview tabs
 */
export async function syncNowWithCloud(options?: { manual?: boolean }) {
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
    const {
      data: { session },
    } = await supabase.auth.getSession();
    hasCloudSession = Boolean(session?.user?.id);

    // Never treat a local-only session as a successful cloud sync. Keep queued edits intact
    // until the user signs into the same Supabase account used by the other app instances.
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

    // 0. One-time cleanup runs only after the current cloud snapshot has been merged locally.
    if (!cloudGoLiveResetChecked || options?.manual) {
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
      syncedCount: 0,
      remainingCount: 0,
    }));

    // 2. Reconcile Users Directory & HR Employees from their cloud-backed source.
    if (options?.manual || !lastLinkedProfileUserId || hasPendingOfflineChanges()) {
      await syncUsersDirectoryWithDatabase().catch(() => null);
    }
    if (
      session?.user?.id &&
      (options?.manual || lastLinkedProfileUserId !== session.user.id)
    ) {
      await resolveAndLinkSingleCloudUser(session.user.id);
      lastLinkedProfileUserId = session.user.id;
    }

    // 3. Conditional full-state write. On a revision conflict, pull/merge the latest
    // cloud state and retry; never retry the same stale snapshot.
    const shouldPush =
      Boolean(options?.manual) || hasLocalUnsyncedMutation || hasPendingOfflineChanges();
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

    // Broadcast only after the protected global snapshot write succeeds.
    if (pushedState) {
      const compactPayload = buildCompactErpPayload();
      await sendRealtimeBroadcast("erp_sync", compactPayload);
    }

    if (options?.manual && pushedState) {
      await sendRealtimeBroadcast("sync_request", { reason: "manual_version_button" });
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
    pushDebounceTimer = window.setTimeout(async () => {
      pushDebounceTimer = null;
      // Always persist a rolling disk backup outside the app folder on standalone desktop installs
      void backupLocalStateToDesktopVault();
      if (!isNavigatorOnline()) {
        setPendingOfflineChanges(true);
        emitSyncStatusChanged();
        return;
      }
      // Every automatic local write must use the same pull -> merge -> revision-guarded
      // push path as a manual sync. Never upload a standalone local snapshot here.
      const result = await syncNowWithCloud();
      if (!result.ok) {
        setPendingOfflineChanges(true);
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
    if (now - lastFocusCloudSyncAt < 30_000 && !hasPendingOfflineChanges()) {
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

    const delayMs = Math.min(30_000, 1_000 * 2 ** Math.min(realtimeReconnectAttempt, 5));
    realtimeReconnectAttempt += 1;
    console.warn(`[AppSync] Realtime reconnect scheduled in ${delayMs}ms: ${reason}`);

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

  const createLiveChannel = () => {
    const channelGeneration = ++liveChannelGeneration;
    liveChannel = supabase
      .channel(LIVE_SYNC_CHANNEL_NAME, {
        config: {
          broadcast: { self: false },
        },
      })
      .on("broadcast", { event: "erp_sync" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
        // Do NOT re-push received broadcast payloads back to Supabase (prevents multi-tab DB write/egress storms)
        applyIncomingErpPayload(payload, { persistToCloudIfAuthenticated: false });
        lastPushedGlobalFingerprint = computePayloadFingerprint(buildCompactErpPayload());
        lastSyncAtIso = new Date().toISOString();
        emitSyncStatusChanged();
      })
      .on("broadcast", { event: "hr_users_sync" }, ({ payload }) => {
        if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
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
        if (payload.reason === "manual_version_button") {
          const compact = buildCompactErpPayload();
          void sendRealtimeBroadcast("erp_sync", compact);
        }
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "erp_store_state" },
        (chg) => {
          const nextRow = (chg as any)?.new;
          if (
            !nextRow ||
            nextRow.id === GOLIVE_RESET_CLOUD_MARKER_ID ||
            nextRow.id === PRE_DEC4_CLEANUP_CLOUD_MARKER_ID ||
            nextRow.id === REAL_STOCKTAKE_CLOUD_MARKER_ID ||
            nextRow.id === REAL_STOCKTAKE_QTY_CLOUD_MARKER_ID ||
            nextRow.id === "default"
          ) {
            return;
          }
          // Ignore self-echo for the exact updated_at we already pushed/pulled
          if (
            nextRow.id === GLOBAL_ERP_STATE_ROW_ID &&
            nextRow.updated_at &&
            String(nextRow.updated_at) === lastRemoteGlobalUpdatedAt
          ) {
            return;
          }
          if (nextRow?.state && typeof nextRow.state === "object") {
            if (nextRow.id === GLOBAL_ERP_STATE_ROW_ID && nextRow.updated_at) {
              lastRemoteGlobalUpdatedAt = String(nextRow.updated_at);
            }
            applyIncomingErpPayload(nextRow.state);
            if (nextRow.id === GLOBAL_ERP_STATE_ROW_ID && !hasLocalUnsyncedMutation) {
              lastPushedGlobalFingerprint = computePayloadFingerprint(buildCompactErpPayload());
            }
            lastSyncAtIso = new Date().toISOString();
            emitSyncStatusChanged();
          }
        },
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => {
        void syncUsersDirectoryWithDatabase().then(() => {
          refresh();
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "shift_audit_logs" }, () => {
        refresh();
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "tables" }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "menu_items" }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory" }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "warehouses" }, () => refresh())
      .on("postgres_changes", { event: "*", schema: "public", table: "warehouse_inventory" }, () =>
        refresh(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "inventory_transactions" }, () =>
        refresh(),
      )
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
          // Perform one initial lightweight cloud sync on connect.
          void syncNowWithCloud();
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

  // Periodic background cloud sync + local pulse check
  const pulse = window.setInterval(() => {
    const current = window.localStorage.getItem(SYNC_STORAGE_KEY) || "";
    if (current && current !== lastPulse) {
      lastPulse = current;
      refresh();
    }
  }, 1500);

  // Short safety poll keeps desktop EXE and browser copies converged if an embedded
  // browser or desktop network stack suspends its Realtime websocket.
  const cloudInterval = window.setInterval(() => {
    if (document.visibilityState === "visible" && isNavigatorOnline()) {
      void syncNowWithCloud();
    }
  }, 30_000);

  // While Realtime is degraded, keep cloud copies converging without waiting for the 2-minute safety poll.
  const degradedCloudInterval = window.setInterval(() => {
    if (
      document.visibilityState === "visible" &&
      isNavigatorOnline() &&
      hasCloudSession &&
      !isRealtimeSubscribed
    ) {
      void syncNowWithCloud().catch((error) => {
        console.warn("[AppSync] Degraded-mode cloud sync failed:", error);
      });
    }
  }, 10_000);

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
