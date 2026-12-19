import { supabase } from "@/integrations/supabase/client";
import { Category, MenuItem } from "@/shared/types";
import { getDefaultRecipeSpecByName } from "@/shared/data/defaultRecipes";
import { resolveProductCustomizationConfig } from "@/shared/utils/productOptions";
import {
  applyDefaultRealRecipesToLocalMenu,
  ensureRealMenuSyncedToSupabase,
  LEGACY_DEFAULT_MENU_CATEGORY_IDS,
  LEGACY_DEFAULT_MENU_ITEM_IDS,
  migrateLocalMenuIfNeeded,
  REAL_MENU_CATEGORIES,
  REAL_MENU_DEFAULT_IMAGE_BY_ID,
  REAL_MENU_ITEMS,
} from "../data/realMenuCatalog";
import { isLegacyPlaceholderRecipe } from "../data/realMenuRecipes";

const LOCAL_ITEMS_KEY = "local_custom_menu_items";
const LOCAL_DELETED_ITEMS_KEY = "local_deleted_menu_items";
const LOCAL_CATEGORIES_KEY = "local_custom_categories";
const LOCAL_DELETED_CATS_KEY = "local_deleted_categories";
const LOCAL_RECIPES_KEY = "local_menu_ingredients";
const LOCAL_TRACKING_KEY = "local_inventory_tracking";
const OFFLINE_MENU_SYNC_QUEUE_KEY = "restocash_offline_menu_sync_v1";

function getLocal<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function setLocal<T>(key: string, value: T): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`[MenuSync] Could not save local key ${key}:`, error);
  }
}

type PendingMenuSyncOperation = {
  entity: "category" | "menu_item";
  operation: "upsert" | "delete" | "availability";
  id: string;
  payload: Record<string, any>;
  queued_at: string;
};

function getLocal<T>(key: string, fallback: T): T {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    console.error(`Error reading ${key} from localStorage:`, e);
    return fallback;
  }
}

function setLocal<T>(key: string, val: T): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (e) {
    console.error(`Error writing ${key} to localStorage:`, e);
  }
}

function isRLSorPermissionError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  const status = Number(err.status || 0);
  return (
    code === "42501" ||
    status === 401 ||
    status === 403 ||
    msg.includes("row-level security") ||
    msg.includes("violates row-level security policy") ||
    msg.includes("permission denied") ||
    msg.includes("unauthorized")
  );
}

function generateLocalRecordId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function readPendingMenuSyncQueue(): PendingMenuSyncOperation[] {
  try {
    const raw = typeof localStorage !== "undefined"
      ? localStorage.getItem(OFFLINE_MENU_SYNC_QUEUE_KEY)
      : null;
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePendingMenuSyncQueue(queue: PendingMenuSyncOperation[]): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(OFFLINE_MENU_SYNC_QUEUE_KEY, JSON.stringify(queue.slice(-500)));
    }
  } catch (error) {
    console.error("[MenuSync] Could not persist offline menu queue:", error);
  }
}

function enqueueMenuSync(operation: PendingMenuSyncOperation): string {
  const queue = readPendingMenuSyncQueue();
  const index = queue.findIndex((item) => item.entity === operation.entity && item.id === operation.id);
  const entry = { ...operation, queued_at: new Date().toISOString() };
  if (index >= 0) {
    const previous = queue[index];
    if (previous.operation === "upsert" && operation.operation === "availability") {
      // A later availability toggle must not replace the full pending item creation/update.
      queue[index] = {
        ...previous,
        payload: { ...previous.payload, ...operation.payload },
        queued_at: entry.queued_at,
      };
    } else if (previous.operation === "availability" && operation.operation === "upsert") {
      queue[index] = {
        ...entry,
        payload: { ...previous.payload, ...operation.payload },
      };
    } else {
      queue[index] = entry;
    }
  } else {
    queue.push(entry);
  }
  savePendingMenuSyncQueue(queue);
  return entry.queued_at;
}

function removeMenuSyncOperation(
  entity: PendingMenuSyncOperation["entity"],
  id: string,
  expectedQueuedAt?: string,
): void {
  savePendingMenuSyncQueue(
    readPendingMenuSyncQueue().filter(
      (item) =>
        item.entity !== entity ||
        item.id !== id ||
        (expectedQueuedAt && item.queued_at !== expectedQueuedAt),
    ),
  );
}

