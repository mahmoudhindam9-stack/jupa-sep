import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";

describe("Voucher save and treasury movement integrity", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
  });

  it("uses the highest existing yearly voucher serial across archived and active rows", () => {
    const treasury = erpStore.getState().treasuries.find(
      (item) => item.account_code === "13010100" && !item.deleted,
    );
    expect(treasury).toBeDefined();
    const year = new Date().getFullYear();

    erpStore.state.vouchers = [
      { id: "archived-82", reference_number: `PV-${year}-0082`, deleted: true },
      { id: "active-81", reference_number: `RV-${year}-0081`, deleted: false },
      { id: "older-74", reference_number: `PV-${year}-0074`, deleted: false },
    ] as any;

    const first = erpStore.createVoucher(
      "payment", "مصروفات نثرية وإدارية", 25, treasury!.id, "اختبار الرقم التسلسلي الأول",
      "الإدارة (Administration)", undefined, "USD", 1, "31010160", { department: "admin" },
    );
    const second = erpStore.createVoucher(
      "receipt", "إيرادات تشغيلية", 30, treasury!.id, "اختبار الرقم التسلسلي الثاني",
      "الإدارة (Administration)", undefined, "USD", 1, "420101", { department: "admin" },
    );

    expect(first.reference_number).toBe(`PV-${year}-0083`);
    expect(second.reference_number).toBe(`RV-${year}-0084`);
    const samePaperNumberFromAnotherOfflineCopy = erpStore.createVoucher(
      "payment", "مصروفات نثرية وإدارية", 10, treasury!.id, "تكرار رقم ورقي من نسخة أخرى",
      "الإدارة (Administration)", undefined, "USD", 1, "31010160",
      { department: "admin", reference_number: first.reference_number },
    );
    expect(samePaperNumberFromAnotherOfflineCopy.reference_number).toBe(first.reference_number);
    expect(samePaperNumberFromAnotherOfflineCopy.id).not.toBe(first.id);
    expect(samePaperNumberFromAnotherOfflineCopy.internal_code).toContain("VCH-");
  });
  it("does not create a second treasury movement when voucher-linked journals are saved", () => {
    const treasury = erpStore.getState().treasuries.find(
      (item) => item.account_code === "13010100" && !item.deleted,
    );
    expect(treasury).toBeDefined();

    const voucher = erpStore.createVoucher(
      "payment",
      "مصروفات نثرية وإدارية",
      25,
      treasury!.id,
      "اختبار منع تكرار حركة الخزينة",
      "الإدارة (Administration)",
      undefined,
      "USD",
      1,
      "31010160",
      { department: "admin" },
    );

    expect(voucher.journal_entry_id).toBeTruthy();
    const journalId = String(voucher.journal_entry_id);
    const movementsBefore = erpStore.getState().treasuryTransactions.filter(
      (transaction) =>
        transaction.treasury_id === treasury!.id &&
        transaction.related_entity_id === voucher.id,
    );
    expect(movementsBefore).toHaveLength(1);

    erpStore.persistAllJournalsToDatabase();

    const linkedMovementsAfter = erpStore.getState().treasuryTransactions.filter(
      (transaction) =>
        transaction.treasury_id === treasury!.id &&
        (transaction.related_entity_id === voucher.id || transaction.related_entity_id === journalId),
    );
    expect(linkedMovementsAfter).toHaveLength(1);
  });
});
