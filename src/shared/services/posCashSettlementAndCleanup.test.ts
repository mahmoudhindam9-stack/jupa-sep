import { describe, it, expect, beforeEach } from "vitest";
import {
  calculatePosCashSettlement,
  computeSplitComplement,
} from "../utils/posCashSettlement";
import { erpStore } from "./erpStore";

describe("POS Multi-Currency Cash Settlement (USD/SSP Split & Cross-Currency Change)", () => {
  it("calculates SSP change when customer pays in USD at session opening rate", () => {
    const res = calculatePosCashSettlement({
      totalUsd: 12,
      sspRate: 3000,
      mode: "USD",
      tenderedUsd: 20,
      changeCurrency: "SSP",
    });

    expect(res.isSufficient).toBe(true);
    expect(res.changeCurrency).toBe("SSP");
    expect(res.changeSsp).toBe(24000);
    expect(res.changeUsd).toBe(0);
    expect(res.netUsd).toBe(20);
    expect(res.netSsp).toBe(-24000);
    expect(res.hasCrossCurrencyChange).toBe(true);
    expect(res.primaryCurrency).toBe("USD");
  });

  it("calculates USD change when customer pays in USD and selects USD change", () => {
    const res = calculatePosCashSettlement({
      totalUsd: 12,
      sspRate: 3000,
      mode: "USD",
      tenderedUsd: 20,
      changeCurrency: "USD",
    });

    expect(res.isSufficient).toBe(true);
    expect(res.changeUsd).toBe(8);
    expect(res.changeSsp).toBe(0);
    expect(res.netUsd).toBe(12);
    expect(res.netSsp).toBe(0);
    expect(res.hasCrossCurrencyChange).toBe(false);
  });

  it("allows entering USD change and calculates the remaining SSP change automatically", () => {
    const res = calculatePosCashSettlement({
      totalUsd: 12,
      sspRate: 3000,
      mode: "USD",
      tenderedUsd: 20,
      changeCurrency: "USD",
      changeAmount: 2.5,
    });

    expect(res.changeDueUsd).toBe(8);
    expect(res.changeUsd).toBe(2.5);
    expect(res.changeSsp).toBe(16500);
    expect(res.isChangeValid).toBe(true);
    expect(res.hasCrossCurrencyChange).toBe(true);
    expect(res.netUsd).toBe(17.5);
    expect(res.netSsp).toBe(-16500);
    expect(res.netUsd + res.netSsp / 3000).toBe(12);
  });

  it("allows entering SSP change and calculates the remaining USD change automatically", () => {
    const res = calculatePosCashSettlement({
      totalUsd: 12,
      sspRate: 3000,
      mode: "USD",
      tenderedUsd: 20,
      changeCurrency: "SSP",
      changeAmount: 15000,
    });

    expect(res.changeUsd).toBe(3);
    expect(res.changeSsp).toBe(15000);
    expect(res.isChangeValid).toBe(true);
    expect(res.netUsd + res.netSsp / 3000).toBe(12);
  });

  it("blocks change amounts greater than the actual amount due", () => {
    const res = calculatePosCashSettlement({
      totalUsd: 12,
      sspRate: 3000,
      mode: "USD",
      tenderedUsd: 20,
      changeCurrency: "USD",
      changeAmount: 8.25,
    });

    expect(res.isSufficient).toBe(true);
    expect(res.isChangeValid).toBe(false);
    expect(res.changeExcessUsd).toBe(0.25);
    expect(res.changeSsp).toBe(0);
  });

  it("calculates split USD + SSP cash payment accurately (exact, overpaid, and insufficient)", () => {
    expect(computeSplitComplement(15, 3000, "USD", 10)).toBe(15000);
    expect(computeSplitComplement(15, 3000, "SSP", 15000)).toBe(10);

    const exactSplit = calculatePosCashSettlement({
      totalUsd: 15,
      sspRate: 3000,
      mode: "SPLIT",
      tenderedUsd: 10,
      tenderedSsp: 15000,
      changeCurrency: "SSP",
    });
    expect(exactSplit.isSufficient).toBe(true);
    expect(exactSplit.isSplit).toBe(true);
    expect(exactSplit.changeSsp).toBe(0);
    expect(exactSplit.changeUsd).toBe(0);
    expect(exactSplit.netUsd).toBe(10);
    expect(exactSplit.netSsp).toBe(15000);

    const overpaidSplit = calculatePosCashSettlement({
      totalUsd: 15,
      sspRate: 3000,
      mode: "SPLIT",
      tenderedUsd: 10,
      tenderedSsp: 21000,
      changeCurrency: "SSP",
    });
    expect(overpaidSplit.isSufficient).toBe(true);
    expect(overpaidSplit.changeSsp).toBe(6000);
    expect(overpaidSplit.netUsd).toBe(10);
    expect(overpaidSplit.netSsp).toBe(15000);

    const shortSplit = calculatePosCashSettlement({
      totalUsd: 15,
      sspRate: 3000,
      mode: "SPLIT",
      tenderedUsd: 10,
      tenderedSsp: 6000,
      changeCurrency: "SSP",
    });
    expect(shortSplit.isSufficient).toBe(false);
    expect(shortSplit.remainingUsd).toBe(3);
    expect(shortSplit.remainingSsp).toBe(9000);
  });
});

