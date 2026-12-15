import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";
import { buildCompactErpPayload } from "./appSync";
import {
  analyzeLocalErpStateSize,
  compactLocalErpState,
  formatBytesReadable,
  generateReclaimSpaceSql,
  normalizeCleanupCutoffDate,
} from "./databaseMaintenanceService";

describe("databaseMaintenanceService & egress compaction", () => {
  beforeEach(() => {
    window.localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
  });

  it("normalizes cutoff dates and formats byte sizes cleanly", () => {
    expect(normalizeCleanupCutoffDate("2026-12-04")).toBe("2026-12-04");
    expect(normalizeCleanupCutoffDate("invalid")).toBe("2026-12-04");
    expect(formatBytesReadable(512)).toBe("512 B");
    expect(formatBytesReadable(2048)).toBe("2.0 KB");
    expect(formatBytesReadable(2 * 1024 * 1024)).toBe("2.00 MB");
  });

  it("generates VACUUM FULL reclamation SQL targeting shift_audit_logs bloat, old operational rows, and duplicate default state", () => {
    const sql = generateReclaimSpaceSql({
      cutoffDate: "2026-12-04",
      purgeAllShiftLogs: false,
      purgeOldOrders: true,
      purgeOldInventoryTx: true,
      purgeOldJournals: true,
      purgeOldStudioHistory: true,
      purgeOldOrderFeedback: true,
    });

    expect(sql).toContain("GLOBAL_USERS_DIRECTORY_SYNC_V1");
    expect(sql).toContain("created_at < '2026-12-04T00:00:00Z'");
    expect(sql).toContain("WHERE journal_entry_id IN");
    expect(sql).not.toContain("WHERE entry_id IN");
    expect(sql).toContain("ORDER BY published_at DESC NULLS LAST");
    expect(sql).toContain("DELETE FROM public.erp_store_state WHERE id = 'default'");
    expect(sql).toContain("VACUUM (FULL, ANALYZE) public.shift_audit_logs");
    expect(sql).toContain("VACUUM (FULL, ANALYZE) public.erp_store_state");
    expect(sql).not.toContain("BEGIN;\n");

    const truncateSql = generateReclaimSpaceSql({
      cutoffDate: "2026-12-04",
      purgeAllShiftLogs: true,
    });
    expect(truncateSql).toContain("TRUNCATE TABLE public.shift_audit_logs;");
  });

  it("compacts old local ERP records and trims oversized log arrays while preserving recent records", () => {
    const oldAuditLogs = Array.from({ length: 140 }, (_, idx) => ({
      id: `audit-${idx}`,
      actionType: "INFO",
      timestamp: idx < 20 ? "2026-12-10T10:00:00.000Z" : "2026-11-15T10:00:00.000Z",
      details: `entry-${idx}`,
    }));
    const mixedAuditLogs = [
      ...Array.from({ length: 120 }, (_, idx) => ({
        id: `recent-audit-${idx}`,
        actionType: "INFO",
        timestamp: "2026-12-10T10:00:00.000Z",
        details: `recent-${idx}`,
      })),
      ...oldAuditLogs,
    ];

    (erpStore.state as any).auditLogs = mixedAuditLogs;
    (erpStore.state as any).vouchers = [
      { id: "v-old", date: "2026-11-20", amount: 500 },
      { id: "v-new", date: "2026-12-08", amount: 900 },
    ];
    (erpStore.state as any).gateScanLogs = Array.from({ length: 160 }, (_, idx) => ({
      id: `gate-${idx}`,
      scanned_at: "2026-12-10T10:00:00.000Z",
    }));

    const analysisBefore = analyzeLocalErpStateSize();
    expect(analysisBefore.totalBytes).toBeGreaterThan(0);

    const compacted = compactLocalErpState("2026-12-04");
    expect(compacted.removed).toBeGreaterThan(100);
    expect(compacted.bytesAfter).toBeLessThan(compacted.bytesBefore);
    expect((erpStore.state as any).vouchers.map((v: any) => v.id)).toEqual(["v-new"]);
    expect((erpStore.state as any).auditLogs.length).toBeLessThanOrEqual(100);
    expect((erpStore.state as any).gateScanLogs.length).toBeLessThanOrEqual(100);
  });

  it("caps compact sync payload log arrays to keep Supabase erp_store_state small", () => {
    (erpStore.state as any).auditLogs = Array.from({ length: 250 }, (_, i) => ({
      id: `a-${i}`,
      timestamp: "2026-12-10T00:00:00Z",
    }));
    (erpStore.state as any).gateScanLogs = Array.from({ length: 250 }, (_, i) => ({
      id: `g-${i}`,
      scanned_at: "2026-12-10T00:00:00Z",
    }));
    const payload = buildCompactErpPayload();
    expect(payload.auditLogs.length).toBe(150);
    expect(payload.gateScanLogs.length).toBe(150);
  });
});
