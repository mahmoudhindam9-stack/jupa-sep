import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_EMPLOYEES,
  LEGACY_DEFAULT_EMPLOYEE_IDS,
  MAHMOUD_HENDAM_EMPLOYEE_ID,
} from "./erpDefaults";
import { ERPStore, erpStore, PRODUCTION_GOLIVE_RESET_EPOCH } from "./erpStore";
import { applyIncomingErpPayload, buildCompactErpPayload } from "./appSync";

const cloneState = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

describe("Production Go-Live Reset, Mahmoud Hendam HR Link & Reset-Epoch Sync", () => {
  const baseline = cloneState(erpStore.getState());

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    erpStore.state = cloneState(baseline);
  });

  it("sets DEFAULT_EMPLOYEES to ONLY Mahmoud Hendam with salary 25,000 EGP", () => {
    expect(DEFAULT_EMPLOYEES).toHaveLength(1);
    const emp = DEFAULT_EMPLOYEES[0];
    expect(emp.id).toBe(MAHMOUD_HENDAM_EMPLOYEE_ID);
    expect(emp.name).toBe("محمود هندام");
    expect(emp.salary).toBe(25000);
    expect(emp.currency).toBe("EGP");
    expect(emp.status).toBe("active");
  });

  it("wipes all transactions, open shifts, orders, and old employees while keeping Mahmoud Hendam linked to the single current user", () => {
    const singleUser = {
      id: "uuid-mahmoud-single-user",
      username: "mahmoud.hendam",
      full_name: "محمود هندام",
      email: "mahmoudhindam9@gmail.com",
      phone: "00201000000161",
      role: "super_admin" as const,
      employee_code: "1000",
      permissions: { super_admin_full_access: true },
      created_at: "2026-01-01T00:00:00.000Z",
    };

    // Seed dirty pre-production state with open shifts, orders, vouchers, journal entries, balances, and old employees
    erpStore.state.users = [singleUser];
    erpStore.state.employees = [
      {
        id: "emp-1",
        employee_code: "1001",
        name: "وليد أحمد",
        job_title: "شيف",
        department: "المطبخ",
        phone: "01023456789",
        hire_date: "2024-01-01",
        salary: 8000,
        currency: "EGP",
        status: "active",
      },
      {
        id: "emp-custom-old",
        employee_code: "1099",
        name: "موظف تجريبي",
        job_title: "كاشير",
        department: "الصالة",
        phone: "01000000001",
        hire_date: "2025-01-01",
        salary: 5000,
        currency: "EGP",
        status: "active",
      },
    ];
    erpStore.state.restaurantShifts = [
      { id: "rs-open-1", shift_number: "S-1", cashier_name: "Test", status: "open" } as any,
    ];
    erpStore.state.restaurantActiveShift = erpStore.state.restaurantShifts[0];
    erpStore.state.parkShifts = [
      { id: "ps-open-1", shift_number: "PK-1", cashier_name: "Test", status: "open" } as any,
    ];
    erpStore.state.parkActiveShift = erpStore.state.parkShifts[0];
    erpStore.state.orders = [{ id: "ord-1", total: 250 } as any];
    erpStore.state.vouchers = [{ id: "vch-1", amount: 500 } as any];
    erpStore.state.journalEntries = [{ id: "je-1", lines: [] } as any];
    erpStore.state.treasuryTransactions = [{ id: "tt-1", amount: 500 } as any];
    erpStore.state.loans = [{ id: "loan-1", amount: 1000 } as any];
    erpStore.state.payrolls = [{ id: "pay-1", net_salary: 8000 } as any];
    erpStore.state.attendance = [{ id: "att-1", status: "present" } as any];
    if (erpStore.state.treasuries[0]) {
      erpStore.state.treasuries[0].balance = 9999;
    }
    localStorage.setItem("pos_local_orders", JSON.stringify([{ id: "local-ord-1" }]));
    localStorage.setItem("restocash_table_orders_v1", JSON.stringify([{ id: "tbl-ord-1" }]));

    // Explicitly simulate a first-run installation; production stores are already marked complete.
    erpStore.state.production_golive_reset_2026_12_06 = false;
    const result = erpStore.applyProductionGoLiveReset({
      save: true,
      linkedUser: singleUser,
    });

    // 1. All transactions, open shifts, orders, and HR movements are cleared
    expect(erpStore.state.restaurantShifts).toEqual([]);
    expect(erpStore.state.restaurantActiveShift).toBeNull();
    expect(erpStore.state.parkShifts).toEqual([]);
    expect(erpStore.state.parkActiveShift).toBeNull();
    expect(erpStore.state.orders).toEqual([]);
    expect(erpStore.state.vouchers).toEqual([]);
    expect(erpStore.state.journalEntries).toEqual([]);
    expect(erpStore.state.treasuryTransactions).toEqual([]);
    expect(erpStore.state.loans).toEqual([]);
    expect(erpStore.state.payrolls).toEqual([]);
    expect(erpStore.state.attendance).toEqual([]);
    expect(erpStore.state.treasuries.every((t: any) => Number(t.balance) === 0)).toBe(true);
    expect(localStorage.getItem("pos_local_orders")).toBeNull();
    expect(localStorage.getItem("restocash_table_orders_v1")).toBeNull();

    // 2. ONLY Mahmoud Hendam remains with 25,000 EGP linked to the single current user
    expect(erpStore.state.employees).toHaveLength(1);
    const mahmoud = erpStore.state.employees[0];
    expect(mahmoud.id).toBe(MAHMOUD_HENDAM_EMPLOYEE_ID);
    expect(mahmoud.name).toBe("محمود هندام");
    expect(mahmoud.salary).toBe(25000);
    expect(mahmoud.currency).toBe("EGP");
    expect(mahmoud.linked_user_id).toBe("uuid-mahmoud-single-user");
    expect(mahmoud.linked_username).toBe("mahmoud.hendam");
    expect(mahmoud.email).toBe("mahmoudhindam9@gmail.com");
    expect(mahmoud.phone).toBe("00201000000161");
    expect(mahmoud.employee_code).toBe("1000");

    // 3. Old employees are tombstoned so sync never resurrects them
    expect(erpStore.state.deletedEmployeeIds).toContain("emp-1");
    expect(erpStore.state.deletedEmployeeIds).toContain("emp-custom-old");
    for (const legacyId of LEGACY_DEFAULT_EMPLOYEE_IDS) {
      expect(erpStore.state.deletedEmployeeIds).toContain(legacyId);
    }

    // 4. Reset epoch is stamped
    expect(result.productionResetEpoch).toBeGreaterThanOrEqual(PRODUCTION_GOLIVE_RESET_EPOCH);
    expect(erpStore.state.production_golive_reset_2026_12_06).toBe(true);
  });

  it("refuses every repeat Go-Live reset after production is marked complete", () => {
    erpStore.state.production_golive_reset_2026_12_06 = true;
    erpStore.state.vouchers = [{ id: "keep-voucher", amount: 125 } as any];
    erpStore.state.journalEntries = [{ id: "keep-journal", lines: [] } as any];
    erpStore.state.employeeCustodies = [{ id: "keep-custody", amount: 40 } as any];
    erpStore.state.payrolls = [{ id: "keep-payroll", net_salary: 90 } as any];
    const before = cloneState(erpStore.getState());

    const result = erpStore.applyProductionGoLiveReset({ save: true });

    expect((result as any).skipped).toBe(true);
    expect(erpStore.getState()).toEqual(before);
  });

  it("blocks the legacy full wipe and journal clear entry points after Go-Live", () => {
    erpStore.state.production_golive_reset_2026_12_06 = true;
    erpStore.state.vouchers = [{ id: "keep-voucher-action", amount: 125 } as any];
    erpStore.state.journalEntries = [{ id: "keep-journal-action", lines: [] } as any];
    erpStore.state.employeeCustodies = [{ id: "keep-custody-action", amount: 40 } as any];
    erpStore.state.payrolls = [{ id: "keep-payroll-action", net_salary: 90 } as any];
    const before = cloneState(erpStore.getState());

    expect(erpStore.wipeAllFinancialTransactionsToZero(false)).toBe(false);
    expect(erpStore.clearAllJournalEntries()).toBe(false);
    expect(erpStore.deleteAllSystemData()).toBe(false);
    expect(erpStore.getState()).toEqual(before);
  });

  it("preserves an older local ERP snapshot when legacy reset flags are missing", () => {
    const legacy = cloneState(erpStore.getState()) as any;
    delete legacy.financial_transactions_zero_reset_2026_10_26;
    delete legacy.park_sales_hard_zero_reset_v4_2026_09_03;
    delete legacy.production_golive_reset_2026_12_06;
    delete legacy.productionResetEpoch;
    delete legacy.wipe_all_users_clean_2026_10_12_v4;
    legacy._updatedAt = Date.now() - 5_000;
    legacy.employees = [
      ...(legacy.employees || []),
      { id: "legacy-employee-keep", name: "موظف قديم", employee_code: "2002", salary: 700 },
    ];
    legacy.vouchers = [{ id: "legacy-voucher-keep", amount: 125, currency: "USD" }];
    legacy.journalEntries = [{ id: "legacy-journal-keep", lines: [] }];
    legacy.employeeCustodies = [{ id: "legacy-custody-keep", amount: 40 }];
    legacy.payrolls = [{ id: "legacy-payroll-keep", net_salary: 90 }];
    legacy.treasuryTransactions = [{ id: "legacy-tx-keep", amount: 75 }];
    legacy.attendance = [{ id: "legacy-attendance-keep", status: "present" }];
    legacy.orders = [{ id: "legacy-order-keep", total: 55 }];
    legacy.auditLogs = [{ id: "legacy-audit-keep", action: "kept" }];
    if (legacy.treasuries?.[0]) {
      legacy.treasuries[0].balance = 4321;
      legacy.treasuries[0].opening_balance = 4321;
      legacy.treasuries[0].available_balance = 4321;
    }
    if (legacy.accounts?.[0]) {
      legacy.accounts[0].initial_balance = 222;
      legacy.accounts[0].balance = 222;
    }
    localStorage.setItem("erp_store_state", JSON.stringify(legacy));
    localStorage.setItem("pos_local_orders", JSON.stringify([{ id: "legacy-pos-order-keep" }]));

    const restored = new ERPStore();
    const state = restored.getState() as any;

    expect(state.vouchers.map((v: any) => v.id)).toContain("legacy-voucher-keep");
    expect(state.journalEntries.map((v: any) => v.id)).toContain("legacy-journal-keep");
    expect(state.employeeCustodies.map((v: any) => v.id)).toContain("legacy-custody-keep");
    expect(state.payrolls.map((v: any) => v.id)).toContain("legacy-payroll-keep");
    expect(state.treasuryTransactions.map((v: any) => v.id)).toContain("legacy-tx-keep");
    expect(state.attendance.map((v: any) => v.id)).toContain("legacy-attendance-keep");
    expect(state.orders.map((v: any) => v.id)).toContain("legacy-order-keep");
    expect(state.auditLogs.map((v: any) => v.id)).toContain("legacy-audit-keep");
    expect(state.employees.map((v: any) => v.id)).toContain("legacy-employee-keep");
    expect(Number(state.treasuries[0]?.balance)).toBe(4321);
    expect(localStorage.getItem("pos_local_orders")).toContain("legacy-pos-order-keep");
    expect(state.production_golive_reset_2026_12_06).toBe(true);
    expect(state.financial_transactions_zero_reset_2026_10_26).toBe(true);
  });

  it("rejects stale pre-reset sync payloads and honors authoritative newer reset epochs", () => {
    // Explicitly simulate the one-time first-run migration in this isolated test.
    erpStore.state.production_golive_reset_2026_12_06 = false;
    const resetRes = erpStore.applyProductionGoLiveReset({ save: true });
    const currentEpoch = resetRes.productionResetEpoch;

    // Stale payload from an old Vercel tab or old Supabase snapshot (no productionResetEpoch)
    const staleApplied = applyIncomingErpPayload({
      _updatedAt: Date.now() + 10_000,
      employees: [
        {
          id: "emp-1",
          employee_code: "1001",
          name: "وليد أحمد محمد دويك",
          salary: 8000,
          currency: "EGP",
        },
      ],
      restaurantShifts: [{ id: "rs-stale", shift_number: "OLD-1", status: "open" }],
      vouchers: [{ id: "vch-stale", amount: 900 }],
      localOrders: [{ id: "ord-stale", total: 100 }],
    });

    expect(staleApplied).toBe(false);
    expect(erpStore.state.employees).toHaveLength(1);
    expect(erpStore.state.employees[0].id).toBe(MAHMOUD_HENDAM_EMPLOYEE_ID);
    expect(erpStore.state.restaurantShifts).toEqual([]);
    expect(erpStore.state.vouchers).toEqual([]);

    // Now simulate a newer authoritative reset broadcast from another authenticated admin device
    const compactPayload = buildCompactErpPayload();
    expect(compactPayload.productionResetEpoch).toBe(currentEpoch);
    expect(compactPayload.production_golive_reset_2026_12_06).toBe(true);

    // Add a temporary local shift, then receive a STRICTLY NEWER reset epoch payload
    erpStore.state.restaurantShifts = [{ id: "rs-temp", shift_number: "TEMP", status: "open" } as any];
    const newerApplied = applyIncomingErpPayload({
      ...compactPayload,
      productionResetEpoch: currentEpoch + 5000,
      restaurantShifts: [],
      restaurantActiveShift: null,
      vouchers: [],
    });

    expect(newerApplied).toBe(true);
    expect(erpStore.state.productionResetEpoch).toBe(currentEpoch + 5000);
    expect(erpStore.state.restaurantShifts).toEqual([]);
    expect(erpStore.state.restaurantActiveShift).toBeNull();
  });
});
