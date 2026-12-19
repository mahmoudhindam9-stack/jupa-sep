import { supabase } from "@/integrations/supabase/client";
import { erpStore } from "./erpStore";

export interface TableStorageStat {
  tableName: string;
  labelAr: string;
  totalRows: number | null;
  oldOrBloatRows: number | null;
  totalBytes?: number | null;
  deadRows?: number | null;
}

export interface LocalPayloadBucketStat {
  key: string;
  labelAr: string;
  bytes: number;
  count: number;
}

export interface DatabaseUsageReport {
  checkedAt: string;
  cutoffDate: string;
  hasCloudSession: boolean;
  rpcAvailable: boolean;
  databaseMb: number | null;
  shiftBloatRows: number | null;
  cloudTables: TableStorageStat[];
  localStateBytes: number;
  localBuckets: LocalPayloadBucketStat[];
}

export interface DatabaseCleanupOptions {
  cutoffDate: string;
  purgeShiftLogBloat: boolean;
  purgeAllShiftLogs: boolean;
  purgeOldOrders: boolean;
  purgeOldInventoryTx: boolean;
  purgeOldJournals: boolean;
  purgeOldStudioHistory: boolean;
  purgeOldOrderFeedback: boolean;
  purgeLocalHistory: boolean;
  onProgress?: (message: string) => void;
}

export interface DatabaseCleanupResult {
  success: boolean;
  usedRpc: boolean;
  cutoffDate: string;
  localRemoved: number;
  localBytesBefore: number;
  localBytesAfter: number;
  cloudDeletedTotal: number;
  cloudDeletedByTable: Record<string, number>;
  databaseMbAfter: number | null;
  warnings: string[];
}

export const SUPABASE_SQL_EDITOR_URL =
  "https://supabase.com/dashboard/project/myqtvbfibvgxkqwxvuru/sql/new";

