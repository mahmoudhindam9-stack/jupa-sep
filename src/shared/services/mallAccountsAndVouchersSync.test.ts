import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_MALL_SHOPS, erpStore, isLevel4Account } from "./erpStore";

describe("Mall Accounts Restoration & Vouchers Sync", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
    erpStore.state = erpStore.getDefaultState();
    erpStore.syncMallShops(false);
  });

  it("ensures all 51 Mall shop accounts and Mall rent revenue accounts exist in Chart of Accounts without orphans", () => {
    const accounts = erpStore.getState().accounts;
    const accountMap = new Map<
      string,
      (typeof accounts)[number]
    >(accounts.map((account) => [account.code, account] as const));

    // Revenue hierarchy
    for (const code of ["4", "410", "41020", "41020100", "430", "43010", "43010100", "43020", "43020100"]) {
      const acc = accountMap.get(code);
      expect(acc, `Expected revenue account ${code} to exist`).toBeDefined();
      expect(acc?.status).toBe("active");
      if (acc?.parent_code) {
        expect(
          accountMap.has(acc.parent_code),
          `Parent ${acc.parent_code} for ${code} should exist`,
        ).toBe(true);
      }
    }

    expect(isLevel4Account(accountMap.get("43010100"))).toBe(true);
    expect(isLevel4Account(accountMap.get("41020100"))).toBe(true);
    expect(accountMap.get("43010100")?.parent_code).toBe("43010");
    expect(accountMap.has("14030")).toBe(true);

    // Every canonical Mall shop account number must exist as active Level 4 with valid parent
    for (const shop of DEFAULT_MALL_SHOPS) {
      const code = String(shop.account_number || "").trim();
      const acc = accountMap.get(code);
      expect(acc, `Expected shop ${shop.shop_number} account ${code} to exist`).toBeDefined();
      expect(acc?.status).toBe("active");
      expect(isLevel4Account(acc)).toBe(true);
      expect(acc?.parent_code).toBeTruthy();
      expect(
        accountMap.has(acc!.parent_code!),
        `Parent ${acc?.parent_code} for shop ${shop.shop_number} (${code}) should exist`,
      ).toBe(true);
    }
  });

  it("restores missing or tombstoned Mall shop accounts and repairs orphaned 43010100 parent", () => {
    erpStore.state.accounts = erpStore.state.accounts.filter(
      (a) => !a.code.startsWith("14030") && a.code !== "43010100" && a.code !== "14010450-B6",
    );
    erpStore.recordEntityDeletion("accounts", "14030102");
    erpStore.recordEntityDeletion("accounts", "43010100");
    erpStore.state.accounts.push({
      code: "43010100",
      name_ar: "إيراد إيجارات المول",
      type: "revenue",
      balance: 0,
      level: 4,
      parent_code: "43010000",
      status: "active",
    });

    const result = erpStore.syncMallAccountsWithChartOfAccounts();
    expect(result.restoredCount).toBeGreaterThan(0);

    const accounts = erpStore.getState().accounts;
    const revAcc = accounts.find((a) => a.code === "43010100");
    expect(revAcc?.parent_code).toBe("43010");
    expect(accounts.some((a) => a.code === "14030102" && a.status === "active")).toBe(true);
    expect(accounts.some((a) => a.code === "14010450-B6" && a.status === "active")).toBe(true);
    expect(erpStore.getDeletedEntityIds("accounts")["14030102"]).toBeUndefined();
    expect(erpStore.getDeletedEntityIds("accounts")["43010100"]).toBeUndefined();
  });

  it("creates, accumulates, updates, and reverses mallPayments when Mall rent receipt vouchers are posted/edited/reverted", () => {
    const shopD1 = erpStore.getState().mallShops.find((s) => s.shop_number === "D1")!;
    const treasury = erpStore.getState().treasuries[0];
    expect(shopD1).toBeDefined();
    expect(shopD1.monthly_rent).toBe(800);

    // 1. First partial receipt voucher in USD linked to shop D1
    const v1 = erpStore.createVoucher(
      "receipt",
      "إيراد إيجارات المول",
      500,
      treasury.id,
      "دفعة أولى إيجار محل D1",
      "المول التجاري (Mall)",
      undefined,
      "USD",
      1,
      "43010100",
      {
        department: "mall",
        mall_shop_id: shopD1.id,
        mall_shop_number: shopD1.shop_number,
        mall_shop_account_code: shopD1.account_number,
        mall_rent_year: 2026,
        mall_rent_month: 5,
      },
    );

    let shopPayments = erpStore
      .getState()
      .mallPayments.filter((p) => p.shop_id === shopD1.id && p.year === 2026 && p.month === 5);
    expect(shopPayments).toHaveLength(1);
    expect(shopPayments[0].amount_paid).toBe(500);
    expect(shopPayments[0].status).toBe("partial");
    expect(shopPayments[0].voucher_id).toBe(v1.id);

    // 2. Second receipt voucher matched via shop's account code (14030102)
    const v2 = erpStore.createVoucher(
      "receipt",
      "إيراد إيجارات المول",
      300,
      treasury.id,
      "سداد باقي إيجار D1",
      "المول التجاري (Mall)",
      undefined,
      "USD",
      1,
      shopD1.account_number,
      {
        department: "mall",
        mall_rent_year: 2026,
        mall_rent_month: 5,
      },
    );

    shopPayments = erpStore
      .getState()
      .mallPayments.filter((p) => p.shop_id === shopD1.id && p.year === 2026 && p.month === 5);
    expect(shopPayments).toHaveLength(2);
    const totalMayPaid = shopPayments.reduce((s, p) => s + p.amount_paid, 0);
    expect(totalMayPaid).toBe(800);
    expect(shopPayments[1].status).toBe("paid");

    // 3. Update first voucher amount -> payment updates accordingly
    erpStore.updateVoucher(v1.id, { amount: 400 });
    const updatedPay1 = erpStore.getState().mallPayments.find((p) => p.voucher_id === v1.id);
    expect(updatedPay1?.amount_paid).toBe(400);

    // 4. Revert second voucher -> linked payment is removed cleanly
    erpStore.revertVoucher(v2.id, "خطأ في الإدخال");
    expect(erpStore.getState().mallPayments.some((p) => p.voucher_id === v2.id)).toBe(false);
    expect(erpStore.getState().mallPayments.some((p) => p.voucher_id === v1.id)).toBe(true);

    // 5. Generic Mall receipt on 43010100 WITHOUT mall_shop_id must not attach to any shop
    const vGeneric = erpStore.createVoucher(
      "receipt",
      "إيراد إيجارات المول",
      250,
      treasury.id,
      "إيراد إعلان بالمول",
      "المول التجاري (Mall)",
      undefined,
      "USD",
      1,
      "43010100",
      { department: "mall", beneficiary: "شركة إعلانات" },
    );
    expect(erpStore.getState().mallPayments.some((p) => p.voucher_id === vGeneric.id)).toBe(false);
  });
});
