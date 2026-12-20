import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "@/shared/services/erpStore";
import {
  combineTreasuryTransactionsWithJournals,
  computeAnchoredTreasuryPeriodSummary,
} from "./treasuryReportReconciliation";

describe("Treasury Calculations & Reconciliation Integrity", () => {
  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    erpStore.state.journalEntries = [];
    erpStore.state.treasuryTransactions = [];
    erpStore.state.vouchers = [];
    erpStore.state.loans = [];
    erpStore.state.suppliers = [];
    erpStore.state.treasuries = [
      {
        id: "tr-usd",
        branch_id: "branch-1",
        name_ar: "خزينة الدولار",
        type: "cash",
        currency: "USD",
        account_code: "13010100",
        opening_balance: 0,
        balance: 0,
        available_balance: 0,
        is_open: true,
        status: "active",
        deleted: false,
      },
      {
        id: "tr-ssp",
        branch_id: "branch-1",
        name_ar: "خزينة الجنيه السوداني",
        type: "cash",
        currency: "SSP",
        account_code: "13010110",
        opening_balance: 0,
        balance: 0,
        available_balance: 0,
        is_open: true,
        status: "active",
        deleted: false,
      },
    ];
    erpStore.recalculateAccountBalances();
  });

  it("never routes employee advances/custodies (1501*, 1502*) or customer AR (1302*, 1303*) into cash/bank treasuries", () => {
    expect(erpStore.resolveTreasuryForAccount("15010100", "SSP", "سلفة محمد الشريف")).toBeUndefined();
    expect(erpStore.resolveTreasuryForAccount("15010110", "SSP", "عهدة احمد الشويخ")).toBeUndefined();
    expect(erpStore.resolveTreasuryForAccount("15010240", "SSP", "سلف عاملين اجمالى")).toBeUndefined();
    expect(erpStore.resolveTreasuryForAccount("15020100", "USD", "سالى عاطف FM")).toBeUndefined();
    expect(erpStore.resolveTreasuryForAccount("13020101", "SSP", "ذمم عملاء")).toBeUndefined();
    expect(erpStore.resolveTreasuryForAccount("13030100", "SSP", "شيكات تحت التحصيل")).toBeUndefined();

    // Direct treasury account codes MUST still resolve accurately
    expect(erpStore.resolveTreasuryForAccount("13010100", "USD", "خزينة الدولار")?.id).toBe("tr-usd");
    expect(erpStore.resolveTreasuryForAccount("13010110", "SSP", "خزينة الجنيه السوداني")?.id).toBe("tr-ssp");
  });

  it("keeps SSP treasury balance equal to net inflow - outflow across receipts, expenses, advances, and voids", () => {
    // 1. Receipt 14,496,803 SSP
    erpStore.createVoucher("receipt", "إيرادات تشغيلية", 14_496_803, "tr-ssp", "تحصيل إجمالي SSP", "الإدارة", undefined, "SSP", 6000, "420101");
    // 2. Payment 8,631,006 SSP
    erpStore.createVoucher("payment", "مصروفات عامة", 8_631_006, "tr-ssp", "مصروفات تشغيل SSP", "الإدارة", undefined, "SSP", 6000, "510101");
    // 3. Employee advance payment 10,000 SSP hitting 15010240 (must NOT cancel out treasury outflow!)
    erpStore.createVoucher("payment", "سلف", 10_000, "tr-ssp", "سلفه اندرو مساعد الشيف", "الإدارة", undefined, "SSP", 6000, "15010240");
    // 4. Another employee advance payment 100,000 SSP hitting 15010110
    erpStore.createVoucher("payment", "سلف وقروض الموظفين", 100_000, "tr-ssp", "سلفة لاستاذ جمال", "الإدارة", undefined, "SSP", 6000, "15010110");
    // 5. Same-day payment voucher 1,000 SSP created & voided -> net impact MUST be 0
    const voidTarget = erpStore.createVoucher("payment", "مصروفات", 1_000, "tr-ssp", "سند سيتم حذفه", "الإدارة", undefined, "SSP", 6000, "510101");
    erpStore.revertVoucher(voidTarget.id, "حذف السند (Void) في نفس يوم الحركة");

    erpStore.recalculateAccountBalances();

    const sspTr = erpStore.state.treasuries.find((t) => t.id === "tr-ssp")!;
    const usdTr = erpStore.state.treasuries.find((t) => t.id === "tr-usd")!;

    const expectedSspNet = 14_496_803 - 8_631_006 - 10_000 - 100_000;
    expect(sspTr.balance).toBe(expectedSspNet);
    expect(usdTr.balance).toBe(0);

    const combined = combineTreasuryTransactionsWithJournals({
      baseTransactions: erpStore.state.treasuryTransactions,
      journalEntries: erpStore.state.journalEntries,
      treasuries: erpStore.state.treasuries,
      vouchers: erpStore.state.vouchers,
    });

    const summary = computeAnchoredTreasuryPeriodSummary({
      treasury: sspTr,
      allTransactions: combined,
      startLimitMs: null,
      endLimitMs: null,
      convertAmount: (amt, from, to) => erpStore.convertAmountBetweenCurrencies(amt, from, to),
    });

    // Opening balance must be 0 (never drifted to a huge negative figure)
    expect(summary.openingBalance).toBe(0);
    expect(summary.totalInflow).toBe(14_496_803 + 1_000);
    expect(summary.totalOutflow).toBe(8_631_006 + 10_000 + 100_000 + 1_000);
    expect(summary.netMovement).toBe(expectedSspNet);
    expect(summary.closingBalance).toBe(expectedSspNet);
    expect(summary.currentLiveBalance).toBe(expectedSspNet);
  });

  it("does NOT double-post journal entries on employee loans, supplier payments, or mall payments", () => {
    // Seed SSP opening balance
    erpStore.depositToTreasury("tr-ssp", 500_000, "SSP", "تمويل افتتاحي");
    expect(erpStore.state.treasuries.find((t) => t.id === "tr-ssp")!.balance).toBe(500_000);

    // Employee loan (100,000 SSP)
    erpStore.state.employees = [
      { id: "emp-1", name: "جمال", salary: 200_000, role: "موظف", branch_id: "branch-1" } as any,
    ];
    erpStore.addLoan("emp-1", 100_000, "SSP", 1, "سلفة نقدية", "tr-ssp");
    expect(erpStore.state.treasuries.find((t) => t.id === "tr-ssp")!.balance).toBe(400_000);

    // Supplier payment (50,000 SSP)
    erpStore.state.suppliers = [
      { id: "sup-1", name_ar: "مورد اختبار", balance: 50_000, account_code: "24010001", currency: "SSP", deleted: false } as any,
    ];
    erpStore.recordSupplierTransaction({
      supplier_id: "sup-1",
      type: "payment",
      amount: 50_000,
      currency: "SSP",
      treasury_id: "tr-ssp",
      note: "سداد مورد",
    });
    expect(erpStore.state.treasuries.find((t) => t.id === "tr-ssp")!.balance).toBe(350_000);

    // Mall garden revenue (+20,000 SSP) & expense (-15,000 SSP)
    erpStore.addMallGardenRevenue({
      description: "تذاكر حديقة",
      amount: 20_000,
      treasury_id: "tr-ssp",
      category: "garden_ticket",
    });
    erpStore.addMallGardenExpense({
      title: "نظافة",
      amount: 15_000,
      treasury_id: "tr-ssp",
    });

    erpStore.recalculateAccountBalances();
    expect(erpStore.state.treasuries.find((t) => t.id === "tr-ssp")!.balance).toBe(355_000);
    // USD treasury must never be polluted by SSP loans (15010240)
    expect(erpStore.state.treasuries.find((t) => t.id === "tr-usd")!.balance).toBe(0);
  });

  it("matches strictly by voucher journal_entry_id/reference on revertVoucher so same-day vouchers never reverse the wrong entry", () => {
    const bigVoucher = erpStore.createVoucher("receipt", "إيراد", 500_000, "tr-ssp", "سند كبير", "الإدارة", undefined, "SSP", 6000, "420101");
    const smallVoucher = erpStore.createVoucher("payment", "مصروف", 1_000, "tr-ssp", "سند صغير", "الإدارة", undefined, "SSP", 6000, "510101");
    // Simulate a voucher missing journal_entry_id/journal_reference — must NOT collide with bigVoucher's timestamp prefix!
    const storedBig = erpStore.state.vouchers.find((v) => v.id === bigVoucher.id)!;
    const storedSmall = erpStore.state.vouchers.find((v) => v.id === smallVoucher.id)!;
    expect(storedBig.id.substring(4, 9)).toBe(storedSmall.id.substring(4, 9));

    erpStore.revertVoucher(smallVoucher.id, "إلغاء السند الصغير فقط");
    erpStore.recalculateAccountBalances();

    expect(erpStore.state.treasuries.find((t) => t.id === "tr-ssp")!.balance).toBe(500_000);
  });

  it("converts mixed-currency transactions accurately inside computeAnchoredTreasuryPeriodSummary", () => {
    erpStore.state.exchangeRates = { USD: 1, EGP: 50, SSP: 100 };
    const tr = {
      id: "tr-ssp",
      name_ar: "خزينة سوداني",
      type: "cash" as const,
      currency: "SSP",
      balance: 20_000,
      is_open: true,
    } as any;

    const summary = computeAnchoredTreasuryPeriodSummary({
      treasury: tr,
      allTransactions: [
        {
          id: "t1",
          branch_id: "branch-1",
          treasury_id: "tr-ssp",
          type: "deposit",
          amount: 100,
          currency: "USD",
          payment_method: "cash",
          note: "إيداع دولار",
          created_at: "2026-12-20T10:00:00Z",
        },
        {
          id: "t2",
          branch_id: "branch-1",
          treasury_id: "tr-ssp",
          type: "deposit",
          amount: 10_000,
          currency: "SSP",
          payment_method: "cash",
          note: "إيداع سوداني",
          created_at: "2026-12-20T11:00:00Z",
        },
      ],
      startLimitMs: null,
      endLimitMs: null,
      convertAmount: (amt, from, to) => erpStore.convertAmountBetweenCurrencies(amt, from, to),
    });

    expect(summary.totalInflow).toBe(20_000);
    expect(summary.openingBalance).toBe(0);
    expect(summary.closingBalance).toBe(20_000);
  });
});
