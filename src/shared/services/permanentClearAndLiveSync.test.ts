import { describe, it, expect, beforeEach, vi } from "vitest";
import { tableOrdersStore, generatePermanentOrderUuid } from "./tableOrdersStore";
import { buildCompactErpPayload, applyIncomingErpPayload } from "./appSync";
import { erpStore } from "./erpStore";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";

vi.mock("@/integrations/supabase/client", () => {
  const makeChain = () => {
    const chain: any = {
      select: vi.fn(() => chain),
      in: vi.fn(() => Promise.resolve({ data: [], error: null })),
      eq: vi.fn(() => Promise.resolve({ data: [], error: null })),
      neq: vi.fn(() => Promise.resolve({ data: [], error: null })),
      update: vi.fn(() => chain),
      delete: vi.fn(() => chain),
      upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
      order: vi.fn(() => chain),
      limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
      maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
    };
    return chain;
  };
  return {
    supabase: {
      from: vi.fn(() => makeChain()),
      auth: {
        getSession: vi.fn(() => Promise.resolve({ data: { session: null } })),
      },
      channel: vi.fn(() => ({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn((cb?: any) => {
          cb?.("SUBSCRIBED");
          return {};
        }),
        send: vi.fn(() => Promise.resolve("ok")),
      })),
      removeChannel: vi.fn(() => Promise.resolve()),
    },
  };
});

