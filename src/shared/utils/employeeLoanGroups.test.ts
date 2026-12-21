import { describe, expect, it } from "vitest";
import { groupEmployeeLoans } from "./employeeLoanGroups";

describe("employee loan summary groups", () => {
  it("shows several advances for one employee in one employee row without merging source loans", () => {
    const employee = {
      id: "emp-1",
      name: "موظف اختبار",
      currency: "USD",
    } as any;
    const loans = [
      {
        id: "loan-usd",
        employee_id: "emp-1",
        amount: 100,
        paid_amount: 20,
        currency: "USD",
        salary_currency: "USD",
        date: "2026-12-01",
        repayment_months: 4,
        deduction_frequency: "monthly",
        status: "active",
      },
      {
        id: "loan-ssp",
        employee_id: "emp-1",
        amount: 3000,
        paid_amount: 1000,
        currency: "SSP",
        salary_currency: "USD",
        exchange_rate: 1000,
        date: "2026-12-05",
        repayment_months: 3,
        deduction_frequency: "monthly",
        status: "active",
      },
    ] as any;

    const groups = groupEmployeeLoans(
      loans,
      [employee],
      (amount, from, to) => {
        if (from === to) return amount;
        if (from === "SSP" && to === "USD") return amount / 1000;
        if (from === "USD" && to === "SSP") return amount * 1000;
        return amount;
      },
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].loans).toHaveLength(2);
    expect(groups[0].loans.map((loan) => loan.id)).toEqual(["loan-ssp", "loan-usd"]);
    expect(groups[0].currencyTotals).toEqual([
      { currency: "SSP", amount: 3000, paidAmount: 1000, remainingAmount: 2000 },
      { currency: "USD", amount: 100, paidAmount: 20, remainingAmount: 80 },
    ]);
    expect(groups[0].amountInSalaryCurrency).toBe(103);
    expect(groups[0].paidInSalaryCurrency).toBe(21);
    expect(groups[0].remainingInSalaryCurrency).toBe(82);
    expect(groups[0].monthlyInstallmentInSalaryCurrency).toBe(26);
    expect(groups[0].activeLoanCount).toBe(2);
    expect(groups[0].firstDate).toBe("2026-12-01");
    expect(groups[0].lastDate).toBe("2026-12-05");
  });

  it("does not hide historical advances that have no linked employee ID", () => {
    const groups = groupEmployeeLoans(
      [
        {
          id: "legacy-loan",
          employee_name: "موظف قديم",
          amount: 150,
          paid_amount: 0,
          currency: "USD",
          status: "active",
          repayment_months: 3,
        },
      ] as any,
      [],
      (amount) => amount,
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].employeeName).toBe("موظف قديم");
    expect(groups[0].loans.map((loan) => loan.id)).toEqual(["legacy-loan"]);
  });

  it("keeps different employees in separate rows and includes settled advances in employee totals", () => {
    const loans = [
      {
        id: "loan-1",
        employee_id: "emp-1",
        amount: 50,
        paid_amount: 50,
        currency: "USD",
        date: "2026-12-01",
        repayment_months: 1,
        status: "paid",
      },
      {
        id: "loan-2",
        employee_id: "emp-2",
        amount: 70,
        paid_amount: 0,
        currency: "USD",
        date: "2026-12-02",
        repayment_months: 2,
        status: "active",
      },
    ] as any;

    const groups = groupEmployeeLoans(loans, [], (amount) => amount);

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.employeeId)).toEqual(["emp-2", "emp-1"]);
    expect(groups.find((group) => group.employeeId === "emp-1")?.paidLoanCount).toBe(1);
    expect(groups.find((group) => group.employeeId === "emp-2")?.activeLoanCount).toBe(1);
  });
});
