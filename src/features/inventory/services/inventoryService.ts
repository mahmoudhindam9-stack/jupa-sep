import { supabase } from "@/integrations/supabase/client";
import {
  InventoryItem,
  InventoryTransaction,
  Warehouse,
  WarehouseInventory,
  WarehouseTransfer,
} from "@/shared/types";
import { localWarehouseStore } from "./warehouseStore";
import { menuService } from "@/features/menu/services/menuService";
import { convertToInventoryUnit } from "@/shared/utils/inventoryUtils";
import { erpStore } from "@/shared/services/erpStore";
import { getRawMaterialSpec } from "@/shared/data/defaultRecipes";
import { MATERIAL_KEY_TO_REAL_STOCKTAKE_ID } from "@/features/menu/data/realMenuRecipes";
import { REAL_MENU_ITEMS } from "@/features/menu/data/realMenuCatalog";
import {
  buildRealStocktakeInventoryItems,
  isLegacyDefaultInventoryItem,
  LEGACY_SEED_INVENTORY_IDS,
  REAL_STOCKTAKE_CATALOG,
  REAL_STOCKTAKE_CLOUD_MARKER_ID,
  REAL_STOCKTAKE_ID_SET,
  REAL_STOCKTAKE_QTY_CLOUD_MARKER_ID,
} from "../data/realStocktakeInventory";

let cloudStocktakeSyncChecked = false;
let cloudStocktakeSyncPromise: Promise<boolean> | null = null;

function syncExtendedInventoryMetadataFromStocktake(): void {
  try {
    const state = erpStore.getState();
    const extMap = state.extendedInventoryItems || {};
    let changed = false;

    for (const legacyId of LEGACY_SEED_INVENTORY_IDS) {
      if (legacyId in extMap) {
        delete extMap[legacyId];
        changed = true;
      }
    }

    for (const entry of REAL_STOCKTAKE_CATALOG) {
      if (!extMap[entry.id]) {
        extMap[entry.id] = {
          id: entry.id,
          item_code: entry.item_code,
          barcode:
            "622" +
            Math.abs(entry.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0))
              .toString()
              .padEnd(10, "0")
              .substring(0, 10),
          name_en: entry.name_ar,
          category: entry.section,
          preferred_supplier_id: "",
          average_cost: 0,
          last_purchase_price: 0,
          status: "active",
        };
        changed = true;
      }
    }

    if (changed) {
      erpStore.state.extendedInventoryItems = extMap;
      erpStore.saveState();
      erpStore.notify();
    }
  } catch {
    // ignore
  }
}

