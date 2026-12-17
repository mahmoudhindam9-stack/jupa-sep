import {
  InventoryItem,
  InventoryTransaction,
  Warehouse,
  WarehouseInventory,
  WarehouseTransfer,
} from "@/shared/types";
import {
  buildRealStocktakeInventoryItems,
  isLegacyDefaultInventoryItem,
  LEGACY_SEED_INVENTORY_IDS,
  REAL_STOCKTAKE_BY_ID,
  REAL_STOCKTAKE_ID_SET,
  REAL_STOCKTAKE_LOCAL_MIGRATED_KEY,
  REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY,
} from "../data/realStocktakeInventory";

const WAREHOUSES_KEY = "ydb_warehouses_v2";
const WAREHOUSE_INV_KEY = "ydb_warehouse_inventory_v2";
const WAREHOUSE_TRANSFERS_KEY = "ydb_warehouse_transfers_v2";
const INVENTORY_ITEMS_KEY = "ydb_inventory_items_v2";
const INVENTORY_INITIALIZED_KEY = "ydb_inventory_initialized_v2";
const TRANSACTIONS_KEY = "ydb_inventory_transactions_v2";
const DEDUCTED_ORDERS_KEY = "restocash_deducted_order_ids_v1";
const RESTORED_ORDERS_KEY = "restocash_restored_order_ids_v1";
const DELETED_WAREHOUSES_KEY = "ydb_deleted_warehouses_v2";
const DELETED_INVENTORY_ITEMS_KEY = "ydb_deleted_inventory_items_v2";

