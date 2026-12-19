import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";

describe("Daily Expense Batch Posting", () => {
  beforeEach(() => {
    window.localStorage.clear();
    erpStore.state.production_golive_reset_2026_12_06 = false; // explicit first-run fixture only
    erpStore.wipeAllFinancialTransactionsToZero(true);
  });

  it("creates a balanced voucher and journal per row while preserving each row currency and treasury", () => {
    erpStore.ensureEmployeeCustodyAccounts();
    const state = erpStore.getState();
    const activeTreasuries = (state.treasuries || []).filter(
      (treasury) =>
        !treasury.deleted &&
        treasury.status !== "inactive" &&
        treasury.status !== "closed" &&
        ["USD", "EGP", "SSP"].includes(String(treasury.currency || "").toUpperCase()),
    );
    expect(activeTreasuries.length).toBeGreaterThan(0);

    const primaryTreasury = activeTreasuries[0];
    const secondTreasury =
      activeTreasuries.find(
        (treasury) => treasury.currency !== primaryTreasury.currency,
      ) ||
      activeTreasuries.find((treasury) => treasury.id !== primaryTreasury.id) ||
      primaryTreasury;

    const expenseAccounts = (state.accounts || []).filter(
      (account) =>
        account.type === "expense" &&
        account.status === "active" &&
        (Number(account.level) === 4 || (!account.level && account.code.length >= 6)),
    );
    expect(expenseAccounts.length).toBeGreaterThan(0);
    const firstAccount = expenseAccounts[0];
    let secondAccount = expenseAccounts.find(
      (account) => account.code !== firstAccount.code,
    );
    if (!secondAccount) {
      secondAccount = {
        code: "31999997",
        name_ar: "حساب اختبار المصروفات اليومية",
        name_en: "Daily Expense Test Account",
        type: "expense",
        balance: 0,
        parent_code: "31010",
        level: 4,
        status: "active",
        initial_balance: 0,
      };
      state.accounts.push(secondAccount);
      erpStore.saveState();
    }

    const lines = [
      {
        description: "مياه شرب للاستخدام اليومي",
        amount: 25,
        currency: primaryTreasury.currency as "USD" | "EGP" | "SSP",
        exchange_rate: erpStore.getExchangeRate(primaryTreasury.currency) || 1,
        treasury_id: primaryTreasury.id,
        account_code: firstAccount.code,
      },
      {
        description: "مستلزمات نظافة يومية",
        amount: 70,
        currency: secondTreasury.currency as "USD" | "EGP" | "SSP",
        exchange_rate: erpStore.getExchangeRate(secondTreasury.currency) || 1,
        treasury_id: secondTreasury.id,
        account_code: secondAccount.code,
      },
    ];

    const batch = erpStore.createDailyExpenseBatch(lines, {
      department: "admin",
      cost_center: "الإدارة",
      category: "مصروفات يومية متكررة",
    });

    expect(batch.vouchers).toHaveLength(2);
    expect(batch.vouchers[0].expense_batch_id).toBe(batch.batch_id);
    expect(batch.vouchers[1].expense_batch_id).toBe(batch.batch_id);
    expect(batch.vouchers[0].expense_batch_reference).toBe(batch.batch_reference);
    expect(batch.vouchers[1].expense_batch_reference).toBe(batch.batch_reference);
    expect(batch.vouchers[0].expense_batch_line_number).toBe(1);
    expect(batch.vouchers[1].expense_batch_line_number).toBe(2);

    batch.vouchers.forEach((voucher, index) => {
      const input = lines[index];
      expect(voucher.type).toBe("payment");
      expect(voucher.treasury_id).toBe(input.treasury_id);
      expect(voucher.currency).toBe(input.currency);
      expect(voucher.account_code).toBe(input.account_code);
      expect(voucher.description).toBe(input.description);
      expect(voucher.journal_entry_id).toBeTruthy();

      const journal = erpStore
        .getState()
        .journalEntries.find((entry) => entry.id === voucher.journal_entry_id);
      expect(journal).toBeTruthy();
      const expenseDebit = journal!.lines.find(
        (line) => line.account_code === input.account_code && line.debit > 0,
      );
      expect(expenseDebit).toBeTruthy();
      expect(Number(expenseDebit!.debit)).toBeCloseTo(input.amount, 2);

      const totalDebit = journal!.lines.reduce(
        (sum, line) => sum + Number(line.debit || 0),
        0,
      );
      const totalCredit = journal!.lines.reduce(
        (sum, line) => sum + Number(line.credit || 0),
        0,
      );
      expect(totalDebit).toBeCloseTo(totalCredit, 2);
    });
  });

  it("rejects invalid accounts before writing any voucher or treasury movement", () => {
    const before = erpStore.getState();
    const treasury = (before.treasuries || []).find(
      (item) =>
        !item.deleted &&
        item.status !== "inactive" &&
        item.status !== "closed" &&
        ["USD", "EGP", "SSP"].includes(String(item.currency || "").toUpperCase()),
    );
    expect(treasury).toBeTruthy();

    const countsBefore = {
      vouchers: (before.vouchers || []).length,
      journals: (before.journalEntries || []).length,
      treasuryTransactions: (before.treasuryTransactions || []).length,
    };

    expect(() =>
      erpStore.createDailyExpenseBatch([
        {
          description: "مصروف اختبار يجب رفضه",
          amount: 10,
          currency: treasury!.currency as "USD" | "EGP" | "SSP",
          exchange_rate: erpStore.getExchangeRate(treasury!.currency) || 1,
          treasury_id: treasury!.id,
          account_code: "INVALID-EXPENSE-ACCOUNT",
        },
      ]),
    ).toThrow();

    const after = erpStore.getState();
    expect((after.vouchers || []).length).toBe(countsBefore.vouchers);
    expect((after.journalEntries || []).length).toBe(countsBefore.journals);
    expect((after.treasuryTransactions || []).length).toBe(countsBefore.treasuryTransactions);
  });
});
