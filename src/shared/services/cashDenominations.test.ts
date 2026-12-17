import { describe, it, expect, beforeEach } from "vitest";
import {
  CASH_BUNDLE_SIZE,
  CASH_DENOMINATIONS,
  calculateCashTargetVariance,
  getDenominationBreakdown,
  suggestDenominationsForAmount,
} from "../utils/cashDenominations";
import { erpStore } from "./erpStore";
import { getDefaultPermissionsForRole } from "./userAuthorization";

function loginAsManager() {
  const managerUser = {
    id: "usr-mgr-denom-1",
    username: "manager_denom",
    full_name: "مدير مالي",
    role: "manager",
    permissions: getDefaultPermissionsForRole("manager"),
    is_active: true,
  };
  localStorage.setItem("local_system_users", JSON.stringify([managerUser]));
  localStorage.setItem("restocash_auth_user", managerUser.username);
  localStorage.setItem("restocash_user_role", "manager");
  erpStore.setCurrentUser(managerUser.username);
}

describe("Cash Denominations & 100-Bill Bundle Counter + Treasury/Voucher Sync", () => {
  beforeEach(() => {
    localStorage.clear();
    loginAsManager();
    const state = erpStore.getState();
    state.vouchers = [];
    state.treasuryTransactions = [];
    state.journalEntries = [];
    state.deletedEntities = {};
    state.treasuries = [
      {
        id: "tr-ssp-main",
        name_ar: "الخزينة الرئيسية - سوداني",
        type: "cash",
        currency: "SSP",
        balance: 0,
        opening_balance: 0,
        available_balance: 0,
        is_open: true,
        linked_account_id: "13010100",
        account_code: "13010100",
      },
    ];
    erpStore.saveState();
  });

  it("supports exact 1000/500/100/50/20/10/5/1 denominations and groups every 100 bills into 1 bundle", () => {
    expect([...CASH_DENOMINATIONS]).toEqual([1000, 500, 100, 50, 20, 10, 5, 1]);
    expect(CASH_BUNDLE_SIZE).toBe(100);

    const summary = getDenominationBreakdown({
      "1000": 250, // 2 bundles + 50 loose = 250,000
      "500": 120,  // 1 bundle + 20 loose = 60,000
      "100": 100,  // 1 bundle + 0 loose = 10,000
      "50": 5,     // 250
      "20": 2,     // 40
      "10": 1,     // 10
      "5": 3,      // 15
      "1": 4,      // 4
    });

    expect(summary.totalBundles).toBe(4);
    expect(summary.totalLoose).toBe(85);
    expect(summary.totalBills).toBe(485);
    expect(summary.totalAmount).toBe(320319);

    const row1000 = summary.rows.find((r) => r.denomination === 1000)!;
    expect(row1000.bundles).toBe(2);
    expect(row1000.loose).toBe(50);
    expect(row1000.subtotal).toBe(250000);
  });

  it("computes exact match, shortage, and surplus against target amount", () => {
    expect(calculateCashTargetVariance(50000, 50000)).toMatchObject({
      status: "match",
      shortageAmount: 0,
      surplusAmount: 0,
      difference: 0,
    });

    expect(calculateCashTargetVariance(47500, 50000)).toMatchObject({
      status: "shortage",
      shortageAmount: 2500,
      surplusAmount: 0,
      difference: -2500,
    });

    expect(calculateCashTargetVariance(53200, 50000)).toMatchObject({
      status: "surplus",
      shortageAmount: 0,
      surplusAmount: 3200,
      difference: 3200,
    });

    const suggested = suggestDenominationsForAmount(1686);
    expect(suggested).toEqual({
      "1000": 1,
      "500": 1,
      "100": 1,
      "50": 1,
      "20": 1,
      "10": 1,
      "5": 1,
      "1": 1,
    });
  });

  it("syncs treasury bill inventory across setTreasuryDenominations, receipt/payment vouchers, edit, and revert/void", () => {
    // 1. Set initial inventory via setTreasuryDenominations with syncBalance: true
    erpStore.setTreasuryDenominations(
      "tr-ssp-main",
      "SSP",
      { "1000": 10, "500": 4, "100": 5 },
      { syncBalance: true },
    );

    let treasury = erpStore.getState().treasuries.find((t) => t.id === "tr-ssp-main")!;
    expect(treasury.balance).toBe(12500);
    expect(erpStore.getTreasuryDenominations("tr-ssp-main", "SSP")).toMatchObject({
      "1000": 10,
      "500": 4,
      "100": 5,
    });

    // 2. Receipt voucher adds received bills to treasury
    const receipt = erpStore.createVoucher(
      "receipt",
      "إيراد مبيعات",
      3500,
      "tr-ssp-main",
      "قبض نقدي بالفئات",
      "المطعم (Restaurant)",
      undefined,
      "SSP",
      1500,
      "43010000",
      {
        cash_denominations: { "1000": 2, "500": 3 },
      },
    );

    expect(erpStore.getTreasuryDenominations("tr-ssp-main", "SSP")).toMatchObject({
      "1000": 12,
      "500": 7,
      "100": 5,
    });
    expect(erpStore.getState().treasuries.find((t) => t.id === "tr-ssp-main")!.balance).toBe(16000);

    // 3. Payment voucher subtracts disbursed bills from treasury
    const payment = erpStore.createVoucher(
      "payment",
      "مصروفات نثرية وإدارية",
      2300,
      "tr-ssp-main",
      "صرف نقدي بالفئات",
      "المطعم (Restaurant)",
      undefined,
      "SSP",
      1500,
      "31010160",
      {
        cash_denominations: { "1000": 2, "100": 3 },
      },
    );

    expect(erpStore.getTreasuryDenominations("tr-ssp-main", "SSP")).toMatchObject({
      "1000": 10,
      "500": 7,
      "100": 2,
    });
    expect(erpStore.getState().treasuries.find((t) => t.id === "tr-ssp-main")!.balance).toBe(13700);

    // 4. Editing payment voucher swaps old bill deduction for the new ones
    erpStore.updateVoucher(payment.id, {
      amount: 1500,
      paid_amount: 1500,
      cash_denominations: { "500": 3 },
    });

    expect(erpStore.getTreasuryDenominations("tr-ssp-main", "SSP")).toMatchObject({
      "1000": 12,
      "500": 4,
      "100": 5,
    });
    expect(erpStore.getState().treasuries.find((t) => t.id === "tr-ssp-main")!.balance).toBe(14500);

    // 5. Reverting receipt voucher removes its received bills from treasury
    erpStore.revertVoucher(receipt.id, "عكس اختبار");
    expect(erpStore.getTreasuryDenominations("tr-ssp-main", "SSP")).toMatchObject({
      "1000": 10,
      "500": 1,
      "100": 5,
    });
    expect(erpStore.getState().treasuries.find((t) => t.id === "tr-ssp-main")!.balance).toBe(11000);
  });
});
