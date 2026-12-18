import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";

describe("Voucher auto-save and treasury idempotency", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    erpStore.state.vouchers = [];
    erpStore.state.journalEntries = [];
    erpStore.state.treasuryTransactions = [];
  });

  it("keeps one journal and one treasury movement when voucher journals are saved again", () => {
    const usdTreasury = erpStore
      .getState()
      .treasuries.find(
        (treasury) =>
          !treasury.deleted &&
          treasury.currency === "USD" &&
          treasury.account_code === "13010100",
      );

    expect(usdTreasury).toBeDefined();
    if (!usdTreasury) throw new Error("The dedicated USD treasury is missing.");

    usdTreasury.balance = 1000;
    usdTreasury.available_balance = 1000;

    const voucher = erpStore.createVoucher(
      "payment",
      "مصروفات نثرية وإدارية",
      125,
      usdTreasury.id,
      "اختبار الحفظ الفوري للسند",
      "الإدارة (Administration)",
      undefined,
      "USD",
      1,
      "31010160",
      { department: "admin" },
    );

    expect(voucher.journal_entry_id).toBeTruthy();
    const originalJournalCount = erpStore
      .getState()
      .journalEntries.filter((entry) => entry.id === voucher.journal_entry_id).length;
    const originalVoucherMovements = erpStore
      .getState()
      .treasuryTransactions.filter((tx) => tx.related_entity_id === voucher.id);
    const balanceAfterVoucherSave = usdTreasury.balance;

    expect(originalJournalCount).toBe(1);
    expect(originalVoucherMovements).toHaveLength(1);

    erpStore.persistAllJournalsToDatabase();

    const finalJournalCount = erpStore
      .getState()
      .journalEntries.filter((entry) => entry.id === voucher.journal_entry_id).length;
    const finalVoucherMovements = erpStore
      .getState()
      .treasuryTransactions.filter((tx) => tx.related_entity_id === voucher.id);

    expect(finalJournalCount).toBe(1);
    expect(finalVoucherMovements).toHaveLength(1);
    expect(usdTreasury.balance).toBe(balanceAfterVoucherSave);
  });
});