export function normalizeCleanupCutoffDate(raw?: string | null): string {
  const trimmed = String(raw || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return "2026-12-04";
}

export function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function analyzeLocalErpStateSize(): {
  totalBytes: number;
  buckets: LocalPayloadBucketStat[];
} {
  const state = (erpStore.getState() || {}) as Record<string, any>;
  const safeByteLen = (val: unknown): number => {
    try {
      return new TextEncoder().encode(JSON.stringify(val ?? null)).length;
    } catch {
      return 0;
    }
  };

  const bucketDefs: Array<{ key: string; labelAr: string; value: any; count: number }> = [
    {
      key: "mallShops",
      labelAr: "محلات وعقود المول (شامل الصور المرفقة)",
      value: state.mallShops || [],
      count: Array.isArray(state.mallShops) ? state.mallShops.length : 0,
    },
    {
      key: "vouchers",
      labelAr: "السندات المالية (قبض / صرف)",
      value: state.vouchers || [],
      count: Array.isArray(state.vouchers) ? state.vouchers.length : 0,
    },
    {
      key: "journalEntries",
      labelAr: "قيود اليومية المحاسبية",
      value: state.journalEntries || [],
      count: Array.isArray(state.journalEntries) ? state.journalEntries.length : 0,
    },
    {
      key: "treasuryTransactions",
      labelAr: "حركات الخزينة والصناديق",
      value: state.treasuryTransactions || [],
      count: Array.isArray(state.treasuryTransactions) ? state.treasuryTransactions.length : 0,
    },
    {
      key: "shifts",
      labelAr: "ورديات المطعم والحديقة",
      value: {
        restaurantShifts: state.restaurantShifts || [],
        parkShifts: state.parkShifts || [],
      },
      count:
        (Array.isArray(state.restaurantShifts) ? state.restaurantShifts.length : 0) +
        (Array.isArray(state.parkShifts) ? state.parkShifts.length : 0),
    },
    {
      key: "parkTicketTransactions",
      labelAr: "حركات تذاكر الحديقة",
      value: state.parkTicketTransactions || [],
      count: Array.isArray(state.parkTicketTransactions) ? state.parkTicketTransactions.length : 0,
    },
    {
      key: "auditAndGateLogs",
      labelAr: "سجلات التدقيق وبوابات الحديقة",
      value: {
        auditLogs: state.auditLogs || [],
        gateScanLogs: state.gateScanLogs || [],
      },
      count:
        (Array.isArray(state.auditLogs) ? state.auditLogs.length : 0) +
        (Array.isArray(state.gateScanLogs) ? state.gateScanLogs.length : 0),
    },
    {
      key: "inventoryAndDocs",
      labelAr: "المخزون والمستندات والمشتريات",
      value: {
        inventoryItems: state.inventoryItems || [],
        extendedInventoryItems: state.extendedInventoryItems || {},
        inventoryDocuments: state.inventoryDocuments || [],
        purchaseOrders: state.purchaseOrders || [],
      },
      count:
        (Array.isArray(state.inventoryItems) ? state.inventoryItems.length : 0) +
        (Array.isArray(state.inventoryDocuments) ? state.inventoryDocuments.length : 0) +
        (Array.isArray(state.purchaseOrders) ? state.purchaseOrders.length : 0),
    },
    {
      key: "ordersAndInvoices",
      labelAr: "الطلبات والفواتير المحلية",
      value: {
        orders: state.orders || [],
        salesInvoices: state.salesInvoices || [],
        sales_invoices: state.sales_invoices || [],
      },
      count:
        (Array.isArray(state.orders) ? state.orders.length : 0) +
        (Array.isArray(state.salesInvoices) ? state.salesInvoices.length : 0) +
        (Array.isArray(state.sales_invoices) ? state.sales_invoices.length : 0),
    },
  ];

  const buckets = bucketDefs
    .map((b) => ({
      key: b.key,
      labelAr: b.labelAr,
      bytes: safeByteLen(b.value),
      count: b.count,
    }))
    .sort((a, b) => b.bytes - a.bytes);

  return {
    totalBytes: safeByteLen(state),
    buckets,
  };
}

async function safeHeadCount(
  table: string,
  applyFilter?: (q: any) => any,
): Promise<number | null> {
  try {
    let query = (supabase as any).from(table).select("id", { count: "exact", head: true });
    if (applyFilter) {
      query = applyFilter(query);
    }
    const { count, error } = await query;
    if (error) return null;
    return typeof count === "number" ? count : null;
  } catch {
    return null;
  }
}

export async function inspectDatabaseUsage(cutoffDateInput?: string): Promise<DatabaseUsageReport> {
  const cutoffDate = normalizeCleanupCutoffDate(cutoffDateInput);
  const cutoffIso = `${cutoffDate}T00:00:00.000Z`;
  const localAnalysis = analyzeLocalErpStateSize();

  let hasCloudSession = false;
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    hasCloudSession = Boolean(session?.user?.id);
  } catch {
    hasCloudSession = false;
  }

  let rpcAvailable = false;
  let databaseMb: number | null = null;
  let shiftBloatRows: number | null = null;
  const rpcTableMap = new Map<
    string,
    { totalBytes: number; liveRows: number; deadRows: number }
  >();

  if (hasCloudSession) {
    try {
      const { data: rpcData, error: rpcErr } = await (supabase as any).rpc(
        "admin_get_database_storage_stats",
      );
      if (!rpcErr && rpcData && typeof rpcData === "object") {
        rpcAvailable = true;
        databaseMb =
          typeof rpcData.database_mb === "number"
            ? rpcData.database_mb
            : Number(rpcData.database_mb) || null;
        shiftBloatRows =
          typeof rpcData.shift_bloat_rows === "number"
            ? rpcData.shift_bloat_rows
            : Number(rpcData.shift_bloat_rows) || 0;
        if (Array.isArray(rpcData.tables)) {
          for (const t of rpcData.tables) {
            if (t?.table_name) {
              rpcTableMap.set(String(t.table_name), {
                totalBytes: Number(t.total_bytes || 0),
                liveRows: Number(t.live_rows || 0),
                deadRows: Number(t.dead_rows || 0),
              });
            }
          }
        }
      }
    } catch {
      rpcAvailable = false;
    }
  }

  const [
    shiftTotal,
    shiftOld,
    shiftSyncBloat1,
    ordersTotal,
    ordersOld,
    invTxTotal,
    invTxOld,
    journalsTotal,
    journalsOld,
    studioHistoryTotal,
    feedbackTotal,
    feedbackOld,
    erpStateRows,
  ] = hasCloudSession
    ? await Promise.all([
        safeHeadCount("shift_audit_logs"),
        safeHeadCount("shift_audit_logs", (q) => q.lt("created_at", cutoffIso)),
        safeHeadCount("shift_audit_logs", (q) =>
          q.or(
            "shift_id.eq.GLOBAL_USERS_DIRECTORY_SYNC_V1,shift_number.eq.USERS_DIRECTORY_SYNC,cashier_name.eq.UsersDirectorySync",
          ),
        ),
        safeHeadCount("orders"),
        safeHeadCount("orders", (q) => q.lt("created_at", cutoffIso)),
        safeHeadCount("inventory_transactions"),
        safeHeadCount("inventory_transactions", (q) => q.lt("created_at", cutoffIso)),
        safeHeadCount("journal_entries"),
        safeHeadCount("journal_entries", (q) => q.lt("created_at", cutoffIso)),
        safeHeadCount("studio_history"),
        safeHeadCount("order_feedback"),
        safeHeadCount("order_feedback", (q) => q.lt("created_at", cutoffIso)),
        safeHeadCount("erp_store_state"),
      ])
    : Array(13).fill(null);

  if (shiftBloatRows === null && typeof shiftSyncBloat1 === "number") {
    shiftBloatRows = shiftSyncBloat1;
  }

  const buildStat = (
    tableName: string,
    labelAr: string,
    totalRows: number | null,
    oldOrBloatRows: number | null,
  ): TableStorageStat => {
    const rpcMeta = rpcTableMap.get(tableName);
    return {
      tableName,
      labelAr,
      totalRows: totalRows ?? rpcMeta?.liveRows ?? null,
      oldOrBloatRows,
      totalBytes: rpcMeta ? rpcMeta.totalBytes : null,
      deadRows: rpcMeta ? rpcMeta.deadRows : null,
    };
  };

  const cloudTables: TableStorageStat[] = [
    buildStat(
      "shift_audit_logs",
      "سجلات الورديات والتدقيق (shift_audit_logs)",
      shiftTotal,
      Math.max(Number(shiftOld || 0), Number(shiftBloatRows || 0)),
    ),
    buildStat(
      "erp_store_state",
      "حالة النظام السحابية (erp_store_state)",
      erpStateRows,
      null,
    ),
    buildStat("orders", "الطلبات والفواتير السحابية (orders)", ordersTotal, ordersOld),
    buildStat(
      "inventory_transactions",
      "حركات المخزون (inventory_transactions)",
      invTxTotal,
      invTxOld,
    ),
    buildStat(
      "journal_entries",
      "قيود اليومية السحابية (journal_entries)",
      journalsTotal,
      journalsOld,
    ),
    buildStat(
      "studio_history",
      "سجل إصدارات الاستوديو (studio_history)",
      studioHistoryTotal,
      typeof studioHistoryTotal === "number" ? Math.max(0, studioHistoryTotal - 10) : null,
    ),
    buildStat(
      "order_feedback",
      "تقييمات الطلبات (order_feedback)",
      feedbackTotal,
      feedbackOld,
    ),
  ];

  return {
    checkedAt: new Date().toISOString(),
    cutoffDate,
    hasCloudSession,
    rpcAvailable,
    databaseMb,
    shiftBloatRows,
    cloudTables,
    localStateBytes: localAnalysis.totalBytes,
    localBuckets: localAnalysis.buckets,
  };
}

