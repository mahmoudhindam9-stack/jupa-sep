import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";
import { translator } from "./translationService";

describe("Employee Custody (صرف وتسوية عهد الموظفين)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    erpStore.state.production_golive_reset_2026_12_06 = false; // explicit first-run fixture only
    erpStore.wipeAllFinancialTransactionsToZero(true);
  });

  it("rejects creating a custody without a selected employee", () => {
    const firstTreasuryId = erpStore.getState().treasuries[0]?.id || "tr-1";
    expect(() =>
      erpStore.createEmployeeCustody({
        employee_id: "",
        employee_name: "",
        treasury_id: firstTreasuryId,
        amount: 500,
        currency: "EGP",
        purpose: "عهدة مشتريات",
      }),
    ).toThrow();
  });

  it("saves numbered purchase rows & documents, then settles surplus back into treasury with balanced accounting journal", () => {
    const treasuries = (erpStore.getState().treasuries || []).filter((t) => !t.deleted);
    const treasury = treasuries.find((t) => t.currency === "EGP") || treasuries[0];
    expect(treasury).toBeTruthy();

    // Seed opening balance via a real receipt voucher so journal-backed treasury balance is 5000
    erpStore.createVoucher(
      "receipt",
      "رأسمال إضافي",
      5000,
      treasury.id,
      "رصيد افتتاحي للاختبار",
      "الإدارة",
      undefined,
      treasury.currency,
    );
    const balanceAfterSeed = erpStore
      .getState()
      .treasuries.find((t) => t.id === treasury.id)!.balance;
    expect(balanceAfterSeed).toBeCloseTo(5000, 2);

    // 1. Disburse custody via payment voucher
    const { custodyCode } = erpStore.ensureEmployeeCustodyAccounts();
    const voucher = erpStore.createVoucher(
      "payment",
      "صرف عهدة موظف",
      1000,
      treasury.id,
      "صرف عهدة مشتريات مطبخ",
      "المطعم",
      undefined,
      treasury.currency,
      undefined,
      custodyCode,
      {
        employee_id: "emp-mahmoud-hendam",
        employee_name: "محمود هندام",
        is_custody: true,
      },
    );

    const custody = erpStore.createEmployeeCustody({
      voucher_id: voucher.id,
      voucher_reference: voucher.reference_number,
      employee_id: "emp-mahmoud-hendam",
      employee_name: "محمود هندام",
      treasury_id: treasury.id,
      treasury_name: treasury.name_ar,
      amount: 1000,
      currency: treasury.currency,
      purpose: "مشتريات طوارئ مطبخ",
    });

    expect(custody.status).toBe("open");
    expect(custody.amount).toBe(1000);
    expect(custody.difference_amount).toBe(1000);

    // 2. Record numbered purchase rows + receipt attachment inside the custody
    const updated = erpStore.updateEmployeeCustody(custody.id, {
      purchase_lines: [
        { description: "خضروات طازجة", quantity: 10, unit_price: 45, receipt_number: "R-101" },
        { description: "منظفات مطبخ", quantity: 5, unit_price: 50, receipt_number: "R-102" },
      ],
      attachments: [
        {
          name: "receipt-101.png",
          mime_type: "image/png",
          data_url: "data:image/png;base64,iVBORw0KGgo=",
          size: 1024,
        },
      ],
    });

    expect(updated.purchase_lines).toHaveLength(2);
    expect(updated.purchase_lines[0].line_number).toBe(1);
    expect(updated.purchase_lines[1].line_number).toBe(2);
    expect(updated.total_purchases).toBe(700);
    expect(updated.difference_amount).toBe(300);
    expect(updated.attachments).toHaveLength(1);
    expect(updated.status).toBe("open");

    // 3. Settle custody -> 300 returns to treasury + balanced journal posted
    const settled = erpStore.settleEmployeeCustody(custody.id, {
      settlement_treasury_id: treasury.id,
      settlement_notes: "تم رد الباقي للخزينة",
    });

    expect(settled.status).toBe("settled");
    expect(settled.settlement_action).toBe("return_to_treasury");
    expect(settled.difference_amount).toBe(300);
    expect(settled.settlement_journal_id).toBeTruthy();

    const finalTreasuryBalance = erpStore
      .getState()
      .treasuries.find((t) => t.id === treasury.id)!.balance;
    // Started at balanceAfterSeed, withdrew 1000, returned 300 -> net -700
    expect(finalTreasuryBalance).toBeCloseTo(balanceAfterSeed - 700, 2);

    const je = erpStore
      .getState()
      .journalEntries.find((j) => j.id === settled.settlement_journal_id);
    expect(je).toBeTruthy();
    const totalDebit = je!.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
    const totalCredit = je!.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
    expect(totalDebit).toBeCloseTo(1000, 2);
    expect(totalCredit).toBeCloseTo(1000, 2);
  });

  it("posts each custody purchase line to its selected expense account", () => {
    const treasury = (erpStore.getState().treasuries || []).find(
      (item) =>
        !item.deleted &&
        item.status !== "inactive" &&
        item.status !== "closed" &&
        ["USD", "EGP", "SSP"].includes(String(item.currency || "").toUpperCase()),
    );
    expect(treasury).toBeTruthy();

    erpStore.ensureEmployeeCustodyAccounts();
    const state = erpStore.getState();
    const expenseAccounts = (state.accounts || []).filter(
      (account) =>
        account.type === "expense" &&
        account.status === "active" &&
        (Number(account.level) === 4 || (!account.level && account.code.length >= 6)),
    );
    const firstAccount = expenseAccounts[0];
    expect(firstAccount).toBeTruthy();

    let secondAccount = expenseAccounts.find((account) => account.code !== firstAccount.code);
    if (!secondAccount) {
      secondAccount = {
        code: "31999998",
        name_ar: "حساب اختبار مصروفات العهد",
        name_en: "Custody Expense Test Account",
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

    const custody = erpStore.createEmployeeCustody({
      employee_id: "emp-custody-account-test",
      employee_name: "موظف اختبار الحسابات",
      treasury_id: treasury!.id,
      treasury_name: treasury!.name_ar,
      amount: 200,
      currency: treasury!.currency,
      purpose: "اختبار توزيع مشتريات العهدة على حساباتها",
    });

    erpStore.updateEmployeeCustody(custody.id, {
      purchase_lines: [
        {
          description: "مواد تنظيف",
          account_code: firstAccount!.code,
          quantity: 1,
          unit_price: 125,
        },
        {
          description: "مستلزمات مكتبية",
          account_code: secondAccount!.code,
          quantity: 1,
          unit_price: 75,
        },
      ],
    });

    const settled = erpStore.settleEmployeeCustody(custody.id, {
      settlement_treasury_id: treasury!.id,
      expense_account_code: firstAccount!.code,
    });
    const journal = erpStore
      .getState()
      .journalEntries.find((entry) => entry.id === settled.settlement_journal_id);

    expect(journal).toBeTruthy();
    const postedPurchaseLines = journal!.lines.filter(
      (line) => line.debit > 0 && [firstAccount!.code, secondAccount!.code].includes(line.account_code),
    );
    expect(postedPurchaseLines).toHaveLength(2);
    expect(postedPurchaseLines.map((line) => line.account_code)).toEqual([
      firstAccount!.code,
      secondAccount!.code,
    ]);
    expect(postedPurchaseLines.map((line) => Number(line.debit))).toEqual([125, 75]);

    const totalDebit = journal!.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0);
    const totalCredit = journal!.lines.reduce((sum, line) => sum + Number(line.credit || 0), 0);
    expect(totalDebit).toBeCloseTo(200, 2);
    expect(totalCredit).toBeCloseTo(200, 2);
  });

  it("settles overspent custody by paying the difference to the employee with a balanced journal", () => {
    const treasuries = (erpStore.getState().treasuries || []).filter((t) => !t.deleted);
    const treasury = treasuries.find((t) => t.currency === "EGP") || treasuries[0];

    erpStore.createVoucher(
      "receipt",
      "رأسمال إضافي",
      3000,
      treasury.id,
      "رصيد اختبار",
      "الإدارة",
      undefined,
      treasury.currency,
    );
    const beforeCustody = erpStore
      .getState()
      .treasuries.find((t) => t.id === treasury.id)!.balance;
    expect(beforeCustody).toBeCloseTo(3000, 2);

    const custody = erpStore.createEmployeeCustody({
      employee_id: "emp-mahmoud-hendam",
      employee_name: "محمود هندام",
      treasury_id: treasury.id,
      amount: 500,
      currency: treasury.currency,
      purpose: "شراء قطع غيار",
    });

    erpStore.updateEmployeeCustody(custody.id, {
      purchase_lines: [{ description: "قطع غيار فورية", quantity: 1, unit_price: 650 }],
    });

    const settled = erpStore.settleEmployeeCustody(custody.id, {
      settlement_treasury_id: treasury.id,
    });

    expect(settled.status).toBe("settled");
    expect(settled.settlement_action).toBe("pay_employee");
    expect(settled.difference_amount).toBe(-150);

    const afterSettlement = erpStore
      .getState()
      .treasuries.find((t) => t.id === treasury.id)!.balance;
    // Difference of 150 paid out of treasury to employee
    expect(afterSettlement).toBeCloseTo(beforeCustody - 150, 2);

    const je = erpStore
      .getState()
      .journalEntries.find((j) => j.id === settled.settlement_journal_id);
    expect(je).toBeTruthy();
    const totalDebit = je!.lines.reduce((s, l) => s + Number(l.debit || 0), 0);
    const totalCredit = je!.lines.reduce((s, l) => s + Number(l.credit || 0), 0);
    expect(totalDebit).toBeCloseTo(650, 2);
    expect(totalCredit).toBeCloseTo(650, 2);
  });

  it("posts custody stock purchases to an asset account and deduplicates the linked goods receipt", () => {
    const treasury = (erpStore.getState().treasuries || []).find(
      (item) => !item.deleted && item.status !== "inactive" && item.status !== "closed",
    );
    expect(treasury).toBeTruthy();

    const state = erpStore.getState();
    let inventoryAccount = (state.accounts || []).find(
      (account) =>
        account.type === "asset" &&
        account.status === "active" &&
        (Number(account.level) === 4 || (!account.level && String(account.code || "").length >= 6)),
    );
    if (!inventoryAccount) {
      inventoryAccount = {
        code: "12019997",
        name_ar: "حساب اختبار مخزون العهد",
        name_en: "Custody Inventory Test Asset",
        type: "asset",
        balance: 0,
        parent_code: "12010",
        level: 4,
        status: "active",
        initial_balance: 0,
      } as any;
      state.accounts.push(inventoryAccount);
      erpStore.saveState();
    }

    const custody = erpStore.createEmployeeCustody({
      employee_id: "emp-custody-stock-test",
      employee_name: "موظف اختبار مشتريات المخزون",
      treasury_id: treasury!.id,
      treasury_name: treasury!.name_ar,
      amount: 90,
      currency: treasury!.currency,
      purpose: "شراء خامات مخزنية",
    });

    erpStore.updateEmployeeCustody(custody.id, {
      purchase_lines: [
        {
          id: "custody-stock-line-1",
          description: "زيت طهي",
          line_type: "inventory",
          inventory_id: "inventory-custody-stock-test",
          warehouse_id: "warehouse-main-test",
          unit: "زجاجة",
          quantity: 3,
          unit_price: 30,
        },
      ],
    });

    const storedStockLine = erpStore
      .getEmployeeCustodies()
      .find((entry) => entry.id === custody.id)
      ?.purchase_lines?.[0];
    expect(storedStockLine?.line_type).toBe("inventory");
    expect(storedStockLine?.inventory_id).toBe("inventory-custody-stock-test");
    expect(storedStockLine?.warehouse_id).toBe("warehouse-main-test");
    expect(storedStockLine?.unit).toBe("زجاجة");

    const stockReceiptPayload = {
      type: "goods_receipt",
      date: new Date().toISOString(),
      branch_id: state.currentBranchId,
      items: [
        {
          inventory_id: "inventory-custody-stock-test",
          quantity: 3,
          unit_cost: 30,
        },
      ],
      notes: `سند استلام مشتريات عهدة #${custody.custody_number}`,
      status: "approved",
      source_custody_id: custody.id,
    };
    const firstReceipt = erpStore.addInventoryDocument(stockReceiptPayload as any);
    const duplicateReceipt = erpStore.addInventoryDocument(stockReceiptPayload as any);
    expect(duplicateReceipt.id).toBe(firstReceipt.id);
    expect(
      erpStore.getState().inventoryDocuments.filter(
        (doc: any) => doc.source_custody_id === custody.id,
      ),
    ).toHaveLength(1);

    erpStore.updateEmployeeCustody(custody.id, {
      inventory_receipt_document_id: firstReceipt.id,
      inventory_receipt_reference: firstReceipt.doc_number,
      inventory_received_at: new Date().toISOString(),
    });
    const settled = erpStore.settleEmployeeCustody(custody.id, {
      settlement_treasury_id: treasury!.id,
      inventory_asset_account_code: inventoryAccount!.code,
    });

    const journal = erpStore
      .getState()
      .journalEntries.find((entry) => entry.id === settled.settlement_journal_id);
    expect(journal).toBeTruthy();
    expect(
      journal!.lines.some(
        (line) =>
          line.account_code === inventoryAccount!.code &&
          Number(line.debit) === 90 &&
          Number(line.credit) === 0,
      ),
    ).toBe(true);
    const totalDebit = journal!.lines.reduce((sum, line) => sum + Number(line.debit || 0), 0);
    const totalCredit = journal!.lines.reduce((sum, line) => sum + Number(line.credit || 0), 0);
    expect(totalDebit).toBeCloseTo(90, 2);
    expect(totalCredit).toBeCloseTo(90, 2);
    expect(settled.inventory_receipt_reference).toBe(firstReceipt.doc_number);
    expect(settled.status).toBe("settled");
  });

  it("translates new Custody, Captain Alerts, and Offline Sync labels cleanly to English", () => {
    expect(translator.translateTextString("تسوية العهدة")).toBe("Settle Custody");
    expect(translator.translateTextString("تسجيل المشتريات")).toBe("Record Purchases");
    expect(translator.translateTextString("التنبيه الصوتي مُفعّل")).toBe("Loud Alerts On");
    expect(translator.translateTextString("أوفلاين")).toBe("Offline");
  });
});
