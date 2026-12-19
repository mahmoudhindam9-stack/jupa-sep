import { describe, it, expect, beforeEach } from "vitest";
import { erpStore } from "./erpStore";
import {
  ensureThirtyRestaurantTables,
  buildAllTablesQrPrintHtml,
  type RestaurantTableLike,
} from "../../features/tables/utils/restaurantTables";
import { calculatePosCashSettlement } from "../utils/posCashSettlement";

describe("Restaurant Operational Currency Wallets, Safe Linking & Shift Auto-Transfer", () => {
  beforeEach(() => {
    erpStore.state.production_golive_reset_2026_12_06 = false; // explicit first-run fixture only
    erpStore.wipeAllFinancialTransactionsToZero(false);
    // Reset wallet links to unlinked before each test
    erpStore.updateRestaurantOperationalTreasuryLink("rest-opt-cash-usd", "");
    erpStore.updateRestaurantOperationalTreasuryLink("rest-opt-cash-ssp", "");
  });

  it("blocks starting a new shift when require_wallet_links is true and wallets are unlinked", () => {
    expect(() =>
      erpStore.startNewRestaurantShift({
        shift_number: "وردية صباحية",
        cashier_name: "أحمد كاشير",
        opening_balance: 0,
        ssp_exchange_rate: 3000,
        require_wallet_links: true,
      }),
    ).toThrow(/ربط كل محفظة عملة/);

    const usdSafe = erpStore.getTreasuries().find((t) => t.currency === "USD");
    const sspSafe = erpStore.getTreasuries().find((t) => t.currency === "SSP");
    expect(usdSafe).toBeDefined();
    expect(sspSafe).toBeDefined();

    // Still fails if only USD is linked
    expect(() =>
      erpStore.startNewRestaurantShift({
        shift_number: "وردية صباحية",
        cashier_name: "أحمد كاشير",
        ssp_exchange_rate: 3000,
        require_wallet_links: true,
        wallet_links: { USD: usdSafe!.id, SSP: "" },
      }),
    ).toThrow(/ربط كل محفظة عملة/);

    // Succeeds once both USD and SSP wallets are linked to target safes
    const shift = erpStore.startNewRestaurantShift({
      shift_number: "وردية صباحية",
      cashier_name: "أحمد كاشير",
      ssp_exchange_rate: 3000,
      require_wallet_links: true,
      wallet_links: { USD: usdSafe!.id, SSP: sspSafe!.id },
    });

    expect(shift.status).toBe("open");
    expect(shift.wallet_links).toEqual({
      USD: usdSafe!.id,
      SSP: sspSafe!.id,
    });
    expect(erpStore.areRestaurantOperationalWalletsLinked().linked).toBe(true);
  });

  it("routes open-shift POS sales into operational wallets and auto-transfers to linked safes with balanced GL journal on shift close", () => {
    const usdSafe = erpStore.getTreasuries().find((t) => t.currency === "USD")!;
    const sspSafe = erpStore.getTreasuries().find((t) => t.currency === "SSP")!;
    expect(usdSafe.id).not.toBe(sspSafe.id);

    const initialUsdSafeBalance = Number(usdSafe.balance || 0);
    const initialSspSafeBalance = Number(sspSafe.balance || 0);

    const shift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مسائية",
      cashier_name: "محمود",
      ssp_exchange_rate: 3000,
      require_wallet_links: true,
      wallet_links: { USD: usdSafe.id, SSP: sspSafe.id },
    });

    // Order 1: $25 cash USD
    erpStore.postSalesInvoiceJournal(1001, 25, 25, 0, "cash", undefined, "USD", undefined, undefined);

    // Order 2: 60,000 SSP cash (equiv $20 @ 3000)
    const sspSettlement = calculatePosCashSettlement({
      totalUsd: 20,
      sspRate: 3000,
      mode: "SSP",
      tenderedSsp: 60000,
      changeCurrency: "SSP",
    });
    erpStore.postSalesInvoiceJournal(
      1002,
      60000,
      60000,
      0,
      "cash",
      undefined,
      "SSP",
      undefined,
      undefined,
      sspSettlement,
    );

    // Order 3: Split ($10 USD + 15,000 SSP for $15 bill)
    const splitSettlement = calculatePosCashSettlement({
      totalUsd: 15,
      sspRate: 3000,
      mode: "SPLIT",
      tenderedUsd: 10,
      tenderedSsp: 15000,
      changeCurrency: "SSP",
    });
    erpStore.postSalesInvoiceJournal(
      1003,
      15,
      15,
      0,
      "cash",
      undefined,
      "USD",
      undefined,
      undefined,
      splitSettlement,
    );

    // Operational wallets should hold exact collected cash; real safes MUST remain untouched while shift is open
    const walletsBeforeClose = erpStore.getRestaurantOperationalTreasuries();
    const usdWalletBefore = walletsBeforeClose.find((w) => w.currency === "USD")!;
    const sspWalletBefore = walletsBeforeClose.find((w) => w.currency === "SSP")!;
    expect(usdWalletBefore.balance).toBe(35); // 25 + 10
    expect(sspWalletBefore.balance).toBe(75000); // 60000 + 15000

    expect(Number(erpStore.getTreasuries().find((t) => t.id === usdSafe.id)!.balance)).toBe(
      initialUsdSafeBalance,
    );
    expect(Number(erpStore.getTreasuries().find((t) => t.id === sspSafe.id)!.balance)).toBe(
      initialSspSafeBalance,
    );

    // Close shift -> must auto-transfer to linked safes, zero wallets, and generate balanced GL entry
    const closedShift = erpStore.closeRestaurantShift(shift.id, "إقفال ومطابقة");

    const walletsAfterClose = erpStore.getRestaurantOperationalTreasuries();
    expect(walletsAfterClose.find((w) => w.currency === "USD")!.balance).toBe(0);
    expect(walletsAfterClose.find((w) => w.currency === "SSP")!.balance).toBe(0);

    expect(Number(erpStore.getTreasuries().find((t) => t.id === usdSafe.id)!.balance)).toBe(
      initialUsdSafeBalance + 35,
    );
    expect(Number(erpStore.getTreasuries().find((t) => t.id === sspSafe.id)!.balance)).toBe(
      initialSspSafeBalance + 75000,
    );

    expect(closedShift.destination_transfers?.length).toBe(2);
    expect(closedShift.destination_transfers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          op_treasury_id: "rest-opt-cash-usd",
          real_treasury_id: usdSafe.id,
          currency: "USD",
          amount: 35,
        }),
        expect.objectContaining({
          op_treasury_id: "rest-opt-cash-ssp",
          real_treasury_id: sspSafe.id,
          currency: "SSP",
          amount: 75000,
        }),
      ]),
    );

    // Check GL Journal Entry created at shift close
    const expectedJournalRef =
      closedShift.generated_journal_refs?.[closedShift.generated_journal_refs.length - 1];
    expect(expectedJournalRef).toBeDefined();
    const shiftJournal = erpStore
      .getState()
      .journalEntries.find((je: any) => je.reference === expectedJournalRef);
    expect(shiftJournal).toBeDefined();

    const totalDebitUsd = shiftJournal!.lines.reduce(
      (s: number, l: any) =>
        s + erpStore.getLineBaseValue(l.debit, l.rate || 1, l.currency || "USD"),
      0,
    );
    const totalCreditUsd = shiftJournal!.lines.reduce(
      (s: number, l: any) =>
        s + erpStore.getLineBaseValue(l.credit, l.rate || 1, l.currency || "USD"),
      0,
    );
    expect(Math.abs(totalDebitUsd - totalCreditUsd)).toBeLessThan(0.01);
    expect(totalCreditUsd).toBeCloseTo(60, 2); // 35 USD + (75,000 / 3,000 = 25 USD) = 60 USD revenue
    expect(
      shiftJournal!.lines.some(
        (l: any) => l.account_code === usdSafe.account_code && l.debit === 35 && l.currency === "USD",
      ),
    ).toBe(true);
    expect(
      shiftJournal!.lines.some(
        (l: any) =>
          l.account_code === sspSafe.account_code &&
          l.debit === 75000 &&
          l.currency === "SSP" &&
          l.rate === 3000,
      ),
    ).toBe(true);
    expect(
      shiftJournal!.lines.some(
        (l: any) => l.account_code === "401000" && l.credit === 60 && l.currency === "USD",
      ),
    ).toBe(true);
  });

  it("reverses open-shift operational wallet balances on void, waive, and refund", () => {
    const usdSafe = erpStore.getTreasuries().find((t) => t.currency === "USD")!;
    const sspSafe = erpStore.getTreasuries().find((t) => t.currency === "SSP")!;

    const shift = erpStore.startNewRestaurantShift({
      shift_number: "وردية عكس",
      cashier_name: "سارة",
      ssp_exchange_rate: 3000,
      require_wallet_links: true,
      wallet_links: { USD: usdSafe.id, SSP: sspSafe.id },
    });

    // Order A: $20 USD -> will be waived
    erpStore.postSalesInvoiceJournal(2001, 20, 20, 0, "cash", undefined, "USD", undefined, undefined);
    // Order B: $10 USD -> will be voided
    erpStore.postSalesInvoiceJournal(2002, 10, 10, 0, "cash", undefined, "USD", undefined, undefined);
    // Order C: 30,000 SSP -> will be refunded
    const sspC = calculatePosCashSettlement({
      totalUsd: 10,
      sspRate: 3000,
      mode: "SSP",
      tenderedSsp: 30000,
      changeCurrency: "SSP",
    });
    erpStore.postSalesInvoiceJournal(
      2003,
      30000,
      30000,
      0,
      "cash",
      undefined,
      "SSP",
      undefined,
      undefined,
      sspC,
    );
    // Order D: $15 USD -> stays valid
    erpStore.postSalesInvoiceJournal(2004, 15, 15, 0, "cash", undefined, "USD", undefined, undefined);

    erpStore.waiveRestaurantOrder({
      order_id: "ord-2001",
      order_number: 2001,
      shift_id: shift.id,
      amount: 20,
      currency: "USD",
      reason: "ضيافة",
    });

    erpStore.voidRestaurantOrder({
      order_id: "ord-2002",
      order_number: 2002,
      shift_id: shift.id,
      amount: 10,
      currency: "USD",
      reason: "خطأ إدخال",
    });

    erpStore.refundRestaurantOrder({
      order_number: 2003,
      refund_amount: 30000,
      refund_reason: "إلغاء",
      currency: "SSP",
    });

    const wallets = erpStore.getRestaurantOperationalTreasuries();
    expect(wallets.find((w) => w.currency === "USD")!.balance).toBe(15);
    expect(wallets.find((w) => w.currency === "SSP")!.balance).toBe(0);
  });
});

