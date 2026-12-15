import { supabase } from "@/integrations/supabase/client";
import { erpStore } from "./erpStore";
import { shiftAuditService } from "@/features/shifts/services/shiftAuditService";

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
async function deleteRowsInBatches(
  table: string,
  applyFilter: (q: any) => any,
  options?: { batchSize?: number; maxBatches?: number; onBatch?: (deletedSoFar: number) => void },
): Promise<{ deleted: number; error?: string }> {
  const batchSize = options?.batchSize || 200;
  const maxBatches = options?.maxBatches || 40;
  let totalDeleted = 0;

  for (let i = 0; i < maxBatches; i++) {
    let selectQuery = (supabase as any).from(table).select("id").limit(batchSize);
    selectQuery = applyFilter(selectQuery);
    const { data: rows, error: selErr } = await selectQuery;
    if (selErr) {
      return { deleted: totalDeleted, error: selErr.message || String(selErr) };
    }
    if (!Array.isArray(rows) || rows.length === 0) {
      break;
    }

    const ids = rows.map((r: any) => r?.id).filter((id: any) => id !== undefined && id !== null);
    if (ids.length === 0) break;

    const { error: delErr } = await (supabase as any).from(table).delete().in("id", ids);
    if (delErr) {
      return { deleted: totalDeleted, error: delErr.message || String(delErr) };
    }

    totalDeleted += ids.length;
    options?.onBatch?.(totalDeleted);

    if (ids.length < batchSize) {
      break;
    }
  }

  return { deleted: totalDeleted };
}

/**
 * Compacts bulky unbounded local arrays (audit logs, gate scan logs, local POS order cache,
 * deleted journal trash) while preserving active business records and master catalogs.
 */
export function compactLocalErpState(cutoffDate: string): {
  removed: number;
  bytesBefore: number;
  bytesAfter: number;
} {
  const bytesBefore = analyzeLocalErpStateSize().totalBytes;
  const summary = erpStore.purgeOperationsBeforeDate(cutoffDate, { save: false });
  let removed = summary.totalRemoved;

  const state = erpStore.state as any;
  if (Array.isArray(state.auditLogs) && state.auditLogs.length > 100) {
    removed += state.auditLogs.length - 100;
    state.auditLogs = state.auditLogs.slice(0, 100);
  }
  if (Array.isArray(state.gateScanLogs) && state.gateScanLogs.length > 100) {
    removed += state.gateScanLogs.length - 100;
    state.gateScanLogs = state.gateScanLogs.slice(0, 100);
  }
  if (Array.isArray(state.deletedJournalEntries) && state.deletedJournalEntries.length > 25) {
    removed += state.deletedJournalEntries.length - 25;
    state.deletedJournalEntries = state.deletedJournalEntries.slice(0, 25);
  }

  // Prune old shift audit logs in localStorage
  try {
    removed += shiftAuditService.purgeLocalLogsBeforeDate(cutoffDate);
  } catch {
    // ignore
  }

  // Cap cached pos_local_orders to the latest 100 entries on/after cutoff
  if (typeof window !== "undefined") {
    try {
      const rawOrders = window.localStorage.getItem("pos_local_orders");
      if (rawOrders) {
        const parsed = JSON.parse(rawOrders);
        if (Array.isArray(parsed)) {
          const cutoffTs = Date.parse(`${cutoffDate}T00:00:00.000Z`);
          const kept = parsed
            .filter((o: any) => {
              const ts = Date.parse(o?.created_at || o?.updated_at || "");
              return !Number.isFinite(ts) || ts >= cutoffTs;
            })
            .slice(0, 100);
          removed += Math.max(0, parsed.length - kept.length);
          window.localStorage.setItem("pos_local_orders", JSON.stringify(kept));
        }
      }
    } catch {
      // ignore
    }
  }

  erpStore.saveState();
  const bytesAfter = analyzeLocalErpStateSize().totalBytes;
  return { removed, bytesBefore, bytesAfter };
}

