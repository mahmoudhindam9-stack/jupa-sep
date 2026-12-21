import { describe, it, expect, beforeEach } from "vitest";
import { erpStore } from "./erpStore";
import { getTreasuryUsdEquivalent } from "@/shared/utils/treasuryBalance";
import { getDefaultPermissionsForRole } from "./userAuthorization";
import { calculatePosCashSettlement } from "../utils/posCashSettlement";

function getTreasury(id: string) {
  return erpStore.getTreasuries().find((t) => t.id === id);
}

function loginAsManager() {
  const managerUser = {
    id: "usr-mgr-wallets-opening",
    username: "manager_wallets_test",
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

function setupCleanDepartmentSafes() {
  const state = erpStore.getState();
  state.treasuries = [
    {
      id: "tr-rest-usd-cash",
      name_ar: "خزينة المطعم دولار (USD)",
      type: "cash",
      currency: "USD",
      balance: 1000,
      opening_balance: 1000,
      available_balance: 1000,
      is_open: true,
      linked_to_restaurant: true,
      account_code: "110101",
    },
    {
      id: "tr-rest-ssp-cash",
      name_ar: "خزينة المطعم سوداني (SSP)",
      type: "cash",
      currency: "SSP",
      balance: 500000,
      opening_balance: 500000,
      available_balance: 500000,
      is_open: true,
      linked_to_restaurant: true,
      account_code: "110102",
    },
    {
      id: "tr-park-usd-cash",
      name_ar: "خزينة الحديقة دولار (USD)",
      type: "cash",
      currency: "USD",
      balance: 800,
      opening_balance: 800,
      available_balance: 800,
      is_open: true,
      account_code: "110103",
    },
    {
      id: "tr-park-ssp-cash",
      name_ar: "خزينة الحديقة سوداني (SSP)",
      type: "cash",
      currency: "SSP",
      balance: 300000,
      opening_balance: 300000,
      available_balance: 300000,
      is_open: true,
      account_code: "110104",
    },
  ];
  state.parkShifts = [];
  state.parkActiveShift = null;
  state.parkTicketTransactions = [];
  state.restaurantShifts = [];
  state.restaurantActiveShift = null;
  state.treasuryTransactions = [];
  state.journalEntries = [];

  // Initialize GL opening balances for safes so recalculateAccountBalances agrees
  state.accounts = [
    { id: "acc-110101", code: "110101", name_ar: "خزينة المطعم دولار", type: "asset", balance: 1000 },
    { id: "acc-110102", code: "110102", name_ar: "خزينة المطعم سوداني", type: "asset", balance: 500000 },
    { id: "acc-110103", code: "110103", name_ar: "خزينة الحديقة دولار", type: "asset", balance: 800 },
    { id: "acc-110104", code: "110104", name_ar: "خزينة الحديقة سوداني", type: "asset", balance: 300000 },
    { id: "acc-110199", code: "110199", name_ar: "عهدة وتحويلات محافظ الكاشير التشغيلية", type: "asset", balance: 0 },
    { id: "acc-401000", code: "401000", name_ar: "إيرادات المبيعات", type: "revenue", balance: 0 },
    { id: "acc-4103", code: "4103", name_ar: "إيرادات تذاكر الحديقة", type: "revenue", balance: 0 },
    { id: "acc-301", code: "301", name_ar: "رأس المال والأرصدة الافتتاحية", type: "equity", balance: 1800 },
  ];
  state.journalEntries.push({
    id: "je-init-safes",
    reference: "00/01",
    date: "2026-12-01",
    description: "أرصدة افتتاحية للخزائن",
    currency: "USD",
    exchange_rate: 1,
    total_debit: 801800,
    total_credit: 801800,
    status: "posted",
    lines: [
      { id: "l1", account_code: "110101", debit: 1000, credit: 0, currency: "USD", rate: 1 },
      { id: "l2", account_code: "110102", debit: 500000, credit: 0, currency: "SSP", rate: 1 },
      { id: "l3", account_code: "110103", debit: 800, credit: 0, currency: "USD", rate: 1 },
      { id: "l4", account_code: "110104", debit: 300000, credit: 0, currency: "SSP", rate: 1 },
      { id: "l5", account_code: "301", debit: 0, credit: 801800, currency: "USD", rate: 1 },
    ],
  });

  state.parkOperationalTreasuries = state.parkOperationalTreasuries.map((w) => ({
    ...w,
    balance: 0,
    linked_real_treasury_id: "",
  }));
  state.restaurantOperationalTreasuries = state.restaurantOperationalTreasuries.map((w) => ({
    ...w,
    balance: 0,
    linked_real_treasury_id: "",
  }));
  erpStore.saveState();
}

describe("Cashier Wallets Auto-Linking & Dual-Currency Shift Opening Balances (USD & SSP)", () => {
  beforeEach(() => {
    localStorage.clear();
    loginAsManager();
    erpStore.state.production_golive_reset_2026_12_06 = false; // explicit first-run fixture only
    erpStore.wipeAllFinancialTransactionsToZero(false);
    setupCleanDepartmentSafes();
  });

  it("keeps an SSP treasury opening balance in SSP after repeated general-ledger recalculation", () => {
    const state = erpStore.getState() as any;
    localStorage.setItem("app_exchange_rates", JSON.stringify({ USD: 1, SSP: 7600 }));
    state.treasuries = [
      {
        id: "tr-ssp-opening-currency",
        name_ar: "خزينة اختبار الجنيه السوداني",
        type: "cash",
        currency: "SSP",
        balance: 2_498_900,
        opening_balance: 5_136_500,
        account_code: "13010196",
        branch_id: "branch-1",
      },
    ];
    state.accounts = [
      {
        code: "13010196",
        name_ar: "خزينة الجنيه السوداني",
        type: "asset",
        balance: 2_498_900,
        initial_balance: 5_136_500,
        currency: "MULTI",
        level: 4,
        parent_code: "13010",
        status: "active",
      },
      {
        code: "301000",
        name_ar: "رأس المال",
        type: "equity",
        balance: 0,
        initial_balance: 0,
        currency: "MULTI",
        level: 4,
        parent_code: "301",
        status: "active",
      },
    ];
    state.journalEntries = [
      {
        id: "je-ssp-opening-currency-test",
        reference: "TEST-SSP-CURRENCY",
        date: "2026-12-21",
        description: "اختبار حركة خزينة سودانية",
        currency: "SSP",
        total_debit: 2_637_600,
        total_credit: 2_637_600,
        status: "posted",
        lines: [
          { id: "ssp-cash-credit-7600", account_code: "13010196", debit: 0, credit: 1_017_600, currency: "SSP", rate: 7600 },
          { id: "ssp-equity-debit-7600", account_code: "301000", debit: 1_017_600, credit: 0, currency: "SSP", rate: 7600 },
          { id: "ssp-cash-credit-7700", account_code: "13010196", debit: 0, credit: 1_620_000, currency: "SSP", rate: 7700 },
          { id: "ssp-equity-debit-7700", account_code: "301000", debit: 1_620_000, credit: 0, currency: "SSP", rate: 7700 },
        ],
      },
    ];

    erpStore.recalculateAccountBalances();
    let treasuryAccount = state.accounts.find((account: any) => account.code === "13010196");
    expect(treasuryAccount.initial_balance_currency).toBe("SSP");
    expect(treasuryAccount.currency_balances).toEqual({ SSP: 2_498_900 });
    expect(state.treasuries[0].currency_balances).toEqual({ SSP: 2_498_900 });
    expect(state.treasuries[0].balance).toBe(2_498_900);
    expect(treasuryAccount.balance).toBe(2_498_900);
    expect(treasuryAccount.balance_usd).toBe(331.57);
    expect(
      getTreasuryUsdEquivalent(
        { balance: 2_498_900, currency: "SSP", balance_usd: 331.57 },
        () => 100,
      ),
    ).toBe(331.57);

    // Once recorded, the original opening currency wins over a later change to the
    // treasury's current operating currency.
    state.treasuries[0].currency = "USD";
    erpStore.recalculateAccountBalances();
    treasuryAccount = state.accounts.find((account: any) => account.code === "13010196");
    expect(treasuryAccount.initial_balance_currency).toBe("SSP");
    expect(treasuryAccount.currency_balances).toEqual({ SSP: 2_498_900 });
    expect(state.treasuries[0].currency_balances).toEqual({ SSP: 2_498_900 });
    expect(state.treasuries[0].balance).toBe(331.57);
    expect(treasuryAccount.balance_usd).toBe(331.57);
  });

  it("automatically links USD and SSP cashier wallets to their matching currency safes per department", () => {
    const synced = erpStore.syncAllCashierOperationalWalletsWithActiveSafes({
      autoMatch: true,
      forceRematch: true,
      save: true,
    });

    const restUsd = synced.restaurant.find((w) => w.currency === "USD");
    const restSsp = synced.restaurant.find((w) => w.currency === "SSP");
    expect(restUsd?.linked_real_treasury_id).toBe("tr-rest-usd-cash");
    expect(restSsp?.linked_real_treasury_id).toBe("tr-rest-ssp-cash");

    const parkUsd = synced.park.find((w) => w.currency === "USD");
    const parkSsp = synced.park.find((w) => w.currency === "SSP");
    expect(parkUsd?.linked_real_treasury_id).toBe("tr-park-usd-cash");
    expect(parkSsp?.linked_real_treasury_id).toBe("tr-park-ssp-cash");
  });

  it("automatically links unlinked wallets when new currency safes are added via addTreasury", () => {
    const state = erpStore.getState();
    state.treasuries = [];
    state.restaurantOperationalTreasuries = state.restaurantOperationalTreasuries.map((w) => ({
      ...w,
      linked_real_treasury_id: "",
    }));
    state.parkOperationalTreasuries = state.parkOperationalTreasuries.map((w) => ({
      ...w,
      linked_real_treasury_id: "",
    }));

    const newUsd = erpStore.addTreasury({
      name_ar: "خزينة الدولار المضافة",
      type: "cash",
      currency: "USD",
      balance: 200,
    });
    const newSsp = erpStore.addTreasury({
      name_ar: "خزينة السوداني المضافة",
      type: "cash",
      currency: "SSP",
      balance: 100000,
    });

    const restWallets = erpStore.getRestaurantOperationalTreasuries();
    const parkWallets = erpStore.getParkOperationalTreasuries();
    expect(restWallets.find((w) => w.currency === "USD")?.linked_real_treasury_id).toBe(newUsd.id);
    expect(restWallets.find((w) => w.currency === "SSP")?.linked_real_treasury_id).toBe(newSsp.id);
    expect(parkWallets.find((w) => w.currency === "USD")?.linked_real_treasury_id).toBe(newUsd.id);
    expect(parkWallets.find((w) => w.currency === "SSP")?.linked_real_treasury_id).toBe(newSsp.id);
  });

  it("deducts both USD and SSP opening balances from linked restaurant safes and settles cleanly on close without inflating revenue", () => {
    erpStore.syncAllCashierOperationalWalletsWithActiveSafes({
      autoMatch: true,
      forceRematch: true,
      save: true,
    });

    const shift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مطعم مزدوجة العملة",
      cashier_name: "أحمد",
      ssp_exchange_rate: 3000,
      require_wallet_links: true,
      opening_balance_usd: 150,
      opening_balance_ssp: 75000,
    });

    expect(shift.opening_balance_usd).toBe(150);
    expect(shift.opening_balance_ssp).toBe(75000);
    expect(shift.opening_deductions?.length).toBe(2);

    // Real safes deducted immediately
    const usdSafeAfterOpen = getTreasury("tr-rest-usd-cash")!;
    const sspSafeAfterOpen = getTreasury("tr-rest-ssp-cash")!;
    expect(usdSafeAfterOpen.balance).toBe(850); // 1000 - 150
    expect(sspSafeAfterOpen.balance).toBe(425000); // 500,000 - 75,000

    // Cashier operational wallets credited immediately
    const restWalletsAfterOpen = erpStore.getRestaurantOperationalTreasuries();
    expect(restWalletsAfterOpen.find((w) => w.currency === "USD")?.balance).toBe(150);
    expect(restWalletsAfterOpen.find((w) => w.currency === "SSP")?.balance).toBe(75000);

    // Record cash sales in USD ($40) and SSP (30,000 SSP = $10 @ 3000)
    erpStore.postSalesInvoiceJournal(2001, 40, 40, 0, "cash", undefined, "USD", undefined, undefined);
    erpStore.postSalesInvoiceJournal(
      2002,
      30000,
      30000,
      0,
      "cash",
      undefined,
      "SSP",
      undefined,
      undefined,
      calculatePosCashSettlement({
        totalUsd: 10,
        sspRate: 3000,
        mode: "SSP",
        tenderedSsp: 30000,
        changeCurrency: "SSP",
      }),
    );

    expect(erpStore.getRestaurantOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(190);
    expect(erpStore.getRestaurantOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(105000);

    const closedShift = erpStore.closeRestaurantShift(
      shift.id,
      "إقفال ومطابقة الوردية",
      {
        expected_amount: 50,
        actual_received_amount: 50,
      },
    );
    expect(closedShift.status).toBe("closed");

    // Operational wallets reset to 0
    const restWalletsAfterClose = erpStore.getRestaurantOperationalTreasuries();
    expect(restWalletsAfterClose.find((w) => w.currency === "USD")?.balance).toBe(0);
    expect(restWalletsAfterClose.find((w) => w.currency === "SSP")?.balance).toBe(0);

    // Real safes = initial + cash sales (float returned + sales deposited!)
    expect(getTreasury("tr-rest-usd-cash")?.balance).toBe(1040); // 1000 + 40
    expect(getTreasury("tr-rest-ssp-cash")?.balance).toBe(530000); // 500,000 + 30,000

    // Revenue account (401000) ONLY credited net sales ($50), NOT returned float
    const acc401000 = erpStore.getState().accounts.find((a) => a.code === "401000");
    expect(Math.abs(acc401000?.balance || 0)).toBeCloseTo(50, 2);

    // Float clearing account (110199) nets back to 0
    const acc110199 = erpStore.getState().accounts.find((a) => a.code === "110199");
    expect(acc110199?.balance || 0).toBeCloseTo(0, 2);
  });

  it("deducts both USD and SSP opening balances from linked park safes and returns full float + net sales on close", () => {
    erpStore.syncAllCashierOperationalWalletsWithActiveSafes({
      autoMatch: true,
      forceRematch: true,
      save: true,
    });

    const shift = erpStore.startNewParkShift({
      shift_number: "وردية حديقة مزدوجة العملة",
      cashier_name: "سالم",
      ssp_exchange_rate: 3000,
      opening_balance_usd: 200,
      opening_balance_ssp: 90000,
    });

    expect(shift.opening_balance_usd).toBe(200);
    expect(shift.opening_balance_ssp).toBe(90000);

    expect(getTreasury("tr-park-usd-cash")?.balance).toBe(600); // 800 - 200
    expect(getTreasury("tr-park-ssp-cash")?.balance).toBe(210000); // 300,000 - 90,000
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(200);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(90000);

    // Sale 1: $30 cash USD
    erpStore.processParkTicketSale({
      items: [{ ticket_id: "t1", name_ar: "تذكرة دخول", price_usd: 30, quantity: 1 }],
      currency: "USD",
      exchange_rate: 3000,
      payment_method: "cash",
    });

    // Sale 2: 60,000 SSP cash ($20 @ 3000)
    const sspSettlement = calculatePosCashSettlement({
      totalUsd: 20,
      sspRate: 3000,
      mode: "SSP",
      tenderedSsp: 60000,
      changeCurrency: "SSP",
    });
    erpStore.processParkTicketSale({
      items: [{ ticket_id: "t2", name_ar: "تذكرة ألعاب", price_usd: 20, quantity: 1 }],
      currency: "SSP",
      exchange_rate: 3000,
      payment_method: "cash",
      cash_settlement: sspSettlement,
    });

    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(230);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(150000);

    // Close shift with exact net sales received ($50 = $30 + 60,000 SSP / 3000)
    const closedParkShift = erpStore.closeParkShift(shift.id, {
      expected_amount: 50,
      actual_received_amount: 50,
    });
    expect(closedParkShift.status).toBe("closed");

    // Operational wallets cleared back to 0
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(0);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(0);

    // Safes contain initial + cash sales!
    expect(getTreasury("tr-park-usd-cash")?.balance).toBe(830); // 800 + 30
    expect(getTreasury("tr-park-ssp-cash")?.balance).toBe(360000); // 300,000 + 60,000

    // Revenue 401000 credits ONLY $50 sales
    const acc401000 = erpStore.getState().accounts.find((a) => a.code === "401000");
    expect(Math.abs(acc401000?.balance || 0)).toBeCloseTo(50, 2);

    // Float clearing account 110199 is zero
    const acc110199 = erpStore.getState().accounts.find((a) => a.code === "110199");
    expect(acc110199?.balance || 0).toBeCloseTo(0, 2);
  });

  it("prefers centrally synced exchange rates over stale device-local rates", () => {
    const state = erpStore.getState() as any;
    state.exchangeRates = { USD: 1, SSP: 7600 };
    localStorage.setItem("app_exchange_rates", JSON.stringify({ USD: 1, SSP: 100 }));

    expect(erpStore.getExchangeRate("SSP")).toBe(7600);
    erpStore.setExchangeRates({ USD: 1, SSP: 7700 });
    expect((erpStore.getState() as any).exchangeRates.SSP).toBe(7700);
    expect(erpStore.getExchangeRate("SSP")).toBe(7700);
  });

  it("reverses and re-applies dual-currency opening deductions cleanly when editing or deleting an open shift", () => {
    erpStore.syncAllCashierOperationalWalletsWithActiveSafes({
      autoMatch: true,
      forceRematch: true,
      save: true,
    });

    const restShift = erpStore.startNewRestaurantShift({
      shift_number: "وردية مطعم للتعديل والحذف",
      cashier_name: "أمين",
      ssp_exchange_rate: 3000,
      opening_balance_usd: 100,
      opening_balance_ssp: 50000,
    });

    expect(getTreasury("tr-rest-usd-cash")?.balance).toBe(900);
    expect(getTreasury("tr-rest-ssp-cash")?.balance).toBe(450000);

    // Edit opening balances to USD 60 and SSP 80,000
    erpStore.updateRestaurantShift(restShift.id, {
      opening_balance_usd: 60,
      opening_balance_ssp: 80000,
    });

    expect(getTreasury("tr-rest-usd-cash")?.balance).toBe(940);
    expect(getTreasury("tr-rest-ssp-cash")?.balance).toBe(420000);
    expect(erpStore.getRestaurantOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(60);
    expect(erpStore.getRestaurantOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(80000);

    // Delete open shift -> reverses everything back to initial safes & zero wallets
    erpStore.deleteRestaurantShift(restShift.id);

    expect(getTreasury("tr-rest-usd-cash")?.balance).toBe(1000);
    expect(getTreasury("tr-rest-ssp-cash")?.balance).toBe(500000);
    expect(erpStore.getRestaurantOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(0);
    expect(erpStore.getRestaurantOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(0);

    // Park open shift -> edit -> delete reversal
    const parkShift = erpStore.startNewParkShift({
      shift_number: "وردية حديقة للتعديل والحذف",
      cashier_name: "أمين حديقة",
      ssp_exchange_rate: 3000,
      opening_balance_usd: 120,
      opening_balance_ssp: 45000,
    });

    expect(getTreasury("tr-park-usd-cash")?.balance).toBe(680);
    expect(getTreasury("tr-park-ssp-cash")?.balance).toBe(255000);

    erpStore.updateParkShift(parkShift.id, {
      opening_balance_usd: 50,
      opening_balance_ssp: 60000,
    });

    expect(getTreasury("tr-park-usd-cash")?.balance).toBe(750);
    expect(getTreasury("tr-park-ssp-cash")?.balance).toBe(240000);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(50);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(60000);

    erpStore.deleteParkShift(parkShift.id);

    expect(getTreasury("tr-park-usd-cash")?.balance).toBe(800);
    expect(getTreasury("tr-park-ssp-cash")?.balance).toBe(300000);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "USD")?.balance).toBe(0);
    expect(erpStore.getParkOperationalTreasuries().find((w) => w.currency === "SSP")?.balance).toBe(0);
  });
});
