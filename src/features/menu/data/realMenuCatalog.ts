import { supabase } from "@/integrations/supabase/client";
import type { Category, MenuItem, MenuItemIngredient } from "@/shared/types";
import {
  getDefaultRealIngredientsForMenuItem,
  isLegacyPlaceholderRecipe,
} from "./realMenuRecipes";

export const REAL_MENU_MIGRATION_LOCAL_KEY = "restocash_real_menu_2026_12_16_migrated_v1";
export const REAL_MENU_RECIPES_MIGRATION_KEY = "restocash_real_menu_recipes_2026_12_17_v1";
export const REAL_MENU_CLOUD_MARKER_ID = "real_menu_2026_12_16_v1";

const LOCAL_ITEMS_KEY = "local_custom_menu_items";
const LOCAL_DELETED_ITEMS_KEY = "local_deleted_menu_items";
const LOCAL_CATEGORIES_KEY = "local_custom_categories";
const LOCAL_DELETED_CATS_KEY = "local_deleted_categories";
const LOCAL_RECIPES_KEY = "local_menu_ingredients";
const LOCAL_TRACKING_KEY = "local_inventory_tracking";

export const LEGACY_DEFAULT_MENU_CATEGORY_IDS = new Set([
  "cat-1",
  "cat-2",
  "cat-3",
  "cat-4",
]);

export const LEGACY_DEFAULT_MENU_ITEM_IDS = new Set([
  "item-1",
  "item-2",
  "item-3",
  "item-4",
  "item-5",
  "item-6",
  "item-7",
  "item-8",
]);

export const REAL_MENU_CATEGORIES: Category[] = [
  { id: "00000000-0000-4000-9000-202612160001", name_ar: "Pizzas", sort_order: 1 },
  { id: "00000000-0000-4000-9000-202612160002", name_ar: "Extras", sort_order: 2 },
  { id: "00000000-0000-4000-9000-202612160003", name_ar: "Sandwiches", sort_order: 3 },
  { id: "00000000-0000-4000-9000-202612160004", name_ar: "Burgers", sort_order: 4 },
  { id: "00000000-0000-4000-9000-202612160005", name_ar: "Popcorn", sort_order: 5 },
  { id: "00000000-0000-4000-9000-202612160006", name_ar: "Fresh Juices", sort_order: 6 },
  { id: "00000000-0000-4000-9000-202612160007", name_ar: "Smoothies", sort_order: 7 },
  { id: "00000000-0000-4000-9000-202612160008", name_ar: "Fruits", sort_order: 8 },
  { id: "00000000-0000-4000-9000-202612160009", name_ar: "Ice-Cream", sort_order: 9 },
  { id: "00000000-0000-4000-9000-202612160010", name_ar: "Water", sort_order: 10 },
  { id: "00000000-0000-4000-9000-202612160011", name_ar: "Hot Drinks", sort_order: 11 },
  { id: "00000000-0000-4000-9000-202612160012", name_ar: "Mocktails", sort_order: 12 },
  { id: "00000000-0000-4000-9000-202612160013", name_ar: "Cocktail Juice", sort_order: 13 },
  { id: "00000000-0000-4000-9000-202612160014", name_ar: "Soda & Energy Drinks", sort_order: 14 },
];

const CAT = {
  PIZZAS: "00000000-0000-4000-9000-202612160001",
  EXTRAS: "00000000-0000-4000-9000-202612160002",
  SANDWICHES: "00000000-0000-4000-9000-202612160003",
  BURGERS: "00000000-0000-4000-9000-202612160004",
  POPCORN: "00000000-0000-4000-9000-202612160005",
  FRESH_JUICES: "00000000-0000-4000-9000-202612160006",
  SMOOTHIES: "00000000-0000-4000-9000-202612160007",
  FRUITS: "00000000-0000-4000-9000-202612160008",
  ICE_CREAM: "00000000-0000-4000-9000-202612160009",
  WATER: "00000000-0000-4000-9000-202612160010",
  HOT_DRINKS: "00000000-0000-4000-9000-202612160011",
  MOCKTAILS: "00000000-0000-4000-9000-202612160012",
  COCKTAIL_JUICE: "00000000-0000-4000-9000-202612160013",
  SODA_ENERGY: "00000000-0000-4000-9000-202612160014",
} as const;

