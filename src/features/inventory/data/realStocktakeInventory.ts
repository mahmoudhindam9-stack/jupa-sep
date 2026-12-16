import type { InventoryItem } from "@/shared/types";

export interface RealStocktakeCatalogEntry {
  id: string;
  item_code: string;
  name_ar: string;
  unit: string;
  section: "FRUITS & VEGETABLES" | "KITCHEN ITEMS" | "TOILETS ITEMS" | "OTHER ITEMS";
}

export const REAL_STOCKTAKE_CLOUD_MARKER_ID = "real_inventory_stocktake_2026_08_24";
export const REAL_STOCKTAKE_LOCAL_MIGRATED_KEY = "ydb_real_stocktake_2026_08_24_v1";

export const LEGACY_SEED_INVENTORY_IDS: string[] = Array.from(
  { length: 16 },
  (_, idx) => `inv-seed-${idx + 1}`,
);

export const LEGACY_DEFAULT_INVENTORY_NAMES = new Set<string>([
  "دقيق نقي للمخبوزات والبيتزا",
  "جبنة موتزاريلا طبيعي",
  "صلصة طماطم ايطالي ممتازة",
  "لحم مفروم بلدي طازج",
  "صدور دجاج مخلية",
  "شرائح بيبروني بقرى",
  "خضروات مشكلة طازجة",
  "زيت زيتون بكر ممتاز",
  "خيار مخلل مقطع",
  "بطاطس نصف مقلية فريتس",
  "كوكاكولا كانز 330 مل",
  "عصير برتقال طازج",
  "شاي بنعناع طازج",
  "قهوة تركي بن مطحون",
  "سميد وبسبوسة",
  "قشطة بلدي طازجة",
  "دقيق بيتزا",
  "جبنة موزاريلا",
  "جبنة شيدر",
  "صلصة طماطم بيتزا",
  "طماطم طازجة",
  "فلفل رومي",
  "بصل طازج",
  "زيتون أسود شرائح",
  "مشروم طازج",
  "بيبروني بقري",
  "لحم مفروم",
  "دجاج",
  "خبز برجر",
  "عيش صاج / شاورما",
  "بطاطس",
  "خس كابوتشا",
  "خيار طازج",
  "جبنة فيتا",
  "حمص مسلوق",
  "باذنجان مشوي",
  "طحينة سمسم",
  "زيت زيتون",
  "زيت قلى نباتي",
  "صوص سيزر ومايونيز",
  "كوكاكولا",
  "برتقال للعصير",
  "شاي أسود فاخر",
  "نعناع طازج",
  "بن قهوة تركي",
  "سكر أبيض",
  "عجينة كنافة",
  "قشطة بلدي",
  "سمن طبيعي",
  "حليب طازج",
  "سميد بسبوسة",
  "رقائق جلاش / ميل فاي",
  "شربات حلويات (قطر)",
  "مياه معدنية صغيرة",
  "مكعبات ثلج نقي",
  "أرز",
  "لحم",
]);

/**
 * Complete 78 real warehouse items from Cafeteria Stocktake Sheet (جرد مخزن الكافتيريا - 24/08/2026).
 * All items initialize with quantity = 0, min_level = 0, cost = 0 so the operator enters real stock manually.
 */
