import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
    from: vi.fn(() => {
      throw new Error("offline-unit-test");
    }),
    rpc: vi.fn(() => {
      throw new Error("offline-unit-test");
    }),
  },
}));

import {
  applyDefaultRealRecipesToLocalMenu,
  migrateLocalMenuIfNeeded,
  REAL_MENU_ITEMS,
} from "./realMenuCatalog";
import {
  MATERIAL_KEY_TO_REAL_STOCKTAKE_ID,
  REAL_MENU_DEFAULT_RECIPES_BY_ITEM_ID,
  isLegacyPlaceholderRecipe,
} from "./realMenuRecipes";
import {
  REAL_STOCKTAKE_ID_SET,
  REAL_STOCKTAKE_LOCAL_MIGRATED_KEY,
  REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY,
} from "@/features/inventory/data/realStocktakeInventory";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import { inventoryService } from "@/features/inventory/services/inventoryService";
import { menuService } from "@/features/menu/services/menuService";

describe("Menu Recipes ↔ Warehouse Stock ↔ POS Sale & Refund Linking", () => {
  const originalNavigatorOnline = navigator.onLine;
  afterEach(() => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: originalNavigatorOnline,
    });
  });

  beforeEach(() => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
    localStorage.clear();

    // Ensure local real stocktake inventory + local menu catalog are initialized
    localStorage.setItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY, "1");
    localStorage.setItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY, "1");
    migrateLocalMenuIfNeeded();
  });

  it("maps every one of the 71 real menu items and addition materialKeys to valid real stocktake inventory IDs", () => {
    expect(REAL_MENU_ITEMS).toHaveLength(71);

    for (const item of REAL_MENU_ITEMS) {
      const recipe = REAL_MENU_DEFAULT_RECIPES_BY_ITEM_ID[item.id];
      expect(recipe, `Missing default recipe for ${item.name_ar} (${item.id})`).toBeDefined();
      expect(recipe.length).toBeGreaterThan(0);
      expect(item.ingredients?.length).toBe(recipe.length);
      expect(isLegacyPlaceholderRecipe(recipe)).toBe(false);

      for (const ing of recipe) {
        expect(
          REAL_STOCKTAKE_ID_SET.has(ing.inventory_id),
          `Invalid stocktake inventory ID ${ing.inventory_id} in ${item.name_ar}`,
        ).toBe(true);
        expect(ing.weight).toBeGreaterThan(0);
      }
    }

    for (const [matKey, invId] of Object.entries(MATERIAL_KEY_TO_REAL_STOCKTAKE_ID)) {
      expect(
        REAL_STOCKTAKE_ID_SET.has(invId),
        `Invalid stocktake mapping ${invId} for materialKey ${matKey}`,
      ).toBe(true);
    }
  });

  it("upgrades placeholder or empty recipes cleanly while preserving custom user edits", () => {
    const chickenPizzaId = "00000000-0000-4000-9100-202612160001";
    const beefBurgerId = "00000000-0000-4000-9100-202612160022";

    // Simulate legacy placeholder on Chicken Pizza and a user-customized recipe on Beef Burger
    const customBurgerRecipe = [
      { inventory_id: "00000000-0000-4000-8000-202608240022", weight: 2, unit: "potion" },
    ];
    localStorage.setItem(
      "local_menu_ingredients",
      JSON.stringify({
        [chickenPizzaId]: [
          { inventory_id: "00000000-0000-4000-8000-202608240028", weight: 0.05, unit: "L" },
          { inventory_id: "00000000-0000-4000-8000-202608240039", weight: 0.05, unit: "kg" },
          { inventory_id: "00000000-0000-4000-8000-202608240029", weight: 0.03, unit: "L" },
        ],
        [beefBurgerId]: customBurgerRecipe,
      }),
    );

    const { updatedCount } = applyDefaultRealRecipesToLocalMenu({ overwriteCustom: false });
    expect(updatedCount).toBeGreaterThanOrEqual(1);

    const updatedRecipes = JSON.parse(localStorage.getItem("local_menu_ingredients") || "{}");
    // Legacy placeholder got upgraded to full Chicken Pizza recipe
    expect(updatedRecipes[chickenPizzaId].length).toBeGreaterThan(2);
    // Custom edited recipe was preserved intact
    expect(updatedRecipes[beefBurgerId]).toEqual(customBurgerRecipe);
  });

  it("deducts menu ingredients and additions on POS sale and restores exact quantities once on refund/cancel", async () => {
    // Initialize default warehouses (wh-main-default & wh-sub-kitchen) & real stocktake items
    localStorage.removeItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY);
    localStorage.removeItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY);
    const allInv = localWarehouseStore.getInventory();
    expect(allInv.length).toBeGreaterThan(0);

    const WH_KITCHEN = "wh-sub-kitchen";
    const INV_AZAM = "00000000-0000-4000-8000-202608240021"; // kg
    const INV_CHICKEN = "00000000-0000-4000-8000-202608240023"; // potion
    const INV_CHEESE = "00000000-0000-4000-8000-202608240025"; // potion
    const INV_TOMATO = "00000000-0000-4000-8000-202608240002"; // kg
    const INV_ONION = "00000000-0000-4000-8000-202608240039"; // kg
    const INV_PEPPER = "00000000-0000-4000-8000-202608240042"; // kg
    const INV_OIL = "00000000-0000-4000-8000-202608240028"; // L
    const INV_SODA = "00000000-0000-4000-8000-202608240015"; // pcs

    // Transfer/seed kitchen operational warehouse stock cleanly
    for (const [invId, qty] of [
      [INV_AZAM, 20],
      [INV_CHICKEN, 50],
      [INV_CHEESE, 40],
      [INV_TOMATO, 10],
      [INV_ONION, 10],
      [INV_PEPPER, 10],
      [INV_OIL, 15],
      [INV_SODA, 30],
    ] as Array<[string, number]>) {
      localWarehouseStore.addTransaction({
        inventory_id: invId,
        warehouse_id: WH_KITCHEN,
        type: "adjustment",
        quantity: qty,
        note: "رصيد افتتاحي لمخزن المطبخ للاختبار",
      });
    }

    const getKitchenQty = (invId: string) =>
      Number(
        localWarehouseStore
          .getWarehouseInventory(WH_KITCHEN)
          .find((r) => r.inventory_id === invId)?.quantity ?? 0,
      );

    const chickenPizzaId = "00000000-0000-4000-9100-202612160001";
    const sodasId = "00000000-0000-4000-9100-202612160070";
    const orderId = "00000000-0000-4000-8888-202612170001";

    const orderItems = [
      {
        id: chickenPizzaId,
        menu_item_id: chickenPizzaId,
        name_ar: "Chicken Pizza",
        quantity: 2,
        price: 10,
        selectedAdditions: [
          {
            id: "extra_mozzarella",
            name_ar: "موتزاريلا إضافية",
            materialKey: "mozzarella",
            deduct_qty: 1,
            deduct_unit: "potion",
          },
        ],
      },
      {
        id: sodasId,
        menu_item_id: sodasId,
        name_ar: "Sodas",
        quantity: 3,
        price: 2.5,
      },
    ];

    // 1. Deduct on POS sale (disallowing negative stock verifies sufficient stock check too)
    const deductRes = await inventoryService.deductOrderIngredients(orderId, orderItems, 777, false);
    expect(deductRes.success).toBe(true);

    // Chicken Pizza recipe x2: Azam 2*200g = 0.4kg, Chicken 2*1 = 2, Cheese 2*1 + 2*1(extra_mozzarella) = 4,
    // Tomato 2*80g = 0.16kg, Onion 2*30g = 0.06kg, Pepper 2*30g = 0.06kg, Oil 2*20ml = 0.04L
    // Sodas recipe x3: Soda 3*1 = 3 pcs
    expect(getKitchenQty(INV_AZAM)).toBeCloseTo(19.6, 4);
    expect(getKitchenQty(INV_CHICKEN)).toBeCloseTo(48, 4);
    expect(getKitchenQty(INV_CHEESE)).toBeCloseTo(36, 4);
    expect(getKitchenQty(INV_TOMATO)).toBeCloseTo(9.84, 4);
    expect(getKitchenQty(INV_ONION)).toBeCloseTo(9.94, 4);
    expect(getKitchenQty(INV_PEPPER)).toBeCloseTo(9.94, 4);
    expect(getKitchenQty(INV_OIL)).toBeCloseTo(14.96, 4);
    expect(getKitchenQty(INV_SODA)).toBeCloseTo(27, 4);

    // Duplicate deduction on same order ID is blocked idempotently
    const dupDeductRes = await inventoryService.deductOrderIngredients(orderId, orderItems, 777, false);
    expect(dupDeductRes.success).toBe(true);
    expect(dupDeductRes.skippedAlreadyDeducted).toBe(true);
    expect(getKitchenQty(INV_AZAM)).toBeCloseTo(19.6, 4);

    // 2. Restore on refund / cancellation
    const restoreRes = await inventoryService.restoreOrderIngredients(orderId, orderItems, 777);
    expect(restoreRes.success).toBe(true);
    expect(restoreRes.skippedNotDeducted).toBeUndefined();

    expect(getKitchenQty(INV_AZAM)).toBeCloseTo(20, 4);
    expect(getKitchenQty(INV_CHICKEN)).toBeCloseTo(50, 4);
    expect(getKitchenQty(INV_CHEESE)).toBeCloseTo(40, 4);
    expect(getKitchenQty(INV_TOMATO)).toBeCloseTo(10, 4);
    expect(getKitchenQty(INV_ONION)).toBeCloseTo(10, 4);
    expect(getKitchenQty(INV_PEPPER)).toBeCloseTo(10, 4);
    expect(getKitchenQty(INV_OIL)).toBeCloseTo(15, 4);
    expect(getKitchenQty(INV_SODA)).toBeCloseTo(30, 4);

    // Duplicate restoration on the same refunded/cancelled order is blocked idempotently
    const dupRestoreRes = await inventoryService.restoreOrderIngredients(orderId, orderItems, 777);
    expect(dupRestoreRes.success).toBe(true);
    expect(dupRestoreRes.skippedNotDeducted).toBe(true);
    expect(getKitchenQty(INV_AZAM)).toBeCloseTo(20, 4);
    expect(getKitchenQty(INV_SODA)).toBeCloseTo(30, 4);
  });

  it("keeps custom menu edits and recipes locally queued while offline", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    const saved = await menuService.upsertMenuItem({
      name_ar: "Offline test sandwich",
      price: 12,
      category_id: REAL_MENU_ITEMS[0].category_id,
      is_available: true,
      requires_oven: false,
      ingredients: [
        {
          inventory_id: "00000000-0000-4000-8000-202608240021",
          weight: 0.25,
          unit: "kg",
        },
      ],
      inventory_tracking: "recipe_required",
    });

    const localItems = JSON.parse(localStorage.getItem("local_custom_menu_items") || "{}");
    expect(localItems[saved.id]?.name_ar).toBe("Offline test sandwich");
    const queued = JSON.parse(localStorage.getItem("restocash_offline_menu_sync_v1") || "[]");
    expect(queued).toHaveLength(1);
    expect(queued[0].id).toBe(saved.id);
    expect(queued[0].operation).toBe("upsert");
    expect(queued[0].payload.ingredients).toHaveLength(1);

    // A subsequent availability change coalesces into the pending upsert
    // instead of replacing the full item/recipe that still needs to be created.
    await menuService.toggleMenuItemAvailability(saved.id, false);
    const coalesced = JSON.parse(localStorage.getItem("restocash_offline_menu_sync_v1") || "[]");
    expect(coalesced).toHaveLength(1);
    expect(coalesced[0].operation).toBe("upsert");
    expect(coalesced[0].payload.is_available).toBe(false);
    expect(coalesced[0].payload.ingredients).toHaveLength(1);
    expect(await menuService.flushPendingMenuSync()).toBe(0);
  });

  it("deducts and restores custom-menu recipes entirely from local data while offline", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    // Simulate a device that completed its first online stock catalog download before going offline.
    localStorage.removeItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY);
    localStorage.removeItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY);
    const cachedInventory = localWarehouseStore.getInventory();
    expect(cachedInventory.some((item) => item.id === "00000000-0000-4000-8000-202608240021")).toBe(true);
    const inventoryId = "00000000-0000-4000-8000-202608240021";
    const customItemId = "00000000-0000-4000-9100-202612190001";
    const orderId = "00000000-0000-4000-8888-202612190001";
    localWarehouseStore.addTransaction({
      inventory_id: inventoryId,
      warehouse_id: "wh-sub-kitchen",
      type: "adjustment",
      quantity: 10,
      note: "offline test opening quantity",
    });
    localStorage.setItem(
      "local_custom_menu_items",
      JSON.stringify({
        [customItemId]: {
          id: customItemId,
          name_ar: "Offline recipe item",
          price: 5,
          is_available: true,
          inventory_tracking: "recipe_required",
          ingredients: [{ inventory_id: inventoryId, weight: 0.5, unit: "kg" }],
        },
      }),
    );
    localStorage.setItem(
      "local_menu_ingredients",
      JSON.stringify({
        [customItemId]: [{ inventory_id: inventoryId, weight: 0.5, unit: "kg" }],
      }),
    );

    const startQty = Number(
      localWarehouseStore
        .getWarehouseInventory("wh-sub-kitchen")
        .find((row) => row.inventory_id === inventoryId)?.quantity || 0,
    );
    console.log("[offline-menu-stock-test]", {
      isOffline: navigator.onLine === false,
      catalogHasIngredient: localWarehouseStore.getInventory().some((item) => item.id === inventoryId),
      warehouseIds: localWarehouseStore.getWarehouses().map((warehouse) => warehouse.id),
      customMenuItem: JSON.parse(localStorage.getItem("local_custom_menu_items") || "{}")[customItemId],
      localRecipe: JSON.parse(localStorage.getItem("local_menu_ingredients") || "{}")[customItemId],
      startQty,
    });
    expect(startQty).toBe(10);

    const orderItems = [
      { id: customItemId, menu_item_id: customItemId, quantity: 2, selectedAdditions: [] },
    ];
    const deducted = await inventoryService.deductOrderIngredients(orderId, orderItems, 901, false);
    expect(deducted.success).toBe(true);
    expect(
      Number(
        localWarehouseStore
          .getWarehouseInventory("wh-sub-kitchen")
          .find((row) => row.inventory_id === inventoryId)?.quantity || 0,
      ),
    ).toBe(9);

    const restored = await inventoryService.restoreOrderIngredients(orderId, orderItems, 901);
    expect(restored.success).toBe(true);
    expect(
      Number(
        localWarehouseStore
          .getWarehouseInventory("wh-sub-kitchen")
          .find((row) => row.inventory_id === inventoryId)?.quantity || 0,
      ),
    ).toBe(10);
  });
});