describe("30 Restaurant Tables Completion & Bulk 6-Per-Page QR Print Layout", () => {
  it("completes tables 1 through 30 while preserving all existing custom tables and statuses", () => {
    const existing: RestaurantTableLike[] = [
      { id: "custom-vip-1", number: 1, name: "VIP 1", capacity: 8, status: "occupied" },
      { id: "tbl-5", number: 5, name: "طاولة الحديقة", capacity: 6, status: "reserved" },
      { id: "tbl-12", number: 12, name: "طاولة 12", capacity: 4, status: "cleaning" },
    ];

    const { tables, missingTables } = ensureThirtyRestaurantTables(existing);

    expect(tables).toHaveLength(30);
    expect(missingTables).toHaveLength(27);
    expect(tables.map((t) => t.number)).toEqual(
      Array.from({ length: 30 }, (_, idx) => idx + 1),
    );

    const t1 = tables.find((t) => t.number === 1)!;
    expect(t1.id).toBe("custom-vip-1");
    expect(t1.name).toBe("VIP 1");
    expect(t1.status).toBe("occupied");
    expect(t1.capacity).toBe(8);

    const t5 = tables.find((t) => t.number === 5)!;
    expect(t5.status).toBe("reserved");

    const t30 = tables.find((t) => t.number === 30)!;
    expect(t30.id).toBe("tbl-30");
    expect(t30.status).toBe("available");
  });

  it("renders 30 table QR cards across 5 A4 pages (6 per page) with Dream Park Juba branding & Scan to Order", () => {
    const { tables } = ensureThirtyRestaurantTables<RestaurantTableLike>([]);
    const html = buildAllTablesQrPrintHtml(
      tables.map((t) => ({
        tableNumber: t.number,
        tableName: t.name,
        qrSvgMarkup: `<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>`,
        orderUrl: `https://jupa-sep.vercel.app/menu?table=${t.number}`,
      })),
    );

    const pageMatches = html.match(/class="qr-page\b/g) || [];
    const cardMatches = html.match(/class="qr-card"/g) || [];
    expect(pageMatches).toHaveLength(5);
    expect(cardMatches).toHaveLength(30);
    expect(html).toContain("Welcome to Dream Park Juba");
    expect(html).toContain("Scan to Order");
    expect(html).toContain("https://jupa-sep.vercel.app/menu?table=1");
    expect(html).toContain('data-table-number="1"');
    expect(html).toContain('data-table-number="30"');
    expect(html).toContain("grid-template-columns: repeat(2, 1fr)");
    expect(html).toContain("grid-template-rows: repeat(3, 1fr)");
  });
});
