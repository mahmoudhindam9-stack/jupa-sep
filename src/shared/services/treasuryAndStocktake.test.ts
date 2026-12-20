import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { erpStore } from "./erpStore";
import { translateToEnglish, translator } from "./translationService";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import {
  REAL_STOCKTAKE_CATALOG,
  REAL_STOCKTAKE_LOCAL_MIGRATED_KEY,
} from "@/features/inventory/data/realStocktakeInventory";

describe("Direct Treasury Deposit/Withdrawal with Optional Contra Account & Real Stocktake Replacement", () => {
  beforeEach(() => {
    localStorage.clear();
    translator.setLanguage("ar");
  });

  afterEach(() => {
    translator.setLanguage("ar");
  });

  it("posts balanced journal entries using custom statement and optional contra account on direct deposit and withdrawal", () => {
    const treasury = erpStore.getState().treasuries.find((t) => !t.deleted);
    expect(treasury).toBeDefined();
    const trId = treasury!.id;
    const startBalance = Number(treasury!.balance || 0);

    // 1. Direct deposit WITH optional contra account
    erpStore.depositToTreasury(trId, 1500, "EGP", "تمويل نقدي من الشريك", "tester", "301000");

    const afterDepositTr = erpStore.getState().treasuries.find((t) => t.id === trId)!;
    const egpRate = erpStore.getExchangeRate("EGP");
    const expectedDepositDelta =
      afterDepositTr.currency === "EGP" ? 1500 : Number((1500 / egpRate).toFixed(2));
    expect(afterDepositTr.balance).toBe(Number((startBalance + expectedDepositDelta).toFixed(2)));

    const depositTx = erpStore.getState().treasuryTransactions[0] as any;
    expect(depositTx.type).toBe("deposit");
    expect(depositTx.note).toBe("تمويل نقدي من الشريك");
    expect(depositTx.contra_account_code).toBe("301000");

    const depositJournal = erpStore.getState().journalEntries[0];
    expect(depositJournal.description).toBe("تمويل نقدي من الشريك");
    expect(depositJournal.lines.some((l) => l.account_code === "301000" && l.credit === 1500)).toBe(
      true,
    );

    // 2. Direct withdrawal WITH custom expense account
    erpStore.withdrawFromTreasury(trId, 400, "EGP", "سحب مصروف صيانة فوري", "tester", "504000");

    const afterWithdrawTr = erpStore.getState().treasuries.find((t) => t.id === trId)!;
    const expectedNetDelta =
      afterWithdrawTr.currency === "EGP" ? 1100 : Number((1100 / egpRate).toFixed(2));
    expect(afterWithdrawTr.balance).toBe(Number((startBalance + expectedNetDelta).toFixed(2)));

    const withdrawTx = erpStore.getState().treasuryTransactions[0] as any;
    expect(withdrawTx.type).toBe("withdrawal");
    expect(withdrawTx.note).toBe("سحب مصروف صيانة فوري");
    expect(withdrawTx.contra_account_code).toBe("504000");

    const withdrawJournal = erpStore.getState().journalEntries[0];
    expect(withdrawJournal.description).toBe("سحب مصروف صيانة فوري");
    expect(withdrawJournal.lines.some((l) => l.account_code === "504000" && l.debit === 400)).toBe(
      true,
    );
  });

  it("wipes legacy inv-seed-* & default items, loads all 78 real stocktake items at qty 0, and preserves user-entered quantities afterward", () => {
    // Seed old legacy items in localStorage prior to migration
    localStorage.setItem(
      "ydb_inventory_items_v2",
      JSON.stringify([
        {
          id: "inv-seed-1",
          name_ar: "دقيق نقي للمخبوزات والبيتزا",
          unit: "كيلو",
          quantity: 150,
          min_level: 20,
          cost: 25,
        },
        {
          id: "legacy-uuid-1",
          name_ar: "لحم مفروم",
          unit: "kg",
          quantity: 50,
          min_level: 4,
          cost: 240,
        },
      ]),
    );
    localStorage.removeItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY);

    const items = localWarehouseStore.getInventory();
    expect(items.length).toBe(78);
    expect(REAL_STOCKTAKE_CATALOG.length).toBe(78);
    expect(items.some((i) => i.id.startsWith("inv-seed-"))).toBe(false);
    expect(items.some((i) => i.name_ar === "دقيق نقي للمخبوزات والبيتزا")).toBe(false);
    expect(items.some((i) => i.name_ar === "لحم مفروم")).toBe(false);

    // Every item starts at quantity 0
    expect(items.every((i) => i.quantity === 0 && i.min_level === 0 && i.cost === 0)).toBe(true);

    // Verify spot-check units from the stocktake sheets
    expect(items.find((i) => i.name_ar === "Potato")?.unit).toBe("kg");
    expect(items.find((i) => i.name_ar === "Minced meat")?.unit).toBe("potion");
    expect(items.find((i) => i.name_ar === "Honey")?.unit).toBe("bottle");
    expect(items.find((i) => i.name_ar === "Fresh milk")?.unit).toBe("L");
    expect(items.find((i) => i.name_ar === "Water")?.unit).toBe("pcs");
    expect(items.find((i) => i.name_ar === "Grasp seed")?.unit).toBe("box");

    // User manually updates quantity for Potato -> subsequent reads & remote syncs must preserve it
    const potato = items.find((i) => i.name_ar === "Potato")!;
    localWarehouseStore.upsertInventoryItem(
      {
        name_ar: potato.name_ar,
        unit: potato.unit,
        quantity: 12.5,
        min_level: 2,
        cost: 0,
      },
      potato.id,
    );

    // Simulate a stale remote tab sending back an old inv-seed-1 payload
    localWarehouseStore.applyRemoteSnapshot({
      warehouseInventoryItems: [
        {
          id: "inv-seed-1",
          name_ar: "دقيق نقي للمخبوزات والبيتزا",
          unit: "كيلو",
          quantity: 150,
          min_level: 20,
          cost: 25,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });

    const refreshed = localWarehouseStore.getInventory();
    expect(refreshed.some((i) => i.id === "inv-seed-1")).toBe(false);
    expect(refreshed.find((i) => i.id === potato.id)?.quantity).toBe(12.5);
  });

  it("translates new treasury adjustment phrases cleanly to English with zero Arabic characters", () => {
    const phrases = [
      "إضافة رصيد (+)",
      "سحب رصيد (-)",
      "إضافة رصيد مباشر للخزينة (+)",
      "سحب رصيد مباشر من الخزينة (-)",
      "البيان / السبب *",
      "اختيار حساب (اختياري)",
      "-- بدون تحديد حساب (قيد افتراضي تلقائي) --",
      "تأكيد إضافة الرصيد",
      "تأكيد سحب الرصيد",
    ];
    for (const phrase of phrases) {
      const en = translateToEnglish(phrase);
      expect(en).not.toBe(phrase);
      expect(/[\u0600-\u06FF]/.test(en)).toBe(false);
    }
  });
});
