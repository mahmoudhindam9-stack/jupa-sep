import { supabase } from "@/integrations/supabase/client";
import { Order, OrderStatus, OrderType, PaymentMethod } from "@/shared/types";
import { cleanTableId } from "@/shared/utils/inventoryUtils";
import {
  generatePermanentOrderUuid,
  isValidOrderUuid,
  tableOrdersStore,
} from "@/shared/services/tableOrdersStore";

export interface OrderItemPayload {
  id: string;
  menu_item_id?: string;
  lineKey?: string;
  name_ar: string;
  price: number;
  quantity: number;
  notes?: string;
  selectedOptions?: any[];
  selectedAdditions?: any[];
  requires_oven?: boolean;
  cost_price?: number;
}

export interface CreateOrderPayload {
  id?: string;
  subtotal: number;
  tax: number;
  total: number;
  pricing_currency?: string;
  payment_currency?: string;
  payment_exchange_rate?: number;
  payment_amount?: number;
  payment_method: PaymentMethod;
  order_type: OrderType;
  table_id: string | null;
  status: OrderStatus;
  notes?: string | null;
  items: OrderItemPayload[];
}

export const orderService = {
  async getOrders(statusFilter?: string, limit = 300): Promise<Order[]> {
    try {
      let query = supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limit);
      if (statusFilter && statusFilter !== "all") {
        query = query.eq("status", statusFilter);
      }
      const { data, error } = await query;
      if (error) throw error;
      return (data ?? []) as unknown as Order[];
    } catch (err) {
      console.warn("Supabase getOrders fallback to local orders:", err);
      try {
        const local = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
        const arr = Array.isArray(local) ? (local as Order[]) : [];
        if (statusFilter && statusFilter !== "all") {
          return arr.filter((o) => o?.status === statusFilter);
        }
        return arr;
      } catch {
        return [];
      }
    }
  },

  async getLastOrders(limit = 50): Promise<Order[]> {
    return this.getOrders(undefined, limit);
  },

  async getActiveKitchenOrders(): Promise<Order[]> {
    const { data, error } = await supabase
      .from("orders")
      .select("*")
      .in("status", ["pending", "preparing", "in_kitchen", "ready"])
      .order("created_at", { ascending: true });
    if (error) throw error;
    return (data ?? []) as unknown as Order[];
  },

  async createOrder(payload: CreateOrderPayload): Promise<Order> {
    const orderId =
      payload.id && isValidOrderUuid(payload.id) ? payload.id : generatePermanentOrderUuid();
    const cleanedTableUuid =
      payload.order_type === "dine_in" ? cleanTableId(payload.table_id) : null;

    const basePayload: Record<string, any> = {
      id: orderId,
      subtotal: Number(payload.subtotal || 0),
      tax: Number(payload.tax || 0),
      total: Number(payload.total || 0),
      payment_method: payload.payment_method,
      order_type: payload.order_type,
      table_id: cleanedTableUuid,
      status: payload.status,
      notes: payload.notes ?? null,
      items: payload.items,
    };

    const extendedPayload: Record<string, any> = {
      ...basePayload,
      ...(payload.pricing_currency ? { pricing_currency: payload.pricing_currency } : {}),
      ...(payload.payment_currency ? { payment_currency: payload.payment_currency } : {}),
      ...(payload.payment_exchange_rate !== undefined
        ? { payment_exchange_rate: payload.payment_exchange_rate }
        : {}),
      ...(payload.payment_amount !== undefined ? { payment_amount: payload.payment_amount } : {}),
    };

    try {
      const firstTry = await (supabase as any)
        .from("orders")
        .upsert(extendedPayload, { onConflict: "id" })
        .select("*")
        .single();

      if (!firstTry.error && firstTry.data) {
        return firstTry.data as unknown as Order;
      }

      const fallbackTry = await (supabase as any)
        .from("orders")
        .upsert(basePayload, { onConflict: "id" })
        .select("*")
        .single();

      if (!fallbackTry.error && fallbackTry.data) {
        return {
          ...extendedPayload,
          ...fallbackTry.data,
        } as unknown as Order;
      }

      throw fallbackTry.error || firstTry.error;
    } catch (err) {
      // Queue for automatic sync when connection returns
      tableOrdersStore.enqueueOfflineOrderSync({
        id: orderId,
        operation: "upsert",
        payload: {
          ...extendedPayload,
          created_at: new Date().toISOString(),
        },
      });
      throw err;
    }
  },

  async updateOrderStatus(orderId: string, status: OrderStatus | string): Promise<void> {
    try {
      const { error } = await supabase.from("orders").update({ status }).eq("id", orderId);
      if (error) throw error;
    } catch (err) {
      if (isValidOrderUuid(orderId)) {
        tableOrdersStore.enqueueOfflineOrderSync({
          id: orderId,
          operation: "update",
          payload: { status },
        });
      }
      throw err;
    }
  },

  async deleteAllOrders(): Promise<void> {
    const { error } = await supabase
      .from("orders")
      .delete()
      .neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) throw error;
  },

  subscribeToOrders(onChange: () => void) {
    const channel = supabase
      .channel("orders_realtime_sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        onChange();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  },
};
