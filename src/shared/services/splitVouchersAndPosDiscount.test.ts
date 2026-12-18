import { describe, it, expect, beforeEach } from "vitest";
import { erpStore } from "./erpStore";
import { getDefaultPermissionsForRole } from "./userAuthorization";
import { buildHalfA4VoucherHtml } from "../utils/printAccountingDocument";
import {
  calculatePosDiscount,
  getEmployeeDailyDiscountUsage,
  recordEmployeeDailyDiscountUsage,
  EMPLOYEE_DAILY_DISCOUNT_STORAGE_KEY,
} from "../utils/posDiscount";
import { printerService } from "./printerService";

function setupManagerUser() {
  const managerUser = {
    id: "usr-mgr-split-1",
    username: "mgr_split_test",
    full_name: "مدير اختبار السندات والخصومات",
    role: "manager",
    permissions: getDefaultPermissionsForRole("manager"),
    is_active: true,
  };
  localStorage.setItem("local_system_users", JSON.stringify([managerUser]));
  localStorage.setItem("restocash_auth_user", "mgr_split_test");
  localStorage.setItem("restocash_user_role", "manager");
  erpStore.setCurrentUser("mgr_split_test");
}

describe("Multi-item split vouchers, POS discounts & employee 50% daily item discount", () => {
  beforeEach(() => {
    localStorage.clear();
    const state = erpStore.getState();
    state.vouchers = [];
    state.journalEntries = [];
    state.auditLog = [];
    state.parkShifts = [];
    state.parkActiveShift = null;
    state.parkTicketTransactions = [];
    state.restaurantShifts = [];
    state.restaurantActiveShift = null;
  });

  it("creates, updates, prints, and reverts multi-line split payment and receipt vouchers with balanced compound GL entries", () => {
    setupManagerUser();
    const state = erpStore.getState();
    const usdTreasury = state.treasuries.find((t) => !t.deleted && t.currency === "USD")!;
    const initialUsdBalance = Number(usdTreasury.balance || 0);
    const expenseAccounts = state.accounts.filter((a) => a.level === 4 && a.type === "expense");
    const revenueAccounts = state.accounts.filter((a) => a.level === 4 && a.type === "revenue");
    const accExpA = expenseAccounts[0];
    const accExpB = expenseAccounts[1] || expenseAccounts[0];
    const accRevA = revenueAccounts[0];
    const accRevB = revenueAccounts[1] || revenueAccounts[0];

    // Reject mismatched split sums
    expect(() =>
      erpStore.createVoucher(
        "payment",
        "صيانة وتشغيل",
        100,
        usdTreasury.id,
        "صرف مجمع",
        "الإدارة (Administration)",
        undefined,
        "USD",
        1,
        accExpA.code,
        {
          beneficiary: "مورد متنوع",
          split_lines: [
            { id: "l1", category: "صيانة", account_code: accExpA.code, account_name: accExpA.name_ar, description: "أدوات", amount: 40 },
            { id: "l2", category: "نظافة", account_code: accExpB.code, account_name: accExpB.name_ar, description: "منظفات", amount: 45 },
          ],
        },
      ),
    ).toThrow(/مجموع مبالغ البنود/);

    // Valid multi-item payment voucher ($100 split $60 + $40)
    const payVoucher = erpStore.createVoucher(
      "payment",
      "صيانة وتشغيل",
      100,
      usdTreasury.id,
      "فاتورة مجمعة",
      "الإدارة (Administration)",
      undefined,
      "USD",
      1,
      accExpA.code,
      {
        beneficiary: "مورد التوريدات",
        split_lines: [
          { id: "l1", category: "صيانة وتشغيل", account_code: accExpA.code, account_name: accExpA.name_ar, description: "صيانة فرن", amount: 60 },
          { id: "l2", category: "مستلزمات نظافة", account_code: accExpB.code, account_name: accExpB.name_ar, description: "مواد تنظيف", amount: 40 },
        ],
      },
    );

    expect(payVoucher.split_lines).toHaveLength(2);
    expect(Number(usdTreasury.balance)).toBeCloseTo(initialUsdBalance - 100, 2);

    const je = erpStore.getState().journalEntries.find((j) => j.id === payVoucher.journal_entry_id)!;
    expect(je.lines).toHaveLength(3); // 2 expense debits + 1 treasury credit
    const sumDebit = je.lines.reduce((s, l) => s + l.debit, 0);
    const sumCredit = je.lines.reduce((s, l) => s + l.credit, 0);
    expect(sumDebit).toBeCloseTo(100, 2);
    expect(sumCredit).toBeCloseTo(100, 2);

    // Update split lines to $120 ($75 + $45)
    const updatedPayVoucher = erpStore.updateVoucher(payVoucher.id, {
      amount: 120,
      split_lines: [
        { id: "l1", category: "صيانة وتشغيل", account_code: accExpA.code, account_name: accExpA.name_ar, description: "صيانة فرن كاملة", amount: 75 },
        { id: "l2", category: "مستلزمات نظافة", account_code: accExpB.code, account_name: accExpB.name_ar, description: "منظفات إضافية", amount: 45 },
      ],
    });
    expect(updatedPayVoucher.amount).toBe(120);
    expect(updatedPayVoucher.split_lines).toHaveLength(2);
    expect(Number(usdTreasury.balance)).toBeCloseTo(initialUsdBalance - 120, 2);

    // Print HTML includes split-lines table and escaped text
    const html = buildHalfA4VoucherHtml({
      voucherType: "payment",
      title: `سند صرف #${updatedPayVoucher.reference_number}`,
      entityTitle: "Dream Park",
      departmentLabel: "الإدارة",
      documentNo: updatedPayVoucher.reference_number || updatedPayVoucher.id,
      dateText: updatedPayVoucher.created_at,
      amount: updatedPayVoucher.amount,
      currency: "USD",
      treasuryName: usdTreasury.name_ar,
      accountName: "متعدد الحسابات (2 بنود)",
      partyLabel: "يصرف إلى",
      partyName: updatedPayVoucher.beneficiary,
      category: "متعدد البنود",
      description: updatedPayVoucher.description,
      splitLines: updatedPayVoucher.split_lines,
    });
    expect(html).toContain("صيانة فرن كاملة");
    expect(html).toContain("منظفات إضافية");
    expect(html).toContain("75.00 USD");
    expect(html).toContain("45.00 USD");

    // Multi-item receipt voucher
    const recVoucher = erpStore.createVoucher(
      "receipt",
      "تحصيل إيجار",
      150,
      usdTreasury.id,
      "تحصيل إيجار وكهرباء",
      "المول (Mall)",
      undefined,
      "USD",
      1,
      accRevA.code,
      {
        beneficiary: "مستأجر المول",
        split_lines: [
          { id: "r1", category: "إيجار", account_code: accRevA.code, account_name: accRevA.name_ar, description: "إيجار المحل", amount: 100 },
          { id: "r2", category: "مرافق", account_code: accRevB.code, account_name: accRevB.name_ar, description: "رسوم كهرباء", amount: 50 },
        ],
      },
    );
    expect(recVoucher.split_lines).toHaveLength(2);
    expect(Number(usdTreasury.balance)).toBeCloseTo(initialUsdBalance - 120 + 150, 2);

    // Revert restores balance cleanly
    erpStore.revertVoucher(payVoucher.id, "اختبار عكس سند متعدد البنود");
    expect(Number(usdTreasury.balance)).toBeCloseTo(initialUsdBalance + 150, 2);
  });

  it("calculates percent, USD, SSP, and employee 50% single-item daily discounts accurately across currencies", () => {
    const items = [
      { key: "k1", name: "بيتزا كبيرة", unitPriceUsd: 10, qty: 2 }, // $20
      { key: "k2", name: "عصير طازج", unitPriceUsd: 4, qty: 1 },   // $4
    ];
    // Total subtotal = $24 USD; at 4500 rate = 108,000 SSP

    // 1. Regular percentage discount (15% of $24 = $3.60 -> net $20.40 USD / 91,800 SSP)
    const pctResult = calculatePosDiscount({
      items,
      regularDiscountType: "percent",
      regularDiscountValue: 15,
      regularDiscountCurrency: "USD",
      sspRate: 4500,
    });
    expect(pctResult.subtotalUsd).toBe(24);
    expect(pctResult.regularDiscountUsd).toBe(3.6);
    expect(pctResult.netTotalUsd).toBe(20.4);
    expect(pctResult.netTotalSsp).toBe(91800);

    // 2. Fixed SSP discount (18,000 SSP off 108,000 SSP -> net 90,000 SSP / $20 USD)
    const sspFixedResult = calculatePosDiscount({
      items,
      regularDiscountType: "fixed",
      regularDiscountValue: 18000,
      regularDiscountCurrency: "SSP",
      sspRate: 4500,
    });
    expect(sspFixedResult.totalDiscountUsd).toBe(4);
    expect(sspFixedResult.totalDiscountSsp).toBe(18000);
    expect(sspFixedResult.netTotalUsd).toBe(20);
    expect(sspFixedResult.netTotalSsp).toBe(90000);

    // 3. Employee 50% discount on ONE unit of item k1 ($10 * 50% = $5), NOT both units!
    const empResult = calculatePosDiscount({
      items,
      regularDiscountType: "percent",
      regularDiscountValue: 0,
      regularDiscountCurrency: "USD",
      sspRate: 4500,
      employee50Active: true,
      employeeTargetLineKey: "k1",
    });
    expect(empResult.employeeDiscountUsd).toBe(5);
    expect(empResult.employeeDiscountSsp).toBe(22500);
    expect(empResult.employeeTargetItemName).toBe("بيتزا كبيرة");
    expect(empResult.netTotalUsd).toBe(19);
    expect(empResult.netTotalSsp).toBe(85500);

    // 4. Daily once-per-day tracker blocks repeat usage for same employee name or ID on same date
    expect(
      getEmployeeDailyDiscountUsage({ employeeId: "emp-1", employeeName: "أحمد علي" }),
    ).toBeNull();
    recordEmployeeDailyDiscountUsage({
      employeeId: "emp-1",
      employeeName: "أحمد علي",
      receiptNumber: "1045",
      itemName: "بيتزا كبيرة",
      discountUsd: 5,
      source: "restaurant",
    });
    const storedRaw = localStorage.getItem(EMPLOYEE_DAILY_DISCOUNT_STORAGE_KEY);
    expect(storedRaw).toContain("أحمد علي");
    const foundById = getEmployeeDailyDiscountUsage({ employeeId: "emp-1" });
    const foundByName = getEmployeeDailyDiscountUsage({ employeeName: "أحمد علي" });
    expect(foundById?.receiptNumber).toBe("1045");
    expect(foundByName?.itemName).toBe("بيتزا كبيرة");
  });

  it("records Park POS employee 50% discount and renders SSP & Employee fields on receipts cleanly", () => {
    setupManagerUser();
    erpStore.startNewParkShift({
      shift_number: "وردية حديقة خصم موظف",
      currency: "USD",
      exchange_rate: 4500,
      ssp_exchange_rate: 4500,
      require_exchange_rate: true,
    });

    const sale = erpStore.processParkTicketSale({
      items: [{ ticket_id: "t-1", name_ar: "تذكرة ألعاب كاملة", price_usd: 20, quantity: 1 }],
      currency: "SSP",
      exchange_rate: 4500,
      payment_method: "cash",
      discount_usd: 10,
      discount_type: "percent",
      discount_value: 0,
      discount_currency: "USD",
      employee_id: "emp-park-1",
      employee_name: "سارة محمد",
      employee_discount_usd: 10,
      employee_discount_item_id: "t-1",
      employee_discount_item_name: "تذكرة ألعاب كاملة",
      cash_settlement: {
        totalUsd: 10,
        totalSsp: 45000,
        sspRate: 4500,
        mode: "SSP",
        primaryCurrency: "SSP",
        receivedUsd: 0,
        receivedSsp: 50000,
        paidEquivUsd: 11.11,
        remainingUsd: 0,
        remainingSsp: 0,
        changeUsd: 0,
        changeSsp: 5000,
        changeEquivUsd: 1.11,
        netUsdToUsdWallet: 0,
        netSspToSspWallet: 45000,
        isSufficient: true,
        isChangeValid: true,
        changeExcessUsd: 0,
        summaryNoteAr: "المدفوع: 50,000 SSP | الباقي: 5,000 SSP",
        summaryNoteEn: "Paid: 50,000 SSP | Change: 5,000 SSP",
      },
    });

    expect(sale.transaction.employee_name).toBe("سارة محمد");
    expect(sale.transaction.employee_discount_usd).toBe(10);
    expect(sale.transaction.total_usd).toBe(10);
    expect(sale.transaction.total_paid_in_currency).toBe(45000);

    const receiptHtml = printerService.buildHalfA4ReceiptHtml({
      orderNumber: sale.transaction.tx_number,
      orderType: "تذاكر دخول حديقة ومرافق المول",
      paymentMethod: "نقدي",
      cashierName: "الكاشير",
      employeeName: "سارة محمد",
      items: [{ name: "تذكرة ألعاب كاملة", quantity: 1, price: 90000 }],
      subtotal: 90000,
      discount: 45000,
      employeeDiscount: 45000,
      employeeDiscountItemName: "تذكرة ألعاب كاملة",
      total: 45000,
      totalPaidInCurrency: 45000,
      currency: "SSP",
      exchangeRate: 4500,
      cashSettlement: sale.transaction.cash_settlement,
    });

    expect(receiptHtml).toContain("سارة محمد");
    expect(receiptHtml).toContain("خصم موظف 50%");
    expect(receiptHtml).toContain("90,000 SSP");
    expect(receiptHtml).toContain("45,000 SSP");
    expect(receiptHtml).toContain("50,000 SSP");
    expect(receiptHtml).toContain("5,000 SSP");
  });
});
