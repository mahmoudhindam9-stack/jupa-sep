import type { MenuItemIngredient } from "@/shared/types";

const INV = {
  POTATO: "00000000-0000-4000-8000-202608240001", // Potato (kg)
  TOMATO: "00000000-0000-4000-8000-202608240002", // tomato (kg)
  MANGO: "00000000-0000-4000-8000-202608240003", // Mango (pcs)
  AVOCADO: "00000000-0000-4000-8000-202608240004", // Avocado (pcs)
  ORANGES: "00000000-0000-4000-8000-202608240005", // Oranges (pcs)
  WATERMELON: "00000000-0000-4000-8000-202608240006", // Watermelon (pcs)
  LEMON: "00000000-0000-4000-8000-202608240007", // Lemon (kg)
  APPLE: "00000000-0000-4000-8000-202608240008", // Apple (pcs)
  BLACK_TEA: "00000000-0000-4000-8000-202608240009", // Black tea (pcs)
  HONEY: "00000000-0000-4000-8000-202608240010", // Honey (bottle)
  GREEN_TEA: "00000000-0000-4000-8000-202608240011", // Green tea (pcs)
  FRESH_MILK: "00000000-0000-4000-8000-202608240012", // Fresh milk (L)
  PINEAPPLE: "00000000-0000-4000-8000-202608240014", // pineapple (pcs)
  SODA: "00000000-0000-4000-8000-202608240015", // Soda (pcs)
  NICE_WATER: "00000000-0000-4000-8000-202608240016", // Nice water (pcs)
  RED_BULL: "00000000-0000-4000-8000-202608240017", // Red bull (pcs)
  WATER: "00000000-0000-4000-8000-202608240018", // Water (pcs)
  PASSION: "00000000-0000-4000-8000-202608240019", // PASSION (kg)
  AZAM: "00000000-0000-4000-8000-202608240021", // Azam flour (kg)
  MINCED_MEAT: "00000000-0000-4000-8000-202608240022", // Minced meat (potion)
  CHICKEN_BREAST: "00000000-0000-4000-8000-202608240023", // Chicken Brest (potion)
  WHOLE_CHICKEN: "00000000-0000-4000-8000-202608240024", // Whole Chicken (kg)
  CHEESE: "00000000-0000-4000-8000-202608240025", // cheese (potion)
  COOKING_OIL: "00000000-0000-4000-8000-202608240028", // Cooking oil (L)
  KETCHUP: "00000000-0000-4000-8000-202608240029", // Ketchup (L)
  SUGAR: "00000000-0000-4000-8000-202608240030", // Sugar (kg)
  VANILLA_SYRUP: "00000000-0000-4000-8000-202608240031", // Vanilla syrup (bottle)
  CHOCOLATE_SYRUP: "00000000-0000-4000-8000-202608240033", // Chocolate syrup (pcs)
  LETTUCE: "00000000-0000-4000-8000-202608240034", // Lettuce (pcs)
  EGGS: "00000000-0000-4000-8000-202608240035", // Chicken eggs (pcs)
  SAUSAGE: "00000000-0000-4000-8000-202608240036", // Sausage (potion)
  CHICKEN_WINGS: "00000000-0000-4000-8000-202608240037", // Chicken wings (potion)
  TUNA: "00000000-0000-4000-8000-202608240038", // Tuna (bottle)
  ONION: "00000000-0000-4000-8000-202608240039", // Onion (kg)
  BREAD: "00000000-0000-4000-8000-202608240040", // Breat (pcs)
  CARROTS: "00000000-0000-4000-8000-202608240041", // Carrots (kg)
  PEPPER_GREEN: "00000000-0000-4000-8000-202608240042", // Pepper green sweet (kg)
  GARLIC: "00000000-0000-4000-8000-202608240044", // garlic (pcs)
  STRAWBERRY_SYRUP: "00000000-0000-4000-8000-202608240047", // Strawberry syrup (bottle)
  POPCORN: "00000000-0000-4000-8000-202608240063", // POPCORN (kg)
  TOAST_BREAD: "00000000-0000-4000-8000-202608240067", // TUST BREAT (pcs)
  ZUCCHINI: "00000000-0000-4000-8000-202608240068", // ZUCCHINI (kg)
  BANANA: "00000000-0000-4000-8000-202608240069", // BANANA FRESH (pcs)
  MAYONNAISE: "00000000-0000-4000-8000-202608240071", // MAYONNAISE (pcs)
  SALT: "00000000-0000-4000-8000-202608240075", // SOLT (kg)
  GINGER: "00000000-0000-4000-8000-202608240077", // Ginger (kg)
} as const;

