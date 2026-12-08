import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  tableOrdersStore,
  generatePermanentOrderUuid,
  isValidOrderUuid,
} from "@/shared/services/tableOrdersStore";
import { erpStore } from "@/shared/services/erpStore";
import { inventoryService } from "@/features/inventory/services/inventoryService";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";
import { isNonKitchenNotificationOrder } from "@/shared/utils/productOptions";

describe("JUPA-SEP Complete Order Workflow, Real-Time Sync & Financial Idempotency", () => {
  beforeEach(() => {
    localStorage.clear();
    tableOrdersStore.clearAll();
  });

  it("1. assigns one permanent UUID to every order and never duplicates on update", () => {
    const firstSave = tableOrdersStore.saveOrder({
      table_id: "tbl-5",
      table_number: 5,
      table_name: "طاولة 5",
      order_type: "dine_in",
      items: [
        {
          lineKey: "item-1__plain",
          item: {
            id: "item-1",
            name_ar: "برجر المطعم الخاص",
            price: 12,
            category_id: "cat-1",
            image_url: null,
            requires_oven: true,
          } as any,
          quantity: 2,
          notes: "بدون بصل",
          selectedOptions: [{ id: "opt-1", label_ar: "حار" }],
          selectedAdditions: [{ id: "add-1", name_ar: "جبنة شيدر", price: 2 }],
        },
      ],
      subtotal: 28,
      tax: 0,
      total: 28,
      status: "draft",
    });

    expect(isValidOrderUuid(firstSave.id)).toBe(true);
    expect(firstSave.kitchenOrderId).toBe(firstSave.id);
    expect(tableOrdersStore.getAllOrders().length).toBe(1);

    // Updating the order on the same table preserves the exact same permanent UUID and does not duplicate
    const updatedSave = tableOrdersStore.saveOrder({
      id: firstSave.id,
      table_id: "tbl-5",
      table_number: 5,
      table_name: "طاولة 5",
      order_type: "dine_in",
      items: [
        ...firstSave.items,
        {
          lineKey: "item-2__plain",
          item: {
            id: "item-2",
            name_ar: "بطاطس مقلية",
            price: 5,
            category_id: "cat-1",
            image_url: null,
          } as any,
          quantity: 1,
        },
      ],
      subtotal: 33,
      tax: 0,
      total: 33,
      status: "sent_to_cashier",
      sentToKitchen: true,
      sentToCashier: true,
    });

    expect(updatedSave.id).toBe(firstSave.id);
    expect(updatedSave.kitchenOrderId).toBe(firstSave.id);
    expect(tableOrdersStore.getAllOrders().length).toBe(1);
    expect(updatedSave.items.length).toBe(2);
    expect(updatedSave.sentToKitchen).toBe(true);
    expect(updatedSave.sentToCashier).toBe(true);
  });

  it("2. enforces Captain review before QR self-orders enter Kitchen/Oven and blocks captain calls from Oven", () => {
    const qrOrderId = generatePermanentOrderUuid();
    const unapprovedQrOrder = {
      id: qrOrderId,
      status: "pending",
      notes: "[SELF_ORDER_PENDING_CAPTAIN] [طاولة: 3] طلب ذاتي من العميل",
      is_qr_order: true,
      items: [{ id: "item-1", name_ar: "بيتزا مارجريتا", quantity: 1, price: 15 }],
    };

    const isBlockedBeforeCaptainApproval = (row: any) => {
      const notesStr = String(row.notes || "");
      const isQrSelfOrder =
        notesStr.includes("[SELF_ORDER_PENDING_CAPTAIN]") ||
        notesStr.includes("[SELF_ORDER_ACTIVE]") ||
        Boolean(row.is_qr_order);
      return (
        isQrSelfOrder &&
        !notesStr.includes("[SENT_TO_KITCHEN]") &&
        row.status !== "preparing" &&
        row.status !== "in_kitchen"
      );
    };

    expect(isBlockedBeforeCaptainApproval(unapprovedQrOrder)).toBe(true);

    // Once Captain approves and sends to kitchen:
    const captainApprovedOrder = {
      ...unapprovedQrOrder,
      status: "preparing",
      notes: "[SELF_ORDER_ACTIVE] [SENT_TO_KITCHEN] [طاولة: 3] طلب ذاتي من العميل",
    };
    expect(isBlockedBeforeCaptainApproval(captainApprovedOrder)).toBe(false);

    // Captain Call & Bill Request notifications never enter Kitchen/Oven
    const captainCallRow = {
      id: generatePermanentOrderUuid(),
      status: "pending",
      notes: "[TABLE_ASSISTANCE_CALL] [طاولة: 3] العميل يستدعي الكابتن",
      items: [{ is_assistance_call: true, request_type: "call_captain" }],
    };
    expect(isNonKitchenNotificationOrder(captainCallRow)).toBe(true);
  });

  it("3. tracks Kitchen Ready and Customer Delivery timestamps without resetting kitchen timer", () => {
    const orderUuid = generatePermanentOrderUuid();
    const kitchenStartIso = "2026-12-08T10:00:00.000Z";

    tableOrdersStore.saveOrder({
      id: orderUuid,
      table_id: "tbl-2",
      table_number: 2,
      table_name: "طاولة 2",
      items: [{ item: { id: "i1", name_ar: "كباب", price: 20 } as any, quantity: 1 }],
      order_type: "dine_in",
      notes: "[SENT_TO_KITCHEN] طاولة #2",
      selectedAdditions: [],
      subtotal: 20,
      tax: 0,
      total: 20,
      status: "draft",
      sentToKitchen: true,
      kitchen_started_at: kitchenStartIso,
    });

    // Chef clicks 'الطلب جاهز' in Oven
    tableOrdersStore.markKitchenCompletedByTableId("tbl-2", 2, orderUuid);
    const afterReady = tableOrdersStore.getOrderByTableId("tbl-2", 2);
    expect(afterReady?.kitchenCompleted).toBe(true);
    expect(afterReady?.ready_at).toBeTruthy();
    expect(afterReady?.kitchen_started_at).toBe(kitchenStartIso);

    // Captain confirms delivery to customer
    tableOrdersStore.markDeliveredByOrderOrTable({
      orderId: orderUuid,
      tableId: "tbl-2",
      tableNumber: 2,
    });
    const afterDelivery = tableOrdersStore.getOrderByTableId("tbl-2", 2);
    expect(afterDelivery?.delivered_at).toBeTruthy();
    expect(afterDelivery?.kitchen_started_at).toBe(kitchenStartIso);
  });

  it("4. posts Cashier sales invoice journal & treasury balance idempotently and enforces refund limits and single-refund rules", () => {
    // Open an active restaurant shift
    const shift = erpStore.getOrCreateActiveRestaurantShift();
    expect(shift.status).toBe("open");

    const orderNum = 88421;
    const initialTxCount = (erpStore.getState().treasuryTransactions || []).filter(
      (tx) => tx.related_entity_id === `INV-${orderNum}`,
    ).length;
    expect(initialTxCount).toBe(0);

    // Call postSalesInvoiceJournal twice for the same orderNumber to test idempotency
    erpStore.postSalesInvoiceJournal(
      orderNum,
      150,
      130,
      20,
      "cash",
      "BR-001",
      "USD",
      "tr-1",
      "cnt-cash-usd",
    );
    erpStore.postSalesInvoiceJournal(
      orderNum,
      150,
      130,
      20,
      "cash",
      "BR-001",
      "USD",
      "tr-1",
      "cnt-cash-usd",
    );

    const salesTxs = (erpStore.getState().treasuryTransactions || []).filter(
      (tx) => tx.type === "sales" && tx.related_entity_id === `INV-${orderNum}`,
    );
    expect(salesTxs.length).toBe(1);
    expect(salesTxs[0].amount).toBe(150);

    // Attempting to refund more than the original invoice amount must throw
    expect(() =>
      erpStore.recordRestaurantRefund({
        order_number: orderNum,
        amount: 200,
        currency: "USD",
        payment_method: "cash",
        reason: "اختبار تجاوز الحد",
        treasury_id: "tr-1",
      }),
    ).toThrow();

    // Valid full refund succeeds once
    const refundRecord = erpStore.recordRestaurantRefund({
      order_number: orderNum,
      amount: 150,
      currency: "USD",
      payment_method: "cash",
      reason: "إلغاء الطلب",
      treasury_id: "tr-1",
    });
    expect(refundRecord.order_number).toBe(orderNum);
    expect(refundRecord.refund_amount).toBe(150);

    // Attempting a second refund on the same fully refunded order must throw
    expect(() =>
      erpStore.recordRestaurantRefund({
        order_number: orderNum,
        amount: 50,
        currency: "USD",
        payment_method: "cash",
        reason: "محاولة مرتجع مكرر",
        treasury_id: "tr-1",
      }),
    ).toThrow();
  });

  it("5. enforces single-deduction inventory lock and restores on refund", async () => {
    const orderId = generatePermanentOrderUuid();
    expect(localWarehouseStore.isOrderDeducted(orderId)).toBe(false);

    localWarehouseStore.markOrderDeducted(orderId);
    expect(localWarehouseStore.isOrderDeducted(orderId)).toBe(true);

    // Calling deductOrderIngredients on an already-deducted order ID skips duplicate deduction
    const secondDeduction = await inventoryService.deductOrderIngredients(
      orderId,
      [],
      9901,
      true,
    );
    expect(secondDeduction.success).toBe(true);
    expect(secondDeduction.skippedAlreadyDeducted).toBe(true);

    // Unmarking on refund allows clean reversal
    localWarehouseStore.unmarkOrderDeducted(orderId);
    expect(localWarehouseStore.isOrderDeducted(orderId)).toBe(false);
  });

  it("6. queues offline order operations by permanent UUID without duplicates", () => {
    const offlineOrderId = generatePermanentOrderUuid();
    tableOrdersStore.enqueueOfflineOrderSync({
      id: offlineOrderId,
      operation: "upsert",
      payload: {
        id: offlineOrderId,
        status: "pending",
        total: 45,
        items: [{ id: "1", name_ar: "شاورما", quantity: 3, price: 15 }],
      },
    });
    // Subsequent update while still offline coalesces into the same queued entry
    tableOrdersStore.enqueueOfflineOrderSync({
      id: offlineOrderId,
      operation: "update",
      payload: {
        status: "preparing",
        notes: "[SENT_TO_KITCHEN]",
      },
    });

    const queue = tableOrdersStore.getOfflineQueue();
    expect(queue.length).toBe(1);
    expect(queue[0].id).toBe(offlineOrderId);
    expect(queue[0].operation).toBe("upsert");
    expect(queue[0].payload.status).toBe("preparing");
    expect(queue[0].payload.total).toBe(45);
  });
});
