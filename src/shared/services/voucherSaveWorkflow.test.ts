import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";

describe("Voucher save and treasury movement integrity", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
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
