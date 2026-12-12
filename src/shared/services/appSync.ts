import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  erpStore,
  LEGACY_DEFAULT_EMPLOYEE_IDS,
  MAHMOUD_HENDAM_EMPLOYEE_ID,
  PRODUCTION_GOLIVE_RESET_EPOCH,
  PRODUCTION_GOLIVE_RESET_FLAG,
} from "./erpStore";
import {
  addDeletedUsername,
  pullUsersDirectorySnapshotFromSupabase,
  pushUsersDirectorySnapshotToSupabase,
  readDeletedUsernames,
  syncPendingUserChanges,
  syncUsersDirectoryWithDatabase,
} from "@/features/auth/services/userDirectorySync";
import { notifyPermissionsUpdated } from "./userAuthorization";
import { mergePermissionTiers } from "./permissionTiers";
import { tableOrdersStore } from "./tableOrdersStore";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";

const SYNC_EVENT = "restocash-data-sync";
const SYNC_STORAGE_KEY = "restocash_sync_pulse";
const LIVE_SYNC_CHANNEL_NAME = "restocash-live-sync";
const GLOBAL_ERP_STATE_ROW_ID = "global_erp_state";
const GOLIVE_RESET_CLOUD_MARKER_ID = PRODUCTION_GOLIVE_RESET_FLAG;
const OFFLINE_PENDING_SYNC_KEY = "restocash_offline_pending_sync_v1";

let activeQueryClient: QueryClient | null = null;
let liveChannel: ReturnType<typeof supabase.channel> | null = null;
let isApplyingRemoteState = false;
let isSyncingNow = false;
let cloudGoLiveResetChecked = false;
let lastSyncAtIso: string | null = null;
let isRealtimeSubscribed = false;
let hasCloudSession = false;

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
  mode: "cloud+realtime" | "realtime" | "local" | "offline";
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
    connected: online && (isRealtimeSubscribed || hasCloudSession),
    isOnline: online,
    pendingOfflineSync,
    hasCloudSession,
    isSyncing: isSyncingNow,
    lastSyncAt: lastSyncAtIso,
    mode: !online
      ? "offline"
      : hasCloudSession
        ? "cloud+realtime"
        : isRealtimeSubscribed
          ? "realtime"
          : "local",
  };
}