type RealMenuSeedSpec = {
  id: string;
  name_ar: string;
  price: number;
  category_id: string;
  image_url: string;
  requires_oven: boolean;
};

const REAL_MENU_SPECS: RealMenuSeedSpec[] = [
  // 1. Pizzas (6)
  { id: "00000000-0000-4000-9100-202612160001", name_ar: "Chicken Pizza", price: 10, category_id: CAT.PIZZAS, image_url: "/assets/menu/chicken-pizza.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160002", name_ar: "Tuna Pizza", price: 10, category_id: CAT.PIZZAS, image_url: "/assets/menu/tuna-pizza.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160003", name_ar: "Beef Pizza", price: 10, category_id: CAT.PIZZAS, image_url: "/assets/menu/beef-pizza.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160004", name_ar: "Magarita Pizza", price: 7.5, category_id: CAT.PIZZAS, image_url: "/assets/menu/margherita-pizza.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160005", name_ar: "Vegetable Pizza", price: 8, category_id: CAT.PIZZAS, image_url: "/assets/menu/vegetable-pizza.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160006", name_ar: "Special Pizza", price: 12, category_id: CAT.PIZZAS, image_url: "/assets/menu/beef-pizza.jpg", requires_oven: true },

  // 2. Extras (9)
  { id: "00000000-0000-4000-9100-202612160007", name_ar: "Chips", price: 4, category_id: CAT.EXTRAS, image_url: "/assets/menu/chips.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160008", name_ar: "Sausage", price: 5, category_id: CAT.EXTRAS, image_url: "/assets/menu/sausage.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160009", name_ar: "Sambusa", price: 4, category_id: CAT.EXTRAS, image_url: "/assets/menu/sambusa.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160010", name_ar: "Rollex", price: 2.5, category_id: CAT.EXTRAS, image_url: "/assets/menu/rollex-chapati.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160011", name_ar: "Chappatti", price: 2, category_id: CAT.EXTRAS, image_url: "/assets/menu/rollex-chapati.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160012", name_ar: "Half Chicken", price: 10, category_id: CAT.EXTRAS, image_url: "/assets/menu/half-chicken.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160013", name_ar: "Full Chicken", price: 20, category_id: CAT.EXTRAS, image_url: "/assets/menu/roast-chicken-wings.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160014", name_ar: "Chicken wings", price: 6, category_id: CAT.EXTRAS, image_url: "/assets/menu/chicken-wings.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160015", name_ar: "Chicken Roll pop", price: 6.5, category_id: CAT.EXTRAS, image_url: "/assets/menu/chicken-shawarma.jpg", requires_oven: true },

  // 3. Sandwiches (6)
  { id: "00000000-0000-4000-9100-202612160016", name_ar: "Vegetable Sandwich", price: 7, category_id: CAT.SANDWICHES, image_url: "/assets/menu/club-sandwich.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160017", name_ar: "Cheese Sandwich", price: 6.5, category_id: CAT.SANDWICHES, image_url: "/assets/menu/club-sandwich.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160018", name_ar: "Beef Sandwich", price: 8.5, category_id: CAT.SANDWICHES, image_url: "/assets/menu/club-sandwich.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160019", name_ar: "Chicken Sandwich", price: 8.5, category_id: CAT.SANDWICHES, image_url: "/assets/menu/chicken-shawarma.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160020", name_ar: "Chicken Shawarma", price: 7, category_id: CAT.SANDWICHES, image_url: "/assets/menu/chicken-shawarma.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160021", name_ar: "Dream Park Club Sandwich", price: 10, category_id: CAT.SANDWICHES, image_url: "/assets/menu/club-sandwich.jpg", requires_oven: true },

  // 4. Burgers (4)
  { id: "00000000-0000-4000-9100-202612160022", name_ar: "Beef Burger", price: 8.5, category_id: CAT.BURGERS, image_url: "/assets/menu/beef-burger.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160023", name_ar: "Chicken Burger", price: 8.5, category_id: CAT.BURGERS, image_url: "/assets/menu/chicken-burger.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160024", name_ar: "Club Burger", price: 12, category_id: CAT.BURGERS, image_url: "/assets/menu/beef-burger.jpg", requires_oven: true },
  { id: "00000000-0000-4000-9100-202612160025", name_ar: "Cheese Burger", price: 9, category_id: CAT.BURGERS, image_url: "/assets/menu/beef-burger.jpg", requires_oven: true },

  // 5. Popcorn (2)
  { id: "00000000-0000-4000-9100-202612160026", name_ar: "PopCorn", price: 1, category_id: CAT.POPCORN, image_url: "/assets/menu/popcorn.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160027", name_ar: "Candy-cotton", price: 1, category_id: CAT.POPCORN, image_url: "/assets/menu/cotton-candy.jpg", requires_oven: false },

  // 6. Fresh Juices (7)
  { id: "00000000-0000-4000-9100-202612160028", name_ar: "Watermelon", price: 5, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/watermelon-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160029", name_ar: "Pineapple", price: 5, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/pineapple-orange-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160030", name_ar: "Orange", price: 6, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/pineapple-orange-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160031", name_ar: "Lemon", price: 4.5, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/lemon-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160032", name_ar: "Passion", price: 5.5, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/mango-passion-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160033", name_ar: "Mango", price: 5.5, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/mango-passion-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160034", name_ar: "Avocado", price: 4.5, category_id: CAT.FRESH_JUICES, image_url: "/assets/menu/avocado-smoothie.jpg", requires_oven: false },

  // 7. Smoothies (5)
  { id: "00000000-0000-4000-9100-202612160035", name_ar: "Mango Smoothies", price: 6, category_id: CAT.SMOOTHIES, image_url: "/assets/menu/mango-passion-juice.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160036", name_ar: "Avocado Smoothie", price: 6, category_id: CAT.SMOOTHIES, image_url: "/assets/menu/avocado-smoothie.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160037", name_ar: "Strawberry Smoothie", price: 7, category_id: CAT.SMOOTHIES, image_url: "/assets/menu/strawberry-smoothie.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160038", name_ar: "Banana Smoothie", price: 6, category_id: CAT.SMOOTHIES, image_url: "/assets/menu/banana-smoothie.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160039", name_ar: "Pineapple Smoothie", price: 6, category_id: CAT.SMOOTHIES, image_url: "/assets/menu/pineapple-orange-juice.jpg", requires_oven: false },

  // 8. Fruits (2)
  { id: "00000000-0000-4000-9100-202612160040", name_ar: "Fruit Salad (Bowl)", price: 5, category_id: CAT.FRUITS, image_url: "/assets/menu/fruit-salad.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160041", name_ar: "Fruit Platter", price: 10, category_id: CAT.FRUITS, image_url: "/assets/menu/fruit-salad.jpg", requires_oven: false },

  // 9. Ice-Cream (4)
  { id: "00000000-0000-4000-9100-202612160042", name_ar: "Vanilla Ice Cream", price: 3, category_id: CAT.ICE_CREAM, image_url: "/assets/menu/vanilla-icecream.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160043", name_ar: "Strawberry Ice Cream", price: 3, category_id: CAT.ICE_CREAM, image_url: "/assets/menu/icecream-berry-mix.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160044", name_ar: "Mixed Ice Cream", price: 3, category_id: CAT.ICE_CREAM, image_url: "/assets/menu/icecream-berry-mix.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160045", name_ar: "Chocolate Ice Cream", price: 3, category_id: CAT.ICE_CREAM, image_url: "/assets/menu/chocolate-icecream.jpg", requires_oven: false },

  // 10. Water (2)
  { id: "00000000-0000-4000-9100-202612160046", name_ar: "Water", price: 0.75, category_id: CAT.WATER, image_url: "/assets/menu/still-water.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160047", name_ar: "Sparkling Water", price: 1.5, category_id: CAT.WATER, image_url: "/assets/menu/sparkling-water.jpg", requires_oven: false },

  // 11. Hot Drinks (15)
  { id: "00000000-0000-4000-9100-202612160048", name_ar: "Black/Green Tea", price: 2, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/dawa-hot-tea.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160049", name_ar: "Ginger/Lemon Tea", price: 3, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/dawa-hot-tea.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160050", name_ar: "Dawa Tea", price: 3.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/dawa-hot-tea.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160051", name_ar: "Special Tea", price: 3.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/dawa-hot-tea.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160052", name_ar: "Espresso", price: 2.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/espresso.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160053", name_ar: "Double-Espresso", price: 3, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/espresso.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160054", name_ar: "Mathiato", price: 3, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/latte-macchiato.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160055", name_ar: "Cappuccino", price: 4.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/cappuccino.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160056", name_ar: "Late-Coffee", price: 4.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/latte-macchiato.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160057", name_ar: "African Tea", price: 3, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/dawa-hot-tea.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160058", name_ar: "Hot Milk", price: 3.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/latte-macchiato.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160059", name_ar: "Hot Chocolate", price: 3.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/hot-chocolate.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160060", name_ar: "Americano", price: 3.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/espresso.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160061", name_ar: "Moca-Late", price: 3.5, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/hot-chocolate.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160062", name_ar: "Black Coffee", price: 2, category_id: CAT.HOT_DRINKS, image_url: "/assets/menu/espresso.jpg", requires_oven: false },

  // 12. Mocktails (6)
  { id: "00000000-0000-4000-9100-202612160063", name_ar: "Virgin- Mojito", price: 7, category_id: CAT.MOCKTAILS, image_url: "/assets/menu/virgin-mojito.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160064", name_ar: "Pina Colada", price: 7, category_id: CAT.MOCKTAILS, image_url: "/assets/menu/pina-colada.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160065", name_ar: "Orange-Syprite", price: 7, category_id: CAT.MOCKTAILS, image_url: "/assets/menu/orange-spritz.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160066", name_ar: "Watermelon-Syprite", price: 7, category_id: CAT.MOCKTAILS, image_url: "/assets/menu/watermelon-spritz.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160067", name_ar: "Apple Cooler", price: 9, category_id: CAT.MOCKTAILS, image_url: "/assets/menu/apple-cooler.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160068", name_ar: "Strawberry", price: 9, category_id: CAT.MOCKTAILS, image_url: "/assets/menu/strawberry-mocktail.jpg", requires_oven: false },

  // 13. Cocktail Juice (1)
  { id: "00000000-0000-4000-9100-202612160069", name_ar: "Cocktail Juice", price: 6, category_id: CAT.COCKTAIL_JUICE, image_url: "/assets/menu/cocktail-juice.jpg", requires_oven: false },

  // 14. Soda & Energy Drinks (2)
  { id: "00000000-0000-4000-9100-202612160070", name_ar: "Sodas", price: 1.5, category_id: CAT.SODA_ENERGY, image_url: "/assets/menu/soda.jpg", requires_oven: false },
  { id: "00000000-0000-4000-9100-202612160071", name_ar: "Red Bull Energy Drink", price: 2.5, category_id: CAT.SODA_ENERGY, image_url: "/assets/menu/red-bull.jpg", requires_oven: false },
];