function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

async function syncMenuRecipeToSupabase(itemId: string, payload: Record<string, any>): Promise<void> {
  const { data: recipe, error: recipeError } = await (supabase as any)
    .from("recipes")
    .upsert(
      {
        menu_item_id: itemId,
        notes: payload.prep_instructions || "وصفة مضافة من لوحة التحكم",
      },
      { onConflict: "menu_item_id" },
    )
    .select("id")
    .single();
  if (recipeError || !recipe?.id) {
    throw recipeError || new Error("Recipe row was not confirmed by Supabase.");
  }

  const { error: deleteError } = await (supabase as any)
    .from("recipe_ingredients")
    .delete()
    .eq("recipe_id", recipe.id);
  if (deleteError) throw deleteError;

  const ingredients = Array.isArray(payload.ingredients) ? payload.ingredients : [];
  if (ingredients.length > 0) {
    const rows = ingredients.map((ingredient: any) => ({
      recipe_id: recipe.id,
      inventory_id: ingredient.inventory_id,
      quantity: Number(ingredient.weight || ingredient.quantity || 0),
      weight: Number(ingredient.weight || ingredient.quantity || 0),
      unit: ingredient.unit || "pcs",
      optional: ingredient.optional || false,
      waste_percent: ingredient.waste_percent ? Number(ingredient.waste_percent) : null,
      notes: ingredient.notes || null,
    }));
    const { error } = await (supabase as any).from("recipe_ingredients").insert(rows);
    if (error) throw error;
  }
}

async function flushQueuedMenuMutations(): Promise<number> {
  if (isBrowserOffline()) return 0;
  const pending = readPendingMenuSyncQueue();
  if (pending.length === 0) return 0;

  try {
    const { data } = await supabase.auth.getSession();
    if (!data?.session?.user?.id) return 0;
  } catch {
    return 0;
  }

  let synced = 0;
  for (const operation of pending) {
    try {
      if (isBrowserOffline()) break;

      if (operation.entity === "category") {
        if (operation.operation === "delete") {
          const { error } = await supabase.from("menu_categories").delete().eq("id", operation.id);
          if (error) throw error;
        } else {
          const { error } = await (supabase as any)
            .from("menu_categories")
            .upsert({ id: operation.id, ...operation.payload }, { onConflict: "id" });
          if (error) throw error;
        }
      } else if (operation.operation === "delete") {
        const { data: recipes, error: recipeReadError } = await (supabase as any)
          .from("recipes")
          .select("id")
          .eq("menu_item_id", operation.id);
        if (recipeReadError) throw recipeReadError;
        for (const recipe of recipes || []) {
          const { error } = await (supabase as any)
            .from("recipe_ingredients")
            .delete()
            .eq("recipe_id", recipe.id);
          if (error) throw error;
        }
        const { error: recipeDeleteError } = await (supabase as any)
          .from("recipes")
          .delete()
          .eq("menu_item_id", operation.id);
        if (recipeDeleteError) throw recipeDeleteError;
        const { error } = await supabase.from("menu_items").delete().eq("id", operation.id);
        if (error) throw error;
      } else if (operation.operation === "availability") {
        const { error } = await supabase
          .from("menu_items")
          .update({ is_available: Boolean(operation.payload.is_available) })
          .eq("id", operation.id);
        if (error) throw error;
      } else {
        const fullPayload = { id: operation.id, ...operation.payload };
        let { error } = await (supabase as any)
          .from("menu_items")
          .upsert(fullPayload, { onConflict: "id" });
        if (error) {
          const fallbackPayload = { ...fullPayload };
          for (const key of [
            "ingredients",
            "inventory_tracking",
            "requires_oven",
            "badge",
            "additions",
            "quick_options",
            "prep_instructions",
            "allergens",
          ]) {
            delete fallbackPayload[key];
          }
          const fallback = await (supabase as any)
            .from("menu_items")
            .upsert(fallbackPayload, { onConflict: "id" });
          error = fallback.error;
        }
        if (error) throw error;
        await syncMenuRecipeToSupabase(operation.id, operation.payload);
      }

      // Remove only the exact queue version that was sent. A newer edit made while
      // the request was in flight stays queued for the next retry.
      removeMenuSyncOperation(operation.entity, operation.id, operation.queued_at);
      synced += 1;
    } catch (error) {
      console.warn("[MenuSync] Keeping local menu change queued:", error);
    }
  }

  return synced;
}

