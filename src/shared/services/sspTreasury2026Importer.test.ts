import { describe, expect, it, beforeEach } from "vitest";
import { erpStore } from "./erpStore";
import {
  SSP_TREASURY_2026_EXPECTED_CLOSING,
  SSP_TREASURY_2026_EXPECTED_TOTAL_IN,
  SSP_TREASURY_2026_EXPECTED_TOTAL_OUT,
  SSP_TREASURY_2026_IMPORT_BATCH,
  SSP_TREASURY_2026_IMPORT_ROWS,
} from "@/shared/data/sspTreasury2026Import";
import {
  combineTreasuryTransactionsWithJournals,
  computeAnchoredTreasuryPeriodSummary,
} from "@/shared/utils/treasuryReportReconciliation";
import {
  buildHalfA4ReservationReceiptHtml,
  buildHalfA4VoucherHtml,
} from "@/shared/utils/printAccountingDocument";
import { printerService } from "./printerService";

import type { TreasuryTransaction } from "./erpTypes";

describe("SSP 2026 unlinked treasury import, active treasury count, and A5 vouchers", () => {
  beforeEach(() => {
    localStorage.clear();
    const state = erpStore.getState();
    state.treasuryTransactions = [];
    state.journalEntries = [];
    state.vouchers = [];
    state.treasuries = state.treasuries.filter(
      (t: any) => t && !String(t.id || "").startsWith("tr-legacy-"),
    );
    state.treasuries.forEach((t: any) => {
      t.opening_balance = 0;
      t.balance = 0;
      t.available_balance = 0;
      t.deleted = false;
    });
    erpStore.recalculateAccountBalances();
  });

  it("stores all 2026 SSP movements as read-only historical reference records without altering live balances or syncing 3,289 rows", () => {
    const stateBefore = erpStore.getState();
    const journalsBefore = stateBefore.journalEntries.length;
    const sspAccBefore = Number(
      stateBefore.accounts.find((a) => a.code === "13010110")?.balance || 0,
    );

    // Seed a live current-week unlinked movement to prove it is preserved and still affects live balance
    stateBefore.treasuryTransactions.push({
      id: "tx-live-current-week-ssp",
      branch_id: "branch-1",
      treasury_id: "tr-oracle-13010110",
      type: "deposit",
      amount: 15000,
      currency: "SSP",
      payment_method: "cash",
      note: "حركة أسبوع حالي حية",
      date: "2026-12-23T12:00:00",
      created_at: "2026-12-23T12:00:00",
      unlinked_to_gl: true,
    } as TreasuryTransaction);

    // Simulate a legacy already-merged SSP 2026 row missing the new reference-only flags
    stateBefore.treasuryTransactions.push({
      id: "tx-ssp26-L1042-out",
      branch_id: "branch-1",
      treasury_id: "tr-oracle-13010110",
      type: "expense",
      amount: 999999,
      currency: "SSP",
      payment_method: "cash",
      note: "legacy pre-fix row",
      date: "2026-05-07T00:00:00",
      created_at: "2026-05-07T00:00:00",
      unlinked_to_gl: true,
      import_batch: SSP_TREASURY_2026_IMPORT_BATCH,
    } as TreasuryTransaction);

    const res1 = erpStore.importSspTreasury2026Movements();
    expect(res1.applied).toBe(true);
    expect(res1.insertedCount).toBe(SSP_TREASURY_2026_IMPORT_ROWS.length - 1);
    expect(res1.totalIn).toBe(SSP_TREASURY_2026_EXPECTED_TOTAL_IN);
    expect(res1.totalOut).toBe(SSP_TREASURY_2026_EXPECTED_TOTAL_OUT);
    expect(res1.netBalanceDelta).toBe(SSP_TREASURY_2026_EXPECTED_CLOSING);
    expect(res1.closingBalanceMatchesSheet).toBe(true);

    const stateAfter = erpStore.getState();
    // Zero journal entries created and GL account balance untouched
    expect(stateAfter.journalEntries.length).toBe(journalsBefore);
    const sspAccAfter = Number(
      stateAfter.accounts.find((a) => a.code === "13010110")?.balance || 0,
    );
    expect(sspAccAfter).toBe(sspAccBefore);

    // Live current-week row is untouched
    expect(
      stateAfter.treasuryTransactions.some((tx) => tx.id === "tx-live-current-week-ssp"),
    ).toBe(true);

    // Every imported row is strictly reference-only (zero balance impact)
    const imported = stateAfter.treasuryTransactions.filter(
      (tx) => tx.import_batch === SSP_TREASURY_2026_IMPORT_BATCH,
    );
    expect(imported.length).toBe(SSP_TREASURY_2026_IMPORT_ROWS.length);
    for (const tx of imported) {
      expect(tx.unlinked_to_gl).toBe(true);
      expect(tx.is_historical_reference).toBe(true);
      expect(tx.affects_balance).toBe(false);
      expect(tx.currency).toBe("SSP");
      expect((tx as any).account_code).toBeUndefined();
      expect(tx.date).toMatch(/^2026-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T/);
    }

    // Live balance reflects ONLY the live current-week movement (15,000 SSP), NOT doubled by the 2026 sheet
    const sspTr = erpStore.getTreasuries().find((t) => t.id === "tr-oracle-13010110")!;
    expect(sspTr.balance).toBe(15000);
    expect(sspTr.available_balance).toBe(15000);

    const combined = combineTreasuryTransactionsWithJournals({
      baseTransactions: stateAfter.treasuryTransactions,
      journalEntries: stateAfter.journalEntries,
      treasuries: erpStore.getTreasuries(),
      vouchers: stateAfter.vouchers,
    });
    const summary = computeAnchoredTreasuryPeriodSummary({
      treasury: sspTr,
      allTransactions: combined,
      startLimitMs: null,
      endLimitMs: null,
    });
    expect(summary.totalInflow).toBe(15000);
    expect(summary.totalOutflow).toBe(0);
    expect(summary.closingBalance).toBe(15000);
    expect(summary.reconciliationDiff).toBe(0);
    expect(summary.isReconciled).toBe(true);

    // Idempotent second run
    expect(erpStore.hasSspTreasury2026Import()).toBe(true);
    const res2 = erpStore.importSspTreasury2026Movements();
    expect(res2.applied).toBe(false);
    expect(res2.insertedCount).toBe(0);
    expect(res2.skippedExistingCount).toBe(SSP_TREASURY_2026_IMPORT_ROWS.length);
    expect(sspTr.balance).toBe(15000);
  });

  it("excludes soft-deleted and tombstoned treasuries from getTreasuries count", () => {
    const state = erpStore.getState();
    const baseCount = erpStore.getTreasuries().length;
    expect(baseCount).toBe(2);

    // Simulate 25 archived/deleted legacy treasuries stored alongside the 2 active treasuries
    for (let i = 0; i < 25; i++) {
      state.treasuries.push({
        id: `tr-legacy-${i}`,
        branch_id: "branch-1",
        name_ar: `خزينة قديمة ${i}`,
        type: "cash",
        currency: "USD",
        balance: 0,
        is_open: false,
        deleted: true,
      } as any);
    }

    expect(state.treasuries.length).toBe(27);
    expect(erpStore.getTreasuries().length).toBe(2);
  });

  it("formats all vouchers for A5 landscape with enlarged readable fonts", () => {
    const voucher = buildHalfA4VoucherHtml({
      voucherType: "receipt",
      title: "سند قبض #1",
      entityTitle: "Dream Park",
      documentNo: "1",
      dateText: "2026-12-23",
      amount: 50000,
      currency: "SSP",
      treasuryName: "خزينة بالسوداني",
      accountName: "إيرادات",
      category: "إيراد",
      description: "تحصيل نقدي",
    });
    expect(voucher).toContain("size: A5 landscape;");
    expect(voucher).toContain("font-size: 28px;");
    expect(voucher).toContain("min-height: 136mm;");

    const resReceipt = buildHalfA4ReservationReceiptHtml({
      referenceNumber: "RES-1",
      customerName: "عميل",
      customerPhone: "0900000000",
      currency: "USD",
      treasuryName: "خزينة بالدولار",
      totalAmount: 100,
      parkAmount: 50,
      restaurantAmount: 50,
      startDatetime: "2026-12-23T10:00",
      endDatetime: "2026-12-23T18:00",
      lang: "ar",
    });
    expect(resReceipt).toContain("size: A5 landscape;");
    expect(resReceipt).toContain("font-size: 26px;");

    const posReceipt = printerService.buildHalfA4ReceiptHtml({
      orderNumber: "100",
      storeName: "Dream Park",
      date: "2026-12-23",
      items: [{ name: "Ticket", quantity: 2, price: 10 }],
      subtotal: 20,
      total: 20,
      currency: "USD",
    });
    expect(posReceipt).toContain("size: A5 landscape;");
    expect(posReceipt).toContain("font-size: 22px;");
  });

  it("excludes static 2026 historical reference rows from incremental sync diffs and outbox", async () => {
    const {
      CENTRAL_SYNC_OUTBOX_KEY,
      computeIncrementalChanges,
      getOutboxChanges,
      markSnapshotBaselineSynced,
    } = await import("./centralSyncClient");

    const baseSnapshot = { treasuryTransactions: [] as TreasuryTransaction[] };
    markSnapshotBaselineSynced(baseSnapshot);

    const liveTx: TreasuryTransaction = {
      id: "tx-live-sync-test",
      branch_id: "branch-1",
      treasury_id: "tr-oracle-13010110",
      type: "deposit",
      amount: 5000,
      currency: "SSP",
      payment_method: "cash",
      note: "live tx",
      created_at: "2026-12-23T12:00:00Z",
    };
    const historicalTx: TreasuryTransaction = {
      id: "tx-ssp26-L1-in",
      branch_id: "branch-1",
      treasury_id: "tr-oracle-13010110",
      type: "deposit",
      amount: 100000,
      currency: "SSP",
      payment_method: "cash",
      note: "historical sheet row",
      created_at: "2026-01-01T00:00:00Z",
      import_batch: SSP_TREASURY_2026_IMPORT_BATCH,
      unlinked_to_gl: true,
    };

    const changes = computeIncrementalChanges(
      { treasuryTransactions: [liveTx, historicalTx] },
      "dev-test-1",
    );
    expect(changes.length).toBe(1);
    expect(changes[0]?.entityId).toBe("tx-live-sync-test");

    localStorage.setItem(
      CENTRAL_SYNC_OUTBOX_KEY,
      JSON.stringify([
        {
          changeId: "chg-live",
          deviceId: "dev-test-1",
          entityType: "treasuryTransactions",
          entityId: liveTx.id,
          operation: "upsert",
          payload: liveTx,
          timestamp: "2026-12-23T12:00:00Z",
        },
        {
          changeId: "chg-hist",
          deviceId: "dev-test-1",
          entityType: "treasuryTransactions",
          entityId: historicalTx.id,
          operation: "upsert",
          payload: historicalTx,
          timestamp: "2026-12-23T12:00:00Z",
        },
      ]),
    );
    const outbox = getOutboxChanges();
    expect(outbox.map((c) => c.changeId)).toEqual(["chg-live"]);
  });
});