export const REAL_STOCKTAKE_CATALOG: RealStocktakeCatalogEntry[] = [
  // Section 1: FRUITS & VEGETABLES (20 items)
  { id: "00000000-0000-4000-8000-202608240001", item_code: "CAF-001", name_ar: "Potato", unit: "kg", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240002", item_code: "CAF-002", name_ar: "tomato", unit: "kg", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240003", item_code: "CAF-003", name_ar: "Mango", unit: "kg", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240004", item_code: "CAF-004", name_ar: "Avocado", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240005", item_code: "CAF-005", name_ar: "Oranges", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240006", item_code: "CAF-006", name_ar: "Watermelon", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240007", item_code: "CAF-007", name_ar: "Lemon", unit: "kg", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240008", item_code: "CAF-008", name_ar: "Apple", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240009", item_code: "CAF-009", name_ar: "Black tea", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240010", item_code: "CAF-010", name_ar: "Honey", unit: "bottle", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240011", item_code: "CAF-011", name_ar: "Green tea", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240012", item_code: "CAF-012", name_ar: "Fresh milk", unit: "L", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240013", item_code: "CAF-013", name_ar: "Milk powder", unit: "bottle", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240014", item_code: "CAF-014", name_ar: "pineapple", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240015", item_code: "CAF-015", name_ar: "Soda", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240016", item_code: "CAF-016", name_ar: "Nice water", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240017", item_code: "CAF-017", name_ar: "Red bull", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240018", item_code: "CAF-018", name_ar: "Water", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240019", item_code: "CAF-019", name_ar: "PASSION", unit: "pcs", section: "FRUITS & VEGETABLES" },
  { id: "00000000-0000-4000-8000-202608240020", item_code: "CAF-020", name_ar: "BAVARIAI", unit: "pcs", section: "FRUITS & VEGETABLES" },

  // Section 2: KITCHEN ITEMS (27 items)
  { id: "00000000-0000-4000-8000-202608240021", item_code: "CAF-021", name_ar: "Azam", unit: "kg", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240022", item_code: "CAF-022", name_ar: "Minced meat", unit: "potion", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240023", item_code: "CAF-023", name_ar: "Chicken Brest", unit: "potion", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240024", item_code: "CAF-024", name_ar: "Whole Chicken", unit: "kg", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240025", item_code: "CAF-025", name_ar: "cheese", unit: "potion", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240026", item_code: "CAF-026", name_ar: "Light soy sauce", unit: "bottle", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240027", item_code: "CAF-027", name_ar: "Beeny spice", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240028", item_code: "CAF-028", name_ar: "Cooking oil", unit: "L", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240029", item_code: "CAF-029", name_ar: "Ketchup", unit: "L", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240030", item_code: "CAF-030", name_ar: "Sugar", unit: "kg", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240031", item_code: "CAF-031", name_ar: "Vanilla syrup", unit: "bottle", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240032", item_code: "CAF-032", name_ar: "Vanilla powder", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240033", item_code: "CAF-033", name_ar: "Chocolate syrup", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240034", item_code: "CAF-034", name_ar: "Lettuce", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240035", item_code: "CAF-035", name_ar: "Chicken eggs", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240036", item_code: "CAF-036", name_ar: "Sausage", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240037", item_code: "CAF-037", name_ar: "Chicken wings", unit: "potion", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240038", item_code: "CAF-038", name_ar: "Tuna", unit: "bottle", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240039", item_code: "CAF-039", name_ar: "Onion", unit: "kg", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240040", item_code: "CAF-040", name_ar: "Breat", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240041", item_code: "CAF-041", name_ar: "Carrots", unit: "kg", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240042", item_code: "CAF-042", name_ar: "Pepper green sweet", unit: "kg", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240043", item_code: "CAF-043", name_ar: "Selver plate", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240044", item_code: "CAF-044", name_ar: "garlic", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240045", item_code: "CAF-045", name_ar: "Take away bags", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240046", item_code: "CAF-046", name_ar: "Packing bags", unit: "pcs", section: "KITCHEN ITEMS" },
  { id: "00000000-0000-4000-8000-202608240047", item_code: "CAF-047", name_ar: "Strawberry syrup", unit: "bottle", section: "KITCHEN ITEMS" },

  // Section 3: TOILETS ITEMS (9 items)
  { id: "00000000-0000-4000-8000-202608240048", item_code: "CAF-048", name_ar: "Toilet paper", unit: "pcs", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240049", item_code: "CAF-049", name_ar: "Toilets ball", unit: "pcs", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240050", item_code: "CAF-050", name_ar: "Garbage bags", unit: "pcs", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240051", item_code: "CAF-051", name_ar: "Original big plate", unit: "pcs", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240052", item_code: "CAF-052", name_ar: "Plastic cap", unit: "pcs", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240053", item_code: "CAF-053", name_ar: "Omo", unit: "kg", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240054", item_code: "CAF-054", name_ar: "Laquita sop", unit: "L", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240055", item_code: "CAF-055", name_ar: "Servite", unit: "pcs", section: "TOILETS ITEMS" },
  { id: "00000000-0000-4000-8000-202608240056", item_code: "CAF-056", name_ar: "Original small plate", unit: "pcs", section: "TOILETS ITEMS" },

  // Section 4: OTHER ITEMS (22 items)
  { id: "00000000-0000-4000-8000-202608240057", item_code: "CAF-057", name_ar: "BLACK PEPPER", unit: "bottle", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240058", item_code: "CAF-058", name_ar: "CHICKEN MASALA", unit: "bottle", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240059", item_code: "CAF-059", name_ar: "TUMERIC POWDER", unit: "bottle", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240060", item_code: "CAF-060", name_ar: "ROYCO", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240061", item_code: "CAF-061", name_ar: "BLUE BAND", unit: "bottle", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240062", item_code: "CAF-062", name_ar: "HOT SAUCE", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240063", item_code: "CAF-063", name_ar: "POPCORN", unit: "kg", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240064", item_code: "CAF-064", name_ar: "BAR B Q", unit: "bottle", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240065", item_code: "CAF-065", name_ar: "PLASTIC SPON", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240066", item_code: "CAF-066", name_ar: "DISPOSABAL FORK SPON", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240067", item_code: "CAF-067", name_ar: "TUST BREAT", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240068", item_code: "CAF-068", name_ar: "ZUCCHINI", unit: "kg", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240069", item_code: "CAF-069", name_ar: "BANANA FRESH", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240070", item_code: "CAF-070", name_ar: "CLEANING TOWELS", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240071", item_code: "CAF-071", name_ar: "MAYONNAISE", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240072", item_code: "CAF-072", name_ar: "STYAL WIREC", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240073", item_code: "CAF-073", name_ar: "Original juice cap", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240074", item_code: "CAF-074", name_ar: "TEA PUT", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240075", item_code: "CAF-075", name_ar: "SOLT", unit: "kg", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240076", item_code: "CAF-076", name_ar: "ORGANO", unit: "pcs", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240077", item_code: "CAF-077", name_ar: "Ginger", unit: "kg", section: "OTHER ITEMS" },
  { id: "00000000-0000-4000-8000-202608240078", item_code: "CAF-078", name_ar: "Grasp seed", unit: "box", section: "OTHER ITEMS" },
];

export const REAL_STOCKTAKE_ID_SET = new Set<string>(REAL_STOCKTAKE_CATALOG.map((item) => item.id));

export const REAL_STOCKTAKE_BY_ID: Record<string, RealStocktakeCatalogEntry> = Object.fromEntries(
  REAL_STOCKTAKE_CATALOG.map((item) => [item.id, item]),
);

export function buildRealStocktakeInventoryItems(
  nowIso: string = new Date().toISOString(),
): InventoryItem[] {
  return REAL_STOCKTAKE_CATALOG.map((entry) => ({
    id: entry.id,
    name_ar: entry.name_ar,
    unit: entry.unit,
    quantity: 0,
    min_level: 0,
    cost: 0,
    created_at: nowIso,
    updated_at: nowIso,
  }));
}

export function isLegacyDefaultInventoryItem(item?: { id?: string | null; name_ar?: string | null } | null): boolean {
  if (!item) return false;
  const id = String(item.id || "").trim();
  const name = String(item.name_ar || "").trim();
  if (id.startsWith("inv-seed-")) return true;
  if (REAL_STOCKTAKE_ID_SET.has(id)) return false;
  return LEGACY_DEFAULT_INVENTORY_NAMES.has(name);
}