export async function ensureRealStocktakeSyncedToSupabase(options?: {
  force?: boolean;
}): Promise<boolean> {
  localWarehouseStore.migrateLegacySeedInventoryIfNeeded();
  syncExtendedInventoryMetadataFromStocktake();

  if (cloudStocktakeSyncChecked && !options?.force) {
    return false;
  }
  if (cloudStocktakeSyncPromise && !options?.force) {
    return cloudStocktakeSyncPromise;
  }

  cloudStocktakeSyncPromise = (async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user?.id) {
        return false;
      }

      if (!options?.force) {
        const { data: qtyMarkerRow, error: qtyMarkerErr } = await (supabase as any)
          .from("erp_store_state")
          .select("id")
          .eq("id", REAL_STOCKTAKE_QTY_CLOUD_MARKER_ID)
          .maybeSingle();

        if (!qtyMarkerErr && qtyMarkerRow?.id === REAL_STOCKTAKE_QTY_CLOUD_MARKER_ID) {
          cloudStocktakeSyncChecked = true;
          return false;
        }
      }

      const { data: existingRows, error: fetchErr } = await supabase
        .from("inventory")
        .select("id, name_ar");

      if (fetchErr) {
        return false;
      }

      const legacyIdsToRemove = (existingRows || [])
        .map((row: any) => String(row?.id || "").trim())
        .filter((id) => id && !REAL_STOCKTAKE_ID_SET.has(id));

      if (legacyIdsToRemove.length > 0) {
        await Promise.allSettled([
          (supabase as any)
            .from("recipe_ingredients")
            .delete()
            .in("inventory_id", legacyIdsToRemove),
          (supabase as any)
            .from("inventory_transactions")
            .delete()
            .in("inventory_id", legacyIdsToRemove),
          (supabase as any)
            .from("warehouse_inventory")
            .delete()
            .in("inventory_id", legacyIdsToRemove),
        ]);

        await supabase.from("inventory").delete().in("id", legacyIdsToRemove);
      }

      const nowIso = new Date().toISOString();
      const stocktakePayload = buildRealStocktakeInventoryItems(nowIso).map((item) => ({
        id: item.id,
        name_ar: item.name_ar,
        unit: item.unit,
        quantity: item.quantity,
        min_level: 0,
        cost: 0,
        created_at: nowIso,
        updated_at: nowIso,
      }));

      const { error: upsertInvErr } = await supabase
        .from("inventory")
        .upsert(stocktakePayload as any, { onConflict: "id" });

      if (upsertInvErr) {
        return false;
      }

      const { data: dbWarehouses } = await (supabase as any)
        .from("warehouses")
        .select("id, is_default");
      if (Array.isArray(dbWarehouses) && dbWarehouses.length > 0) {
        const defaultWh =
          dbWarehouses.find((w: any) => Boolean(w?.is_default)) || dbWarehouses[0];
        const defaultWhId = defaultWh?.id;
        const defaultRows: any[] = [];
        const secondaryRows: any[] = [];

        for (const wh of dbWarehouses) {
          if (!wh?.id) continue;
          for (const item of stocktakePayload) {
            const row = {
              warehouse_id: wh.id,
              inventory_id: item.id,
              quantity: wh.id === defaultWhId ? item.quantity : 0,
              min_level: 0,
              created_at: nowIso,
              updated_at: nowIso,
            };
            if (wh.id === defaultWhId) {
              defaultRows.push(row);
            } else {
              secondaryRows.push(row);
            }
          }
        }
        if (defaultRows.length > 0) {
          await (supabase as any)
            .from("warehouse_inventory")
            .upsert(defaultRows, { onConflict: "warehouse_id,inventory_id" });
        }
        if (secondaryRows.length > 0) {
          await (supabase as any)
            .from("warehouse_inventory")
            .upsert(secondaryRows, { onConflict: "warehouse_id,inventory_id", ignoreDuplicates: true });
        }
      }

      await (supabase as any).from("erp_store_state").upsert(
        [
          {
            id: REAL_STOCKTAKE_CLOUD_MARKER_ID,
            state: {
              executed: true,
              itemsCount: stocktakePayload.length,
              stocktakeDate: "2026-08-24",
              executed_at: nowIso,
              executed_by: session.user.id,
            },
            updated_at: nowIso,
            updated_by: session.user.id,
          },
          {
            id: REAL_STOCKTAKE_QTY_CLOUD_MARKER_ID,
            state: {
              executed: true,
              itemsCount: stocktakePayload.length,
              stocktakeDate: "2026-12-16",
              countedItems: 71,
              executed_at: nowIso,
              executed_by: session.user.id,
            },
            updated_at: nowIso,
            updated_by: session.user.id,
          },
        ],
        { onConflict: "id" },
      );

      cloudStocktakeSyncChecked = true;
      return true;
    } catch (err) {
      console.warn("[InventoryService] Real stocktake sync notice:", err);
      return false;
    } finally {
      cloudStocktakeSyncPromise = null;
    }
  })();

  return cloudStocktakeSyncPromise;
}

export interface UpsertInventoryPayload {
  name_ar: string;
  unit: string;
  quantity: number;
  min_level: number;
  cost: number;
}

export interface CreateTransactionPayload {
  inventory_id: string;
  warehouse_id?: string | null;
  type: string;
  quantity: number;
  note: string | null;
}

export interface CreateWarehousePayload {
  name: string;
  description?: string;
  location?: string;
  is_default?: boolean;
  auto_populate_ingredients?: boolean;
}

export interface TransferInventoryPayload {
  source_warehouse_id: string;
  destination_warehouse_id: string;
  inventory_id: string;
  quantity: number;
  notes?: string;
}