export const REAL_MENU_ITEMS: MenuItem[] = REAL_MENU_SPECS.map((spec) => {
  const defaultIngredients = getDefaultRealIngredientsForMenuItem(spec.id);
  const tracking = defaultIngredients.length > 0 ? "recipe_required" : "not_tracked";

  return {
    id: spec.id,
    name_ar: spec.name_ar,
    price: spec.price,
    category_id: spec.category_id,
    image_url: spec.image_url,
    is_available: true,
    requires_oven: spec.requires_oven,
    ingredients: defaultIngredients,
    inventory_tracking: tracking as any,
  };
});

export const REAL_MENU_CATEGORY_ID_SET = new Set(REAL_MENU_CATEGORIES.map((c) => c.id));
export const REAL_MENU_ITEM_ID_SET = new Set(REAL_MENU_ITEMS.map((i) => i.id));
export const REAL_MENU_DEFAULT_IMAGE_BY_ID = new Map(
  REAL_MENU_ITEMS.map((item) => [item.id, item.image_url || ""]),
);

export function applyDefaultRealRecipesToLocalMenu(options?: {
  overwriteCustom?: boolean;
}): { updatedCount: number } {
  if (typeof localStorage === "undefined") return { updatedCount: 0 };
  try {
    const overwriteCustom = options?.overwriteCustom === true;
    const rawItems = JSON.parse(localStorage.getItem(LOCAL_ITEMS_KEY) || "{}");
    const rawRecipes = JSON.parse(localStorage.getItem(LOCAL_RECIPES_KEY) || "{}");
    const rawTracking = JSON.parse(localStorage.getItem(LOCAL_TRACKING_KEY) || "{}");

    let updatedCount = 0;
    for (const defaultItem of REAL_MENU_ITEMS) {
      const defaultIngredients: MenuItemIngredient[] = defaultItem.ingredients || [];
      if (defaultIngredients.length === 0) continue;

      const existingItem = rawItems[defaultItem.id];
      const existingIngredients: MenuItemIngredient[] =
        (Array.isArray(rawRecipes[defaultItem.id]) && rawRecipes[defaultItem.id].length > 0
          ? rawRecipes[defaultItem.id]
          : existingItem?.ingredients) || [];

      const shouldApply =
        overwriteCustom ||
        existingIngredients.length === 0 ||
        isLegacyPlaceholderRecipe(existingIngredients);

      if (shouldApply) {
        const cloned = defaultIngredients.map((d) => ({ ...d }));
        if (existingItem) {
          rawItems[defaultItem.id] = {
            ...existingItem,
            ingredients: cloned,
            inventory_tracking: "recipe_required",
          };
        } else {
          rawItems[defaultItem.id] = {
            ...defaultItem,
            ingredients: cloned,
            inventory_tracking: "recipe_required",
          };
        }
        rawRecipes[defaultItem.id] = cloned;
        rawTracking[defaultItem.id] = "recipe_required";
        updatedCount++;
      }
    }

    localStorage.setItem(LOCAL_ITEMS_KEY, JSON.stringify(rawItems));
    localStorage.setItem(LOCAL_RECIPES_KEY, JSON.stringify(rawRecipes));
    localStorage.setItem(LOCAL_TRACKING_KEY, JSON.stringify(rawTracking));
    localStorage.setItem(REAL_MENU_RECIPES_MIGRATION_KEY, "1");

    if (updatedCount > 0 && typeof window !== "undefined") {
      window.dispatchEvent(new Event("menu_updated"));
    }
    return { updatedCount };
  } catch (err) {
    console.warn("Real menu recipes sync notice:", err);
    return { updatedCount: 0 };
  }
}