export async function executeDatabaseMaintenanceCleanup(
  options: DatabaseCleanupOptions,
): Promise<DatabaseCleanupResult> {
  const cutoffDate = normalizeCleanupCutoffDate(options.cutoffDate);
  const cutoffIso = `${cutoffDate}T00:00:00.000Z`;
  const warnings: string[] = [];
  const cloudDeletedByTable: Record<string, number> = {};
  let cloudDeletedTotal = 0;
  let usedRpc = false;
  let databaseMbAfter: number | null = null;

  const bytesBefore = analyzeLocalErpStateSize().totalBytes;
  let localRemoved = 0;
  let localBytesAfter = bytesBefore;

  if (options.purgeLocalHistory) {
    options.onProgress?.("جاري ضغط وتنظيف السجلات القديمة محلياً...");
    const localRes = compactLocalErpState(cutoffDate);
    localRemoved = localRes.removed;
    localBytesAfter = localRes.bytesAfter;
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user?.id) {
    warnings.push("لا توجد جلسة Supabase مسجلة الدخول — تم التنظيف محلياً فقط.");
    return {
      success: true,
      usedRpc: false,
      cutoffDate,
      localRemoved,
      localBytesBefore: bytesBefore,
      localBytesAfter,
      cloudDeletedTotal: 0,
      cloudDeletedByTable,
      databaseMbAfter: null,
      warnings,
    };
  }

  // 1. Try server-side admin RPC first (fastest, bypasses RLS & batch limits)
  options.onProgress?.("جاري تنفيذ تنظيف قاعدة البيانات السحابية...");
  try {
    const { data: rpcRes, error: rpcErr } = await (supabase as any).rpc(
      "admin_purge_old_database_data",
      {
        p_cutoff: cutoffIso,
        p_purge_all_shift_logs: Boolean(options.purgeAllShiftLogs),
        p_purge_orders: Boolean(options.purgeOldOrders),
        p_purge_inventory_tx: Boolean(options.purgeOldInventoryTx),
        p_purge_journals: Boolean(options.purgeOldJournals),
        p_purge_studio_history: Boolean(options.purgeOldStudioHistory),
        p_purge_order_feedback: Boolean(options.purgeOldOrderFeedback),
      },
    );

    if (!rpcErr && rpcRes && typeof rpcRes === "object") {
      usedRpc = true;
      cloudDeletedByTable.shift_audit_logs = Number(rpcRes.deleted_shift_logs || 0);
      cloudDeletedByTable.orders = Number(rpcRes.deleted_orders || 0);
      cloudDeletedByTable.inventory_transactions = Number(
        rpcRes.deleted_inventory_transactions || 0,
      );
      cloudDeletedByTable.warehouse_transfers = Number(rpcRes.deleted_warehouse_transfers || 0);
      cloudDeletedByTable.journal_entries = Number(rpcRes.deleted_journal_entries || 0);
      cloudDeletedByTable.studio_history = Number(rpcRes.deleted_studio_history || 0);
      cloudDeletedByTable.order_feedback = Number(rpcRes.deleted_order_feedback || 0);
      cloudDeletedByTable.erp_store_state_default = Number(
        rpcRes.deleted_default_state_row || 0,
      );
      cloudDeletedTotal = Number(rpcRes.total_deleted || 0);
      databaseMbAfter =
        rpcRes.database_mb_after !== undefined && rpcRes.database_mb_after !== null
          ? Number(rpcRes.database_mb_after)
          : null;
    }
  } catch {
    usedRpc = false;
  }

  // 2. Fallback to safe chunked batch deletes if RPC is not installed yet
  if (!usedRpc) {
    if (options.purgeAllShiftLogs) {
      options.onProgress?.("جاري تفريغ سجلات shift_audit_logs على دفعات...");
      const res = await deleteRowsInBatches(
        "shift_audit_logs",
        (q) => q.neq("id", "00000000-0000-0000-0000-000000000000"),
        {
          onBatch: (n) =>
            options.onProgress?.(`جاري حذف سجلات shift_audit_logs... (${n} سجل)`),
        },
      );
      cloudDeletedByTable.shift_audit_logs = res.deleted;
      if (res.error) warnings.push(`shift_audit_logs: ${res.error}`);
    } else if (options.purgeShiftLogBloat) {
      options.onProgress?.("جاري حذف سجلات المزامنة المتراكمة من shift_audit_logs...");
      const resBloat = await deleteRowsInBatches(
        "shift_audit_logs",
        (q) =>
          q.or(
            `shift_id.eq.GLOBAL_USERS_DIRECTORY_SYNC_V1,shift_number.eq.USERS_DIRECTORY_SYNC,cashier_name.eq.UsersDirectorySync,created_at.lt.${cutoffIso}`,
          ),
        {
          onBatch: (n) =>
            options.onProgress?.(`جاري تنظيف shift_audit_logs... (${n} سجل)`),
        },
      );
      cloudDeletedByTable.shift_audit_logs = resBloat.deleted;
      if (resBloat.error) warnings.push(`shift_audit_logs: ${resBloat.error}`);
    }

    if (options.purgeOldOrders) {
      options.onProgress?.("جاري حذف الطلبات القديمة من Supabase...");
      const res = await deleteRowsInBatches("orders", (q) => q.lt("created_at", cutoffIso), {
        onBatch: (n) => options.onProgress?.(`جاري حذف الطلبات القديمة... (${n} طلب)`),
      });
      cloudDeletedByTable.orders = res.deleted;
      if (res.error) warnings.push(`orders: ${res.error}`);
    }

    if (options.purgeOldInventoryTx) {
      options.onProgress?.("جاري حذف حركات المخزون القديمة...");
      const res = await deleteRowsInBatches(
        "inventory_transactions",
        (q) => q.lt("created_at", cutoffIso),
      );
      cloudDeletedByTable.inventory_transactions = res.deleted;
      if (res.error) warnings.push(`inventory_transactions: ${res.error}`);
    }

    if (options.purgeOldJournals) {
      options.onProgress?.("جاري حذف قيود اليومية القديمة...");
      const res = await deleteRowsInBatches("journal_entries", (q) =>
        q.lt("created_at", cutoffIso),
      );
      cloudDeletedByTable.journal_entries = res.deleted;
      if (res.error) warnings.push(`journal_entries: ${res.error}`);
    }

    if (options.purgeOldOrderFeedback) {
      const res = await deleteRowsInBatches("order_feedback", (q) =>
        q.lt("created_at", cutoffIso),
      );
      cloudDeletedByTable.order_feedback = res.deleted;
      if (res.error && !res.error.toLowerCase().includes("does not exist")) {
        warnings.push(`order_feedback: ${res.error}`);
      }
    }

    if (options.purgeOldStudioHistory) {
      const res = await deleteRowsInBatches("studio_history", (q) =>
        q.lt("published_at", cutoffIso),
      );
      cloudDeletedByTable.studio_history = res.deleted;
      if (res.error && !res.error.toLowerCase().includes("does not exist")) {
        warnings.push(`studio_history: ${res.error}`);
      }
    }

    // Delete redundant duplicate `default` row in erp_store_state
    try {
      const { error: defErr } = await (supabase as any)
        .from("erp_store_state")
        .delete()
        .eq("id", "default");
      if (!defErr) {
        cloudDeletedByTable.erp_store_state_default = 1;
      }
    } catch {
      // ignore
    }

    cloudDeletedTotal = Object.values(cloudDeletedByTable).reduce((sum, n) => sum + Number(n || 0), 0);
  }

  return {
    success: warnings.length === 0 || cloudDeletedTotal > 0 || localRemoved > 0,
    usedRpc,
    cutoffDate,
    localRemoved,
    localBytesBefore: bytesBefore,
    localBytesAfter,
    cloudDeletedTotal,
    cloudDeletedByTable,
    databaseMbAfter,
    warnings,
  };
}