function mergeById<T extends { id?: string }>(
  localList: T[] = [],
  remoteList: T[] = [],
  deletedIds: Set<string> = new Set(),
  timestampExtractor?: (item: T) => number,
): T[] {
  const map = new Map<string, T>();
  for (const item of localList) {
    if (!item || !item.id) continue;
    const id = String(item.id);
    if (deletedIds.has(id)) continue;
    map.set(id, item);
  }
  for (const item of remoteList) {
    if (!item || !item.id) continue;
    const id = String(item.id);
    if (deletedIds.has(id)) continue;
    const existing = map.get(id);
    if (!existing) {
      map.set(id, item);
    } else if (timestampExtractor) {
      const localTs = timestampExtractor(existing);
      const remoteTs = timestampExtractor(item);
      if (remoteTs >= localTs) {
        map.set(id, { ...existing, ...item });
      }
    } else {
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
    ordersClearedBeforeTs,
    cancelledOrderIds,
    paidCashierIds,
    localTables,
    warehouses: warehouseSnapshot.warehouses,
    warehouseInventory: warehouseSnapshot.warehouseInventory,
    warehouseInventoryItems: warehouseSnapshot.warehouseInventoryItems,
    warehouseTransfers: warehouseSnapshot.warehouseTransfers,
    warehouseTransactions: warehouseSnapshot.warehouseTransactions,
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
    parkShifts: state.parkShifts || [],
    parkActiveShift: state.parkActiveShift || null,
    parkTicketTransactions: state.parkTicketTransactions || [],
    parkTicketItems: state.parkTicketItems || [],
    parkCustomers: state.parkCustomers || [],
    parkOperationalTreasuries: state.parkOperationalTreasuries || [],
    parkGames: state.parkGames || [],
    vouchers: state.vouchers || [],
    employeeCustodies: state.employeeCustodies || [],
    journalEntries: state.journalEntries || [],
    deletedJournalEntries: state.deletedJournalEntries || [],
    treasuries: state.treasuries || [],
    treasuryTransactions: state.treasuryTransactions || [],
    suppliers: state.suppliers || [],
    purchaseOrders: state.purchaseOrders || [],
    inventoryDocuments: state.inventoryDocuments || [],
    reconciliations: state.reconciliations || [],
    mallShops: state.mallShops || [],
    mallPayments: state.mallPayments || [],
    mallGardenRevenues: state.mallGardenRevenues || [],
    mallGardenExpenses: state.mallGardenExpenses || [],
    mallTerminatedContractsArchive: state.mallTerminatedContractsArchive || [],
    orders: state.orders || [],
    sales_invoices: state.sales_invoices || [],
    auditLogs: (state.auditLogs || []).slice(0, 300),
    salesInvoices: state.salesInvoices || [],
    purchaseInvoices: state.purchaseInvoices || [],
    inventoryItems: state.inventoryItems || [],
    menuRecipes: state.menuRecipes || [],
    localOrders: Array.isArray(localOrders) ? localOrders.slice(0, 200) : [],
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

    // 0. Apply pending-order clear watermark & cancelled/paid tombstones FIRST so cleared orders NEVER resurrect
    tableOrdersStore.applyRemoteClearedBeforeTs(
      incoming.ordersClearedBeforeTs,
      incoming.cancelledOrderIds,
      incoming.paidCashierIds,
    );
    const effectiveOrdersClearedBeforeTs = tableOrdersStore.getClearedBeforeTs();
    const effectiveCancelledOrderIds = tableOrdersStore.getCancelledIds();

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
              : "Admin@12345";
        byUsername.set(
          uname,
          existing
            ? { ...existing, ...u, password: resolvedPassword }
            : { ...u, password: resolvedPassword },
        );
      }
      mergedUsers = Array.from(byUsername.values());
    } else {
      mergedUsers = mergedUsers.filter(
        (u: any) => !deletedUsernames.has(String(u?.username || "").trim().toLowerCase()),
      );
    }

    const mergedUserPermissions: Record<string, any> = {
      ...(current.userPermissions || {}),
      ...(incoming.userPermissions || {}),
    };
    for (const uname of deletedUsernames) {
      delete mergedUserPermissions[uname];
    }

    // 4. Merge or Replace Shifts, Tickets, Vouchers, Journals, AuditLogs
    const mergedRestaurantShifts = isAuthoritativeResetOverride
      ? Array.isArray(incoming.restaurantShifts)
        ? incoming.restaurantShifts
        : []
      : Array.isArray(incoming.restaurantShifts)
        ? mergeById(current.restaurantShifts || [], incoming.restaurantShifts)
        : current.restaurantShifts || [];

    const mergedParkShifts = isAuthoritativeResetOverride
      ? Array.isArray(incoming.parkShifts)
        ? incoming.parkShifts
        : []
      : Array.isArray(incoming.parkShifts)
        ? mergeById(current.parkShifts || [], incoming.parkShifts)
        : current.parkShifts || [];

    const voidedTargetIds = new Set<string>();
    const combinedAuditLogs = isAuthoritativeResetOverride
      ? Array.isArray(incoming.auditLogs)
        ? incoming.auditLogs
        : []
      : mergeById(
          current.auditLogs || [],
          Array.isArray(incoming.auditLogs) ? incoming.auditLogs : [],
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
      : Array.isArray(incoming.parkTicketTransactions)
        ? mergeById(
            current.parkTicketTransactions || [],
            incoming.parkTicketTransactions,
            voidedTargetIds,
          )
        : (current.parkTicketTransactions || []).filter(
            (tx: any) => !voidedTargetIds.has(String(tx.id)),
          );

    const mergedVouchers = isAuthoritativeResetOverride
      ? Array.isArray(incoming.vouchers)
        ? incoming.vouchers
        : []
      : Array.isArray(incoming.vouchers)
        ? mergeById(current.vouchers || [], incoming.vouchers)
        : current.vouchers || [];

    const mergedEmployeeCustodies = isAuthoritativeResetOverride
      ? Array.isArray(incoming.employeeCustodies)
        ? incoming.employeeCustodies
        : []
      : Array.isArray(incoming.employeeCustodies)
        ? mergeById(
            current.employeeCustodies || [],
            incoming.employeeCustodies,
            new Set(),
            (c: any) => new Date(c?.updated_at || c?.settled_at || c?.created_at || 0).getTime() || 0,
          )
        : current.employeeCustodies || [];

    const mergedDeletedJournalEntries = isAuthoritativeResetOverride
      ? Array.isArray(incoming.deletedJournalEntries)
        ? incoming.deletedJournalEntries
        : []
      : Array.isArray(incoming.deletedJournalEntries)
        ? mergeById(current.deletedJournalEntries || [], incoming.deletedJournalEntries)
        : current.deletedJournalEntries || [];

    const mergedJournalEntries = isAuthoritativeResetOverride
      ? Array.isArray(incoming.journalEntries)
        ? incoming.journalEntries
        : []
      : Array.isArray(incoming.journalEntries)
        ? mergeById(
            current.journalEntries || [],
            incoming.journalEntries,
            deletedJournalIds,
          )
        : (current.journalEntries || []).filter(
            (j: any) => !deletedJournalIds.has(String(j.id)),
          );

    const mergedAttendance = isAuthoritativeResetOverride
      ? Array.isArray(incoming.attendance)
        ? incoming.attendance
        : []
      : Array.isArray(incoming.attendance)
        ? mergeById(current.attendance || [], incoming.attendance)
        : current.attendance || [];

    const mergedLoans = isAuthoritativeResetOverride
      ? Array.isArray(incoming.loans)
        ? incoming.loans
        : []
      : Array.isArray(incoming.loans)
        ? mergeById(current.loans || [], incoming.loans)
        : current.loans || [];

    const mergedPayrolls = isAuthoritativeResetOverride
      ? Array.isArray(incoming.payrolls)
        ? incoming.payrolls
        : []
      : Array.isArray(incoming.payrolls)
        ? mergeById(current.payrolls || [], incoming.payrolls)
        : current.payrolls || [];

    const mergedTreasuryTransactions = isAuthoritativeResetOverride
      ? Array.isArray(incoming.treasuryTransactions)
        ? incoming.treasuryTransactions
        : []
      : Array.isArray(incoming.treasuryTransactions)
        ? mergeById(current.treasuryTransactions || [], incoming.treasuryTransactions)
        : current.treasuryTransactions || [];

    const mergedTreasuries = Array.isArray(incoming.treasuries)
      ? isAuthoritativeResetOverride
        ? incoming.treasuries
        : mergeById(current.treasuries || [], incoming.treasuries)
      : current.treasuries || [];

    const mergedSalesInvoices = isAuthoritativeResetOverride
      ? Array.isArray(incoming.salesInvoices)
        ? incoming.salesInvoices
        : []
      : Array.isArray(incoming.salesInvoices)
        ? mergeById(
            current.salesInvoices || [],
            incoming.salesInvoices,
            voidedTargetIds,
          )
        : (current.salesInvoices || []).filter(
            (inv: any) => !voidedTargetIds.has(String(inv.id)),
          );

    const mergedOrders = isAuthoritativeResetOverride
      ? Array.isArray(incoming.orders)
        ? incoming.orders
        : []
      : Array.isArray(incoming.orders)
        ? mergeById(current.orders || [], incoming.orders, voidedTargetIds)
        : current.orders || [];

    const mergedSalesInvoicesLegacy = isAuthoritativeResetOverride
      ? Array.isArray(incoming.sales_invoices)
        ? incoming.sales_invoices
        : []
      : Array.isArray(incoming.sales_invoices)
        ? mergeById(current.sales_invoices || [], incoming.sales_invoices, voidedTargetIds)
        : current.sales_invoices || [];

    const mergedMallShops = Array.isArray(incoming.mallShops)
      ? mergeById(current.mallShops || [], incoming.mallShops)
      : current.mallShops || [];

    const mergedMallPayments = isAuthoritativeResetOverride
      ? Array.isArray(incoming.mallPayments)
        ? incoming.mallPayments
        : []
      : Array.isArray(incoming.mallPayments)
        ? mergeById(current.mallPayments || [], incoming.mallPayments)
        : current.mallPayments || [];

    const mergedMallGardenRevenues = isAuthoritativeResetOverride
      ? Array.isArray(incoming.mallGardenRevenues)
        ? incoming.mallGardenRevenues
        : []
      : Array.isArray(incoming.mallGardenRevenues)
        ? mergeById(current.mallGardenRevenues || [], incoming.mallGardenRevenues)
        : current.mallGardenRevenues || [];

    const mergedMallGardenExpenses = isAuthoritativeResetOverride
      ? Array.isArray(incoming.mallGardenExpenses)
        ? incoming.mallGardenExpenses
        : []
      : Array.isArray(incoming.mallGardenExpenses)
        ? mergeById(current.mallGardenExpenses || [], incoming.mallGardenExpenses)
        : current.mallGardenExpenses || [];

    const mergedPurchaseOrders = isAuthoritativeResetOverride
      ? Array.isArray(incoming.purchaseOrders)
        ? incoming.purchaseOrders
        : []
      : Array.isArray(incoming.purchaseOrders)
        ? mergeById(current.purchaseOrders || [], incoming.purchaseOrders)
        : current.purchaseOrders || [];

    const mergedInventoryDocuments = isAuthoritativeResetOverride
      ? Array.isArray(incoming.inventoryDocuments)
        ? incoming.inventoryDocuments
        : []
      : Array.isArray(incoming.inventoryDocuments)
        ? mergeById(current.inventoryDocuments || [], incoming.inventoryDocuments)
        : current.inventoryDocuments || [];

    const mergedReconciliations = isAuthoritativeResetOverride
      ? Array.isArray(incoming.reconciliations)
        ? incoming.reconciliations
        : []
      : Array.isArray(incoming.reconciliations)
        ? mergeById(current.reconciliations || [], incoming.reconciliations)
        : current.reconciliations || [];

    const mergedRestaurantRefundRecords = isAuthoritativeResetOverride
      ? Array.isArray(incoming.restaurantRefundRecords)
        ? incoming.restaurantRefundRecords
        : []
      : Array.isArray(incoming.restaurantRefundRecords)
        ? mergeById(current.restaurantRefundRecords || [], incoming.restaurantRefundRecords)
        : current.restaurantRefundRecords || [];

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
        );
        window.localStorage.setItem("restocash_local_tables_v1", JSON.stringify(mergedTables));
      } catch {
        // ignore
      }
    }

    // Merge Warehouses & Inventory store live across devices (without echo loop)
    localWarehouseStore.applyRemoteSnapshot({
      warehouses: incoming.warehouses,
      warehouseInventory: incoming.warehouseInventory,
      warehouseInventoryItems: incoming.warehouseInventoryItems,
      warehouseTransfers: incoming.warehouseTransfers,
      warehouseTransactions: incoming.warehouseTransactions,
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

    const mergedParkTicketItems = Array.isArray(incoming.parkTicketItems)
      ? mergeById(current.parkTicketItems || [], incoming.parkTicketItems)
      : current.parkTicketItems || [];

    const mergedParkCustomers = Array.isArray(incoming.parkCustomers)
      ? mergeById(current.parkCustomers || [], incoming.parkCustomers)
      : current.parkCustomers || [];

    const mergedParkGames = Array.isArray(incoming.parkGames)
      ? mergeById(current.parkGames || [], incoming.parkGames)
      : current.parkGames || [];

    const mergedMallTerminatedArchive = Array.isArray(incoming.mallTerminatedContractsArchive)
      ? mergeById(
          current.mallTerminatedContractsArchive || [],
          incoming.mallTerminatedContractsArchive,
        )
      : current.mallTerminatedContractsArchive || [];

    const mergedPurchaseInvoices = isAuthoritativeResetOverride
      ? Array.isArray(incoming.purchaseInvoices)
        ? incoming.purchaseInvoices
        : []
      : Array.isArray(incoming.purchaseInvoices)
        ? mergeById(current.purchaseInvoices || [], incoming.purchaseInvoices)
        : current.purchaseInvoices || [];

    const mergedInventoryItems = Array.isArray(incoming.inventoryItems)
      ? mergeById(current.inventoryItems || [], incoming.inventoryItems)
      : current.inventoryItems || [];

    const mergedMenuRecipes = Array.isArray(incoming.menuRecipes)
      ? mergeById(current.menuRecipes || [], incoming.menuRecipes)
      : current.menuRecipes || [];

    const nextState = {
      ...current,
      _updatedAt: Math.max(
        Number(current._updatedAt || 0),
        Number(incoming._updatedAt || Date.now()),
      ),
      production_golive_reset_2026_12_06: Boolean(
        current.production_golive_reset_2026_12_06 || incoming.production_golive_reset_2026_12_06,
      ),
      productionResetEpoch: Math.max(localResetEpoch, incomingResetEpoch),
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
      restaurantActiveShift: isAuthoritativeResetOverride
        ? incoming.restaurantActiveShift || null
        : current.restaurantActiveShift || null,
      restaurantRefundRecords: mergedRestaurantRefundRecords,
      parkShifts: mergedParkShifts,
      parkActiveShift: isAuthoritativeResetOverride
        ? incoming.parkActiveShift || null
        : current.parkActiveShift || null,
      parkTicketTransactions: mergedParkTickets,
      parkTicketItems: mergedParkTicketItems,
      parkCustomers: mergedParkCustomers,
      parkGames: mergedParkGames,
      parkOperationalTreasuries:
        isAuthoritativeResetOverride && Array.isArray(incoming.parkOperationalTreasuries)
          ? incoming.parkOperationalTreasuries
          : Array.isArray(incoming.parkOperationalTreasuries)
            ? mergeById(current.parkOperationalTreasuries || [], incoming.parkOperationalTreasuries)
            : current.parkOperationalTreasuries || [],
      vouchers: mergedVouchers,
      employeeCustodies: mergedEmployeeCustodies,
      journalEntries: mergedJournalEntries,
      deletedJournalEntries: mergedDeletedJournalEntries,
      treasuries: mergedTreasuries,
      treasuryTransactions: mergedTreasuryTransactions,
      suppliers:
        isAuthoritativeResetOverride && Array.isArray(incoming.suppliers)
          ? incoming.suppliers
          : Array.isArray(incoming.suppliers)
            ? mergeById(current.suppliers || [], incoming.suppliers)
            : current.suppliers || [],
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
      void pushGlobalErpStateToSupabase();
    }

    return true;
  } catch (err) {
    console.warn("[AppSync] Failed to apply incoming ERP payload:", err);
    return false;
  } finally {
    isApplyingRemoteState = false;
  }
}

