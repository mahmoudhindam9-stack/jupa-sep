import { describe, expect, it, beforeEach } from "vitest";
import { erpStore } from "./erpStore";
import {
  USD_TREASURY_2026_EXPECTED_CLOSING,
  USD_TREASURY_2026_EXPECTED_TOTAL_IN,
  USD_TREASURY_2026_EXPECTED_TOTAL_OUT,
  USD_TREASURY_2026_IMPORT_BATCH,
  USD_TREASURY_2026_IMPORT_ROWS,
  USD_TREASURY_2026_SHEET_HEADER_CELL,
} from "@/shared/data/usdTreasury2026Import";
import {
  combineTreasuryTransactionsWithJournals,
  computeAnchoredTreasuryPeriodSummary,
} from "@/shared/utils/treasuryReportReconciliation";
import type { TreasuryTransaction } from "./erpTypes";

describe("USD 2026 unlinked treasury import", () => {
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

  it("stores all 701 non-zero 2026 USD movements as read-only historical reference records without altering live balances", () => {
    const stateBefore = erpStore.getState();
    const journalsBefore = stateBefore.journalEntries.length;
    const usdAccBefore = Number(
      stateBefore.accounts.find((a) => a.code === "13010100")?.balance || 0,
    );

    // Seed a live current-week movement to verify it stays intact and drives live balance
    stateBefore.treasuryTransactions.push({
      id: "tx-live-current-week-usd",
      branch_id: "branch-1",
      treasury_id: "tr-oracle-13010100",
      type: "deposit",
      amount: 501,
      currency: "USD",
      payment_method: "cash",
      note: "رصيد أسبوع حالي حي",
      date: "2026-12-23T12:00:00",
      created_at: "2026-12-23T12:00:00",
      unlinked_to_gl: true,
    } as TreasuryTransaction);

    const res1 = erpStore.importUsdTreasury2026Movements();
    expect(res1.applied).toBe(true);
    expect(res1.insertedCount).toBe(701);
    expect(res1.insertedCount).toBe(USD_TREASURY_2026_IMPORT_ROWS.length);
    expect(res1.totalIn).toBeCloseTo(USD_TREASURY_2026_EXPECTED_TOTAL_IN, 6);
    expect(res1.totalOut).toBeCloseTo(USD_TREASURY_2026_EXPECTED_TOTAL_OUT, 6);
    expect(res1.netBalanceDelta).toBeCloseTo(USD_TREASURY_2026_EXPECTED_CLOSING, 6);
    expect(res1.closingBalanceMatchesRows).toBe(true);
    expect(res1.sheetHeaderCell).toBe(USD_TREASURY_2026_SHEET_HEADER_CELL);

    const stateAfter = erpStore.getState();
    // Zero journal entries created and GL account balance untouched
    expect(stateAfter.journalEntries.length).toBe(journalsBefore);
    const usdAccAfter = Number(
      stateAfter.accounts.find((a) => a.code === "13010100")?.balance || 0,
    );
    expect(usdAccAfter).toBe(usdAccBefore);

    const imported = stateAfter.treasuryTransactions.filter(
      (tx) => tx.import_batch === USD_TREASURY_2026_IMPORT_BATCH,
    );
    expect(imported.length).toBe(701);

    for (const tx of imported) {
      expect(tx.unlinked_to_gl).toBe(true);
      expect(tx.is_historical_reference).toBe(true);
      expect(tx.affects_balance).toBe(false);
      expect(tx.currency).toBe("USD");
      expect((tx as any).account_code).toBeUndefined();
      expect(tx.date).toMatch(/^2026-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T/);
    }

    const byId = new Map<string, TreasuryTransaction>(
      imported.map((tx: TreasuryTransaction) => [tx.id, tx]),
    );
    // Bad date 1/28/1900 inferred to 2026-08-28
    expect(byId.get("tx-usd26-L518-out")?.date?.slice(0, 10)).toBe("2026-08-28");
    expect(byId.get("tx-usd26-L518-out")?.amount).toBe(950);
    // Zero-amount rows skipped
    expect(byId.get("tx-usd26-L489-out")).toBeUndefined();
    expect(byId.get("tx-usd26-L544-out")).toBeUndefined();
    // Sub-cent row preserved accurately
    expect(byId.get("tx-usd26-L640-in")?.amount).toBeCloseTo(4971.051951, 6);

    // Live balance reflects ONLY the live current-week movement (501 USD), NOT inflated by 2026 sheet rows
    const usdTr = erpStore.getTreasuries().find((t) => t.id === "tr-oracle-13010100")!;
    expect(usdTr.balance).toBeCloseTo(501, 2);
    expect(usdTr.available_balance).toBeCloseTo(501, 2);

    const combined = combineTreasuryTransactionsWithJournals({
      baseTransactions: stateAfter.treasuryTransactions,
      journalEntries: stateAfter.journalEntries,
      treasuries: erpStore.getTreasuries(),
      vouchers: stateAfter.vouchers,
    });
    const summary = computeAnchoredTreasuryPeriodSummary({
      treasury: usdTr,
      allTransactions: combined,
      startLimitMs: null,
      endLimitMs: null,
    });
    expect(summary.totalInflow).toBeCloseTo(501, 2);
    expect(summary.totalOutflow).toBe(0);
    expect(summary.closingBalance).toBeCloseTo(501, 2);
    expect(Math.abs(summary.reconciliationDiff)).toBeLessThan(0.01);
    expect(summary.isReconciled).toBe(true);

    // Idempotent second run
    expect(erpStore.hasUsdTreasury2026Import()).toBe(true);
    const res2 = erpStore.importUsdTreasury2026Movements();
    expect(res2.applied).toBe(false);
    expect(res2.insertedCount).toBe(0);
    expect(res2.skippedExistingCount).toBe(701);
    expect(usdTr.balance).toBeCloseTo(501, 2);
  });
});
