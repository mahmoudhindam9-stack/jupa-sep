import { beforeEach, describe, expect, it, vi } from "vitest";
import { erpStore } from "./erpStore";
import {
  CLEAN_START_CONFIRMATION_PHRASE,
  auditChartOfAccounts,
  auditSuppliersAndCustomers,
  buildOpeningBalancesJournalEntry,
  buildPreResetAuditReport,
  createVerifiedBackupSnapshot,
  executeGatedCleanStart2027,
  findMostRecentlyAddedSupplier,
  verifyBackupIntegrity,
} from "./accountingAuditAndResetService";
import {
  acknowledgePendingSyncOp,
  enqueuePendingSyncOp,
  getOrCreateSyncDeviceId,
  getPendingSyncQueue,
  pullViaCentralSyncGateway,
  pushViaCentralSyncGateway,
  setCentralSyncGatewayOverrideForTesting,
} from "./centralSyncClient";

describe("Cashbox Accounting Direction, FX Conversion, and Atomic Double-Entry", () => {
  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
  });

  it("increases USD cashbox accurately on same-currency deposit and decreases on withdrawal", () => {
    const tr = erpStore.state.treasuries.find((t) => !t.deleted && t.currency === "USD")!;
    expect(tr).toBeDefined();
    const startBal = Number(tr.balance || 0);

    erpStore.depositToTreasury(tr.id, 1000, "USD", "إيداع نقدي بالدولار", "admin", "301000");
    expect(Number(tr.balance)).toBe(startBal + 1000);
    expect((tr as any).currency_balances?.USD).toBe(startBal + 1000);

    erpStore.withdrawFromTreasury(tr.id, 350, "USD", "سحب مصروف بالدولار", "admin", "504000");
    expect(Number(tr.balance)).toBe(startBal + 650);
  });

  it("converts cross-currency deposits cleanly (EGP into USD cashbox) without wiping or overstating balance", () => {
    const usdTr = erpStore.state.treasuries.find((t) => !t.deleted && t.currency === "USD")!;
    expect(usdTr).toBeDefined();
    const rate = erpStore.getExchangeRate("EGP"); // default 50
    const startBal = Number(usdTr.balance || 0);

    erpStore.depositToTreasury(usdTr.id, 1500, "EGP", "إيداع جنيه مصري", "admin", "301000");
    const expectedUsdDelta = Number((1500 / rate).toFixed(2));
    expect(Number(usdTr.balance)).toBe(Number((startBal + expectedUsdDelta).toFixed(2)));
    expect((usdTr as any).currency_balances?.EGP).toBe(1500);
  });

  it("preserves opening_balance across subsequent deposits and journal recalculations", () => {
    const tr = erpStore.addTreasury({
      id: "tr-opening-test",
      name_ar: "خزينة رصيد افتتاحي",
      type: "cash",
      currency: "USD",
      opening_balance: 500,
    });
    const ref = erpStore.state.treasuries.find((t) => t.id === tr.id)!;
    expect(Number(ref.balance)).toBe(500);

    erpStore.depositToTreasury(ref.id, 250, "USD", "إيداع بعد الافتتاحي", "admin", "301000");
    expect(Number(ref.balance)).toBe(750);

    erpStore.recalculateAccountBalances();
    expect(Number(ref.balance)).toBe(750);
  });

  it("rejects non-positive amounts and rolls back treasury state if journal posting fails", () => {
    const tr = erpStore.state.treasuries.find((t) => !t.deleted && t.currency === "USD")!;
    const beforeBal = tr.balance;
    const beforeTxCount = erpStore.state.treasuryTransactions.length;

    expect(() =>
      erpStore.depositToTreasury(tr.id, 0, "USD", "قيمة صفرية"),
    ).toThrow();
    expect(() =>
      erpStore.depositToTreasury(tr.id, -100, "USD", "قيمة سالبة"),
    ).toThrow();

    const addJeSpy = vi.spyOn(erpStore, "addJournalEntry").mockImplementation(() => {
      throw new Error("Simulated unbalanced entry");
    });
    expect(() =>
      erpStore.depositToTreasury(tr.id, 200, "USD", "اختبار تراجع ذري"),
    ).toThrow("Simulated unbalanced entry");
    addJeSpy.mockRestore();

    expect(tr.balance).toBe(beforeBal);
    expect(erpStore.state.treasuryTransactions.length).toBe(beforeTxCount);
  });

  it("decreases source treasury and increases destination treasury atomically on transfer", () => {
    const src = erpStore.addTreasury({
      id: "tr-src-audit",
      name_ar: "خزينة مصدر",
      type: "cash",
      currency: "USD",
      opening_balance: 1000,
    });
    const dst = erpStore.addTreasury({
      id: "tr-dst-audit",
      name_ar: "خزينة مستلمة",
      type: "cash",
      currency: "USD",
      opening_balance: 200,
    });

    erpStore.transferBetweenTreasuries(src.id, dst.id, 300, "USD", "مناقلة اختبار");
    expect(erpStore.state.treasuries.find((t) => t.id === src.id)?.balance).toBe(700);
    expect(erpStore.state.treasuries.find((t) => t.id === dst.id)?.balance).toBe(500);
  });
});