describe("Permanent Pending Order Clearing & Full Cross-Module Live Sync", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("permanently clears tableOrdersStore, pos_local_orders pending rows, offline queue, and alerts without resurrecting on refresh", async () => {
    const pendingOrderId = generatePermanentOrderUuid();
    const posPendingId = generatePermanentOrderUuid();
    const completedPosId = generatePermanentOrderUuid();
    const pastIso = new Date(Date.now() - 10_000).toISOString();

    tableOrdersStore.saveOrder(
      {
        id: pendingOrderId,
        kitchenOrderId: pendingOrderId,
        table_id: "tbl-1",
        table_number: 1,
        items: [],
        order_type: "dine_in",
        notes: "[SENT_TO_KITCHEN]",
        selectedAdditions: [],
        subtotal: 50,
        tax: 7,
        total: 57,
        status: "sent_to_cashier",
        sentToKitchen: true,
        sentToCashier: true,
        created_at: pastIso,
      },
      { skipRemoteSync: true, skipBroadcast: true },
    );

    tableOrdersStore.enqueueOfflineOrderSync({
      id: pendingOrderId,
      operation: "upsert",
      payload: {
        id: pendingOrderId,
        status: "preparing",
        total: 57,
        created_at: pastIso,
      },
    });

    localStorage.setItem(
      "pos_local_orders",
      JSON.stringify([
        { id: posPendingId, status: "pending", total: 20, created_at: pastIso },
        { id: completedPosId, status: "completed", total: 100, created_at: pastIso },
      ]),
    );
    localStorage.setItem(
      "restocash_captain_assistance_alerts_v1",
      JSON.stringify([{ id: "alert-1", table_number: 1, created_at: pastIso }]),
    );
    localStorage.setItem(
      "restocash_local_tables_v1",
      JSON.stringify([{ id: "tbl-1", number: 1, status: "occupied", status_updated_at: 1000 }]),
    );

    await tableOrdersStore.clearAllPendingOrders();

    // 1. All pending stores & queues must be empty
    expect(tableOrdersStore.getAllOrders()).toHaveLength(0);
    expect(tableOrdersStore.getOfflineQueue()).toHaveLength(0);
    expect(tableOrdersStore.getClearedBeforeTs()).toBeGreaterThan(0);
    expect(tableOrdersStore.getCancelledIds().has(pendingOrderId)).toBe(true);
    expect(tableOrdersStore.getCancelledIds().has(posPendingId)).toBe(true);

    // 2. Pending POS order removed, completed historical POS invoice preserved
    const remainingPosOrders = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
    expect(remainingPosOrders.map((o: any) => o.id)).toEqual([completedPosId]);

    // 3. Old assistance alerts cleared & tables reset to available
    const remainingAlerts = JSON.parse(
      localStorage.getItem("restocash_captain_assistance_alerts_v1") || "[]",
    );
    expect(remainingAlerts).toHaveLength(0);
    const tablesAfter = JSON.parse(localStorage.getItem("restocash_local_tables_v1") || "[]");
    expect(tablesAfter[0].status).toBe("available");

    // 4. Stale cloud/peer erp_store_state payload MUST NOT resurrect cleared pending orders
    applyIncomingErpPayload({
      _updatedAt: Date.now(),
      productionResetEpoch: erpStore.getState().productionResetEpoch,
      localOrders: [
        { id: pendingOrderId, status: "preparing", total: 57, created_at: pastIso },
        { id: posPendingId, status: "pending", total: 20, created_at: pastIso },
      ],
    });

    const posAfterStaleSync = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
    expect(posAfterStaleSync.map((o: any) => o.id)).toEqual([completedPosId]);
    expect(tableOrdersStore.shouldIgnoreRemoteOrder(pendingOrderId, pastIso)).toBe(true);
  });

  it("propagates remote ordersClearedBeforeTs watermark from Device A to Device B and purges Device B pending orders", () => {
    const staleId = generatePermanentOrderUuid();
    const oldTs = Date.now() - 20_000;
    const oldIso = new Date(oldTs).toISOString();
    const clearWatermarkTs = Date.now() - 5_000;

    tableOrdersStore.saveOrder(
      {
        id: staleId,
        kitchenOrderId: staleId,
        table_id: "tbl-2",
        table_number: 2,
        items: [],
        order_type: "dine_in",
        notes: "[SENT_TO_KITCHEN]",
        selectedAdditions: [],
        subtotal: 30,
        tax: 4,
        total: 34,
        status: "draft",
        sentToKitchen: true,
        created_at: oldIso,
      },
      { skipRemoteSync: true, skipBroadcast: true },
    );

    localStorage.setItem(
      "pos_local_orders",
      JSON.stringify([{ id: staleId, status: "preparing", total: 34, created_at: oldIso }]),
    );

    applyIncomingErpPayload({
      _updatedAt: Date.now(),
      productionResetEpoch: erpStore.getState().productionResetEpoch,
      ordersClearedBeforeTs: clearWatermarkTs,
      cancelledOrderIds: [staleId],
      localOrders: [],
    });

    expect(tableOrdersStore.getAllOrders()).toHaveLength(0);
    expect(tableOrdersStore.getClearedBeforeTs()).toBeGreaterThanOrEqual(clearWatermarkTs);
    expect(JSON.parse(localStorage.getItem("pos_local_orders") || "[]")).toHaveLength(0);
  });

  it("syncs Warehouses, Inventory, Mall, Park, and Financials across devices while preserving HR employees intact", () => {
    const existingEmployeesCount = (erpStore.getState().employees || []).length;

    const createdWh = localWarehouseStore.createWarehouse({
      name: "مخزن الحديقة والمول",
      location: "المنطقة الشرقية",
    });

    const payload = buildCompactErpPayload();
    expect(payload.warehouses.some((w) => w.id === createdWh.id)).toBe(true);
    expect(payload.ordersClearedBeforeTs).toBeGreaterThanOrEqual(0);

    // Simulate receiving remote updates on another device
    localStorage.removeItem("ydb_warehouses_v2");
    applyIncomingErpPayload({
      ...payload,
      parkGames: [{ id: "game-sync-1", name: "ترامبولين", price: 50 }],
      mallShops: [{ id: "shop-sync-1", name: "متجر 1", rent: 5000 }],
      vouchers: [
        {
          id: "vch-sync-1",
          type: "receipt",
          amount: 1200,
          created_at: new Date().toISOString(),
        },
      ],
    });

    const syncedWarehouses = localWarehouseStore.getWarehouses();
    expect(syncedWarehouses.some((w) => w.id === createdWh.id)).toBe(true);
    expect((erpStore.getState().parkGames || []).some((g: any) => g.id === "game-sync-1")).toBe(
      true,
    );
    expect((erpStore.getState().mallShops || []).some((s: any) => s.id === "shop-sync-1")).toBe(
      true,
    );
    expect((erpStore.getState().vouchers || []).some((v: any) => v.id === "vch-sync-1")).toBe(
      true,
    );
    expect((erpStore.getState().employees || []).length).toBeGreaterThanOrEqual(
      existingEmployeesCount,
    );
  });
});