/**
 * Deletes rows from a Supabase table in small batches (200 IDs at a time)
 * so large cleanups never hit PostgREST's 10-second HTTP timeout.
 */
/**
 * Compacts bulky unbounded local arrays (audit logs, gate scan logs, local POS order cache,
 * deleted journal trash) while preserving active business records and master catalogs.
 */
/**
 * Data-retention policy: local compaction is disabled because old local orders,
 * audit events, and voided journal snapshots may still be needed for recovery.
 * Kept as a compatibility export; it performs no writes or deletions.
 */
export function compactLocalErpState(_cutoffDate: string): {
  removed: number;
  bytesBefore: number;
  bytesAfter: number;
} {
  const bytes = analyzeLocalErpStateSize().totalBytes;
  return { removed: 0, bytesBefore: bytes, bytesAfter: bytes };
}

/**
 * Historical cleanup is disabled. This compatibility method intentionally ignores
 * all purge flags and never writes to localStorage, IndexedDB, Supabase tables, or RPCs.
 */
export async function executeDatabaseMaintenanceCleanup(
  options: DatabaseCleanupOptions,
): Promise<DatabaseCleanupResult> {
  const cutoffDate = normalizeCleanupCutoffDate(options.cutoffDate);
  const bytes = analyzeLocalErpStateSize().totalBytes;
  return {
    success: true,
    usedRpc: false,
    cutoffDate,
    localRemoved: 0,
    localBytesBefore: bytes,
    localBytesAfter: bytes,
    cloudDeletedTotal: 0,
    cloudDeletedByTable: {},
    databaseMbAfter: null,
    warnings: [
      "تم تعطيل الحذف والتنظيف التلقائي بالكامل لحماية سجل النظام. لم يتم حذف أي سجل.",
    ],
  };
}

/**
 * Generates a self-contained SQL script for Supabase SQL Editor that deletes old/bloated
 * rows and runs VACUUM (FULL, ANALYZE) to immediately shrink physical disk size.
 */
/**
 * Generates a read-only storage report SQL snippet. It never deletes rows,
 * truncates tables, changes schemas, or compacts away historical records.
 */
export function generateReclaimSpaceSql(_options: {
  cutoffDate?: string;
  purgeAllShiftLogs?: boolean;
  purgeOldOrders?: boolean;
  purgeOldInventoryTx?: boolean;
  purgeOldJournals?: boolean;
  purgeOldStudioHistory?: boolean;
  purgeOldOrderFeedback?: boolean;
}): string {
  return [
    "-- READ ONLY: no DELETE, TRUNCATE, DROP, or VACUUM operations are included.",
    "SELECT",
    "  pg_size_pretty(pg_database_size(current_database())) AS total_database_size,",
    "  (SELECT pg_size_pretty(pg_total_relation_size('public.erp_store_state'))) AS erp_store_state_size,",
    "  (SELECT pg_size_pretty(pg_total_relation_size('public.journal_entries'))) AS journal_entries_size,",
    "  (SELECT pg_size_pretty(pg_total_relation_size('public.journal_lines'))) AS journal_lines_size,",
    "  (SELECT pg_size_pretty(pg_total_relation_size('public.orders'))) AS orders_size,",
    "  (SELECT pg_size_pretty(pg_total_relation_size('public.inventory_transactions'))) AS inventory_transactions_size,",
    "  (SELECT pg_size_pretty(pg_total_relation_size('public.shift_audit_logs'))) AS shift_audit_logs_size;",
  ].join("\\n");
}