describe("Chart of Accounts Audit, AP/AR Reconciliation, Clean Start 2027, and Opening Balances", () => {
  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
  });

  it("flags duplicate zero-balance accounts as candidates while protecting referenced accounts", () => {
    const state = JSON.parse(JSON.stringify(erpStore.getDefaultState()));
    state.accounts = [
      { code: "510001", name_ar: "مصروف كهرباء", type: "expense", balance: 0, balance_usd: 0, status: "active" },
      { code: "510002", name_ar: "مصروف كهرباء", type: "expense", balance: 0, balance_usd: 0, status: "active" },
      { code: "510003", name_ar: "مصروف كهرباء", type: "expense", balance: 0, balance_usd: 0, status: "active" },
    ];
    state.journalEntries = [
      {
        id: "je-1",
        reference: "JE-1",
        date: "2026-12-01",
        currency: "USD",
        lines: [
          { account_code: "510001", debit: 100, credit: 0, currency: "USD", rate: 1 },
          { account_code: "13010100", debit: 0, credit: 100, currency: "USD", rate: 1 },
        ],
      },
    ];

    const report = auditChartOfAccounts(state);
    expect(report.duplicateGroups.length).toBe(1);
    expect(report.duplicateGroups[0].protectedCodes).toContain("510001");
    expect(report.duplicateGroups[0].safeToConsolidateCodes).toEqual(["510002", "510003"]);
  });

  it("reconciles suppliers & customers and strictly preserves the newest supplier unchanged", () => {
    const state = JSON.parse(JSON.stringify(erpStore.getDefaultState()));
    state.accounts = [
      { code: "24010", name_ar: "الموردون", type: "liability", balance: 500, balance_usd: 500 },
      { code: "24010001", name_ar: "مورد قديم", type: "liability", balance: 200, balance_usd: 200 },
      { code: "24010002", name_ar: "أحدث مورد", type: "liability", balance: 300, balance_usd: 300 },
    ];
    state.suppliers = [
      { id: "sup-old", name_ar: "مورد قديم", balance: 200, account_code: "24010001", currency: "USD", created_at: "2026-01-01T00:00:00Z" },
      { id: "sup-new", name_ar: "أحدث مورد", balance: 300, account_code: "24010002", currency: "USD", created_at: "2026-12-19T12:00:00Z" },
    ];
    state.parkCustomers = [];

    const newest = findMostRecentlyAddedSupplier(state.suppliers);
    expect(newest?.id).toBe("sup-new");

    const partyAudit = auditSuppliersAndCustomers(state);
    expect(partyAudit.preservedNewestSupplier?.id).toBe("sup-new");
    expect(partyAudit.suppliers.isReconciled).toBe(true);
    expect(partyAudit.suppliers.varianceUsd).toBe(0);
  });

  it("verifies backup checksum, enforces strict gates on clean start 2027, preserves master data + newest supplier, and advances reset epoch", async () => {
    const state = JSON.parse(JSON.stringify(erpStore.getDefaultState()));
    state.productionResetEpoch = 3;
    state.suppliers = [
      { id: "sup-old", name_ar: "مورد قديم", balance: 50, account_code: "24010001", currency: "USD", created_at: "2026-02-01T00:00:00Z" },
      { id: "sup-newest", name_ar: "المورد الأحدث", balance: 999, account_code: "24010002", currency: "USD", created_at: "2026-12-19T23:59:00Z" },
    ];
    state.journalEntries = [{ id: "je-old", reference: "JE-OLD", date: "2026-11-01", lines: [] }];
    state.vouchers = [{ id: "v-old", type: "receipt", amount: 100 }];
    state.restaurantActiveShift = null;
    state.parkActiveShift = null;

    const preReport = buildPreResetAuditReport(state);
    expect(preReport.nextResetEpoch).toBe(4);
    expect(preReport.preservedCounts.preservedNewestSupplierId).toBe("sup-newest");

    const backup = await createVerifiedBackupSnapshot(state);
    expect(await verifyBackupIntegrity(backup)).toBe(true);
    const tampered = { ...backup, payload: { ...backup.payload, productionResetEpoch: 999 } };
    expect(await verifyBackupIntegrity(tampered)).toBe(false);

    // Must block without exact confirmation phrase
    expect(() =>
      executeGatedCleanStart2027(state, {
        adminConfirmed: true,
        auditReportReviewed: true,
        backupVerified: true,
        backupChecksum: backup.checksum,
        confirmationPhrase: "WRONG PHRASE",
        approvedBy: "mahmoud",
      }),
    ).toThrow();

    // Execute on approved isolated copy
    const { nextState } = executeGatedCleanStart2027(state, {
      adminConfirmed: true,
      auditReportReviewed: true,
      backupVerified: true,
      backupChecksum: backup.checksum,
      confirmationPhrase: CLEAN_START_CONFIRMATION_PHRASE,
      approvedBy: "mahmoud",
    });

    expect(nextState.productionResetEpoch).toBe(4);
    expect(nextState.journalEntries).toHaveLength(0);
    expect(nextState.vouchers).toHaveLength(0);
    expect(nextState.users.length).toBe(state.users.length);
    expect(nextState.employees.length).toBe(state.employees.length);
    expect(nextState.suppliers).toHaveLength(1);
    expect(nextState.suppliers[0].id).toBe("sup-newest");
    expect(nextState.suppliers[0].balance).toBe(999);
    expect(nextState.treasuries.every((t: any) => t.balance === 0)).toBe(true);
  });

  it("returns only active, non-deleted treasuries while retaining tombstone guards", () => {
    const state = erpStore.getState() as any;
    state.treasuries = [
      { id: "safe-usd-active", currency: "USD", status: "active" },
      { id: "safe-ssp-active", currency: "SSP", status: "active" },
      { id: "safe-soft-deleted", currency: "USD", status: "active", deleted: true },
      { id: "safe-tombstoned", currency: "USD", status: "active" },
      { id: "safe-inactive", currency: "USD", status: "inactive" },
    ];
    state.deletedEntities = {
      ...(state.deletedEntities || {}),
      treasuries: { "safe-tombstoned": true },
    };

    expect(erpStore.getTreasuries().map((treasury: any) => treasury.id)).toEqual([
      "safe-usd-active",
      "safe-ssp-active",
    ]);
    expect(state.deletedEntities.treasuries["safe-tombstoned"]).toBe(true);
  });

  it("reclassifies mall tenant subaccounts under receivables as assets", () => {
    const state = erpStore.getState() as any;
    state.mallShops = [
      {
        id: "shop-account-type-test",
        shop_number: "D1",
        name_ar: "محل اختبار",
        account_number: "14030102",
        tenant_name: "عميل اختبار",
        phone: "",
        monthly_rent: 0,
        status: "rented",
      },
    ];
    state.accounts = [
      {
        id: "acc-mall-account-type-test",
        code: "14030102",
        name_ar: "حساب عميل اختبار",
        name_en: "Test tenant account",
        type: "revenue",
        category: "income",
        parent_code: "14030",
        level: 4,
        balance: 0,
        initial_balance: 800,
        initial_balance_currency: "USD",
        currency: "MULTI",
        status: "active",
      },
    ];
    state.journalEntries = [
      {
        id: "je-mall-account-type-test",
        date: "2026-12-21",
        reference: "TEST-MALL-ACCOUNT",
        lines: [
          { account_code: "14030102", debit: 0, credit: 50, currency: "USD", exchange_rate: 1 },
          { account_code: "14030102", debit: 0, credit: 760000, currency: "SSP", exchange_rate: 7600 },
          { account_code: "14030102", debit: 0, credit: 350000, currency: "SSP", exchange_rate: 7600 },
          { account_code: "14030102", debit: 0, credit: 800, currency: "USD", exchange_rate: 1 },
        ],
      },
    ];

    erpStore.syncMallAccountsWithChartOfAccounts();

    const corrected = erpStore.getState().accounts.find(
      (account: any) => account.code === "14030102",
    );
    expect(corrected?.type).toBe("asset");
    expect(corrected?.category).toBe("current_assets");
    expect(corrected?.currency_balances).toEqual({ USD: -50, SSP: -1110000 });
    expect(corrected?.balance_usd).toBe(-196.05);
    expect(corrected?.balance).toBe(-196.05);
  });

  it("retains shop customer references on rental payments and prevents deletion of linked customers", () => {
    const state = erpStore.getState() as any;
    state.parkCustomers = [
      { id: "customer-mall-link-test", name_ar: "عميل مرتبط", account_code: "13020101" },
    ];
    state.mallShops = [
      {
        id: "shop-mall-link-test",
        shop_number: "D9",
        name_ar: "محل مرتبط",
        tenant_name: "عميل مرتبط",
        phone: "",
        account_number: "14030109",
        customer_id: "customer-mall-link-test",
        monthly_rent: 100,
        status: "rented",
      },
    ];
    state.mallPayments = [];

    erpStore.recordMallPayment(
      {
        shop_id: "shop-mall-link-test",
        year: 2026,
        month: 12,
        amount_due: 100,
        amount_paid: 100,
        status: "paid",
        currency: "USD",
      },
      null,
    );

    const savedPayment = erpStore.getState().mallPayments[0] as any;
    expect(savedPayment.customer_id).toBe("customer-mall-link-test");
    expect(savedPayment.customer_account_code).toBe("13020101");
    const deletionCheck = erpStore.canDeleteCustomer("customer-mall-link-test");
    expect(deletionCheck.allowed).toBe(false);
    expect(deletionCheck.reason).toContain("محل مرتبط");
  });

  it("builds balanced multi-currency Opening Balances entry effective 2027-01-01", () => {
    expect(() =>
      buildOpeningBalancesJournalEntry({
        approvedBy: "mahmoud",
        entries: [
          {
            entityType: "treasury",
            label: "خزينة الدولار",
            account_code: "13010100",
            amount: 5000,
            side: "debit",
            currency: "USD",
            exchange_rate: 1,
          },
        ],
      }),
    ).toThrow();

    const opening = buildOpeningBalancesJournalEntry({
      effectiveDate: "2027-01-01",
      offsetAccountCode: "301000",
      approvedBy: "mahmoud",
      entries: [
        {
          entityType: "treasury",
          label: "خزينة الدولار",
          account_code: "13010100",
          amount: 5000,
          side: "debit",
          currency: "USD",
          exchange_rate: 1,
        },
        {
          entityType: "treasury",
          label: "خزينة الجنيه السوداني",
          account_code: "13010110",
          amount: 100000,
          side: "debit",
          currency: "SSP",
          exchange_rate: 100,
        },
        {
          entityType: "supplier",
          label: "المورد الأحدث",
          account_code: "24010002",
          amount: 1000,
          side: "credit",
          currency: "USD",
          exchange_rate: 1,
        },
      ],
    });

    expect(opening.date).toBe("2027-01-01");
    expect(opening.totalDebitUsd).toBe(6000);
    expect(opening.totalCreditUsd).toBe(6000);
    expect(opening.offsetAmountUsd).toBe(5000);
  });
});