export const MATERIAL_KEY_TO_REAL_STOCKTAKE_ID: Record<string, string> = {
  mozzarella: INV.CHEESE,
  cheddar: INV.CHEESE,
  feta_cheese: INV.CHEESE,
  onion: INV.ONION,
  bell_pepper: INV.PEPPER_GREEN,
  potatoes: INV.POTATO,
  saj_bread: INV.BREAD,
  burger_bun: INV.BREAD,
  minced_beef: INV.MINCED_MEAT,
  chicken: INV.CHICKEN_BREAST,
  tomato: INV.TOMATO,
  lettuce: INV.LETTUCE,
  caesar_dressing: INV.MAYONNAISE,
  cooking_oil: INV.COOKING_OIL,
  sugar: INV.SUGAR,
  milk: INV.FRESH_MILK,
  black_tea: INV.BLACK_TEA,
  oranges: INV.ORANGES,
  flour: INV.AZAM,
  pepperoni: INV.SAUSAGE,
};

export interface RealRecipeIngredientSpec extends MenuItemIngredient {
  name_ar: string;
}

const ing = (
  inventory_id: string,
  name_ar: string,
  weight: number,
  unit: string,
): RealRecipeIngredientSpec => ({
  inventory_id,
  name_ar,
  weight,
  unit,
});

/**
 * Default per-item recipes mapping every one of the 71 real menu items
 * to actual Cafeteria Stocktake Warehouse items.
 */