/**
 * Generates a self-contained SQL script for Supabase SQL Editor that deletes old/bloated
 * rows and runs VACUUM (FULL, ANALYZE) to immediately shrink physical disk size.
 */
export function generateReclaimSpaceSql(options: {
  cutoffDate?: string;
  purgeAllShiftLogs?: boolean;
  purgeOldOrders?: boolean;
  purgeOldInventoryTx?: boolean;
  purgeOldJournals?: boolean;
  purgeOldStudioHistory?: boolean;
  purgeOldOrderFeedback?: boolean;
}): string {
  const cutoffDate = normalizeCleanupCutoffDate(options.cutoffDate);
  const cutoffIso = `${cutoffDate}T00:00:00Z`;
  const lines: string[] = [
    `-- ============================================================================`,
    `-- Dream Park / Restocash — Supabase Disk Space Reclamation & Cleanup Script`,
    `-- Cutoff date: ${cutoffDate} (preserves master data & records >= ${cutoffDate})`,
    `-- Paste into Supabase SQL Editor and click RUN`,
    `-- ============================================================================`,
    ``,
    `-- 1. Clean bloated & old shift_audit_logs`,
  ];

  if (options.purgeAllShiftLogs) {
    lines.push(`TRUNCATE TABLE public.shift_audit_logs;`);
  } else {
    lines.push(
      `DELETE FROM public.shift_audit_logs`,
      `WHERE shift_id = 'GLOBAL_USERS_DIRECTORY_SYNC_V1'`,
      `   OR shift_number = 'USERS_DIRECTORY_SYNC'`,
      `   OR cashier_name = 'UsersDirectorySync'`,
      `   OR (metadata IS NOT NULL AND metadata ? 'users')`,
      `   OR created_at < '${cutoffIso}';`,
    );
  }

  if (options.purgeOldOrders !== false) {
    lines.push(
      ``,
      `-- 2. Delete old orders prior to ${cutoffDate}`,
      `DELETE FROM public.orders WHERE created_at < '${cutoffIso}';`,
    );
  }

  if (options.purgeOldInventoryTx !== false) {
    lines.push(
      ``,
      `-- 3. Delete old inventory transactions prior to ${cutoffDate}`,
      `DELETE FROM public.inventory_transactions WHERE created_at < '${cutoffIso}';`,
    );
  }

  lines.push(
    ``,
    `-- 4. Clean optional operational tables & remove duplicate erp_store_state 'default' row`,
    `DO $$`,
    `BEGIN`,
  );

  if (options.purgeOldJournals !== false) {
    lines.push(
      `  IF to_regclass('public.journal_lines') IS NOT NULL AND to_regclass('public.journal_entries') IS NOT NULL THEN`,
      `    DELETE FROM public.journal_lines WHERE journal_entry_id IN (SELECT id FROM public.journal_entries WHERE created_at < '${cutoffIso}');`,
      `    DELETE FROM public.journal_entries WHERE created_at < '${cutoffIso}';`,
      `  END IF;`,
    );
  }

  if (options.purgeOldStudioHistory !== false) {
    lines.push(
      `  IF to_regclass('public.studio_history') IS NOT NULL THEN`,
      `    DELETE FROM public.studio_history WHERE id NOT IN (SELECT id FROM public.studio_history ORDER BY published_at DESC NULLS LAST, id DESC LIMIT 10);`,
      `  END IF;`,
    );
  }

  if (options.purgeOldOrderFeedback !== false) {
    lines.push(
      `  IF to_regclass('public.order_feedback') IS NOT NULL THEN`,
      `    DELETE FROM public.order_feedback WHERE created_at < '${cutoffIso}';`,
      `  END IF;`,
    );
  }

  lines.push(
    `  IF to_regclass('public.warehouse_transfers') IS NOT NULL THEN`,
    `    DELETE FROM public.warehouse_transfers WHERE created_at < '${cutoffIso}';`,
    `  END IF;`,
    `  IF to_regclass('public.erp_store_state') IS NOT NULL THEN`,
    `    DELETE FROM public.erp_store_state WHERE id = 'default';`,
    `  END IF;`,
    `END $$;`,
    ``,
    `-- 5. IMMEDIATELY reclaim physical disk space on PostgreSQL (fixes >0.5 GB limit)`,
    `VACUUM (FULL, ANALYZE) public.shift_audit_logs;`,
    `VACUUM (FULL, ANALYZE) public.erp_store_state;`,
    `VACUUM (FULL, ANALYZE) public.orders;`,
    `VACUUM (FULL, ANALYZE) public.inventory_transactions;`,
    ``,
    `-- 6. Show new database & top table sizes`,
    `SELECT`,
    `  pg_size_pretty(pg_database_size(current_database())) AS total_database_size,`,
    `  (SELECT pg_size_pretty(pg_total_relation_size('public.shift_audit_logs'))) AS shift_audit_logs_size,`,
    `  (SELECT pg_size_pretty(pg_total_relation_size('public.erp_store_state'))) AS erp_store_state_size,`,
    `  (SELECT pg_size_pretty(pg_total_relation_size('public.orders'))) AS orders_size;`,
  );

  return lines.join("\n");
}