export function migrateLocalMenuIfNeeded(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    if (localStorage.getItem(REAL_MENU_MIGRATION_LOCAL_KEY) === "1") {
      if (localStorage.getItem(REAL_MENU_RECIPES_MIGRATION_KEY) !== "1") {
        applyDefaultRealRecipesToLocalMenu({ overwriteCustom: false });
      }
      return false;
    }

    const categoriesMap = Object.fromEntries(REAL_MENU_CATEGORIES.map((c) => [c.id, c]));
    const itemsMap = Object.fromEntries(REAL_MENU_ITEMS.map((i) => [i.id, i]));
    const recipesMap = Object.fromEntries(
      REAL_MENU_ITEMS.map((i) => [i.id, i.ingredients || []]),
    );
    const trackingMap = Object.fromEntries(
      REAL_MENU_ITEMS.map((i) => [i.id, i.inventory_tracking || "recipe_required"]),
    );

    localStorage.setItem(LOCAL_CATEGORIES_KEY, JSON.stringify(categoriesMap));
    localStorage.setItem(LOCAL_ITEMS_KEY, JSON.stringify(itemsMap));
    localStorage.setItem(LOCAL_DELETED_CATS_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_DELETED_ITEMS_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_RECIPES_KEY, JSON.stringify(recipesMap));
    localStorage.setItem(LOCAL_TRACKING_KEY, JSON.stringify(trackingMap));
    localStorage.setItem(REAL_MENU_MIGRATION_LOCAL_KEY, "1");
    localStorage.setItem(REAL_MENU_RECIPES_MIGRATION_KEY, "1");

    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("menu_updated"));
    }
    return true;
  } catch (err) {
    console.warn("Real menu local migration notice:", err);
    return false;
  }
}

