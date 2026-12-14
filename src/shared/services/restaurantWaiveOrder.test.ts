import { describe, it, expect, beforeEach, vi } from "vitest";
import { erpStore } from "@/shared/services/erpStore";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import { inventoryService } from "@/features/inventory/services/inventoryService";
import { isOrderWaived, getOrderOriginalAmount } from "@/components/treasury/CashierTreasuryModals";

describe("Restaurant Invoice Waive (ويف / إعفاء الفاتورة)", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    const state = erpStore.getState();
    state.restaurantShifts = [];
    state.restaurantActiveShift = null;
    state.treasuryTransactions = [];
    state.currentUser = "admin";
    state.currentUserEmail = "admin@dreampark.local";
  });

  it("zeros invoice monetary value and reverses open-shift/treasury sales while keeping deducted inventory untouched", () => {
    // 1. Open a restaurant shift
    const shift = erpStore.startNewRestaurantShift({
      shift_number: "SH-WAIVE-01",
      cashier_name: "أحمد كاشير",
      currency: "USD",
      exchange_rate: 1,
      opening_balance: 100,
    });
    expect(shift.status).toBe("open");

    // 2. Seed an inventory item and record order deduction state before waive
    const invBefore = localWarehouseStore.getInventory();
    const sampleItem = invBefore[0];
    const stockBeforeWaive = sampleItem ? Number(sampleItem.quantity ?? 0) : null;
    const restoreSpy = vi.spyOn(inventoryService, "restoreOrderIngredients");

    // 3. Record a paid restaurant POS sale of 50 USD in the open shift
    const orderId = "ord-waive-101";
    const orderNumber = 101;
    const nowIso = new Date().toISOString();

    const paidOrder = {
      id: orderId,
      order_number: orderNumber,
      subtotal: 50,
      tax: 0,
      total: 50,
      payment_amount: 50,
      pricing_currency: "USD",
      payment_currency: "USD",
      payment_method: "cash",
      status: "paid",
      shift_id: shift.id,
      shift_number: shift.shift_number,
      created_at: nowIso,
      items: [
        {
          id: "item-1",
          item_name: "برجر لحم",
          quantity: 2,
          unit_price: 25,
          total_price: 50,
        },
      ],
    };
    localStorage.setItem("pos_local_orders", JSON.stringify([paidOrder]));

    // Simulate posting the POS sale into the open shift and restaurant treasury
    const state = erpStore.getState();
    const restTreasury =
      state.treasuries.find((t) => t.id === "tr-restaurant" || t.type === "restaurant") ||
      state.treasuries[0];
    const initialTreasuryBalance = Number(restTreasury?.balance || 0);
    if (restTreasury) {
      restTreasury.balance = initialTreasuryBalance + 50;
      state.treasuryTransactions.push({
        id: "tx-sale-101",
        treasury_id: restTreasury.id,
        type: "in",
        category: "sales",
        amount: 50,
        currency: "USD",
        payment_method: "cash",
        date: nowIso,
        note: `مبيعات نقطة البيع - طلب رقم #${orderNumber}`,
        related_entity_id: `INV-${orderNumber}`,
        created_by: "أحمد كاشير",
      } as any);
    }

    const activeShift = erpStore.getActiveRestaurantShift()!;
    activeShift.total_sales = 50;
    activeShift.net_total = 50;
    activeShift.orders_count = 1;
    activeShift.payment_breakdown = { cash: 50, card: 0, wallet: 0 };
    activeShift.generated_journal_refs = [`INV-${orderNumber}`];

    // 4. Verify Waive is allowed while shift is open
    const check = erpStore.canWaiveRestaurantOrder(paidOrder);
    expect(check.allowed).toBe(true);
    expect(check.shift?.id).toBe(shift.id);

    // 5. Execute Waive
    const result = erpStore.waiveRestaurantOrder({
      order_id: orderId,
      order_number: orderNumber,
      amount: 50,
      currency: "USD",
      payment_method: "cash",
      reason: "ضيافة إدارة المطعم",
      shift_id: shift.id,
      shift_number: shift.shift_number,
      created_at: nowIso,
      order_snapshot: paidOrder,
    });

    expect(result.waived).toBe(true);
    expect(result.original_amount).toBe(50);

    // 6. Verify invoice remains in pos_local_orders with 0.00 monetary value and [WAIVED] marker
    const updatedOrders = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
    expect(updatedOrders).toHaveLength(1);
    const waivedOrder = updatedOrders[0];
    expect(waivedOrder.total).toBe(0);
    expect(waivedOrder.subtotal).toBe(0);
    expect(waivedOrder.tax).toBe(0);
    expect(waivedOrder.payment_amount).toBe(0);
    expect(waivedOrder.is_waived).toBe(true);
    expect(waivedOrder.waived_original_amount).toBe(50);
    expect(waivedOrder.notes).toContain("[WAIVED]");
    expect(waivedOrder.notes).toContain("بدون إرجاع المخزون");

    // Helper checks
    expect(isOrderWaived(waivedOrder)).toBe(true);
    expect(getOrderOriginalAmount(waivedOrder)).toBe(0);

    // 7. Verify open shift sales totals & treasury were reversed, while orders_count remains 1
    const updatedShift = erpStore.getActiveRestaurantShift()!;
    expect(updatedShift.total_sales).toBe(0);
    expect(updatedShift.net_total).toBe(0);
    expect(updatedShift.payment_breakdown?.cash).toBe(0);
    expect(updatedShift.orders_count).toBe(1);
    expect(updatedShift.waived_orders_count).toBe(1);
    expect(updatedShift.total_waived_amount).toBe(50);

    if (restTreasury) {
      expect(Number(restTreasury.balance)).toBe(initialTreasuryBalance);
      expect(
        erpStore
          .getState()
          .treasuryTransactions.some((t) => t.related_entity_id === `INV-${orderNumber}`),
      ).toBe(false);
    }

    // 8. Verify inventory was NOT restored / NOT modified
    expect(restoreSpy).not.toHaveBeenCalled();
    if (sampleItem && stockBeforeWaive !== null) {
      const afterItem = localWarehouseStore.getInventory().find((i) => i.id === sampleItem.id);
      expect(Number(afterItem?.quantity ?? 0)).toBe(stockBeforeWaive);
    }
    restoreSpy.mockRestore();

    // 9. Verify attempting to waive the same invoice a second time is rejected
    const secondCheck = erpStore.canWaiveRestaurantOrder(waivedOrder);
    expect(secondCheck.allowed).toBe(false);
    expect(() =>
      erpStore.waiveRestaurantOrder({
        order_id: orderId,
        order_number: orderNumber,
        amount: 0,
        shift_id: shift.id,
        order_snapshot: waivedOrder,
      }),
    ).toThrow();
  });

  it("strictly forbids waiving an invoice once its restaurant shift has been closed", () => {
    const shift = erpStore.startNewRestaurantShift({
      shift_number: "SH-CLOSED-01",
      cashier_name: "أحمد كاشير",
      currency: "USD",
      exchange_rate: 1,
      opening_balance: 50,
    });

    const closedOrder = {
      id: "ord-closed-202",
      order_number: 202,
      subtotal: 30,
      tax: 0,
      total: 30,
      payment_amount: 30,
      payment_method: "cash",
      status: "paid",
      shift_id: shift.id,
      shift_number: shift.shift_number,
      created_at: new Date().toISOString(),
    };

    // Close the shift
    const state = erpStore.getState();
    const target = state.restaurantShifts.find((s) => s.id === shift.id)!;
    target.status = "closed";
    target.end_at = new Date().toISOString();
    state.restaurantActiveShift = null;

    // Check & attempt Waive -> MUST be blocked
    const check = erpStore.canWaiveRestaurantOrder(closedOrder);
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain("إغلاق الوردية");

    expect(() =>
      erpStore.waiveRestaurantOrder({
        order_id: closedOrder.id,
        order_number: closedOrder.order_number,
        amount: 30,
        shift_id: shift.id,
        order_snapshot: closedOrder,
      }),
    ).toThrow(/إغلاق الوردية/);
  });

  it("rejects waiving cancelled or refunded invoices even inside an open shift", () => {
    const shift = erpStore.startNewRestaurantShift({
      shift_number: "SH-OPEN-03",
      cashier_name: "أحمد كاشير",
      currency: "USD",
      exchange_rate: 1,
      opening_balance: 0,
    });

    const refundedOrder = {
      id: "ord-ref-303",
      order_number: 303,
      total: 40,
      status: "refunded",
      shift_id: shift.id,
      created_at: new Date().toISOString(),
    };

    const check = erpStore.canWaiveRestaurantOrder(refundedOrder);
    expect(check.allowed).toBe(false);
  });
});