async function pushGlobalErpStateToSupabase(): Promise<boolean> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    hasCloudSession = Boolean(session?.user?.id);
    if (!session?.user?.id) return false;

    const payload = buildCompactErpPayload();
    const { error } = await (supabase as any).from("erp_store_state").upsert(
      {
        id: GLOBAL_ERP_STATE_ROW_ID,
        state: payload,
        updated_at: new Date().toISOString(),
        updated_by: session.user.id,
      },
      { onConflict: "id" },
    );
    return !error;
  } catch {
    return false;
  }
}

async function pullGlobalErpStateFromSupabase(): Promise<boolean> {
  try {
    const { data, error } = await (supabase as any)
      .from("erp_store_state")
      .select("id, state, updated_at")
      .in("id", [GLOBAL_ERP_STATE_ROW_ID, "default", "users_directory_v1"]);

    if (error || !Array.isArray(data) || data.length === 0) {
      return false;
    }

    const globalRow =
      data.find((r: any) => r.id === GLOBAL_ERP_STATE_ROW_ID) ||
      data.find((r: any) => r.id === "default");
    const usersRow = data.find((r: any) => r.id === "users_directory_v1");

    let applied = false;
    if (globalRow?.state && typeof globalRow.state === "object") {
      applied = applyIncomingErpPayload(globalRow.state) || applied;
    }
    if (usersRow?.state && typeof usersRow.state === "object") {
      applied = applyIncomingErpPayload(usersRow.state) || applied;
    }
    return applied;
  } catch {
    return false;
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

    if (!options?.force) {
      const localState = erpStore.getState() as any;
      const hasLocalOperationalData =
        Boolean(localState?.production_golive_reset_2026_12_06) &&
        ((localState?.vouchers?.length || 0) > 0 ||
          (localState?.employeeCustodies?.length || 0) > 0 ||
          (localState?.restaurantShifts?.length || 0) > 0 ||
          (localState?.parkShifts?.length || 0) > 0 ||
          (localState?.journalEntries?.length || 0) > 0 ||
          (localState?.employees?.length || 0) > 1 ||
          (localState?.users?.length || 0) > 1);

      const [{ data: markerRow }, { data: globalRow }] = await Promise.all([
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
      ]);

      const remoteState = globalRow?.state;
      const hasRemoteGoLiveOrData =
        Boolean(remoteState?.production_golive_reset_2026_12_06) ||
        (remoteState?.vouchers?.length || 0) > 0 ||
        (remoteState?.employeeCustodies?.length || 0) > 0 ||
        (remoteState?.restaurantShifts?.length || 0) > 0 ||
        (remoteState?.parkShifts?.length || 0) > 0;

      if (
        markerRow?.id === GOLIVE_RESET_CLOUD_MARKER_ID ||
        hasLocalOperationalData ||
        hasRemoteGoLiveOrData ||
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
                    localState?.productionResetEpoch || PRODUCTION_GOLIVE_RESET_EPOCH,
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

    // 1. Apply clean local Go-Live reset with fresh epoch & linked user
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

    // 2. Clean live transactional tables in Supabase (best-effort per table under authenticated RLS)
    const NIL_UUID = "00000000-0000-0000-0000-000000000000";
    await Promise.allSettled([
      supabase.from("orders").delete().neq("id", NIL_UUID),
      supabase.from("shift_audit_logs").delete().neq("id", NIL_UUID),
      supabase.from("inventory_transactions").delete().neq("id", NIL_UUID),
      supabase.from("tables").update({ status: "available" } as any).neq("id", NIL_UUID),
    ]);

    // 3. Push clean Go-Live ERP state & users directory snapshot to Supabase and stamp one-time marker
    const cleanPayload = buildCompactErpPayload();
    const nowIso = new Date().toISOString();
    await Promise.allSettled([
      (supabase as any).from("erp_store_state").upsert(
        {
          id: GLOBAL_ERP_STATE_ROW_ID,
          state: cleanPayload,
          updated_at: nowIso,
          updated_by: session.user.id,
        },
        { onConflict: "id" },
      ),
      (supabase as any).from("erp_store_state").upsert(
        {
          id: "default",
          state: cleanPayload,
          updated_at: nowIso,
          updated_by: session.user.id,
        },
        { onConflict: "id" },
      ),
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
 * Performs an immediate full bidirectional synchronization across:
 * 1. One-time Cloud Go-Live production reset & single-user employee linking
 * 2. Pending user queue -> Supabase RPCs & profiles
 * 3. Users Directory & HR Employees -> Supabase `shift_audit_logs` & `erp_store_state`
 * 4. Full ERP Store State -> Supabase `erp_store_state`
 * 5. Instant Realtime Broadcast (`restocash-live-sync`) to all open Vercel / Preview tabs
 */
export async function syncNowWithCloud(options?: { manual?: boolean }) {
  if (isSyncingNow && !options?.manual) {
    return {
      ok: true,
      mode: getAppSyncStatus().mode,
      usersCount: erpStore.getUsers().length,
      employeesCount: (erpStore.getState().employees || []).length,
      syncedPendingUsers: 0,
      timestamp: lastSyncAtIso || new Date().toISOString(),
    };
  }

  if (!isNavigatorOnline()) {
    setPendingOfflineChanges(true);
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

    // 0. Ensure one-time Go-Live cloud cleanup & Mahmoud Hendam user-link are applied once per cloud DB
    if (hasCloudSession && (!cloudGoLiveResetChecked || options?.manual)) {
      await executeCloudGoLiveReset({ force: false });
    }

    // 1. Flush any pending user mutations
    const pendingSummary = await syncPendingUserChanges().catch(() => ({
      syncedCount: 0,
      remainingCount: 0,
    }));

    // 2. Sync Users Directory & HR Employees with Supabase
    await syncUsersDirectoryWithDatabase().catch(() => null);
    if (hasCloudSession) {
      await resolveAndLinkSingleCloudUser(session?.user?.id);
    }

    const remoteDirSnapshot = await pullUsersDirectorySnapshotFromSupabase().catch(() => null);
    if (remoteDirSnapshot) {
      applyIncomingErpPayload({
        users: remoteDirSnapshot.users,
        userPermissions: remoteDirSnapshot.userPermissions,
        permissionTiers: remoteDirSnapshot.permissionTiers,
        deletedPermissionTierIds: remoteDirSnapshot.deletedPermissionTierIds,
        employees: remoteDirSnapshot.employees,
        deletedUsernames: remoteDirSnapshot.deletedUsernames,
        deletedEmployeeIds: remoteDirSnapshot.deletedEmployeeIds,
        productionResetEpoch: remoteDirSnapshot.productionResetEpoch,
        production_golive_reset_2026_12_06: remoteDirSnapshot.production_golive_reset_2026_12_06,
      });
    }

    // 3. Pull & Push global ERP state on `public.erp_store_state`
    await pullGlobalErpStateFromSupabase();
    const pushedState = await pushGlobalErpStateToSupabase();
    await pushUsersDirectorySnapshotToSupabase(
      erpStore.getUsers(),
      erpStore.getState().userPermissions,
    ).catch(() => false);

    // 4. Broadcast full compact payload over Supabase Realtime so all connected Vercel/Preview clients sync in <100ms
    const compactPayload = buildCompactErpPayload();
    await sendRealtimeBroadcast("erp_sync", compactPayload);

    if (options?.manual) {
      await sendRealtimeBroadcast("sync_request", { reason: "manual_version_button" });
    }

    if (pushedState || !hasCloudSession) {
      setPendingOfflineChanges(false);
    }

    lastSyncAtIso = new Date().toISOString();
    broadcastAppSync();
    notifyPermissionsUpdated();

    if (activeQueryClient) {
      activeQueryClient.invalidateQueries();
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
    if (!isNavigatorOnline()) {
      setPendingOfflineChanges(true);
      emitSyncStatusChanged();
      return;
    }
    if (pushDebounceTimer !== null) {
      window.clearTimeout(pushDebounceTimer);
    }
    pushDebounceTimer = window.setTimeout(async () => {
      pushDebounceTimer = null;
      if (!isNavigatorOnline()) {
        setPendingOfflineChanges(true);
        emitSyncStatusChanged();
        return;
      }
      const payload = buildCompactErpPayload();
      await sendRealtimeBroadcast("erp_sync", payload);
      const ok = await pushGlobalErpStateToSupabase();
      await pushUsersDirectorySnapshotToSupabase(
        erpStore.getUsers(),
        erpStore.getState().userPermissions,
      );
      if (!ok && hasCloudSession) {
        setPendingOfflineChanges(true);
      } else {
        setPendingOfflineChanges(false);
        lastSyncAtIso = new Date().toISOString();
      }
      emitSyncStatusChanged();
    }, 250);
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
  const onFocus = () => {
    refresh();
    if (isNavigatorOnline()) {
      void syncNowWithCloud();
    }
  };
  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      refresh();
      if (isNavigatorOnline()) {
        void syncNowWithCloud();
      }
    }
  };
  const onOnline = () => {
    emitSyncStatusChanged();
    void syncNowWithCloud({ manual: true }).catch(() => {
      setPendingOfflineChanges(true);
      emitSyncStatusChanged();
    });
  };
  const onOffline = () => {
    setPendingOfflineChanges(true);
    emitSyncStatusChanged();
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

  // Set up Supabase Realtime Broadcast + Postgres Changes channel
  if (liveChannel) {
    void supabase.removeChannel(liveChannel);
  }

  liveChannel = supabase
    .channel(LIVE_SYNC_CHANNEL_NAME, {
      config: {
        broadcast: { self: false },
      },
    })
    .on("broadcast", { event: "erp_sync" }, ({ payload }) => {
      if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
      applyIncomingErpPayload(payload, { persistToCloudIfAuthenticated: true });
      lastSyncAtIso = new Date().toISOString();
      emitSyncStatusChanged();
    })
    .on("broadcast", { event: "hr_users_sync" }, ({ payload }) => {
      if (!payload || payload.clientId === CLIENT_INSTANCE_ID) return;
      applyIncomingErpPayload(payload, { persistToCloudIfAuthenticated: true });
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
      const compact = buildCompactErpPayload();
      void sendRealtimeBroadcast("erp_sync", compact);
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "erp_store_state" }, (chg) => {
      const nextRow = (chg as any)?.new;
      if (nextRow?.state && typeof nextRow.state === "object") {
        applyIncomingErpPayload(nextRow.state);
        lastSyncAtIso = new Date().toISOString();
        emitSyncStatusChanged();
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => {
      void syncUsersDirectoryWithDatabase().then(() => {
        refresh();
      });
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "shift_audit_logs" }, () => {
      void pullUsersDirectorySnapshotFromSupabase().then((snap) => {
        if (snap) {
          applyIncomingErpPayload(snap);
        }
        refresh();
      });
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
    .subscribe((status) => {
      isRealtimeSubscribed = status === "SUBSCRIBED";
      emitSyncStatusChanged();
      if (isRealtimeSubscribed) {
        // Announce presence & request latest peer state + sync with cloud
        void sendRealtimeBroadcast("sync_request", { reason: "initial_subscribe" });
        void syncNowWithCloud();
      }
    });

  // Periodic background cloud sync + local pulse check
  const pulse = window.setInterval(() => {
    const current = window.localStorage.getItem(SYNC_STORAGE_KEY) || "";
    if (current && current !== lastPulse) {
      lastPulse = current;
      refresh();
    }
  }, 1500);

  const cloudInterval = window.setInterval(() => {
    if (document.visibilityState === "visible" && isNavigatorOnline()) {
      void syncNowWithCloud();
    }
  }, 20000);

  return () => {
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
    window.clearInterval(pulse);
    window.clearInterval(cloudInterval);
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
