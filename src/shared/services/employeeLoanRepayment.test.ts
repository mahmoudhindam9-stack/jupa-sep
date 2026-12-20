import { describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";

describe("employee loan repayment allocation", () => {
  it("distributes one payroll deduction across all active advances for the employee, oldest first", () => {
    const originalState = erpStore.state;
    try {
      erpStore.state = erpStore.getDefaultState();
      erpStore.state.loans = [
        {
          id: "loan-oldest",
          employee_id: "employee-1",
          amount: 100,
          paid_amount: 0,
          currency: "USD",
          date: "2026-10-01",
          repayment_months: 2,
          status: "active",
        },
        {
          id: "loan-newer",
          employee_id: "employee-1",
          amount: 100,
          paid_amount: 0,
          currency: "USD",
          date: "2026-11-01",
          repayment_months: 2,
          status: "active",
        },
        {
          id: "another-employee-loan",
          employee_id: "employee-2",
          amount: 200,
          paid_amount: 0,
          currency: "USD",
          date: "2026-09-01",
          repayment_months: 2,
          status: "active",
        },
      ] as any;

      const allocations = erpStore.applyPayrollLoanRepayments("employee-1", 125, "USD");

      expect(allocations).toEqual([
        { loanId: "loan-oldest", amount: 100, currency: "USD" },
        { loanId: "loan-newer", amount: 25, currency: "USD" },
      ]);
      expect(erpStore.state.loans.find((loan: any) => loan.id === "loan-oldest")?.paid_amount).toBe(100);
      expect(erpStore.state.loans.find((loan: any) => loan.id === "loan-oldest")?.status).toBe("paid");
      expect(erpStore.state.loans.find((loan: any) => loan.id === "loan-newer")?.paid_amount).toBe(25);
      expect(erpStore.state.loans.find((loan: any) => loan.id === "loan-newer")?.status).toBe("active");
      expect(erpStore.state.loans.find((loan: any) => loan.id === "another-employee-loan")?.paid_amount).toBe(0);
    } finally {
      erpStore.state = originalState;
      erpStore.notify();
    }
  });

  it("caps repayments at the original loan amount and stamps the loan record", () => {
    const originalState = erpStore.state;
    try {
      erpStore.state = erpStore.getDefaultState();
      erpStore.state.loans = [
        {
          id: "loan-cap",
          employee_id: "employee-1",
          amount: 80,
          paid_amount: 60,
          currency: "USD",
          status: "active",
        },
      ] as any;

      erpStore.repayLoan("loan-cap", 50);

      const loan = erpStore.state.loans[0];
      expect(loan.paid_amount).toBe(80);
      expect(loan.status).toBe("paid");
      expect(loan.updated_at).toBeTruthy();
      expect(loan.updated_by).toBeTruthy();
    } finally {
      erpStore.state = originalState;
      erpStore.notify();
    }
  });
});
