import { describe, it, expect, beforeEach, vi } from "vitest";
import { tableOrdersStore, generatePermanentOrderUuid } from "./tableOrdersStore";

describe("Instant Order Workflow & Real-Time Synchronization", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
    // Reset in-memory store via storage event reload
    window.dispatchEvent(new Event("table-orders-updated"));
  });

  it("returns a new array snapshot reference on every mutation so useSyncExternalStore always re-renders Captain", () => {
    const snap0 = tableOrdersStore.getAllOrders();
    const orderId = generatePermanentOrderUuid();

    tableOrdersStore.saveOrder(
      {
        id: orderId,
        table_id: "tbl-1",
        table_number: 1,
        table_name: "طاولة 1",
        items: [],
        order_type: "dine_in",
        notes: "[SELF_ORDER_PENDING_CAPTAIN]",
        subtotal: 25,
        tax: 0,
        total: 25,
        status: "draft",
        is_self_order: true,
      },
      { skipRemoteSync: true, skipBroadcast: true },
    );
    const snap1 = tableOrdersStore.getAllOrders();
    expect(Object.is(snap0, snap1)).toBe(false);
    expect(snap1.length).toBe(1);

    tableOrdersStore.sendOrderToKitchen(orderId);
    const snap2 = tableOrdersStore.getAllOrders();
    expect(Object.is(snap1, snap2)).toBe(false);
    expect(snap2[0].sentToKitchen).toBe(true);

    tableOrdersStore.updateStatus(orderId, "sent_to_cashier");
    const snap3 = tableOrdersStore.getAllOrders();
    expect(Object.is(snap2, snap3)).toBe(false);
    expect(snap3[0].status).toBe("sent_to_cashier");
    expect(snap3[0].sentToCashier).toBe(true);

    tableOrdersStore.markKitchenCompletedByTableId("tbl-1", 1, orderId);
    const snap4 = tableOrdersStore.getAllOrders();
    expect(Object.is(snap3, snap4)).toBe(false);
    expect(snap4[0].kitchenCompleted).toBe(true);

    tableOrdersStore.markDeliveredByOrderOrTable({ orderId, tableId: "tbl-1", tableNumber: 1 });
    const snap5 = tableOrdersStore.getAllOrders();
    expect(Object.is(snap4, snap5)).toBe(false);
    expect(Boolean(snap5[0].delivered_at)).toBe(true);
  });

  it("never hides a paid order from Oven when keepInKitchen is true, while marking it paid for Cashier & Captain", () => {
    const orderId = generatePermanentOrderUuid();
    tableOrdersStore.saveOrder(
      {
        id: orderId,
        kitchenOrderId: orderId,
        table_id: "tbl-2",
        table_number: 2,
        table_name: "طاولة 2",
        items: [],
        order_type: "dine_in",
        notes: "[SENT_TO_KITCHEN] [SENT_TO_CASHIER]",
        subtotal: 40,
        tax: 5.6,
        total: 45.6,
        status: "sent_to_cashier",
        sentToKitchen: true,
        sentToCashier: true,
        kitchenCompleted: false,
      },
      { skipRemoteSync: true, skipBroadcast: true },
    );

    tableOrdersStore.completeCashierOrder({
      orderId,
      kitchenOrderId: orderId,
      tableId: "tbl-2",
      tableNumber: 2,
      keepInKitchen: true,
    });

    // Cashier & Captain treat it as paid
    expect(tableOrdersStore.isPaidAtCashier(orderId)).toBe(true);
    expect(tableOrdersStore.getPendingCashierOrders().some((o) => o.id === orderId)).toBe(false);

    // Oven MUST NOT ignore this order because it is still preparing in the kitchen!
    expect(tableOrdersStore.shouldIgnoreRemoteOrder(orderId)).toBe(false);
  });

  it("broadcasts NEW_OVEN_ORDER and NEW_CASHIER_ORDER immediately on Captain saveOrder", () => {
    const kitchenSpy = vi.spyOn(tableOrdersStore, "broadcastKitchenOrder");
    const cashierSpy = vi.spyOn(tableOrdersStore, "broadcastCashierOrder");

    const orderId = generatePermanentOrderUuid();

    // 1. Captain sends directly to Kitchen
    tableOrdersStore.saveOrder(
      {
        id: orderId,
        kitchenOrderId: orderId,
        table_id: "tbl-3",
        table_number: 3,
        items: [],
        order_type: "dine_in",
        notes: "[SENT_TO_KITCHEN]",
        subtotal: 30,
        tax: 0,
        total: 30,
        status: "draft",
        sentToKitchen: true,
        kitchenCompleted: false,
      },
      { skipRemoteSync: true },
    );
    expect(kitchenSpy).toHaveBeenCalledTimes(1);

    // 2. Captain edits and resends to Kitchen -> MUST broadcast again
    tableOrdersStore.saveOrder(
      {
        id: orderId,
        kitchenOrderId: orderId,
        table_id: "tbl-3",
        table_number: 3,
        items: [],
        order_type: "dine_in",
        notes: "[SENT_TO_KITCHEN] extra sauce",
        subtotal: 35,
        tax: 0,
        total: 35,
        status: "draft",
        sentToKitchen: true,
        kitchenCompleted: false,
      },
      { skipRemoteSync: true },
    );
    expect(kitchenSpy).toHaveBeenCalledTimes(2);

    // 3. Captain sends directly to Cashier (new order without kitchen first)
    const directCashierId = generatePermanentOrderUuid();
    tableOrdersStore.saveOrder(
      {
        id: directCashierId,
        kitchenOrderId: directCashierId,
        table_id: "tbl-4",
        table_number: 4,
        items: [],
        order_type: "dine_in",
        notes: "[SENT_TO_CASHIER]",
        subtotal: 18,
        tax: 0,
        total: 18,
        status: "sent_to_cashier",
        sentToCashier: true,
        sentToKitchen: false,
      },
      { skipRemoteSync: true },
    );
    expect(cashierSpy).toHaveBeenCalledTimes(1);
    expect(tableOrdersStore.getPendingCashierOrders().some((o) => o.id === directCashierId)).toBe(
      true,
    );

    kitchenSpy.mockRestore();
    cashierSpy.mockRestore();
  });
});