let cloudMenuSyncChecked = false;
let cloudMenuSyncPromise: Promise<boolean> | null = null;

export function isCloudRealMenuSynced(): boolean {
  return cloudMenuSyncChecked;
}

export async function ensureRealMenuSyncedToSupabase(options?: {
  force?: boolean;
}): Promise<boolean> {
  migrateLocalMenuIfNeeded();

  if (cloudMenuSyncChecked && !options?.force) {
    return false;
  }
  if (cloudMenuSyncPromise && !options?.force) {
    return cloudMenuSyncPromise;
  }

  cloudMenuSyncPromise = (async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user?.id) {
        return false;
      }

      if (!options?.force) {
        const { data: markerRow, error: markerErr } = await (supabase as any)
          .from("erp_store_state")
          .select("id")
          .eq("id", REAL_MENU_CLOUD_MARKER_ID)
          .maybeSingle();

        if (!markerErr && markerRow?.id === REAL_MENU_CLOUD_MARKER_ID) {
          cloudMenuSyncChecked = true;
          return false;
        }
      }

      // 1. Delete legacy menu items (and linked recipe rows) not in REAL_MENU_ITEM_ID_SET
      const { data: existingItems, error: fetchItemsErr } = await supabase
        .from("menu_items")
        .select("id");
      if (fetchItemsErr) return false;

      const legacyItemIds = (existingItems || [])
        .map((row: any) => String(row?.id || "").trim())
        .filter((id) => id && !REAL_MENU_ITEM_ID_SET.has(id));

      if (legacyItemIds.length > 0) {
        const { data: oldRecipes } = await (supabase as any)
          .from("recipes")
          .select("id")
          .in("menu_item_id", legacyItemIds);
        const oldRecipeIds = (oldRecipes || []).map((r: any) => r.id).filter(Boolean);
        if (oldRecipeIds.length > 0) {
          await (supabase as any)
            .from("recipe_ingredients")
            .delete()
            .in("recipe_id", oldRecipeIds)
            .catch(() => undefined);
        }
        await (supabase as any)
          .from("recipes")
          .delete()
          .in("menu_item_id", legacyItemIds)
          .catch(() => undefined);
        await supabase.from("menu_items").delete().in("id", legacyItemIds);
      }

      // 2. Delete legacy categories not in REAL_MENU_CATEGORY_ID_SET
      const { data: existingCats } = await supabase.from("menu_categories").select("id");
      const legacyCatIds = (existingCats || [])
        .map((row: any) => String(row?.id || "").trim())
        .filter((id) => id && !REAL_MENU_CATEGORY_ID_SET.has(id));

      if (legacyCatIds.length > 0) {
        await supabase.from("menu_categories").delete().in("id", legacyCatIds);
      }

      // 3. Upsert the 14 real categories
      const nowIso = new Date().toISOString();
      const catPayload = REAL_MENU_CATEGORIES.map((c) => ({
        id: c.id,
        name_ar: c.name_ar,
        sort_order: c.sort_order,
        created_at: nowIso,
      }));
      const { error: catErr } = await supabase
        .from("menu_categories")
        .upsert(catPayload as any, { onConflict: "id", ignoreDuplicates: true });
      if (catErr) return false;

      // 4. Upsert the 71 real menu items with base + optional schema fallback
      const richItemsPayload = REAL_MENU_ITEMS.map((item) => ({
        id: item.id,
        name_ar: item.name_ar,
        price: item.price,
        category_id: item.category_id,
        image_url: item.image_url,
        is_available: true,
        requires_oven: Boolean(item.requires_oven),
        ingredients: item.ingredients || [],
        inventory_tracking: item.inventory_tracking || "recipe_required",
        created_at: nowIso,
      }));

      let { error: itemErr } = await supabase
        .from("menu_items")
        .upsert(richItemsPayload as any, { onConflict: "id", ignoreDuplicates: true });

      if (itemErr) {
        const baseItemsPayload = REAL_MENU_ITEMS.map((item) => ({
          id: item.id,
          name_ar: item.name_ar,
          price: item.price,
          category_id: item.category_id,
          image_url: item.image_url,
          is_available: true,
          created_at: nowIso,
        }));
        const fallbackRes = await supabase
          .from("menu_items")
          .upsert(baseItemsPayload as any, { onConflict: "id", ignoreDuplicates: true });
        itemErr = fallbackRes.error;
      }

      if (itemErr) return false;

      // 5. Write one-time cloud marker in erp_store_state so subsequent logins never overwrite user menu edits
      await (supabase as any)
        .from("erp_store_state")
        .upsert(
          {
            id: REAL_MENU_CLOUD_MARKER_ID,
            state: {
              migrated: true,
              categories_count: REAL_MENU_CATEGORIES.length,
              items_count: REAL_MENU_ITEMS.length,
              migrated_at: nowIso,
              migrated_by: session.user.id,
            },
            updated_at: nowIso,
            updated_by: session.user.id,
          },
          { onConflict: "id" },
        )
        .catch(() => undefined);

      cloudMenuSyncChecked = true;
      return true;
    } catch {
      return false;
    } finally {
      cloudMenuSyncPromise = null;
    }
  })();

  return cloudMenuSyncPromise;
}