const DEFAULT_WAREHOUSES: Warehouse[] = [
  {
    id: "wh-main-default",
    name: "المخزن الرئيسي",
    description: "المخزن الرئيسي لاستلام المشتريات وتخزين الخامات الأساسية",
    location: "الفرع الثاني - المخزن الرئيسي",
    is_active: true,
    is_default: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: "wh-sub-kitchen",
    name: "مخزن الفرن والمطبخ",
    description: "مخزن المطبخ والفرن والتشغيل اليومي - يتم الخصم منه عند البيع",
    location: "الفرع الثاني - منطقة التشغيل",
    is_active: true,
    is_default: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

export const REAL_STOCKTAKE_INVENTORY_ITEMS: InventoryItem[] = buildRealStocktakeInventoryItems();

export class LocalWarehouseStore {
  private suppressSyncEvent = false;

  private getItem<T>(key: string, fallback: T): T {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  private setItem<T>(key: string, val: T): void {
    if (typeof window === "undefined" || !window.localStorage) return;
    localStorage.setItem(key, JSON.stringify(val));
    if (!this.suppressSyncEvent) {
      window.dispatchEvent(new Event("warehouse-store-saved"));
    }
  }

  private getDeletedMap(key: string): Record<string, number> {
    const raw = this.getItem<Record<string, number>>(key, {});
    return raw && typeof raw === "object" ? raw : {};
  }

  private recordDeletion(key: string, id: string, ts: number = Date.now()): void {
    const cleanId = String(id || "").trim();
    if (!cleanId) return;
    const map = this.getDeletedMap(key);
    map[cleanId] = Math.max(Number(map[cleanId] || 0), ts);
    this.setItem(key, map);
  }

  private clearDeletion(key: string, id: string): void {
    const cleanId = String(id || "").trim();
    if (!cleanId) return;
    const map = this.getDeletedMap(key);
    if (cleanId in map) {
      delete map[cleanId];
      this.setItem(key, map);
    }
  }

  isRealStocktakeMigrated(): boolean {
    if (typeof window === "undefined" || !window.localStorage) return false;
    return window.localStorage.getItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY) === "1";
  }

  isRealStocktakeQuantitiesApplied(): boolean {
    if (typeof window === "undefined" || !window.localStorage) return false;
    return window.localStorage.getItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY) === "1";
  }

  migrateLegacySeedInventoryIfNeeded(): boolean {
    if (typeof window === "undefined" || !window.localStorage) return false;

    const alreadyMigrated = this.isRealStocktakeMigrated();
    const rawItems = this.getItem<InventoryItem[]>(INVENTORY_ITEMS_KEY, []);

    if (alreadyMigrated) {
      let modified = false;
      // Defensive cleanup only: ensure old hardcoded inv-seed-* rows can never linger
      const hasLegacySeeds = rawItems.some((item) => String(item?.id || "").startsWith("inv-seed-"));
      if (hasLegacySeeds) {
        this.suppressSyncEvent = true;
        try {
          const cleaned = rawItems.filter((item) => !String(item?.id || "").startsWith("inv-seed-"));
          this.setItem(INVENTORY_ITEMS_KEY, cleaned);
          const whInv = this.getItem<WarehouseInventory[]>(WAREHOUSE_INV_KEY, []).filter(
            (row) => !String(row?.inventory_id || "").startsWith("inv-seed-"),
          );
          this.setItem(WAREHOUSE_INV_KEY, whInv);
          modified = true;
        } finally {
          this.suppressSyncEvent = false;
        }
      }

      if (!this.isRealStocktakeQuantitiesApplied()) {
        const applied = this.applyBlindStocktakeQuantitiesOnce();
        if (applied) modified = true;
      }

      return modified;
    }

    const removedIds = new Set<string>(LEGACY_SEED_INVENTORY_IDS);
    const preservedItems: InventoryItem[] = [];
    for (const item of rawItems) {
      if (!item?.id) continue;
      if (isLegacyDefaultInventoryItem(item)) {
        removedIds.add(String(item.id));
      } else {
        preservedItems.push(item);
      }
    }

    const nowIso = new Date().toISOString();
    const realItems = buildRealStocktakeInventoryItems(nowIso);
    const byId = new Map<string, InventoryItem>();
    for (const item of preservedItems) {
      byId.set(String(item.id), item);
    }
    for (const realItem of realItems) {
      if (!byId.has(realItem.id)) {
        byId.set(realItem.id, realItem);
      } else {
        const existing = byId.get(realItem.id)!;
        byId.set(realItem.id, {
          ...existing,
          unit: realItem.unit,
          quantity: realItem.quantity,
          updated_at: nowIso,
        });
      }
    }

    const nextItems = Array.from(byId.values());
    const deletedMap = this.getDeletedMap(DELETED_INVENTORY_ITEMS_KEY);
    const nowTs = Date.now();
    for (const oldId of removedIds) {
      deletedMap[oldId] = Math.max(Number(deletedMap[oldId] || 0), nowTs);
    }
    for (const realId of REAL_STOCKTAKE_ID_SET) {
      if (realId in deletedMap) {
        delete deletedMap[realId];
      }
    }

    const existingWhInv = this.getItem<WarehouseInventory[]>(WAREHOUSE_INV_KEY, []).filter(
      (row) => row?.inventory_id && !removedIds.has(String(row.inventory_id)),
    );
    const warehouses = this.getWarehouses();
    const defaultWhId = warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || "wh-main-default";
    for (const wh of warehouses) {
      for (const realItem of realItems) {
        const targetQty = wh.id === defaultWhId ? realItem.quantity : 0;
        const existingIdx = existingWhInv.findIndex(
          (row) => row.warehouse_id === wh.id && row.inventory_id === realItem.id,
        );
        if (existingIdx === -1) {
          existingWhInv.push({
            id: "whinv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
            warehouse_id: wh.id,
            inventory_id: realItem.id,
            quantity: targetQty,
            min_level: 0,
            created_at: nowIso,
            updated_at: nowIso,
          });
        } else if (wh.id === defaultWhId) {
          existingWhInv[existingIdx] = {
            ...existingWhInv[existingIdx],
            quantity: targetQty,
            updated_at: nowIso,
          };
        }
      }
    }

    const existingTx = this.getItem<InventoryTransaction[]>(TRANSACTIONS_KEY, []).filter(
      (tx) => tx?.inventory_id && !removedIds.has(String(tx.inventory_id)),
    );

    this.suppressSyncEvent = true;
    try {
      this.setItem(DELETED_INVENTORY_ITEMS_KEY, deletedMap);
      this.setItem(INVENTORY_ITEMS_KEY, nextItems);
      this.setItem(INVENTORY_INITIALIZED_KEY, true);
      this.setItem(WAREHOUSE_INV_KEY, existingWhInv);
      this.setItem(TRANSACTIONS_KEY, existingTx);
      window.localStorage.setItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY, "1");
      window.localStorage.setItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY, "1");
    } finally {
      this.suppressSyncEvent = false;
    }

    return true;
  }

  private applyBlindStocktakeQuantitiesOnce(): boolean {
    if (typeof window === "undefined" || !window.localStorage) return false;
    if (this.isRealStocktakeQuantitiesApplied()) return false;

    const nowIso = new Date().toISOString();
    const rawItems = this.getItem<InventoryItem[]>(INVENTORY_ITEMS_KEY, []);
    const warehouses = this.getWarehouses();
    const defaultWhId = warehouses.find((w) => w.is_default)?.id || warehouses[0]?.id || "wh-main-default";
    const whInv = this.getItem<WarehouseInventory[]>(WAREHOUSE_INV_KEY, []);

    const itemsById = new Map<string, InventoryItem>();
    for (const item of rawItems) {
      if (item?.id) itemsById.set(String(item.id), { ...item });
    }

    for (const realItem of buildRealStocktakeInventoryItems(nowIso)) {
      const catalogEntry = REAL_STOCKTAKE_BY_ID[realItem.id];
      if (!catalogEntry) continue;
      const existing = itemsById.get(realItem.id);
      if (existing) {
        itemsById.set(realItem.id, {
          ...existing,
          unit: catalogEntry.unit,
          quantity: catalogEntry.quantity,
          updated_at: nowIso,
        });
      } else {
        itemsById.set(realItem.id, realItem);
      }

      if (defaultWhId) {
        const whIdx = whInv.findIndex(
          (row) => row.warehouse_id === defaultWhId && row.inventory_id === realItem.id,
        );
        if (whIdx !== -1) {
          whInv[whIdx] = {
            ...whInv[whIdx],
            quantity: catalogEntry.quantity,
            updated_at: nowIso,
          };
        } else {
          whInv.push({
            id: "whinv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
            warehouse_id: defaultWhId,
            inventory_id: realItem.id,
            quantity: catalogEntry.quantity,
            min_level: 0,
            created_at: nowIso,
            updated_at: nowIso,
          });
        }
      }
    }

    this.suppressSyncEvent = true;
    try {
      this.setItem(INVENTORY_ITEMS_KEY, Array.from(itemsById.values()));
      this.setItem(WAREHOUSE_INV_KEY, whInv);
      this.setItem(INVENTORY_INITIALIZED_KEY, true);
      window.localStorage.setItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY, "1");
    } finally {
      this.suppressSyncEvent = false;
    }
    return true;
  }

  getSyncSnapshot() {
    this.migrateLegacySeedInventoryIfNeeded();
    return {
      realStocktake20260824: this.isRealStocktakeMigrated(),
      warehouses: this.getItem<Warehouse[]>(WAREHOUSES_KEY, []),
      warehouseInventory: this.getItem<WarehouseInventory[]>(WAREHOUSE_INV_KEY, []),
      warehouseInventoryItems: this.getItem<InventoryItem[]>(INVENTORY_ITEMS_KEY, []),
      warehouseTransfers: this.getItem<WarehouseTransfer[]>(WAREHOUSE_TRANSFERS_KEY, []).slice(0, 300),
      warehouseTransactions: this.getItem<InventoryTransaction[]>(TRANSACTIONS_KEY, []).slice(0, 500),
      deletedWarehouseIds: this.getDeletedMap(DELETED_WAREHOUSES_KEY),
      deletedInventoryItemIds: this.getDeletedMap(DELETED_INVENTORY_ITEMS_KEY),
    };
  }

  applyRemoteSnapshot(snapshot: {
    realStocktake20260824?: boolean;
    warehouses?: Warehouse[];
    warehouseInventory?: WarehouseInventory[];
    warehouseInventoryItems?: InventoryItem[];
    warehouseTransfers?: WarehouseTransfer[];
    warehouseTransactions?: InventoryTransaction[];
    deletedWarehouseIds?: Record<string, number>;
    deletedInventoryItemIds?: Record<string, number>;
    preferLocalOnTie?: boolean;
  }): boolean {
    if (typeof window === "undefined" || !window.localStorage || !snapshot) return false;
    this.migrateLegacySeedInventoryIfNeeded();
    let changed = false;

    const mergeDeletionMaps = (
      localMap: Record<string, number>,
      remoteMap?: Record<string, number>,
    ): Record<string, number> => {
      const merged: Record<string, number> = { ...localMap };
      if (remoteMap && typeof remoteMap === "object") {
        for (const [id, rawTs] of Object.entries(remoteMap)) {
          const ts = Number(rawTs || 0);
          if (id && ts > 0) {
            merged[id] = Math.max(Number(merged[id] || 0), ts);
          }
        }
      }
      return merged;
    };

    const mergeListById = <T extends { id?: string; updated_at?: string; created_at?: string }>(
      localList: T[],
      remoteList: T[],
      deletedMap: Record<string, number> = {},
    ): T[] => {
      const isDeleted = (item: T): boolean => {
        if (!item?.id) return true;
        const delTs = Number(deletedMap[String(item.id)] || 0);
        if (delTs <= 0) return false;
        const itemTs = new Date(item.updated_at || item.created_at || 0).getTime() || 0;
        return delTs >= itemTs;
      };
      const map = new Map<string, T>();
      for (const item of localList) {
        if (item?.id && !isDeleted(item)) map.set(String(item.id), item);
      }
      for (const item of remoteList) {
        if (!item?.id || isDeleted(item)) continue;
        const id = String(item.id);
        const existing = map.get(id);
        if (!existing) {
          map.set(id, item);
        } else {
          const localTs = new Date(existing.updated_at || existing.created_at || 0).getTime() || 0;
          const remoteTs = new Date(item.updated_at || item.created_at || 0).getTime() || 0;
          if (remoteTs > localTs || (remoteTs === localTs && !snapshot.preferLocalOnTie)) {
            map.set(id, { ...existing, ...item });
          }
        }
      }
      return Array.from(map.values());
    };

    this.suppressSyncEvent = true;
    try {
      const mergedDeletedWarehouses = mergeDeletionMaps(
        this.getDeletedMap(DELETED_WAREHOUSES_KEY),
        snapshot.deletedWarehouseIds,
      );
      const mergedDeletedItems = mergeDeletionMaps(
        this.getDeletedMap(DELETED_INVENTORY_ITEMS_KEY),
        snapshot.deletedInventoryItemIds,
      );

      if (Object.keys(mergedDeletedWarehouses).length > 0) {
        this.setItem(DELETED_WAREHOUSES_KEY, mergedDeletedWarehouses);
      }
      if (Object.keys(mergedDeletedItems).length > 0) {
        this.setItem(DELETED_INVENTORY_ITEMS_KEY, mergedDeletedItems);
      }

      if (Array.isArray(snapshot.warehouses) || Object.keys(mergedDeletedWarehouses).length > 0) {
        const merged = mergeListById(
          this.getItem<Warehouse[]>(WAREHOUSES_KEY, []),
          Array.isArray(snapshot.warehouses) ? snapshot.warehouses : [],
          mergedDeletedWarehouses,
        );
        this.setItem(WAREHOUSES_KEY, merged);
        changed = true;
      }
      if (
        Array.isArray(snapshot.warehouseInventory) ||
        Object.keys(mergedDeletedWarehouses).length > 0 ||
        Object.keys(mergedDeletedItems).length > 0
      ) {
        const sanitizedRemoteWhInv = (
          Array.isArray(snapshot.warehouseInventory) ? snapshot.warehouseInventory : []
        ).filter((row) => row?.inventory_id && !String(row.inventory_id).startsWith("inv-seed-"));
        const merged = mergeListById(
          this.getItem<WarehouseInventory[]>(WAREHOUSE_INV_KEY, []),
          sanitizedRemoteWhInv,
        ).filter(
          (row) =>
            !String(row.inventory_id || "").startsWith("inv-seed-") &&
            !mergedDeletedWarehouses[String(row.warehouse_id)] &&
            !mergedDeletedItems[String(row.inventory_id)],
        );
        this.setItem(WAREHOUSE_INV_KEY, merged);
        changed = true;
      }
      if (
        Array.isArray(snapshot.warehouseInventoryItems) ||
        Object.keys(mergedDeletedItems).length > 0
      ) {
        const sanitizedRemoteItems = (
          Array.isArray(snapshot.warehouseInventoryItems) ? snapshot.warehouseInventoryItems : []
        ).filter((item) => item && !isLegacyDefaultInventoryItem(item));
        const merged = mergeListById(
          this.getItem<InventoryItem[]>(INVENTORY_ITEMS_KEY, []),
          sanitizedRemoteItems,
          mergedDeletedItems,
        ).filter((item) => item && !String(item.id || "").startsWith("inv-seed-"));
        this.setItem(INVENTORY_ITEMS_KEY, merged);
        changed = true;
      }
      if (Array.isArray(snapshot.warehouseTransfers) && snapshot.warehouseTransfers.length > 0) {
        const merged = mergeListById(
          this.getItem<WarehouseTransfer[]>(WAREHOUSE_TRANSFERS_KEY, []),
          snapshot.warehouseTransfers,
        );
        this.setItem(WAREHOUSE_TRANSFERS_KEY, merged);
        changed = true;
      }
      if (Array.isArray(snapshot.warehouseTransactions) && snapshot.warehouseTransactions.length > 0) {
        const merged = mergeListById(
          this.getItem<InventoryTransaction[]>(TRANSACTIONS_KEY, []),
          snapshot.warehouseTransactions,
        );
        this.setItem(TRANSACTIONS_KEY, merged);
        changed = true;
      }
    } finally {
      this.suppressSyncEvent = false;
    }

    if (changed) {
      window.dispatchEvent(new Event("warehouse-state-updated"));
    }
    return changed;
  }

  // --- Warehouses ---
  getWarehouses(): Warehouse[] {
    const deletedMap = this.getDeletedMap(DELETED_WAREHOUSES_KEY);
    let list = this.getItem<Warehouse[]>(WAREHOUSES_KEY, []).filter(
      (w) => w?.id && !deletedMap[String(w.id)],
    );
    if (list.length === 0 && Object.keys(deletedMap).length === 0) {
      list = DEFAULT_WAREHOUSES.filter((w) => !deletedMap[String(w.id)]);
      this.setItem(WAREHOUSES_KEY, list);
    }
    return list;
  }

  saveWarehouses(list: Warehouse[]): void {
    this.setItem(WAREHOUSES_KEY, list);
  }

  createWarehouse(payload: {
    name: string;
    description?: string;
    location?: string;
    is_default?: boolean;
    auto_populate_ingredients?: boolean;
  }): Warehouse {
    const list = this.getWarehouses();
    const isDefault = payload.is_default || list.length === 0;

    if (isDefault) {
      list.forEach((w) => (w.is_default = false));
    }

    const newWh: Warehouse = {
      id: "wh-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
      name: payload.name,
      description: payload.description || null,
      location: payload.location || null,
      is_active: true,
      is_default: isDefault,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    list.push(newWh);
    this.saveWarehouses(list);

    if (payload.auto_populate_ingredients ?? true) {
      this.populateWarehouseIngredients(newWh.id);
    }

    return newWh;
  }

  updateWarehouse(id: string, payload: Partial<Warehouse>): Warehouse {
    const list = this.getWarehouses();
    const idx = list.findIndex((w) => w.id === id);
    if (idx === -1) throw new Error("المخزن غير موجود");

    if (payload.is_default) {
      list.forEach((w) => (w.is_default = false));
    }

    list[idx] = {
      ...list[idx],
      ...payload,
      updated_at: new Date().toISOString(),
    };

    this.saveWarehouses(list);
    return list[idx];
  }

  deleteWarehouse(id: string): void {
    let list = this.getWarehouses();
    const wh = list.find((w) => w.id === id);
    if (!wh) return;
    if (wh.is_default) {
      throw new Error("لا يمكن حذف المخزن الافتراضي للمطعم");
    }
    this.recordDeletion(DELETED_WAREHOUSES_KEY, id);
    list = list.filter((w) => w.id !== id);
    this.saveWarehouses(list);

    const whInv = this.getWarehouseInventory().filter((r) => r.warehouse_id !== id);
    this.saveWarehouseInventory(whInv);
  }

  // --- Inventory Items ---
  getInventory(): InventoryItem[] {
    this.migrateLegacySeedInventoryIfNeeded();
    return this.getItem<InventoryItem[]>(INVENTORY_ITEMS_KEY, []);
  }

  saveInventory(list: InventoryItem[]): void {
    this.setItem(INVENTORY_ITEMS_KEY, list);
    this.setItem(INVENTORY_INITIALIZED_KEY, true);
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY, "1");
      window.localStorage.setItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY, "1");
    }
  }

  clearAllInventoryItems(): void {
    this.setItem(INVENTORY_ITEMS_KEY, []);
    this.setItem(INVENTORY_INITIALIZED_KEY, true);
    this.setItem(WAREHOUSE_INV_KEY, []);
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(REAL_STOCKTAKE_LOCAL_MIGRATED_KEY, "1");
      window.localStorage.setItem(REAL_STOCKTAKE_QTY_LOCAL_MIGRATED_KEY, "1");
    }
  }

  upsertInventoryItem(
    payload: {
      name_ar: string;
      unit: string;
      quantity: number;
      min_level: number;
      cost: number;
    },
    id?: string,
    warehouseId?: string,
  ): InventoryItem {
    const list = this.getInventory();
    let item: InventoryItem;

    if (id) {
      this.clearDeletion(DELETED_INVENTORY_ITEMS_KEY, id);
      const idx = list.findIndex((i) => i.id === id);
      if (idx !== -1) {
        list[idx] = {
          ...list[idx],
          name_ar: payload.name_ar,
          unit: payload.unit,
          quantity: payload.quantity,
          min_level: payload.min_level,
          cost: payload.cost,
          updated_at: new Date().toISOString(),
        };
        item = list[idx];
      } else {
        item = {
          id,
          name_ar: payload.name_ar,
          unit: payload.unit,
          quantity: payload.quantity,
          min_level: payload.min_level,
          cost: payload.cost,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        list.push(item);
      }
    } else {
      item = {
        id: "inv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
        name_ar: payload.name_ar,
        unit: payload.unit,
        quantity: payload.quantity,
        min_level: payload.min_level,
        cost: payload.cost,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      list.push(item);
    }

    this.saveInventory(list);

    // Update or link with targeted warehouse stock
    const whList = this.getWarehouses();
    const targetWhId = warehouseId || whList.find((w) => w.is_default)?.id || whList[0]?.id;
    if (targetWhId) {
      const whInv = this.getWarehouseInventory();
      const whIdx = whInv.findIndex(
        (r) => r.warehouse_id === targetWhId && r.inventory_id === item.id,
      );
      if (whIdx !== -1) {
        whInv[whIdx].quantity = payload.quantity;
        whInv[whIdx].min_level = payload.min_level;
        whInv[whIdx].updated_at = new Date().toISOString();
      } else {
        whInv.push({
          id: "whinv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
          warehouse_id: targetWhId,
          inventory_id: item.id,
          quantity: payload.quantity,
          min_level: payload.min_level,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      }
      this.saveWarehouseInventory(whInv);
    }

    return item;
  }

  deleteInventoryItem(id: string): void {
    this.recordDeletion(DELETED_INVENTORY_ITEMS_KEY, id);
    let list = this.getInventory();
    list = list.filter((i) => i.id !== id);
    this.saveInventory(list);

    // Clean up warehouse stock
    let whInv = this.getWarehouseInventory();
    whInv = whInv.filter((r) => r.inventory_id !== id);
    this.saveWarehouseInventory(whInv);
  }

  // --- Warehouse Stock Levels ---
  getWarehouseInventory(warehouseId?: string): WarehouseInventory[] {
    const list = this.getItem<WarehouseInventory[]>(WAREHOUSE_INV_KEY, []);
    if (warehouseId) {
      return list.filter((r) => r.warehouse_id === warehouseId);
    }
    return list;
  }

  saveWarehouseInventory(list: WarehouseInventory[]): void {
    this.setItem(WAREHOUSE_INV_KEY, list);
  }

  populateWarehouseIngredients(warehouseId: string): number {
    const invList = this.getInventory();
    const whInv = this.getWarehouseInventory();
    let added = 0;

    invList.forEach((inv) => {
      if (!whInv.some((r) => r.warehouse_id === warehouseId && r.inventory_id === inv.id)) {
        whInv.push({
          id: "whinv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
          warehouse_id: warehouseId,
          inventory_id: inv.id,
          quantity: 0,
          min_level: inv.min_level,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
        added++;
      }
    });

    if (added > 0) {
      this.saveWarehouseInventory(whInv);
    }

    return added;
  }

  // --- Warehouse Transfers ---
  getWarehouseTransfers(): WarehouseTransfer[] {
    return this.getItem<WarehouseTransfer[]>(WAREHOUSE_TRANSFERS_KEY, []);
  }

  saveWarehouseTransfers(list: WarehouseTransfer[]): void {
    this.setItem(WAREHOUSE_TRANSFERS_KEY, list);
  }

  transferInventory(payload: {
    source_warehouse_id: string;
    destination_warehouse_id: string;
    inventory_id: string;
    quantity: number;
    notes?: string;
  }): WarehouseTransfer {
    if (payload.source_warehouse_id === payload.destination_warehouse_id) {
      throw new Error("لا يمكن التحويل لنفس المخزن");
    }
    if (payload.quantity <= 0) {
      throw new Error("الكمية المحولة يجب أن تكون أكبر من صفر");
    }

    const whInv = this.getWarehouseInventory();
    const sourceRow = whInv.find(
      (r) =>
        r.warehouse_id === payload.source_warehouse_id && r.inventory_id === payload.inventory_id,
    );

    const available = sourceRow ? sourceRow.quantity : 0;
    if (available < payload.quantity) {
      const invItem = this.getInventory().find((i) => i.id === payload.inventory_id);
      throw new Error(`عجز في المخزون: المتاح بمخزن المصدر ${available} ${invItem?.unit || ""}`);
    }

    // Deduct source
    sourceRow!.quantity -= payload.quantity;
    sourceRow!.updated_at = new Date().toISOString();

    // Add destination
    let destRow = whInv.find(
      (r) =>
        r.warehouse_id === payload.destination_warehouse_id &&
        r.inventory_id === payload.inventory_id,
    );
    if (destRow) {
      destRow.quantity += payload.quantity;
      destRow.updated_at = new Date().toISOString();
    } else {
      destRow = {
        id: "whinv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
        warehouse_id: payload.destination_warehouse_id,
        inventory_id: payload.inventory_id,
        quantity: payload.quantity,
        min_level: sourceRow!.min_level || 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      whInv.push(destRow);
    }

    this.saveWarehouseInventory(whInv);

    // Sync total summary quantity in inventory list
    const invList = this.getInventory();
    const invItem = invList.find((i) => i.id === payload.inventory_id);
    if (invItem) {
      const totalQty = whInv
        .filter((r) => r.inventory_id === payload.inventory_id)
        .reduce((sum, r) => sum + Number(r.quantity || 0), 0);
      invItem.quantity = totalQty;
      invItem.updated_at = new Date().toISOString();
      this.saveInventory(invList);
    }

    const trfNum =
      "TRF-" +
      new Date().toISOString().slice(0, 10).replace(/-/g, "") +
      "-" +
      Math.random().toString(36).substring(2, 6).toUpperCase();

    const transferObj: WarehouseTransfer = {
      id: "trf-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
      transfer_number: trfNum,
      source_warehouse_id: payload.source_warehouse_id,
      destination_warehouse_id: payload.destination_warehouse_id,
      inventory_id: payload.inventory_id,
      quantity: payload.quantity,
      unit: invItem?.unit || "كيلو",
      status: "completed",
      notes: payload.notes || null,
      created_by: "مدير النظام",
      created_at: new Date().toISOString(),
    };

    const transfers = this.getWarehouseTransfers();
    transfers.unshift(transferObj);
    this.saveWarehouseTransfers(transfers);

    // Record transactions
    this.addTransaction({
      inventory_id: payload.inventory_id,
      warehouse_id: payload.source_warehouse_id,
      transfer_id: transferObj.id,
      type: "out",
      quantity: payload.quantity,
      note: `تحويل مخزني صادر برقم ${trfNum}${payload.notes ? ` (${payload.notes})` : ""}`,
    });

    this.addTransaction({
      inventory_id: payload.inventory_id,
      warehouse_id: payload.destination_warehouse_id,
      transfer_id: transferObj.id,
      type: "in",
      quantity: payload.quantity,
      note: `تحويل مخزني وارد برقم ${trfNum}${payload.notes ? ` (${payload.notes})` : ""}`,
    });

    return transferObj;
  }

  // --- Transactions ---
  getTransactions(warehouseId?: string): InventoryTransaction[] {
    let list = this.getItem<InventoryTransaction[]>(TRANSACTIONS_KEY, []);
    if (warehouseId) {
      list = list.filter((t) => t.warehouse_id === warehouseId);
    }
    return list;
  }

  addTransaction(payload: {
    inventory_id: string;
    warehouse_id?: string | null;
    transfer_id?: string | null;
    type: "in" | "out" | "adjustment";
    quantity: number;
    note?: string | null;
  }): InventoryTransaction {
    const list = this.getTransactions();
    const targetWhId = payload.warehouse_id || this.getWarehouses().find((w) => w.is_default)?.id;

    const tx: InventoryTransaction = {
      id: "tx-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
      inventory_id: payload.inventory_id,
      warehouse_id: targetWhId,
      transfer_id: payload.transfer_id || null,
      type: payload.type,
      quantity: payload.quantity,
      note: payload.note || null,
      created_at: new Date().toISOString(),
    };

    list.unshift(tx);
    this.setItem(TRANSACTIONS_KEY, list);

    // Apply quantity update to warehouse inventory
    if (targetWhId) {
      const whInv = this.getWarehouseInventory();
      let whRow = whInv.find(
        (r) => r.warehouse_id === targetWhId && r.inventory_id === payload.inventory_id,
      );

      if (!whRow) {
        whRow = {
          id: "whinv-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
          warehouse_id: targetWhId,
          inventory_id: payload.inventory_id,
          quantity: 0,
          min_level: 0,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        whInv.push(whRow);
      }

      if (payload.type === "in") {
        whRow.quantity += payload.quantity;
      } else if (payload.type === "out") {
        whRow.quantity -= payload.quantity;
      } else if (payload.type === "adjustment") {
        whRow.quantity = payload.quantity;
      }
      whRow.updated_at = new Date().toISOString();
      this.saveWarehouseInventory(whInv);

      // Sync summary
      const invList = this.getInventory();
      const invItem = invList.find((i) => i.id === payload.inventory_id);
      if (invItem) {
        invItem.quantity = whInv
          .filter((r) => r.inventory_id === payload.inventory_id)
          .reduce((sum, r) => sum + Number(r.quantity || 0), 0);
        invItem.updated_at = new Date().toISOString();
        this.saveInventory(invList);
      }
    }

    return tx;
  }

  // --- Single Deduction Lock per Order ---
  getDeductedOrderIds(): string[] {
    return this.getItem<string[]>(DEDUCTED_ORDERS_KEY, []);
  }

  isOrderDeducted(orderId?: string | null): boolean {
    if (!orderId) return false;
    return this.getDeductedOrderIds().includes(String(orderId));
  }

  markOrderDeducted(orderId?: string | null): void {
    if (!orderId) return;
    const key = String(orderId);
    const list = this.getDeductedOrderIds();
    if (!list.includes(key)) {
      this.setItem(DEDUCTED_ORDERS_KEY, [key, ...list].slice(0, 500));
    }
    this.unmarkOrderRestored(key);
  }

  unmarkOrderDeducted(orderId?: string | null): void {
    if (!orderId) return;
    const key = String(orderId);
    const list = this.getDeductedOrderIds().filter((id) => id !== key);
    this.setItem(DEDUCTED_ORDERS_KEY, list);
  }

  // --- Single Restoration Lock per Order ---
  getRestoredOrderIds(): string[] {
    return this.getItem<string[]>(RESTORED_ORDERS_KEY, []);
  }

  isOrderRestored(orderId?: string | null): boolean {
    if (!orderId) return false;
    return this.getRestoredOrderIds().includes(String(orderId));
  }

  markOrderRestored(orderId?: string | null): void {
    if (!orderId) return;
    const key = String(orderId);
    const list = this.getRestoredOrderIds();
    if (!list.includes(key)) {
      this.setItem(RESTORED_ORDERS_KEY, [key, ...list].slice(0, 500));
    }
  }

  unmarkOrderRestored(orderId?: string | null): void {
    if (!orderId) return;
    const key = String(orderId);
    const list = this.getRestoredOrderIds().filter((id) => id !== key);
    if (list.length !== this.getRestoredOrderIds().length) {
      this.setItem(RESTORED_ORDERS_KEY, list);
    }
  }
}

export const localWarehouseStore = new LocalWarehouseStore();
