import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_EMPLOYEES,
  LEGACY_DEFAULT_EMPLOYEE_IDS,
  MAHMOUD_HENDAM_EMPLOYEE_ID,
} from "./erpDefaults";
import { erpStore, PRODUCTION_GOLIVE_RESET_EPOCH } from "./erpStore";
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

  it("rejects stale pre-reset sync payloads and honors authoritative newer reset epochs", () => {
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