describe("Centralized Sync Gateway Client (Device ID, Durable Queue, Reset Epoch Barrier)", () => {
  beforeEach(() => {
    localStorage.clear();
    setCentralSyncGatewayOverrideForTesting("https://jupa-sep.vercel.app/api/sync");
  });

  it("persists device ID and durable pending queue entries with idempotency acknowledgements", () => {
    const d1 = getOrCreateSyncDeviceId();
    const d2 = getOrCreateSyncDeviceId();
    expect(d1).toBe(d2);

    const op = enqueuePendingSyncOp({ baseRevision: "2026-12-19T10:00:00Z", clientResetEpoch: 2 });
    expect(getPendingSyncQueue()).toHaveLength(1);
    expect(getPendingSyncQueue()[0].idempotencyKey).toBe(op.idempotencyKey);

    acknowledgePendingSyncOp(op.idempotencyKey);
    expect(getPendingSyncQueue()).toHaveLength(0);
  });

  it("routes pull/push through /api/sync with Bearer auth and handles stale-reset-epoch conflict safely", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            exists: true,
            upToDate: false,
            serverTime: "2026-12-20T08:00:00.000Z",
            updatedAt: "2026-12-20T08:00:00.000Z",
            revision: 7,
            resetEpoch: 4,
            state: { productionResetEpoch: 4, treasuries: [] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: false,
            conflict: true,
            reason: "stale-reset-epoch",
            serverTime: "2026-12-20T08:01:00.000Z",
            updatedAt: "2026-12-20T08:00:00.000Z",
            revision: 7,
            resetEpoch: 4,
            state: { productionResetEpoch: 4 },
          }),
          { status: 409, headers: { "Content-Type": "application/json" } },
        ),
      );

    const pullRes = await pullViaCentralSyncGateway({ accessToken: "test-jwt", sinceEpoch: 3 });
    expect(pullRes.ok).toBe(true);
    expect(pullRes.revision).toBe(7);
    expect(pullRes.resetEpoch).toBe(4);

    const pushRes = await pushViaCentralSyncGateway({
      accessToken: "test-jwt",
      baseRevision: "2026-12-19T00:00:00.000Z",
      clientResetEpoch: 3,
      state: { productionResetEpoch: 3 },
    });
    expect(pushRes.ok).toBe(false);
    expect(pushRes.conflict).toBe(true);
    expect(pushRes.reason).toBe("stale-reset-epoch");
    // Unacknowledged op remains safely in durable queue
    expect(getPendingSyncQueue().length).toBe(1);

    fetchMock.mockRestore();
  });
});
