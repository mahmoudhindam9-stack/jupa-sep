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

  it("imports all 2026 SSP movements unlinked from GL with exact Excel closing balance of 20,000 SSP", () => {
    const stateBefore = erpStore.getState();
    const journalsBefore = stateBefore.journalEntries.length;
    const sspAccBefore = Number(
      stateBefore.accounts.find((a) => a.code === "13010110")?.balance || 0,
    );

    const res1 = erpStore.importSspTreasury2026Movements();
    expect(res1.applied).toBe(true);
    expect(res1.insertedCount).toBe(SSP_TREASURY_2026_IMPORT_ROWS.length);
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

    // Every imported row is unlinked, SSP, valid 2026 date, no account_code
    const imported = stateAfter.treasuryTransactions.filter(
      (tx) => tx.import_batch === SSP_TREASURY_2026_IMPORT_BATCH,
    );
    expect(imported.length).toBe(SSP_TREASURY_2026_IMPORT_ROWS.length);
    for (const tx of imported) {
      expect(tx.unlinked_to_gl).toBe(true);
      expect(tx.currency).toBe("SSP");
      expect((tx as any).account_code).toBeUndefined();
      expect(tx.date).toMatch(/^2026-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T/);
    }

    // Verify key inferred/corrected dates
    const byId = new Map<string, TreasuryTransaction>(
      imported.map((tx: TreasuryTransaction) => [tx.id, tx]),
    );
    expect(byId.get("tx-ssp26-L1042-out")?.date?.slice(0, 10)).toBe("2026-05-07");
    expect(byId.get("tx-ssp26-L1143-out")?.date?.slice(0, 10)).toBe("2026-05-18");
    expect(byId.get("tx-ssp26-L2383-out")?.date?.slice(0, 10)).toBe("2026-09-25");
    expect(byId.get("tx-ssp26-L2707-out")?.date?.slice(0, 10)).toBe("2026-10-30");
    expect(byId.get("tx-ssp26-L3242-out")?.date?.slice(0, 10)).toBe("2026-12-17");
    expect(byId.get("tx-ssp26-L5087-out")?.date?.slice(0, 10)).toBe("2026-12-22");

    // Treasury balance and report reconciliation both equal 20,000 SSP with zero diff
    const sspTr = erpStore.getTreasuries().find((t) => t.id === "tr-oracle-13010110")!;
    expect(sspTr.balance).toBe(20000);
    expect(sspTr.available_balance).toBe(20000);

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
    expect(summary.totalInflow).toBe(698241148);
    expect(summary.totalOutflow).toBe(698221148);
    expect(summary.closingBalance).toBe(20000);
    expect(summary.reconciliationDiff).toBe(0);
    expect(summary.isReconciled).toBe(true);

    // Idempotent second run
    expect(erpStore.hasSspTreasury2026Import()).toBe(true);
    const res2 = erpStore.importSspTreasury2026Movements();
    expect(res2.applied).toBe(false);
    expect(res2.insertedCount).toBe(0);
    expect(res2.skippedExistingCount).toBe(SSP_TREASURY_2026_IMPORT_ROWS.length);
    expect(sspTr.balance).toBe(20000);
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
});
