import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";

describe("Voucher automatic posting", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    erpStore.state.vouchers = [];
    erpStore.state.journalEntries = [];
    erpStore.state.treasuryTransactions = [];
  });

  it("keeps one journal and one cash movement when the ledger save action runs later", () => {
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
    const balanceAfterPosting = usdTreasury.balance;

    expect(
      erpStore.getState().journalEntries.filter((entry) => entry.id === voucher.journal_entry_id),
    ).toHaveLength(1);
    expect(
      erpStore.getState().treasuryTransactions.filter((tx) => tx.related_entity_id === voucher.id),
    ).toHaveLength(1);

    erpStore.persistAllJournalsToDatabase();

    expect(
      erpStore.getState().journalEntries.filter((entry) => entry.id === voucher.journal_entry_id),
    ).toHaveLength(1);
    expect(
      erpStore.getState().treasuryTransactions.filter((tx) => tx.related_entity_id === voucher.id),
    ).toHaveLength(1);
    expect(usdTreasury.balance).toBe(balanceAfterPosting);
  });
});