export const inventoryService = {
  async ensureRealStocktakeSynced(options?: { force?: boolean }): Promise<boolean> {
    return ensureRealStocktakeSyncedToSupabase(options);
  },

  async getInventory(): Promise<InventoryItem[]> {
    await ensureRealStocktakeSyncedToSupabase().catch(() => false);
    try {
      const { data, error } = await supabase.from("inventory").select("*").order("name_ar");
      if (error) throw error;
      if (data && data.length > 0) {
        const sanitized = (data as InventoryItem[]).filter(
          (item) => item && !isLegacyDefaultInventoryItem(item),
        );
        if (sanitized.length > 0) {
          localWarehouseStore.applyRemoteSnapshot({ warehouseInventoryItems: sanitized });
          syncExtendedInventoryMetadataFromStocktake();
          return localWarehouseStore.getInventory();
        }
      }
    } catch {
      // Fallback to local store
    }
    syncExtendedInventoryMetadataFromStocktake();
    return localWarehouseStore.getInventory();
  },

  async getWarehouses(): Promise<Warehouse[]> {
    try {
      const { data, error } = await (supabase as any)
        .from("warehouses")
        .select("*")
        .order("is_default", { ascending: false })
        .order("name");
      if (error) throw error;
      if (data && data.length > 0) {
        localWarehouseStore.applyRemoteSnapshot({ warehouses: data as Warehouse[] });
        return localWarehouseStore.getWarehouses();
      }
    } catch {
      // Fallback
    }
    return localWarehouseStore.getWarehouses();
  },

  async getWarehouseInventory(warehouseId?: string): Promise<WarehouseInventory[]> {
    try {
      let query = (supabase as any).from("warehouse_inventory").select("*");
      if (warehouseId) {
        query = query.eq("warehouse_id" as any, warehouseId);
      }
      const { data, error } = await query;
      if (error) throw error;
      if (data && data.length > 0) {
        localWarehouseStore.applyRemoteSnapshot({ warehouseInventory: data as WarehouseInventory[] });
        return localWarehouseStore.getWarehouseInventory(warehouseId);
      }
    } catch {
      // Fallback
    }
    return localWarehouseStore.getWarehouseInventory(warehouseId);
  },

  async getWarehouseTransfers(): Promise<WarehouseTransfer[]> {
    try {
      const { data, error } = await supabase
        .from("warehouse_transfers" as any)
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      if (data && data.length > 0) {
        localWarehouseStore.applyRemoteSnapshot({ warehouseTransfers: data as any as WarehouseTransfer[] });
        return localWarehouseStore.getWarehouseTransfers();
      }
    } catch {
      // Fallback
    }
    return localWarehouseStore.getWarehouseTransfers();
  },

  async createWarehouse(payload: CreateWarehousePayload): Promise<Warehouse> {
    try {
      const { data, error } = await (supabase.rpc as any)("create_warehouse_with_options", {
        p_name: payload.name,
        p_description: payload.description || null,
        p_location: payload.location || null,
        p_is_default: payload.is_default ?? false,
        p_auto_populate_ingredients: payload.auto_populate_ingredients ?? true,
      });
      if (!error && data && data.success && data.warehouse) {
        const created = data.warehouse as Warehouse;
        localWarehouseStore.applyRemoteSnapshot({ warehouses: [created] });
        if (payload.auto_populate_ingredients ?? true) {
          // Keep local ingredient rows available for POS even if the device goes offline immediately.
          localWarehouseStore.populateWarehouseIngredients(created.id);
        }
        return created;
      }
    } catch {
      // Fallback
    }
    return localWarehouseStore.createWarehouse(payload);
  },

  async updateWarehouse(id: string, payload: Partial<Warehouse>): Promise<Warehouse> {
    try {
      if (payload.is_default) {
        await (supabase as any).from("warehouses").update({ is_default: false }).neq("id", id);
      }
      const { data, error } = await (supabase as any)
        .from("warehouses")
        .update(payload)
        .eq("id", id)
        .select()
        .single();
      if (!error && data) {
        localWarehouseStore.applyRemoteSnapshot({ warehouses: [data as Warehouse] });
        return data as Warehouse;
      }
    } catch {
      // Fallback
    }
    return localWarehouseStore.updateWarehouse(id, payload);
  },

  async deleteWarehouse(id: string): Promise<void> {
    // Persist the deletion tombstone locally first. If the network is unavailable,
    // appSync will carry it in the protected ERP snapshot when connectivity returns.
    localWarehouseStore.deleteWarehouse(id);
    try {
      const { error } = await (supabase as any).from("warehouses").delete().eq("id", id);
      if (error) console.warn("Warehouse deletion remains queued in local ERP state:", error.message);
    } catch {
      // Local deletion tombstone remains queued for the next full-state sync.
    }
  },

  async transferInventory(payload: TransferInventoryPayload): Promise<void> {
    // Apply locally first so the transfer is immediately usable offline and visible
    // to the kitchen/POS on this device. The ERP snapshot is the durable retry path.
    localWarehouseStore.transferInventory(payload);
    try {
      const { data, error } = await (supabase.rpc as any)("transfer_inventory", {
        p_source_warehouse_id: payload.source_warehouse_id,
        p_destination_warehouse_id: payload.destination_warehouse_id,
        p_inventory_id: payload.inventory_id,
        p_quantity: payload.quantity,
        p_notes: payload.notes || null,
      });
      if (error || !data?.success) {
        console.warn("Warehouse transfer saved locally; cloud snapshot will retry:", error?.message || data?.message);
      } else {
        // Refresh and merge the authoritative remote rows back into the local cache.
        await Promise.all([
          this.getWarehouseInventory(),
          this.getWarehouseTransfers(),
          this.getTransactions(),
        ]);
      }
    } catch {
      // Local transaction remains saved and will be synchronized on reconnect.
    }
  },

  async getTransactions(warehouseId?: string): Promise<InventoryTransaction[]> {
    try {
      let query = supabase.from("inventory_transactions").select("*");
      if (warehouseId) {
        query = query.eq("warehouse_id" as any, warehouseId);
      }
      const { data, error } = await query.order("created_at", { ascending: false });
      if (!error && data) {
        if (data.length > 0) {
          localWarehouseStore.applyRemoteSnapshot({ warehouseTransactions: data as unknown as InventoryTransaction[] });
        }
        return localWarehouseStore.getTransactions(warehouseId);
      }
    } catch {
      // Fallback
    }
    return localWarehouseStore.getTransactions(warehouseId);
  },

  async upsertInventoryItem(
    payload: UpsertInventoryPayload,
    id?: string,
    warehouseId?: string,
  ): Promise<InventoryItem> {
    try {
      let item: InventoryItem | null = null;
      if (id) {
        const { data, error } = await supabase
          .from("inventory")
          .update(payload)
          .eq("id", id)
          .select()
          .single();
        if (!error && data) item = data as InventoryItem;
      } else {
        const { data, error } = await supabase.from("inventory").insert(payload).select().single();
        if (!error && data) item = data as InventoryItem;
      }

      if (item) {
        let targetWhId = warehouseId;
        if (!targetWhId) {
          const { data: defaultWh } = await (supabase as any)
            .from("warehouses")
            .select("id")
            .eq("is_default", true)
            .maybeSingle();
          targetWhId = defaultWh?.id;
        }

        if (targetWhId) {
          await (supabase as any).from("warehouse_inventory").upsert(
            {
              warehouse_id: targetWhId,
              inventory_id: item.id,
              quantity: payload.quantity,
              min_level: payload.min_level,
            },
            { onConflict: "warehouse_id,inventory_id" },
          );
        }
        // Keep the local copy current even when the cloud write succeeded. This is
        // the copy used by POS when the connection drops later in the shift.
        localWarehouseStore.upsertInventoryItem(payload, item.id, targetWhId);
        return item;
      }
    } catch {
      // Fallback
    }

    const result = localWarehouseStore.upsertInventoryItem(payload, id, warehouseId);
    try {
      erpStore.recalculateAccountBalances();
      erpStore.notify();
    } catch {
      // Ignore
    }
    return result;
  },

  async deleteInventoryItem(id: string): Promise<void> {
    // Local tombstone is applied first and is included in the ERP snapshot.
    localWarehouseStore.deleteInventoryItem(id);
    try {
      const { error } = await supabase.from("inventory").delete().eq("id", id);
      if (error) console.warn("Inventory deletion remains queued in local ERP state:", error.message);
    } catch {
      // Keep the local tombstone until the next successful full-state sync.
    }
    try {
      erpStore.recalculateAccountBalances();
      erpStore.notify();
    } catch {
      // Ignore
    }
  },

  async clearAllInventoryItems(): Promise<void> {
    try {
      await supabase.from("inventory").delete().neq("id", "00000000-0000-0000-0000-000000000000");
    } catch {
      // Fallback
    }
    localWarehouseStore.clearAllInventoryItems();
    try {
      erpStore.recalculateAccountBalances();
      erpStore.notify();
    } catch {
      // Ignore
    }
  },

  async addTransaction(payload: CreateTransactionPayload): Promise<void> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      localWarehouseStore.addTransaction({
        inventory_id: payload.inventory_id,
        warehouse_id: payload.warehouse_id,
        type: payload.type as any,
        quantity: payload.quantity,
        note: payload.note,
      });
      return;
    }
    try {
      // 1. Insert the transaction record to Supabase (with graceful fallback if warehouse_id column not yet migrated)
      let txErr: any = null;
      const insertPayload: Record<string, any> = {
        inventory_id: payload.inventory_id,
        type: payload.type,
        quantity: payload.quantity,
        note: payload.note || null,
      };
      if (payload.warehouse_id && /^[0-9a-fA-F-]{36}$/.test(payload.warehouse_id)) {
        insertPayload.warehouse_id = payload.warehouse_id;
      }

      const firstAttempt = await (supabase as any)
        .from("inventory_transactions")
        .insert(insertPayload);
      txErr = firstAttempt.error;

      if (txErr && insertPayload.warehouse_id) {
        delete insertPayload.warehouse_id;
        const retryAttempt = await (supabase as any)
          .from("inventory_transactions")
          .insert(insertPayload);
        txErr = retryAttempt.error;
      }

      if (txErr) console.warn("Supabase Transaction insert skipped/failed:", txErr.message);

      // 2. Update target warehouse_inventory in Supabase when valid UUID warehouse_id exists
      if (payload.warehouse_id && /^[0-9a-fA-F-]{36}$/.test(payload.warehouse_id)) {
        const { data: whRow } = await (supabase as any)
          .from("warehouse_inventory")
          .select("quantity")
          .eq("warehouse_id", payload.warehouse_id)
          .eq("inventory_id", payload.inventory_id)
          .maybeSingle();

        const currentWhQty = Number(whRow?.quantity || 0);
        const nextWhQty =
          payload.type === "in"
            ? currentWhQty + payload.quantity
            : payload.type === "out"
              ? currentWhQty - payload.quantity
              : payload.quantity;

        await (supabase as any).from("warehouse_inventory").upsert(
          {
            warehouse_id: payload.warehouse_id,
            inventory_id: payload.inventory_id,
            quantity: nextWhQty,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "warehouse_id,inventory_id" },
        );
      }

      // 3. Update the global inventory summary in Supabase
      const { data: invItem, error: fetchErr } = await supabase
        .from("inventory")
        .select("quantity")
        .eq("id", payload.inventory_id)
        .single();

      if (!fetchErr && invItem) {
        const currentQty = Number(invItem.quantity || 0);
        let newQty = currentQty;
        if (payload.type === "in") {
          newQty = currentQty + payload.quantity;
        } else if (payload.type === "out") {
          newQty = currentQty - payload.quantity;
        } else if (payload.type === "adjustment") {
          newQty = payload.quantity;
        }

        const { error: updateErr } = await supabase
          .from("inventory")
          .update({
            quantity: newQty,
            updated_at: new Date().toISOString(),
          })
          .eq("id", payload.inventory_id);

        if (updateErr) {
          console.error("Supabase Inventory update error:", updateErr);
        }
      }
    } catch (err) {
      console.error("Supabase integration error in addTransaction:", err);
    }

    // 4. Keep localWarehouseStore synced for instant UI updates & offline support
    localWarehouseStore.addTransaction({
      inventory_id: payload.inventory_id,
      warehouse_id: payload.warehouse_id,
      type: payload.type as any,
      quantity: payload.quantity,
      note: payload.note,
    });
  },

  /**
   * Receives one employee-custody stock line exactly once.
   * The stable note marker is kept in inventory_transactions so retrying a custody
   * settlement cannot add the same quantity again.
   */
  async receiveCustodyStockLine(payload: {
    custody_id: string;
    custody_number: string;
    line_id: string;
    inventory_id: string;
    warehouse_id: string;
    quantity: number;
  }): Promise<{ alreadyReceived: boolean; marker: string }> {
    const custodyId = String(payload.custody_id || "").trim();
    const lineId = String(payload.line_id || "").trim();
    const warehouseId = String(payload.warehouse_id || "").trim();
    const quantity = Number(payload.quantity);
    if (!custodyId || !lineId || !payload.inventory_id || !warehouseId) {
      throw new Error("بيانات استلام الصنف المخزني غير مكتملة.");
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new Error("كمية الصنف المخزني يجب أن تكون أكبر من الصفر.");
    }

    const marker = `RESTOCASH:CUSTODY_RECEIPT:${custodyId}:${lineId}`;
    const containsMarker = (rows: InventoryTransaction[]) =>
      rows.some((tx) => String(tx.note || "").includes(marker));

    const remoteOrServiceRows = await this.getTransactions(warehouseId);
    const localRows = localWarehouseStore.getTransactions(warehouseId);
    if (containsMarker(remoteOrServiceRows) || containsMarker(localRows)) {
      return { alreadyReceived: true, marker };
    }

    await this.addTransaction({
      inventory_id: payload.inventory_id,
      warehouse_id: warehouseId,
      type: "in",
      quantity,
      note: `${marker} | استلام مشتريات عهدة #${payload.custody_number}`,
    });

    const confirmedRows = await this.getTransactions(warehouseId);
    const confirmedLocalRows = localWarehouseStore.getTransactions(warehouseId);
    if (!containsMarker(confirmedRows) && !containsMarker(confirmedLocalRows)) {
      throw new Error("لم يتم تأكيد تسجيل حركة استلام الصنف. لم يتم اعتماد سند العهدة.");
    }

    return { alreadyReceived: false, marker };
  },

  async getOperationalWarehouseId(): Promise<string> {
    try {
      const warehouses = await this.getWarehouses();
      if (!warehouses || warehouses.length === 0) return "wh-sub-kitchen";

      const kitchenMatch = warehouses.find(
        (w) =>
          w.is_active !== false &&
          (w.name.includes("الفرن") || w.name.includes("مطبخ") || w.name.toLowerCase().includes("kitchen")),
      );
      if (kitchenMatch) return kitchenMatch.id;

      const subWarehouse = warehouses.find((w) => w.is_active !== false && !w.is_default);
      if (subWarehouse) return subWarehouse.id;

      return warehouses[0]?.id || "wh-sub-kitchen";
    } catch {
      return "wh-sub-kitchen";
    }
  },

  async deductOrderIngredients(
    orderId: string,
    items: any[],
    orderNumber: number,
    allowNegative: boolean = true,
  ): Promise<{ success: boolean; error?: string; skippedAlreadyDeducted?: boolean }> {
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    const OPERATIONAL_WH = isOffline
      ? (() => {
          const whs = localWarehouseStore.getWarehouses();
          const kitchen =
            whs.find((w) => w.is_active !== false && w.id === "wh-sub-kitchen") ||
            whs.find(
              (w) =>
                w.is_active !== false &&
                (String(w.name || "").includes("الفرن") ||
                  String(w.name || "").includes("مطبخ") ||
                  String(w.name || "").toLowerCase().includes("kitchen")),
            );
          return kitchen?.id || whs.find((w) => w.is_active !== false && !w.is_default)?.id || "wh-sub-kitchen";
        })()
      : await this.getOperationalWarehouseId();
    try {
      // Single-deduction lock check (local + database)
      if (orderId && localWarehouseStore.isOrderDeducted(orderId)) {
        return { success: true, skippedAlreadyDeducted: true };
      }

      const isUuidOrder = Boolean(orderId && /^[0-9a-fA-F-]{36}$/.test(orderId));
      if (isUuidOrder && !isOffline) {
        try {
          const { data: orderRow } = await (supabase as any)
            .from("orders")
            .select("inventory_deducted")
            .eq("id", orderId)
            .maybeSingle();
          if (orderRow?.inventory_deducted === true) {
            localWarehouseStore.markOrderDeducted(orderId);
            return { success: true, skippedAlreadyDeducted: true };
          }
        } catch {
          // Column may not exist prior to migration; proceed using local lock
        }
      }

      // 1. Resolve ingredients (and inventory-linked additions) for all items
      const menuItems = isOffline
        ? (() => {
            const customRaw = typeof localStorage !== "undefined"
              ? localStorage.getItem("local_custom_menu_items")
              : null;
            const legacyRaw = typeof localStorage !== "undefined"
              ? localStorage.getItem("local_menu_items")
              : null;
            let customItems: any[] = [];
            let legacyItems: any[] = [];
            try {
              const parsed = customRaw ? JSON.parse(customRaw) : {};
              customItems = Array.isArray(parsed) ? parsed : Object.values(parsed || {});
            } catch {
              customItems = [];
            }
            try {
              const parsed = legacyRaw ? JSON.parse(legacyRaw) : [];
              legacyItems = Array.isArray(parsed) ? parsed : [];
            } catch {
              legacyItems = [];
            }
            let recipes: Record<string, any[]> = {};
            try {
              recipes = JSON.parse(localStorage.getItem("local_menu_ingredients") || "{}");
            } catch {
              recipes = {};
            }
            const byId = new Map<string, any>();
            for (const item of REAL_MENU_ITEMS) byId.set(item.id, item);
            for (const item of customItems) if (item?.id) byId.set(String(item.id), item);
            for (const item of legacyItems) if (item?.id) byId.set(String(item.id), item);
            return Array.from(byId.values()).map((item) => ({
              ...item,
              ingredients:
                Array.isArray(item.ingredients) && item.ingredients.length > 0
                  ? item.ingredients
                  : recipes[item.id] || [],
            }));
          })()
        : await menuService.getMenuItems();
      const menuMap = Object.fromEntries((Array.isArray(menuItems) ? menuItems : []).map((m: any) => [m.id, m]));

      const allInv = isOffline ? localWarehouseStore.getInventory() : await this.getInventory();
      const allInvMap = Object.fromEntries(allInv.map((i) => [i.id, i]));
      const invByName = new Map(allInv.map((i) => [i.name_ar.trim(), i]));

      const kitchenInv = isOffline
        ? localWarehouseStore.getWarehouseInventory(OPERATIONAL_WH)
        : await this.getWarehouseInventory(OPERATIONAL_WH);
      const kitchenInvMap = Object.fromEntries(kitchenInv.map((i) => [i.inventory_id, i]));

      const requirements: Record<
        string,
        { invId: string; name: string; required: number; available: number; unit: string }
      > = {};

      const addReq = (invItem: InventoryItem, rawQty: number, rawUnit?: string) => {
        if (!invItem || !Number.isFinite(rawQty) || rawQty <= 0) return;
        const needed = convertToInventoryUnit(rawQty, rawUnit || invItem.unit, invItem.unit);
        if (!requirements[invItem.id]) {
          requirements[invItem.id] = {
            invId: invItem.id,
            name: invItem.name_ar,
            required: 0,
            available: Number(kitchenInvMap[invItem.id]?.quantity ?? 0),
            unit: invItem.unit,
          };
        }
        requirements[invItem.id].required += needed;
      };

      const itemsList = Array.isArray(items)
        ? items
        : typeof items === "string"
          ? (() => {
              try {
                return JSON.parse(items);
              } catch {
                return [];
              }
            })()
          : [];

      for (const item of itemsList) {
        if (!item) continue;
        const qty = Number(item.quantity || 1);
        const menuItemId = item.menu_item_id || item.id;
        const menuItem = menuMap[menuItemId];
        const ingredients =
          menuItem?.ingredients && menuItem.ingredients.length > 0
            ? menuItem.ingredients
            : Array.isArray(item.ingredients) && item.ingredients.length > 0
              ? item.ingredients
              : menuItem?.inventory_tracking &&
                  menuItem.inventory_tracking !== "not_tracked" &&
                  menuItem.inventory_tracking !== "recipe_required"
                ? [{ inventory_id: menuItem.inventory_tracking, weight: 1, unit: "pcs" }]
                : [];

        for (const ing of ingredients) {
          const masterInvItem = allInvMap[ing.inventory_id];
          if (!masterInvItem) continue;
          addReq(masterInvItem, Number(ing.weight || 0) * qty, ing.unit);
        }

        // Deduct only inventory-linked selected additions
        const selectedAdds = Array.isArray(item.selectedAdditions) ? item.selectedAdditions : [];
        for (const add of selectedAdds) {
          if (!add || typeof add !== "object") continue;
          const deductQty = Number(add.deduct_qty || 0);
          if (deductQty <= 0) continue;

          let masterInvItem = add.inventory_id ? allInvMap[add.inventory_id] : undefined;
          if (!masterInvItem && add.materialKey) {
            const realInvId = MATERIAL_KEY_TO_REAL_STOCKTAKE_ID[add.materialKey];
            if (realInvId) masterInvItem = allInvMap[realInvId];
            if (!masterInvItem) {
              const spec = getRawMaterialSpec(add.materialKey);
              if (spec) masterInvItem = invByName.get(spec.name_ar.trim());
            }
          }
          if (masterInvItem) {
            addReq(masterInvItem, deductQty * qty, add.deduct_unit || masterInvItem.unit);
          }
        }
      }

      // 2. Validate availability if negative stock is disallowed
      if (!allowNegative) {
        const insufficient = Object.values(requirements).filter((r) => r.required > r.available);
        if (insufficient.length > 0) {
          const msg = insufficient
            .map(
              (i) => `• ${i.name}: مطلوب ${i.required.toFixed(2)} المتاح ${i.available.toFixed(2)}`,
            )
            .join("\n");
          return { success: false, error: `عجز في المخزون بمخزن الفرن والمطبخ:\n${msg}` };
        }
      }

      // 3. Deduct
      for (const req of Object.values(requirements)) {
        await this.addTransaction({
          inventory_id: req.invId,
          warehouse_id: OPERATIONAL_WH,
          type: "out",
          quantity: req.required,
          note: `خصم تحضير آلي - طلب #${orderNumber}`,
        });
      }

      // 4. Mark single-deduction lock locally & in DB
      if (orderId) {
        localWarehouseStore.markOrderDeducted(orderId);
        if (isUuidOrder && !isOffline) {
          try {
            await (supabase as any)
              .from("orders")
              .update({ inventory_deducted: true })
              .eq("id", orderId);
          } catch {
            // ignore schema mismatch
          }
        }
      }

      return { success: true };
    } catch (err: any) {
      console.error("Error in deductOrderIngredients:", err);
      return { success: false, error: err.message };
    }
  },

  async restoreOrderIngredients(
    orderId: string,
    items: any[],
    orderNumber: number,
  ): Promise<{ success: boolean; error?: string; skippedNotDeducted?: boolean }> {
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    const OPERATIONAL_WH = isOffline
      ? (() => {
          const warehouses = localWarehouseStore.getWarehouses();
          const kitchen = warehouses.find(
            (warehouse) =>
              warehouse.is_active !== false &&
              (warehouse.name.includes("الفرن") ||
                warehouse.name.includes("مطبخ") ||
                warehouse.name.toLowerCase().includes("kitchen")),
          );
          return kitchen?.id || warehouses[0]?.id || "wh-sub-kitchen";
        })()
      : await this.getOperationalWarehouseId();
    try {
      const isUuidOrder = Boolean(orderId && /^[0-9a-fA-F-]{36}$/.test(orderId));
      let dbDeducted: boolean | null = null;
      if (isUuidOrder && !isOffline) {
        try {
          const { data: orderRow } = await (supabase as any)
            .from("orders")
            .select("inventory_deducted")
            .eq("id", orderId)
            .maybeSingle();
          if (typeof orderRow?.inventory_deducted === "boolean") {
            dbDeducted = orderRow.inventory_deducted;
          }
        } catch {
          dbDeducted = null;
        }
      }

      const localDeducted = orderId ? localWarehouseStore.isOrderDeducted(orderId) : false;
      const localRestored = orderId ? localWarehouseStore.isOrderRestored(orderId) : false;
      if (dbDeducted === false && !localDeducted) {
        return { success: true, skippedNotDeducted: true };
      }
      if (!localDeducted && dbDeducted !== true && localRestored) {
        return { success: true, skippedNotDeducted: true };
      }

      const menuItems = await menuService.getMenuItems();
      const menuMap = Object.fromEntries(menuItems.map((m) => [m.id, m]));
      const allInv = isOffline ? localWarehouseStore.getInventory() : await this.getInventory();
      const allInvMap = Object.fromEntries(allInv.map((i) => [i.id, i]));
      const invByName = new Map(allInv.map((i) => [i.name_ar.trim(), i]));

      const requirements: Record<string, { invId: string; required: number }> = {};
      const addRestore = (invItem: InventoryItem, rawQty: number, rawUnit?: string) => {
        if (!invItem || !Number.isFinite(rawQty) || rawQty <= 0) return;
        const totalNeeded = convertToInventoryUnit(rawQty, rawUnit || invItem.unit, invItem.unit);
        if (!requirements[invItem.id]) {
          requirements[invItem.id] = { invId: invItem.id, required: 0 };
        }
        requirements[invItem.id].required += totalNeeded;
      };

      const itemsList = Array.isArray(items)
        ? items
        : typeof items === "string"
          ? (() => {
              try {
                return JSON.parse(items);
              } catch {
                return [];
              }
            })()
          : [];

      for (const item of itemsList) {
        if (!item) continue;
        const qty = Number(item.quantity || 1);
        const menuItemId = item.menu_item_id || item.id;
        const menuItem = menuMap[menuItemId];
        const ingredients =
          menuItem?.ingredients && menuItem.ingredients.length > 0
            ? menuItem.ingredients
            : Array.isArray(item.ingredients) && item.ingredients.length > 0
              ? item.ingredients
              : menuItem?.inventory_tracking &&
                  menuItem.inventory_tracking !== "not_tracked" &&
                  menuItem.inventory_tracking !== "recipe_required"
                ? [{ inventory_id: menuItem.inventory_tracking, weight: 1, unit: "pcs" }]
                : [];

        for (const ing of ingredients) {
          const masterInvItem = allInvMap[ing.inventory_id];
          if (!masterInvItem) continue;
          addRestore(masterInvItem, Number(ing.weight || 0) * qty, ing.unit);
        }

        const selectedAdds = Array.isArray(item.selectedAdditions) ? item.selectedAdditions : [];
        for (const add of selectedAdds) {
          if (!add || typeof add !== "object") continue;
          const deductQty = Number(add.deduct_qty || 0);
          if (deductQty <= 0) continue;

          let masterInvItem = add.inventory_id ? allInvMap[add.inventory_id] : undefined;
          if (!masterInvItem && add.materialKey) {
            const realInvId = MATERIAL_KEY_TO_REAL_STOCKTAKE_ID[add.materialKey];
            if (realInvId) masterInvItem = allInvMap[realInvId];
            if (!masterInvItem) {
              const spec = getRawMaterialSpec(add.materialKey);
              if (spec) masterInvItem = invByName.get(spec.name_ar.trim());
            }
          }
          if (masterInvItem) {
            addRestore(masterInvItem, deductQty * qty, add.deduct_unit || masterInvItem.unit);
          }
        }
      }

      // Restore
      for (const req of Object.values(requirements)) {
        await this.addTransaction({
          inventory_id: req.invId,
          warehouse_id: OPERATIONAL_WH,
          type: "in",
          quantity: req.required,
          note: `إرجاع إلغاء طلب - طلب #${orderNumber}`,
        });
      }

      if (orderId) {
        localWarehouseStore.unmarkOrderDeducted(orderId);
        localWarehouseStore.markOrderRestored(orderId);
        if (isUuidOrder && !isOffline) {
          try {
            await (supabase as any)
              .from("orders")
              .update({ inventory_deducted: false })
              .eq("id", orderId);
          } catch {
            // ignore schema mismatch
          }
        }
      }

      return { success: true };
    } catch (err: any) {
      console.error("Error in restoreOrderIngredients:", err);
      return { success: false, error: err.message };
    }
  },
};
