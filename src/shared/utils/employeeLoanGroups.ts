import type { Employee, EmployeeLoan } from "@/shared/services/erpTypes";

export interface EmployeeLoanCurrencyTotals {
  currency: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
}

export interface EmployeeLoanGroup {
  employeeId: string;
  employeeName: string;
  salaryCurrency: string;
  loans: EmployeeLoan[];
  currencyTotals: EmployeeLoanCurrencyTotals[];
  amountInSalaryCurrency: number;
  paidInSalaryCurrency: number;
  remainingInSalaryCurrency: number;
  monthlyInstallmentInSalaryCurrency: number;
  dailyInstallmentInSalaryCurrency: number;
  activeLoanCount: number;
  paidLoanCount: number;
  firstDate: string;
  lastDate: string;
  firstDeductionDate: string;
}

type CurrencyConverter = (
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  customFromRate?: number,
) => number;

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

/**
 * Groups the employee-loan ledger for display only. The source loan records and
 * their linked vouchers remain separate so each disbursement and repayment is
 * still individually traceable.
 */
export function groupEmployeeLoans(
  loans: EmployeeLoan[] = [],
  employees: Employee[] = [],
  convertAmount: CurrencyConverter,
): EmployeeLoanGroup[] {
  const employeesById = new Map(employees.map((employee) => [String(employee.id), employee]));
  const grouped = new Map<string, EmployeeLoanGroup & { currencyMap: Map<string, EmployeeLoanCurrencyTotals> }>();

  for (const loan of loans || []) {
    if (!loan || !loan.id) continue;
    const linkedEmployeeId = String(loan.employee_id || "").trim();
    const fallbackEmployeeName = String((loan as any).employee_name || "").trim();
    const employeeId =
      linkedEmployeeId ||
      (fallbackEmployeeName
        ? `unlinked:${fallbackEmployeeName.toLowerCase()}`
        : `unlinked:${loan.id}`);
    const employee = linkedEmployeeId ? employeesById.get(linkedEmployeeId) : undefined;
    const salaryCurrency = String(
      employee?.currency || loan.salary_currency || loan.currency || "USD",
    ).toUpperCase();
    const loanCurrency = String(loan.currency || salaryCurrency).toUpperCase();
    const amount = Math.max(0, Number(loan.amount || 0));
    const paidAmount = Math.min(amount, Math.max(0, Number(loan.paid_amount || 0)));
    const remainingAmount = Math.max(0, amount - paidAmount);

    let group = grouped.get(employeeId);
    if (!group) {
      group = {
        employeeId,
        employeeName: String(employee?.name || fallbackEmployeeName || "موظف محذوف"),
        salaryCurrency,
        loans: [],
        currencyTotals: [],
        amountInSalaryCurrency: 0,
        paidInSalaryCurrency: 0,
        remainingInSalaryCurrency: 0,
        monthlyInstallmentInSalaryCurrency: 0,
        dailyInstallmentInSalaryCurrency: 0,
        activeLoanCount: 0,
        paidLoanCount: 0,
        firstDate: "",
        lastDate: "",
        firstDeductionDate: "",
        currencyMap: new Map(),
      };
      grouped.set(employeeId, group);
    }

    group.loans.push(loan);
    const currencyTotal = group.currencyMap.get(loanCurrency) || {
      currency: loanCurrency,
      amount: 0,
      paidAmount: 0,
      remainingAmount: 0,
    };
    currencyTotal.amount = roundMoney(currencyTotal.amount + amount);
    currencyTotal.paidAmount = roundMoney(currencyTotal.paidAmount + paidAmount);
    currencyTotal.remainingAmount = roundMoney(currencyTotal.remainingAmount + remainingAmount);
    group.currencyMap.set(loanCurrency, currencyTotal);

    const rate = Number(loan.exchange_rate || 0) || undefined;
    const convert = (value: number) => {
      const converted = convertAmount(value, loanCurrency, salaryCurrency, rate);
      return Number.isFinite(converted) ? converted : 0;
    };
    group.amountInSalaryCurrency = roundMoney(group.amountInSalaryCurrency + convert(amount));
    group.paidInSalaryCurrency = roundMoney(group.paidInSalaryCurrency + convert(paidAmount));
    group.remainingInSalaryCurrency = roundMoney(
      group.remainingInSalaryCurrency + convert(remainingAmount),
    );

    if (remainingAmount > 0.005 && loan.status === "active") {
      group.activeLoanCount += 1;
      const mode = loan.deduction_frequency === "daily" ? "daily" : "monthly";
      if (mode === "daily") {
        const days = Math.max(1, Number(loan.repayment_days || 1));
        const installment = Number(loan.daily_deduction || amount / days);
        group.dailyInstallmentInSalaryCurrency = roundMoney(
          group.dailyInstallmentInSalaryCurrency + convert(installment),
        );
      } else {
        const months = Math.max(1, Number(loan.repayment_months || 1));
        group.monthlyInstallmentInSalaryCurrency = roundMoney(
          group.monthlyInstallmentInSalaryCurrency + convert(amount / months),
        );
      }
      const deductionDate = String(loan.deduction_start_date || loan.date || "").slice(0, 10);
      if (
        deductionDate &&
        (!group.firstDeductionDate || deductionDate < group.firstDeductionDate)
      ) {
        group.firstDeductionDate = deductionDate;
      }
    } else {
      group.paidLoanCount += 1;
    }

    const loanDate = String(loan.date || loan.created_at || "").slice(0, 10);
    if (loanDate && (!group.firstDate || loanDate < group.firstDate)) {
      group.firstDate = loanDate;
    }
    if (loanDate && (!group.lastDate || loanDate > group.lastDate)) {
      group.lastDate = loanDate;
    }
  }

  return Array.from(grouped.values())
    .map((group) => ({
      ...group,
      // Keep the individual advance history newest-first, using the original
      // transaction timestamp rather than the order in which sync delivered it.
      loans: [...group.loans].sort((a, b) => {
        const timeA = Date.parse(String(a.created_at || a.date || a.timestamp || "")) || 0;
        const timeB = Date.parse(String(b.created_at || b.date || b.timestamp || "")) || 0;
        if (timeA !== timeB) return timeB - timeA;
        return String(b.id || "").localeCompare(String(a.id || ""));
      }),
      currencyTotals: Array.from(group.currencyMap.values()).sort((a, b) =>
        a.currency.localeCompare(b.currency),
      ),
    }))
    .sort((a, b) => {
      const latestA = Date.parse(String(a.lastDate || "")) || 0;
      const latestB = Date.parse(String(b.lastDate || "")) || 0;
      if (latestA !== latestB) return latestB - latestA;
      return a.employeeName.localeCompare(b.employeeName, "ar");
    });
}
