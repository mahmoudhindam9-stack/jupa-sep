import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  migrateLocalMenuIfNeeded,
  REAL_MENU_CATEGORIES,
  REAL_MENU_ITEMS,
  REAL_MENU_MIGRATION_LOCAL_KEY,
} from "./realMenuCatalog";
import { resolveProductCustomizationConfig } from "@/shared/utils/productOptions";

describe("Real Juba Dream Park Menu Catalog & Migration", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("defines all 14 real categories and 71 menu items with valid local dish images", () => {
    expect(REAL_MENU_CATEGORIES).toHaveLength(14);
    expect(REAL_MENU_ITEMS).toHaveLength(71);

    const catById = new Map(REAL_MENU_CATEGORIES.map((c) => [c.id, c]));
    const publicDir = path.resolve(process.cwd(), "public");

    for (const item of REAL_MENU_ITEMS) {
      expect(catById.has(item.category_id)).toBe(true);
      expect(item.price).toBeGreaterThan(0);
      expect(typeof item.image_url).toBe("string");
      expect(item.image_url?.startsWith("/assets/menu/")).toBe(true);

      const fileOnDisk = path.join(publicDir, String(item.image_url).replace(/^\//, ""));
      expect(fs.existsSync(fileOnDisk)).toBe(true);
    }

    const byName = new Map(REAL_MENU_ITEMS.map((i) => [i.name_ar, i]));
    expect(byName.get("Chicken Pizza")?.price).toBe(10);
    expect(byName.get("Magarita Pizza")?.price).toBe(7.5);
    expect(byName.get("Special Pizza")?.price).toBe(12);
    expect(byName.get("Full Chicken")?.price).toBe(20);
    expect(byName.get("Dream Park Club Sandwich")?.price).toBe(10);
    expect(byName.get("Club Burger")?.price).toBe(12);
    expect(byName.get("PopCorn")?.price).toBe(1);
    expect(byName.get("Water")?.price).toBe(0.75);
    expect(byName.get("Sparkling Water")?.price).toBe(1.5);
    expect(byName.get("Dawa Tea")?.price).toBe(3.5);
    expect(byName.get("Virgin- Mojito")?.price).toBe(7);
    expect(byName.get("Apple Cooler")?.price).toBe(9);
    expect(byName.get("Cocktail Juice")?.price).toBe(6);
    expect(byName.get("Red Bull Energy Drink")?.price).toBe(2.5);
  });

  it("replaces legacy default items once locally and preserves subsequent user edits", () => {
    localStorage.setItem(
      "local_custom_categories",
      JSON.stringify({ "cat-1": { id: "cat-1", name_ar: "البرجر والسندويتشات", sort_order: 1 } }),
    );
    localStorage.setItem(
      "local_custom_menu_items",
      JSON.stringify({ "item-1": { id: "item-1", name_ar: "برجر المطعم الخاص", price: 180, category_id: "cat-1" } }),
    );

    const migratedFirst = migrateLocalMenuIfNeeded();
    expect(migratedFirst).toBe(true);
    expect(localStorage.getItem(REAL_MENU_MIGRATION_LOCAL_KEY)).toBe("1");

    const storedCats = JSON.parse(localStorage.getItem("local_custom_categories") || "{}");
    const storedItems = JSON.parse(localStorage.getItem("local_custom_menu_items") || "{}");
    expect(storedCats["cat-1"]).toBeUndefined();
    expect(storedItems["item-1"]).toBeUndefined();
    expect(Object.keys(storedCats)).toHaveLength(14);
    expect(Object.keys(storedItems)).toHaveLength(71);

    // Simulate admin modifying an item price after migration
    const firstId = REAL_MENU_ITEMS[0].id;
    storedItems[firstId].price = 11.5;
    localStorage.setItem("local_custom_menu_items", JSON.stringify(storedItems));

    const migratedSecond = migrateLocalMenuIfNeeded();
    expect(migratedSecond).toBe(false);
    const reloaded = JSON.parse(localStorage.getItem("local_custom_menu_items") || "{}");
    expect(reloaded[firstId].price).toBe(11.5);
  });

  it("maps product customization options accurately without confusing Water and Watermelon", () => {
    const waterOpts = resolveProductCustomizationConfig({ name_ar: "Water" }, "Water");
    expect(waterOpts.quickOptions.some((o) => o.id === "water_room")).toBe(true);

    const watermelonOpts = resolveProductCustomizationConfig({ name_ar: "Watermelon" }, "Fresh Juices");
    expect(watermelonOpts.quickOptions.some((o) => o.id === "drink_chilled")).toBe(true);
    expect(watermelonOpts.quickOptions.some((o) => o.id === "water_room")).toBe(false);

    const dawaOpts = resolveProductCustomizationConfig({ name_ar: "Dawa Tea" }, "Hot Drinks");
    expect(dawaOpts.quickOptions.some((o) => o.id === "sugar_medium")).toBe(true);
  });
});