export const menuService = {
  async ensureRealMenuSynced(options?: { force?: boolean }): Promise<boolean> {
    return ensureRealMenuSyncedToSupabase(options);
  },

  async applyDefaultRealRecipesToAllItems(options?: {
    overwriteCustom?: boolean;
  }): Promise<{ updatedCount: number }> {
    const { updatedCount } = applyDefaultRealRecipesToLocalMenu(options);
    try {
      const { data: authState } = await supabase.auth.getSession();
      if (authState?.session?.user?.id && updatedCount > 0) {
        const currentLocalItems = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});
        for (const item of REAL_MENU_ITEMS) {
          const target = currentLocalItems[item.id];
          if (target && Array.isArray(target.ingredients) && target.ingredients.length > 0) {
            await this.upsertMenuItem(
              {
                name_ar: target.name_ar,
                price: target.price,
                category_id: target.category_id,
                image_url: target.image_url,
                is_available: target.is_available,
                requires_oven: target.requires_oven,
                ingredients: target.ingredients,
                inventory_tracking: target.inventory_tracking || "recipe_required",
              },
              target.id,
            ).catch(() => undefined);
          }
        }
      }
    } catch {
      // Offline / no auth session; local storage already updated
    }
    return { updatedCount };
  },

  async getCategories(): Promise<Category[]> {
    migrateLocalMenuIfNeeded();
    const localCustomCats = getLocal<Record<string, Category>>(LOCAL_CATEGORIES_KEY, {});
    const localDeletedCats = new Set(getLocal<string[]>(LOCAL_DELETED_CATS_KEY, []));

    if (Object.keys(localCustomCats).length === 0) {
      setLocal(LOCAL_CATEGORIES_KEY, Object.fromEntries(REAL_MENU_CATEGORIES.map((c) => [c.id, c])));
    }

    let dbCategories: Category[] = [];
    try {
      if (isBrowserOffline()) throw new Error("Offline: using cached menu categories.");
      const queryPromise = supabase.from("menu_categories").select("*").order("sort_order");

      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("Supabase timeout")), 1200),
      );

      const { data, error } = (await Promise.race([queryPromise, timeoutPromise])) as any;
      if (!error && data && data.length > 0) {
        dbCategories = (data as Category[]).filter(
          (cat) => !LEGACY_DEFAULT_MENU_CATEGORY_IDS.has(cat.id),
        );
      }
    } catch (e) {
      // Ignore background fetch error, use local
    }

    if (dbCategories.length > 0) {
      const pendingCategoryIds = new Set(
        readPendingMenuSyncQueue()
          .filter((operation) => operation.entity === "category")
          .map((operation) => operation.id),
      );
      const categoryCache = getLocal<Record<string, Category>>(LOCAL_CATEGORIES_KEY, {});
      for (const category of dbCategories) {
        if (!localDeletedCats.has(category.id) && !pendingCategoryIds.has(category.id)) {
          categoryCache[category.id] = category;
        }
      }
      setLocal(LOCAL_CATEGORIES_KEY, categoryCache);
    }

    const latestLocalCats = getLocal<Record<string, Category>>(LOCAL_CATEGORIES_KEY, {});
    const resultMap = new Map<string, Category>();

    // Prefer migrated real categories until Supabase is confirmed synced to the real menu
    for (const cat of dbCategories) {
      if (!localDeletedCats.has(cat.id)) {
        resultMap.set(cat.id, cat);
      }
    }

    for (const cat of Object.values(latestLocalCats)) {
      if (!localDeletedCats.has(cat.id)) {
        resultMap.set(cat.id, cat);
      }
    }

    let finalCats = Array.from(resultMap.values()).sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
    );
    if (finalCats.length === 0 && localDeletedCats.size === 0) {
      finalCats = [...REAL_MENU_CATEGORIES];
    }
    return finalCats;
  },

  async getMenuItems(onlyAvailable = false): Promise<MenuItem[]> {
    migrateLocalMenuIfNeeded();
    const localCustomItems = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});

    if (Object.keys(localCustomItems).length === 0) {
      setLocal(LOCAL_ITEMS_KEY, Object.fromEntries(REAL_MENU_ITEMS.map((i) => [i.id, i])));
    }

    let dbData: any[] = [];
    try {
      if (isBrowserOffline()) throw new Error("Offline: using cached menu items.");
      const { data: authState } = await supabase.auth.getSession();
      const hasStaffSession = Boolean(authState?.session?.user?.id);
      if (hasStaffSession) {
        void ensureRealMenuSyncedToSupabase().catch(() => false);
      }
      const staffSelect = `
            *,
            recipes (
              id,
              notes,
              recipe_ingredients (
                inventory_id,
                weight,
                quantity,
                unit,
                optional,
                waste_percent,
                notes
              )
            )
          `;
      const anonRichSelect =
        "id,name_ar,price,category_id,image_url,is_available,created_at,badge,requires_oven,quick_options,additions";
      const anonBaseSelect = "id,name_ar,price,category_id,image_url,is_available,created_at";

      const runMenuQuery = async (selectExpr: string) => {
        let query = supabase.from("menu_items").select(selectExpr).order("created_at");
        if (onlyAvailable) {
          query = query.eq("is_available", true);
        }
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Supabase timeout")), 1500),
        );
        return (await Promise.race([query, timeoutPromise])) as any;
      };

      let res = await runMenuQuery(hasStaffSession ? staffSelect : anonRichSelect);
      if (res?.error && !hasStaffSession) {
        res = await runMenuQuery(anonBaseSelect);
      }
      if (!res?.error && res?.data && res.data.length > 0) {
        dbData = res.data;
      }
    } catch (e) {
      // Ignore background fetch error, use local
    }

    const localRecipes = getLocal<Record<string, any[]>>(LOCAL_RECIPES_KEY, {});
    const localTracking = getLocal<Record<string, string>>(LOCAL_TRACKING_KEY, {});
    const latestLocalItems = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});
    const localDeletedItems = new Set(getLocal<string[]>(LOCAL_DELETED_ITEMS_KEY, []));
    const pendingLocalMenuItemIds = new Set(
      readPendingMenuSyncQueue()
        .filter((operation) => operation.entity === "menu_item")
        .map((operation) => operation.id),
    );

    const enrichItem = (base: MenuItem): MenuItem => {
      const localOverride = latestLocalItems[base.id];
      const preferPendingLocal = pendingLocalMenuItemIds.has(base.id);
      const merged: MenuItem = {
        ...(preferPendingLocal ? base : localOverride || {}),
        ...(preferPendingLocal ? localOverride || {} : base),
        image_url:
          (preferPendingLocal ? localOverride?.image_url : base.image_url) ||
          base.image_url ||
          localOverride?.image_url ||
          REAL_MENU_DEFAULT_IMAGE_BY_ID.get(base.id) ||
          null,
      };
      const defaultSpec = getDefaultRecipeSpecByName(merged.name_ar);
      const customConfig = resolveProductCustomizationConfig(merged);

      const quickOptions =
        Array.isArray(merged.quick_options) && merged.quick_options.length > 0
          ? merged.quick_options
          : customConfig.quickOptions;
      const additions =
        Array.isArray(merged.additions) && merged.additions.length > 0
          ? merged.additions
          : customConfig.additions;
      const prepInstructions =
        merged.prep_instructions && String(merged.prep_instructions).trim().length > 0
          ? merged.prep_instructions
          : defaultSpec?.prep_instructions || null;
      const allergens =
        Array.isArray(merged.allergens) && merged.allergens.length > 0
          ? merged.allergens
          : defaultSpec?.allergens || [];
      const requiresOven =
        merged.requires_oven !== undefined && merged.requires_oven !== null
          ? merged.requires_oven
          : (defaultSpec?.requires_oven ?? false);

      return {
        ...merged,
        requires_oven: requiresOven,
        quick_options: quickOptions,
        additions,
        prep_instructions: prepInstructions,
        allergens,
      };
    };

    const resultMap = new Map<string, MenuItem>();

    // Process DB items (ignoring legacy default IDs if DB has not migrated yet)
    for (const item of dbData) {
      if (localDeletedItems.has(item.id) || LEGACY_DEFAULT_MENU_ITEM_IDS.has(item.id)) continue;

      const recipe = item.recipes?.[0];
      const dbIngredients =
        recipe?.recipe_ingredients?.map((ing: any) => ({
          inventory_id: ing.inventory_id,
          weight: Number(ing.weight ?? ing.quantity ?? 0),
          unit: ing.unit,
          optional: ing.optional,
          waste_percent: ing.waste_percent,
          notes: ing.notes,
        })) || [];

      const localIngs =
        (Array.isArray(localRecipes[item.id]) && localRecipes[item.id].length > 0
          ? localRecipes[item.id]
          : latestLocalItems[item.id]?.ingredients) || [];
      const dbIngs =
        dbIngredients.length > 0
          ? dbIngredients
          : Array.isArray(item.ingredients)
            ? item.ingredients
            : [];

      const ingredientsList =
        pendingLocalMenuItemIds.has(item.id) && localIngs.length > 0
          ? localIngs
          : dbIngs.length > 0 &&
              !(isLegacyPlaceholderRecipe(dbIngs) && localIngs.length > 0 && !isLegacyPlaceholderRecipe(localIngs))
            ? dbIngs
            : localIngs.length > 0
              ? localIngs
              : dbIngs;

      const trackingMode =
        localTracking[item.id] ||
        item.inventory_tracking ||
        (ingredientsList.length > 0 ? "recipe_required" : "not_tracked");

      const requiresOven = item.requires_oven ?? latestLocalItems[item.id]?.requires_oven;

      resultMap.set(
        item.id,
        enrichItem({
          ...(latestLocalItems[item.id] || {}),
          ...item,
          requires_oven: requiresOven,
          inventory_tracking: trackingMode,
          ingredients: ingredientsList,
          prep_instructions:
            item.prep_instructions ||
            (recipe?.notes && recipe.notes !== "وصفة مضافة من لوحة التحكم" ? recipe.notes : undefined) ||
            latestLocalItems[item.id]?.prep_instructions,
        } as MenuItem),
      );
    }

    // Process local custom / migrated items not yet in DB
    for (const item of Object.values(latestLocalItems)) {
      if (localDeletedItems.has(item.id) || LEGACY_DEFAULT_MENU_ITEM_IDS.has(item.id)) continue;
      if (!resultMap.has(item.id)) {
        resultMap.set(item.id, enrichItem(item));
      }
    }

    let items = Array.from(resultMap.values());
    if (items.length === 0 && localDeletedItems.size === 0) {
      items = REAL_MENU_ITEMS.map((item) => enrichItem(item));
    }

    // Store the fully enriched cloud catalog locally so previously downloaded
    // custom items and recipes are still usable after an Internet outage.
    if (!onlyAvailable && dbData.length > 0) {
      const offlineCatalog = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});
      for (const item of items) {
        if (!localDeletedItems.has(item.id)) {
          offlineCatalog[item.id] = item;
        }
      }
      setLocal(LOCAL_ITEMS_KEY, offlineCatalog);
    }

    if (onlyAvailable) {
      items = items.filter((i) => i.is_available);
    }

    return items;
  },

  async upsertCategory(
    payload: { name_ar: string; sort_order: number },
    id?: string,
  ): Promise<Category> {
    const categoryId = id || generateLocalRecordId();
    const existing = getLocal<Record<string, Category>>(LOCAL_CATEGORIES_KEY, {})[categoryId];
    const localCategory: Category = {
      ...existing,
      id: categoryId,
      name_ar: payload.name_ar,
      sort_order: payload.sort_order,
      created_at: existing?.created_at || new Date().toISOString(),
    };

    const localCategories = getLocal<Record<string, Category>>(LOCAL_CATEGORIES_KEY, {});
    localCategories[categoryId] = localCategory;
    setLocal(LOCAL_CATEGORIES_KEY, localCategories);
    const deletedCategories = getLocal<string[]>(LOCAL_DELETED_CATS_KEY, []).filter((deletedId) => deletedId !== categoryId);
    setLocal(LOCAL_DELETED_CATS_KEY, deletedCategories);

    const queuedAt = enqueueMenuSync({
      entity: "category",
      operation: "upsert",
      id: categoryId,
      payload: { name_ar: localCategory.name_ar, sort_order: localCategory.sort_order, created_at: localCategory.created_at },
      queued_at: new Date().toISOString(),
    });

    if (!isBrowserOffline()) {
      try {
        const { data, error } = await (supabase as any)
          .from("menu_categories")
          .upsert(localCategory, { onConflict: "id" })
          .select()
          .single();
        if (error) throw error;
        const confirmed = (data || localCategory) as Category;
        localCategories[categoryId] = confirmed;
        setLocal(LOCAL_CATEGORIES_KEY, localCategories);
        removeMenuSyncOperation("category", categoryId, queuedAt);
        if (typeof window !== "undefined") window.dispatchEvent(new Event("menu_updated"));
        return confirmed;
      } catch (error) {
        console.warn("[MenuSync] Category saved locally and queued:", error);
      }
    }
    if (typeof window !== "undefined") window.dispatchEvent(new Event("menu_updated"));
    return localCategory;
  },

  async deleteCategory(id: string): Promise<void> {
    const localCategories = getLocal<Record<string, Category>>(LOCAL_CATEGORIES_KEY, {});
    delete localCategories[id];
    setLocal(LOCAL_CATEGORIES_KEY, localCategories);

    const deleted = getLocal<string[]>(LOCAL_DELETED_CATS_KEY, []);
    if (!deleted.includes(id)) deleted.push(id);
    setLocal(LOCAL_DELETED_CATS_KEY, deleted);

    const queuedAt = enqueueMenuSync({
      entity: "category",
      operation: "delete",
      id,
      payload: {},
      queued_at: new Date().toISOString(),
    });
    if (!isBrowserOffline()) {
      try {
        const { error } = await supabase.from("menu_categories").delete().eq("id", id);
        if (error) throw error;
        removeMenuSyncOperation("category", id, queuedAt);
      } catch (error) {
        console.warn("[MenuSync] Category deletion saved locally and queued:", error);
      }
    }
    if (typeof window !== "undefined") window.dispatchEvent(new Event("menu_updated"));
  },

  async upsertMenuItem(payload: Partial<MenuItem>, id?: string): Promise<MenuItem> {
    const itemId = id || generateLocalRecordId();
    const trackingMode =
      payload.inventory_tracking ||
      (Array.isArray(payload.ingredients) && payload.ingredients.length > 0
        ? "recipe_required"
        : "not_tracked");
    const formattedPayload: any = {
      name_ar: payload.name_ar || "",
      price: Number(payload.price),
      category_id: payload.category_id || null,
      image_url: payload.image_url || null,
      is_available: payload.is_available ?? true,
      requires_oven: payload.requires_oven ?? false,
      ingredients: payload.ingredients || [],
      inventory_tracking: trackingMode,
      badge: payload.badge || null,
      additions: payload.additions || [],
      quick_options: payload.quick_options || [],
      prep_instructions: payload.prep_instructions || null,
      allergens: payload.allergens || [],
      created_at: payload.created_at || new Date().toISOString(),
    };

    const localItems = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});
    const previous = localItems[itemId];
    const finalItem: MenuItem = {
      ...previous,
      id: itemId,
      name_ar: formattedPayload.name_ar,
      price: formattedPayload.price,
      category_id: formattedPayload.category_id,
      image_url: formattedPayload.image_url,
      is_available: formattedPayload.is_available,
      requires_oven: formattedPayload.requires_oven,
      inventory_tracking: trackingMode,
      ingredients: formattedPayload.ingredients,
      badge: formattedPayload.badge,
      additions: formattedPayload.additions,
      quick_options: formattedPayload.quick_options,
      prep_instructions: formattedPayload.prep_instructions,
      allergens: formattedPayload.allergens,
      created_at: previous?.created_at || formattedPayload.created_at,
    };
    localItems[itemId] = finalItem;
    setLocal(LOCAL_ITEMS_KEY, localItems);

    const localRecipes = getLocal<Record<string, any[]>>(LOCAL_RECIPES_KEY, {});
    localRecipes[itemId] = formattedPayload.ingredients;
    setLocal(LOCAL_RECIPES_KEY, localRecipes);
    const localTracking = getLocal<Record<string, string>>(LOCAL_TRACKING_KEY, {});
    localTracking[itemId] = trackingMode;
    setLocal(LOCAL_TRACKING_KEY, localTracking);

    const queuedAt = enqueueMenuSync({
      entity: "menu_item",
      operation: "upsert",
      id: itemId,
      payload: formattedPayload,
      queued_at: new Date().toISOString(),
    });

    if (!isBrowserOffline()) {
      try {
        let { error } = await (supabase as any)
          .from("menu_items")
          .upsert({ id: itemId, ...formattedPayload }, { onConflict: "id" });
        if (error) {
          const fallbackPayload = { id: itemId, ...formattedPayload };
          for (const key of [
            "ingredients",
            "inventory_tracking",
            "requires_oven",
            "badge",
            "additions",
            "quick_options",
            "prep_instructions",
            "allergens",
          ]) {
            delete fallbackPayload[key];
          }
          const fallback = await (supabase as any)
            .from("menu_items")
            .upsert(fallbackPayload, { onConflict: "id" });
          error = fallback.error;
        }
        if (error) throw error;
        await syncMenuRecipeToSupabase(itemId, formattedPayload);
        removeMenuSyncOperation("menu_item", itemId, queuedAt);
      } catch (error) {
        console.warn("[MenuSync] Menu item saved locally and queued:", error);
      }
    }

    if (typeof window !== "undefined") window.dispatchEvent(new Event("menu_updated"));
    return finalItem;
  },

  async deleteMenuItem(id: string): Promise<void> {
    const localItems = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});
    delete localItems[id];
    setLocal(LOCAL_ITEMS_KEY, localItems);

    const localRecipes = getLocal<Record<string, any[]>>(LOCAL_RECIPES_KEY, {});
    delete localRecipes[id];
    setLocal(LOCAL_RECIPES_KEY, localRecipes);
    const localTracking = getLocal<Record<string, string>>(LOCAL_TRACKING_KEY, {});
    delete localTracking[id];
    setLocal(LOCAL_TRACKING_KEY, localTracking);

    const localDeleted = getLocal<string[]>(LOCAL_DELETED_ITEMS_KEY, []);
    if (!localDeleted.includes(id)) localDeleted.push(id);
    setLocal(LOCAL_DELETED_ITEMS_KEY, localDeleted);

    const queuedAt = enqueueMenuSync({
      entity: "menu_item",
      operation: "delete",
      id,
      payload: {},
      queued_at: new Date().toISOString(),
    });

    if (!isBrowserOffline()) {
      try {
        const { data: recipes, error: recipesError } = await (supabase as any)
          .from("recipes")
          .select("id")
          .eq("menu_item_id", id);
        if (recipesError) throw recipesError;
        for (const recipe of recipes || []) {
          const { error } = await (supabase as any)
            .from("recipe_ingredients")
            .delete()
            .eq("recipe_id", recipe.id);
          if (error) throw error;
        }
        const { error: recipeDeleteError } = await (supabase as any)
          .from("recipes")
          .delete()
          .eq("menu_item_id", id);
        if (recipeDeleteError) throw recipeDeleteError;
        const { error } = await supabase.from("menu_items").delete().eq("id", id);
        if (error) throw error;
        removeMenuSyncOperation("menu_item", id, queuedAt);
      } catch (error) {
        console.warn("[MenuSync] Menu item deletion saved locally and queued:", error);
      }
    }

    if (typeof window !== "undefined") window.dispatchEvent(new Event("menu_updated"));
  },

  async toggleMenuItemAvailability(id: string, isAvailable: boolean): Promise<void> {
    const localItems = getLocal<Record<string, MenuItem>>(LOCAL_ITEMS_KEY, {});
    const existing = localItems[id] || REAL_MENU_ITEMS.find((item) => item.id === id);
    if (existing) {
      localItems[id] = { ...existing, is_available: isAvailable };
      setLocal(LOCAL_ITEMS_KEY, localItems);
    }

    const queuedAt = enqueueMenuSync({
      entity: "menu_item",
      operation: "availability",
      id,
      payload: { is_available: isAvailable },
      queued_at: new Date().toISOString(),
    });

    if (!isBrowserOffline()) {
      try {
        const { error } = await supabase
          .from("menu_items")
          .update({ is_available: isAvailable })
          .eq("id", id);
        if (error) throw error;
        removeMenuSyncOperation("menu_item", id, queuedAt);
      } catch (error) {
        console.warn("[MenuSync] Availability change saved locally and queued:", error);
      }
    }
    if (typeof window !== "undefined") window.dispatchEvent(new Event("menu_updated"));
  },

  async flushPendingMenuSync(): Promise<number> {
    return flushQueuedMenuMutations();
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void flushQueuedMenuMutations();
  });
  window.addEventListener("restocash-flush-menu-sync", () => {
    void flushQueuedMenuMutations();
  });
}