describe("ERP Store Multi-Currency Drawers & Pre-4/12 Cleanup", () => {
  beforeEach(() => {
    erpStore.state.production_golive_reset_2026_12_06 = false; // explicit first-run fixture only
    erpStore.wipeAllFinancialTransactionsToZero(false);
  });

  it("updates restaurant USD & SSP cash containers accurately on cross-currency change without double-counting total revenue", () => {
    const state = erpStore.getState();
    let tr = state.treasuries.find(
      (t) => t.id === "tr-1" || t.linked_to_restaurant || String(t.name_ar || "").includes("الكاشير"),
    );
    // This isolated fixture deliberately creates a cashier treasury; production loading
    // no longer invents a new live treasury or overwrites an existing treasury ID.
    if (!tr) {
      tr = {
        id: "tr-1",
        branch_id: "branch-1",
        name_ar: "خزينة الكاشير",
        type: "cash",
        currency: "MULTI",
        linked_to_restaurant: true,
        balance: 0,
        opening_balance: 0,
        available_balance: 0,
        is_open: true,
        account_code: "13010130",
        responsible_employee: "Test Cashier",
        status: "active",
        deleted: false,
        containers: [
          { id: "cnt-cash-usd", name: "USD Cash", currency: "USD", balance: 0 },
          { id: "cnt-cash-ssp", name: "SSP Cash", currency: "SSP", balance: 0 },
        ],
      } as any;
      state.treasuries.push(tr);
    }
    expect(tr).toBeDefined();
    tr.balance = 0;
    tr.available_balance = 0;
    if (!tr.containers) {
      tr.containers = [
        { id: "cnt-cash-usd", name: "USD Cash", currency: "USD", balance: 0 },
        { id: "cnt-cash-ssp", name: "SSP Cash", currency: "SSP", balance: 0 },
      ];
    } else {
      tr.containers.forEach((c) => {
        c.balance = 0;
      });
    }

    const settlement = calculatePosCashSettlement({
      totalUsd: 12,
      sspRate: 3000,
      mode: "USD",
      tenderedUsd: 20,
      changeCurrency: "SSP",
    });

    erpStore.postSalesInvoiceJournal(
      5001,
      12,
      12,
      0,
      "cash",
      "BR-001",
      "USD",
      tr.id,
      "cnt-cash-usd",
      settlement,
    );

    const updatedTr = erpStore.getState().treasuries.find((t) => t.id === tr.id)!;
    const usdCnt = updatedTr.containers?.find((c) => c.id === "cnt-cash-usd");
    const sspCnt = updatedTr.containers?.find((c) => c.id === "cnt-cash-ssp");

    expect(updatedTr.balance).toBe(12);
    expect(usdCnt?.balance).toBe(20);
    expect(sspCnt?.balance).toBe(-24000);
  });

  it("updates and reverses Park operational USD & SSP drawers on split payment and cross-currency change", () => {
    erpStore.startNewParkShift({
      cashier_name: "Test Cashier",
      currency: "USD",
      exchange_rate: 3000,
      opening_balance: 0,
    });

    const settlement = calculatePosCashSettlement({
      totalUsd: 10,
      sspRate: 3000,
      mode: "SPLIT",
      tenderedUsd: 6,
      tenderedSsp: 12000,
      changeCurrency: "SSP",
    });

    const { transaction } = erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة دخول", price_usd: 10, quantity: 1 }],
      currency: "USD",
      exchange_rate: 3000,
      payment_method: "cash",
      cash_settlement: settlement,
    });

    const opTreasuries = erpStore.getParkOperationalTreasuries();
    const usdCash = opTreasuries.find((t) => t.payment_method === "cash" && t.currency === "USD")!;
    const sspCash = opTreasuries.find((t) => t.payment_method === "cash" && t.currency === "SSP")!;

    expect(usdCash.balance).toBe(6);
    expect(sspCash.balance).toBe(12000);
    expect(transaction.cash_settlement?.netUsd).toBe(6);
    expect(transaction.cash_settlement?.netSsp).toBe(12000);

    // Refund reverses both physical currency drawers cleanly
    erpStore.refundParkTicketTransaction(transaction.id, "اختبار مرتجع");
    expect(usdCash.balance).toBe(0);
    expect(sspCash.balance).toBe(0);
  });

  it("preserves historical financial and operational records during maintenance while retaining master data", () => {
    const initialUsersCount = erpStore.getUsers().length;
    const initialAccountsCount = erpStore.getState().accounts.length;

    erpStore.state.restaurantShifts = [
      {
        id: "rs-old",
        shift_number: "RS-OLD",
        start_at: "2026-12-01T10:00:00.000Z",
        status: "closed",
        cashier_name: "Old",
      },
      {
        id: "rs-new",
        shift_number: "RS-NEW",
        start_at: "2026-12-05T10:00:00.000Z",
        status: "open",
        cashier_name: "New",
      },
    ];
    erpStore.state.vouchers = [
      {
        id: "v-old",
        voucher_number: "RV-OLD",
        type: "receipt",
        date: "2026-12-03",
        amount: 100,
        currency: "USD",
      } as any,
      {
        id: "v-new",
        voucher_number: "RV-NEW",
        type: "receipt",
        date: "2026-12-04",
        amount: 250,
        currency: "USD",
      } as any,
    ];

    const summary = erpStore.purgeOperationsBeforeDate("2026-12-04", { save: false });

    expect(summary.totalRemoved).toBe(0);
    expect(summary.removedCounts).toEqual({});
    expect(erpStore.state.restaurantShifts?.map((s) => s.id)).toEqual(["rs-old", "rs-new"]);
    expect(erpStore.state.vouchers.map((v) => v.id)).toEqual(["v-old", "v-new"]);
    expect(erpStore.getUsers().length).toBe(initialUsersCount);
    expect(erpStore.getState().accounts.length).toBe(initialAccountsCount);
    expect(erpStore.state.pre_dec4_cleanup_2026_12_04).toBe(true);
  });
});