export const REAL_MENU_DEFAULT_RECIPES_BY_ITEM_ID: Record<string, RealRecipeIngredientSpec[]> = {
  // 1. Pizzas (6)
  "00000000-0000-4000-9100-202612160001": [ // Chicken Pizza
    ing(INV.AZAM, "Azam", 200, "g"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 1, "potion"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.TOMATO, "tomato", 80, "g"),
    ing(INV.ONION, "Onion", 30, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 30, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160002": [ // Tuna Pizza
    ing(INV.AZAM, "Azam", 200, "g"),
    ing(INV.TUNA, "Tuna", 0.5, "bottle"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.TOMATO, "tomato", 80, "g"),
    ing(INV.ONION, "Onion", 30, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 30, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160003": [ // Beef Pizza
    ing(INV.AZAM, "Azam", 200, "g"),
    ing(INV.MINCED_MEAT, "Minced meat", 1, "potion"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.TOMATO, "tomato", 80, "g"),
    ing(INV.ONION, "Onion", 30, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 30, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160004": [ // Magarita Pizza
    ing(INV.AZAM, "Azam", 200, "g"),
    ing(INV.CHEESE, "cheese", 1.5, "potion"),
    ing(INV.TOMATO, "tomato", 100, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160005": [ // Vegetable Pizza
    ing(INV.AZAM, "Azam", 200, "g"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.TOMATO, "tomato", 80, "g"),
    ing(INV.ONION, "Onion", 40, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 50, "g"),
    ing(INV.CARROTS, "Carrots", 40, "g"),
    ing(INV.ZUCCHINI, "ZUCCHINI", 40, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160006": [ // Special Pizza
    ing(INV.AZAM, "Azam", 220, "g"),
    ing(INV.MINCED_MEAT, "Minced meat", 0.5, "potion"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 0.5, "potion"),
    ing(INV.SAUSAGE, "Sausage", 0.5, "potion"),
    ing(INV.CHEESE, "cheese", 1.5, "potion"),
    ing(INV.TOMATO, "tomato", 80, "g"),
    ing(INV.ONION, "Onion", 30, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 30, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],

  // 2. Extras (9)
  "00000000-0000-4000-9100-202612160007": [ // Chips
    ing(INV.POTATO, "Potato", 250, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 40, "ml"),
    ing(INV.KETCHUP, "Ketchup", 30, "ml"),
    ing(INV.SALT, "SOLT", 5, "g"),
  ],
  "00000000-0000-4000-9100-202612160008": [ // Sausage
    ing(INV.SAUSAGE, "Sausage", 1, "potion"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
    ing(INV.ONION, "Onion", 20, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160009": [ // Sambusa
    ing(INV.AZAM, "Azam", 120, "g"),
    ing(INV.MINCED_MEAT, "Minced meat", 0.5, "potion"),
    ing(INV.ONION, "Onion", 30, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 40, "ml"),
  ],
  "00000000-0000-4000-9100-202612160010": [ // Rollex
    ing(INV.AZAM, "Azam", 120, "g"),
    ing(INV.EGGS, "Chicken eggs", 2, "pcs"),
    ing(INV.TOMATO, "tomato", 40, "g"),
    ing(INV.ONION, "Onion", 30, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 20, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 25, "ml"),
  ],
  "00000000-0000-4000-9100-202612160011": [ // Chappatti
    ing(INV.AZAM, "Azam", 150, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
    ing(INV.SALT, "SOLT", 5, "g"),
  ],
  "00000000-0000-4000-9100-202612160012": [ // Half Chicken
    ing(INV.WHOLE_CHICKEN, "Whole Chicken", 500, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 30, "ml"),
    ing(INV.ONION, "Onion", 40, "g"),
    ing(INV.GARLIC, "garlic", 1, "pcs"),
  ],
  "00000000-0000-4000-9100-202612160013": [ // Full Chicken
    ing(INV.WHOLE_CHICKEN, "Whole Chicken", 1, "kg"),
    ing(INV.COOKING_OIL, "Cooking oil", 50, "ml"),
    ing(INV.ONION, "Onion", 80, "g"),
    ing(INV.GARLIC, "garlic", 2, "pcs"),
  ],
  "00000000-0000-4000-9100-202612160014": [ // Chicken wings
    ing(INV.CHICKEN_WINGS, "Chicken wings", 1, "potion"),
    ing(INV.COOKING_OIL, "Cooking oil", 30, "ml"),
    ing(INV.KETCHUP, "Ketchup", 30, "ml"),
  ],
  "00000000-0000-4000-9100-202612160015": [ // Chicken Roll pop
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 1, "potion"),
    ing(INV.AZAM, "Azam", 100, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 30, "ml"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],

  // 3. Sandwiches (6)
  "00000000-0000-4000-9100-202612160016": [ // Vegetable Sandwich
    ing(INV.TOAST_BREAD, "TUST BREAT", 2, "pcs"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 40, "g"),
    ing(INV.PEPPER_GREEN, "Pepper green sweet", 30, "g"),
    ing(INV.CARROTS, "Carrots", 30, "g"),
    ing(INV.ONION, "Onion", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160017": [ // Cheese Sandwich
    ing(INV.TOAST_BREAD, "TUST BREAT", 2, "pcs"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.LETTUCE, "Lettuce", 0.2, "pcs"),
  ],
  "00000000-0000-4000-9100-202612160018": [ // Beef Sandwich
    ing(INV.BREAD, "Breat", 1, "pcs"),
    ing(INV.MINCED_MEAT, "Minced meat", 1, "potion"),
    ing(INV.CHEESE, "cheese", 0.5, "potion"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.ONION, "Onion", 20, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160019": [ // Chicken Sandwich
    ing(INV.BREAD, "Breat", 1, "pcs"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 1, "potion"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160020": [ // Chicken Shawarma
    ing(INV.AZAM, "Azam", 120, "g"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 1, "potion"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.ONION, "Onion", 20, "g"),
    ing(INV.GARLIC, "garlic", 0.5, "pcs"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160021": [ // Dream Park Club Sandwich
    ing(INV.TOAST_BREAD, "TUST BREAT", 3, "pcs"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 0.5, "potion"),
    ing(INV.EGGS, "Chicken eggs", 1, "pcs"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 40, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],

  // 4. Burgers (4)
  "00000000-0000-4000-9100-202612160022": [ // Beef Burger
    ing(INV.BREAD, "Breat", 1, "pcs"),
    ing(INV.MINCED_MEAT, "Minced meat", 1, "potion"),
    ing(INV.CHEESE, "cheese", 0.5, "potion"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.ONION, "Onion", 20, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160023": [ // Chicken Burger
    ing(INV.BREAD, "Breat", 1, "pcs"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 1, "potion"),
    ing(INV.CHEESE, "cheese", 0.5, "potion"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],
  "00000000-0000-4000-9100-202612160024": [ // Club Burger
    ing(INV.BREAD, "Breat", 1, "pcs"),
    ing(INV.MINCED_MEAT, "Minced meat", 1, "potion"),
    ing(INV.CHICKEN_BREAST, "Chicken Brest", 0.5, "potion"),
    ing(INV.EGGS, "Chicken eggs", 1, "pcs"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 40, "g"),
    ing(INV.KETCHUP, "Ketchup", 25, "ml"),
  ],
  "00000000-0000-4000-9100-202612160025": [ // Cheese Burger
    ing(INV.BREAD, "Breat", 1, "pcs"),
    ing(INV.MINCED_MEAT, "Minced meat", 1, "potion"),
    ing(INV.CHEESE, "cheese", 1, "potion"),
    ing(INV.LETTUCE, "Lettuce", 0.25, "pcs"),
    ing(INV.TOMATO, "tomato", 30, "g"),
    ing(INV.ONION, "Onion", 20, "g"),
    ing(INV.KETCHUP, "Ketchup", 20, "ml"),
  ],

  // 5. Popcorn (2)
  "00000000-0000-4000-9100-202612160026": [ // PopCorn
    ing(INV.POPCORN, "POPCORN", 100, "g"),
    ing(INV.COOKING_OIL, "Cooking oil", 20, "ml"),
    ing(INV.SALT, "SOLT", 5, "g"),
  ],
  "00000000-0000-4000-9100-202612160027": [ // Candy-cotton
    ing(INV.SUGAR, "Sugar", 80, "g"),
  ],

  // 6. Fresh Juices (7)
  "00000000-0000-4000-9100-202612160028": [ // Watermelon
    ing(INV.WATERMELON, "Watermelon", 0.25, "pcs"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160029": [ // Pineapple
    ing(INV.PINEAPPLE, "pineapple", 0.5, "pcs"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160030": [ // Orange
    ing(INV.ORANGES, "Oranges", 3, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160031": [ // Lemon
    ing(INV.LEMON, "Lemon", 120, "g"),
    ing(INV.SUGAR, "Sugar", 30, "g"),
  ],
  "00000000-0000-4000-9100-202612160032": [ // Passion
    ing(INV.PASSION, "PASSION", 150, "g"),
    ing(INV.SUGAR, "Sugar", 30, "g"),
  ],
  "00000000-0000-4000-9100-202612160033": [ // Mango
    ing(INV.MANGO, "Mango", 1, "pcs"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160034": [ // Avocado
    ing(INV.AVOCADO, "Avocado", 1, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],

  // 7. Smoothies (5)
  "00000000-0000-4000-9100-202612160035": [ // Mango Smoothies
    ing(INV.MANGO, "Mango", 1, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160036": [ // Avocado Smoothie
    ing(INV.AVOCADO, "Avocado", 1, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 200, "ml"),
    ing(INV.HONEY, "Honey", 0.05, "bottle"),
  ],
  "00000000-0000-4000-9100-202612160037": [ // Strawberry Smoothie
    ing(INV.STRAWBERRY_SYRUP, "Strawberry syrup", 0.08, "bottle"),
    ing(INV.FRESH_MILK, "Fresh milk", 200, "ml"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160038": [ // Banana Smoothie
    ing(INV.BANANA, "BANANA FRESH", 2, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 200, "ml"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160039": [ // Pineapple Smoothie
    ing(INV.PINEAPPLE, "pineapple", 0.5, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],

  // 8. Fruits (2)
  "00000000-0000-4000-9100-202612160040": [ // Fruit Salad (Bowl)
    ing(INV.MANGO, "Mango", 0.5, "pcs"),
    ing(INV.PINEAPPLE, "pineapple", 0.25, "pcs"),
    ing(INV.BANANA, "BANANA FRESH", 1, "pcs"),
    ing(INV.APPLE, "Apple", 0.5, "pcs"),
    ing(INV.WATERMELON, "Watermelon", 0.15, "pcs"),
  ],
  "00000000-0000-4000-9100-202612160041": [ // Fruit Platter
    ing(INV.MANGO, "Mango", 1, "pcs"),
    ing(INV.PINEAPPLE, "pineapple", 0.5, "pcs"),
    ing(INV.BANANA, "BANANA FRESH", 2, "pcs"),
    ing(INV.APPLE, "Apple", 1, "pcs"),
    ing(INV.WATERMELON, "Watermelon", 0.3, "pcs"),
    ing(INV.ORANGES, "Oranges", 1, "pcs"),
  ],

  // 9. Ice-Cream (4)
  "00000000-0000-4000-9100-202612160042": [ // Vanilla Ice Cream
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.VANILLA_SYRUP, "Vanilla syrup", 0.05, "bottle"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160043": [ // Strawberry Ice Cream
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.STRAWBERRY_SYRUP, "Strawberry syrup", 0.06, "bottle"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160044": [ // Mixed Ice Cream
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.VANILLA_SYRUP, "Vanilla syrup", 0.03, "bottle"),
    ing(INV.STRAWBERRY_SYRUP, "Strawberry syrup", 0.03, "bottle"),
    ing(INV.CHOCOLATE_SYRUP, "Chocolate syrup", 0.05, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160045": [ // Chocolate Ice Cream
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.CHOCOLATE_SYRUP, "Chocolate syrup", 0.1, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],

  // 10. Water (2)
  "00000000-0000-4000-9100-202612160046": [ // Water
    ing(INV.NICE_WATER, "Nice water", 1, "pcs"),
  ],
  "00000000-0000-4000-9100-202612160047": [ // Sparkling Water
    ing(INV.WATER, "Water", 1, "pcs"),
  ],

  // 11. Hot Drinks (15)
  "00000000-0000-4000-9100-202612160048": [ // Black/Green Tea
    ing(INV.BLACK_TEA, "Black tea", 1, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160049": [ // Ginger/Lemon Tea
    ing(INV.BLACK_TEA, "Black tea", 1, "pcs"),
    ing(INV.GINGER, "Ginger", 20, "g"),
    ing(INV.LEMON, "Lemon", 30, "g"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160050": [ // Dawa Tea
    ing(INV.BLACK_TEA, "Black tea", 1, "pcs"),
    ing(INV.GINGER, "Ginger", 25, "g"),
    ing(INV.LEMON, "Lemon", 40, "g"),
    ing(INV.HONEY, "Honey", 0.05, "bottle"),
  ],
  "00000000-0000-4000-9100-202612160051": [ // Special Tea
    ing(INV.BLACK_TEA, "Black tea", 1, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 150, "ml"),
    ing(INV.GINGER, "Ginger", 15, "g"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160052": [ // Espresso
    ing(INV.SUGAR, "Sugar", 10, "g"),
  ],
  "00000000-0000-4000-9100-202612160053": [ // Double-Espresso
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160054": [ // Mathiato
    ing(INV.FRESH_MILK, "Fresh milk", 100, "ml"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160055": [ // Cappuccino
    ing(INV.FRESH_MILK, "Fresh milk", 180, "ml"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160056": [ // Late-Coffee
    ing(INV.FRESH_MILK, "Fresh milk", 220, "ml"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160057": [ // African Tea
    ing(INV.BLACK_TEA, "Black tea", 1, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 200, "ml"),
    ing(INV.GINGER, "Ginger", 15, "g"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160058": [ // Hot Milk
    ing(INV.FRESH_MILK, "Fresh milk", 250, "ml"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160059": [ // Hot Chocolate
    ing(INV.FRESH_MILK, "Fresh milk", 250, "ml"),
    ing(INV.CHOCOLATE_SYRUP, "Chocolate syrup", 0.1, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160060": [ // Americano
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160061": [ // Moca-Late
    ing(INV.FRESH_MILK, "Fresh milk", 200, "ml"),
    ing(INV.CHOCOLATE_SYRUP, "Chocolate syrup", 0.08, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160062": [ // Black Coffee
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],

  // 12. Mocktails (6)
  "00000000-0000-4000-9100-202612160063": [ // Virgin- Mojito
    ing(INV.SODA, "Soda", 1, "pcs"),
    ing(INV.LEMON, "Lemon", 80, "g"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160064": [ // Pina Colada
    ing(INV.PINEAPPLE, "pineapple", 0.5, "pcs"),
    ing(INV.FRESH_MILK, "Fresh milk", 100, "ml"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],
  "00000000-0000-4000-9100-202612160065": [ // Orange-Syprite
    ing(INV.SODA, "Soda", 1, "pcs"),
    ing(INV.ORANGES, "Oranges", 2, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160066": [ // Watermelon-Syprite
    ing(INV.SODA, "Soda", 1, "pcs"),
    ing(INV.WATERMELON, "Watermelon", 0.2, "pcs"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160067": [ // Apple Cooler
    ing(INV.APPLE, "Apple", 1.5, "pcs"),
    ing(INV.SODA, "Soda", 1, "pcs"),
    ing(INV.LEMON, "Lemon", 40, "g"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],
  "00000000-0000-4000-9100-202612160068": [ // Strawberry
    ing(INV.STRAWBERRY_SYRUP, "Strawberry syrup", 0.1, "bottle"),
    ing(INV.SODA, "Soda", 1, "pcs"),
    ing(INV.LEMON, "Lemon", 30, "g"),
    ing(INV.SUGAR, "Sugar", 15, "g"),
  ],

  // 13. Cocktail Juice (1)
  "00000000-0000-4000-9100-202612160069": [ // Cocktail Juice
    ing(INV.MANGO, "Mango", 0.5, "pcs"),
    ing(INV.PINEAPPLE, "pineapple", 0.25, "pcs"),
    ing(INV.BANANA, "BANANA FRESH", 1, "pcs"),
    ing(INV.ORANGES, "Oranges", 1, "pcs"),
    ing(INV.SUGAR, "Sugar", 20, "g"),
  ],

  // 14. Soda & Energy Drinks (2)
  "00000000-0000-4000-9100-202612160070": [ // Sodas
    ing(INV.SODA, "Soda", 1, "pcs"),
  ],
  "00000000-0000-4000-9100-202612160071": [ // Red Bull Energy Drink
    ing(INV.RED_BULL, "Red bull", 1, "pcs"),
  ],
};

export function getDefaultRealIngredientsForMenuItem(itemId: string): RealRecipeIngredientSpec[] {
  const specs = REAL_MENU_DEFAULT_RECIPES_BY_ITEM_ID[itemId];
  return Array.isArray(specs) ? specs.map((s) => ({ ...s })) : [];
}

/**
 * Identifies whether a recipe list is still an old 3-item / sugar-only placeholder
 * from v1 catalog seeding, so automatic upgrades fill detailed ingredients without
 * clobbering manual user edits.
 */
export function isLegacyPlaceholderRecipe(ingredients?: MenuItemIngredient[] | null): boolean {
  if (!Array.isArray(ingredients) || ingredients.length === 0) return true;
  const ids = ingredients.map((i) => String(i?.inventory_id || "").trim()).filter(Boolean);
  if (ids.length === 1 && ids[0] === INV.SUGAR && Number(ingredients[0]?.weight) === 0.02) {
    return true;
  }
  if (
    ids.length === 3 &&
    ids[0] === INV.COOKING_OIL &&
    ids[1] === INV.ONION &&
    ids[2] === INV.KETCHUP &&
    Number(ingredients[0]?.weight) === 0.05 &&
    Number(ingredients[1]?.weight) === 0.05 &&
    Number(ingredients[2]?.weight) === 0.03
  ) {
    return true;
  }
  return false;
}
