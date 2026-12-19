import { MenuItem } from "@/shared/types";
import { supabase } from "@/integrations/supabase/client";
import { getLineUnitPrice } from "@/shared/utils/productOptions";

export type TablePaymentNoticeStatus = "awaiting_payment" | "paid";

export interface TableCartLine {
  lineKey?: string;
  item: MenuItem;
  quantity: number;
  notes?: string;
  selectedOptions?: any[];
  selectedAdditions?: any[];
}

export interface TableOrder {
  id: string;
  table_id: string;
  table_number: number;
  table_name?: string | null;
  items: TableCartLine[];
  order_type: "dine_in" | "takeaway" | "delivery";
  notes: string;
  selectedAdditions: string[];
  subtotal: number;
  tax: number;
  total: number;
  pricing_currency?: string;
  payment_currency?: string;
  payment_exchange_rate?: number;
  payment_amount?: number;
  status: "draft" | "sent_to_cashier" | "in_checkout" | "completed" | "cancelled";
  sentToKitchen?: boolean;
  sentToCashier?: boolean;
  kitchenCompleted?: boolean;
  kitchenOrderId?: string;
  submitted_at?: string;
  captain_confirmed_at?: string;
  kitchen_started_at?: string;
  ready_at?: string;
  delivered_at?: string;
  is_self_order?: boolean;
  created_at: string;
  updated_at: string;
}

const STORAGE_KEY = "restocash_table_orders_v1";
const TABLE_PAYMENT_NOTICES_KEY = "restocash_table_payment_notifications_v1";
const CANCELLED_IDS_KEY = "restocash_cancelled_order_ids_v1";
const PAID_CASHIER_IDS_KEY = "restocash_paid_cashier_ids_v1";
const CLEARED_BEFORE_TS_KEY = "restocash_orders_cleared_before_ts_v1";
const OFFLINE_ORDER_SYNC_QUEUE_KEY = "restocash_offline_order_queue_v1";
const POS_LOCAL_ORDERS_KEY = "pos_local_orders";
const POS_HELD_ORDERS_KEY = "pos_held_orders";
const PENDING_CASHIER_ORDER_KEY = "pending_cashier_order";
const CAPTAIN_ASSISTANCE_ALERTS_KEY = "restocash_captain_assistance_alerts_v1";
const CUSTOMER_SELF_ORDERS_HISTORY_KEY = "customer_self_orders_history_v1";
const LOCAL_TABLES_KEY = "restocash_local_tables_v1";
const OVEN_CHANNEL = "oven_orders_channel";
const ORDERS_CHANNEL = "orders_channel";
const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const PENDING_DB_STATUSES = ["pending", "preparing", "in_kitchen", "ready"];

export function generatePermanentOrderUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function isValidOrderUuid(value: string | undefined | null): boolean {
  if (!value || typeof value !== "string") return false;
  return UUID_REGEX.test(value.trim());
}

export interface OfflineOrderSyncOperation {
  id: string;
  operation: "upsert" | "update";
  payload: Record<string, any>;
  queued_at: string;
}

class TableOrdersStore {
  private orders: TableOrder[] = [];
  private listeners = new Set<() => void>();
  private persistingKitchenIds = new Set<string>();
  private persistingCashierIds = new Set<string>();
  private isFlushingOfflineQueue = false;

  constructor() {
    this.loadState();
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if (e.key === STORAGE_KEY || e.key === TABLE_PAYMENT_NOTICES_KEY) {
          this.loadState();
          this.notify();
        }
      });
      window.addEventListener("table-orders-updated", () => {
        this.loadState();
        this.notify();
      });
      window.addEventListener("force_oven_refresh", () => {
        this.loadState();
        this.notify();
      });
      // The app-level sync coordinator emits this only after it has read the latest
      // confirmed cloud snapshot. Do not flush the order outbox on a raw online event.
      window.addEventListener("restocash-flush-offline-orders", () => {
        void this.flushOfflineOrderQueue();
      });
    }
  }

  public getOfflineQueue(): OfflineOrderSyncOperation[] {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return [];
      const raw = localStorage.getItem(OFFLINE_ORDER_SYNC_QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveOfflineQueue(queue: OfflineOrderSyncOperation[]) {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return;
      localStorage.setItem(OFFLINE_ORDER_SYNC_QUEUE_KEY, JSON.stringify(queue.slice(-200)));
    } catch {
      // ignore storage errors
    }
  }

  public enqueueOfflineOrderSync(op: Omit<OfflineOrderSyncOperation, "queued_at">) {
    if (!op.id || !isValidOrderUuid(op.id)) return;
    const queue = this.getOfflineQueue();
    const existingIdx = queue.findIndex((item) => item.id === op.id);
    const nextEntry: OfflineOrderSyncOperation = {
      ...op,
      queued_at: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      queue[existingIdx] = {
        ...queue[existingIdx],
        operation: queue[existingIdx].operation === "upsert" ? "upsert" : op.operation,
        payload: { ...queue[existingIdx].payload, ...op.payload, id: op.id },
        queued_at: nextEntry.queued_at,
      };
    } else {
      queue.push(nextEntry);
    }
    this.saveOfflineQueue(queue);
  }

  public async flushOfflineOrderQueue(): Promise<number> {
    if (this.isFlushingOfflineQueue) return 0;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return 0;

    // Never replay queued POS writes without a restored, authenticated cloud session.
    try {
      const { data } = await supabase.auth.getSession();
      if (!data?.session?.user?.id) return 0;
    } catch {
      return 0;
    }

    const queue = this.getOfflineQueue();
    if (queue.length === 0) return 0;

    this.isFlushingOfflineQueue = true;
    let syncedCount = 0;
    const remaining: OfflineOrderSyncOperation[] = [];

    try {
      const cancelledIds = this.getCancelledIds();
      const clearedBeforeTs = this.getClearedBeforeTs();
      for (const item of queue) {
        const itemTs = new Date(item.payload?.created_at || item.queued_at || 0).getTime();
        if (
          cancelledIds.has(item.id) ||
          (clearedBeforeTs > 0 && !isNaN(itemTs) && itemTs > 0 && itemTs <= clearedBeforeTs)
        ) {
          // Drop stale or permanently cleared operations so they NEVER resurrect in Supabase
          continue;
        }
        try {
          const basePayload: Record<string, any> = {
            id: item.id,
            table_id: isValidOrderUuid(item.payload.table_id) ? item.payload.table_id : null,
            order_type: item.payload.order_type || "dine_in",
            status: item.payload.status || "pending",
            items: item.payload.items || [],
            subtotal: Number(item.payload.subtotal ?? item.payload.total ?? 0),
            tax: Number(item.payload.tax ?? 0),
            total: Number(item.payload.total ?? 0),
            payment_method: item.payload.payment_method || "cash",
            notes: item.payload.notes || null,
          };
          if (item.payload.created_at) {
            basePayload.created_at = item.payload.created_at;
          }

          const extendedPayload: Record<string, any> = {
            ...basePayload,
            ...(item.payload.pricing_currency ? { pricing_currency: item.payload.pricing_currency } : {}),
            ...(item.payload.payment_currency ? { payment_currency: item.payload.payment_currency } : {}),
            ...(item.payload.payment_exchange_rate !== undefined
              ? { payment_exchange_rate: item.payload.payment_exchange_rate }
              : {}),
            ...(item.payload.payment_amount !== undefined
              ? { payment_amount: item.payload.payment_amount }
              : {}),
            ...(item.payload.customer_tracking_token
              ? { customer_tracking_token: item.payload.customer_tracking_token }
              : {}),
          };

          if (item.operation === "update") {
            const { error } = await (supabase as any)
              .from("orders")
              .update(item.payload)
              .eq("id", item.id);
            if (error) {
              const fallbackUpdate: Record<string, any> = {};
              if (item.payload.status) fallbackUpdate.status = item.payload.status;
              if (item.payload.notes !== undefined) fallbackUpdate.notes = item.payload.notes;
              if (item.payload.items !== undefined) fallbackUpdate.items = item.payload.items;
              if (item.payload.subtotal !== undefined) fallbackUpdate.subtotal = item.payload.subtotal;
              if (item.payload.tax !== undefined) fallbackUpdate.tax = item.payload.tax;
              if (item.payload.total !== undefined) fallbackUpdate.total = item.payload.total;
              if (item.payload.payment_method !== undefined) {
                fallbackUpdate.payment_method = item.payload.payment_method;
              }
              const { error: fbErr } = await (supabase as any)
                .from("orders")
                .update(fallbackUpdate)
                .eq("id", item.id);
              if (fbErr) throw fbErr;
            }
          } else {
            const { error } = await (supabase as any)
              .from("orders")
              .upsert(extendedPayload, { onConflict: "id" });
            if (error) {
              const { error: baseErr } = await (supabase as any)
                .from("orders")
                .upsert(basePayload, { onConflict: "id" });
              if (baseErr) throw baseErr;
            }
          }
          syncedCount++;
        } catch {
          remaining.push(item);
        }
      }
    } finally {
      this.saveOfflineQueue(remaining);
      this.isFlushingOfflineQueue = false;
    }

    return syncedCount;
  }

  public getCancelledIds(): Set<string> {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return new Set();
      const raw = localStorage.getItem(CANCELLED_IDS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  public markIdsCancelled(ids: (string | undefined | null)[]) {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return;
      const validIds = ids.filter((id): id is string => Boolean(id && String(id).trim()));
      if (validIds.length === 0) return;
      const current = Array.from(this.getCancelledIds());
      const merged = Array.from(new Set([...validIds, ...current])).slice(0, 200);
      localStorage.setItem(CANCELLED_IDS_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }

  public getPaidCashierIds(): Set<string> {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return new Set();
      const raw = localStorage.getItem(PAID_CASHIER_IDS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
    } catch {
      return new Set();
    }
  }

  public markIdsPaidAtCashier(ids: (string | undefined | null)[]) {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return;
      const validIds = ids.filter((id): id is string => Boolean(id && String(id).trim()));
      if (validIds.length === 0) return;
      const current = Array.from(this.getPaidCashierIds());
      const merged = Array.from(new Set([...validIds, ...current])).slice(0, 300);
      localStorage.setItem(PAID_CASHIER_IDS_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }

  public isPaidAtCashier(orderId?: string | null): boolean {
    if (!orderId) return false;
    return this.getPaidCashierIds().has(orderId);
  }

  public getClearedBeforeTs(): number {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return 0;
      const raw = localStorage.getItem(CLEARED_BEFORE_TS_KEY);
      const parsed = Number(raw || 0);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    } catch {
      return 0;
    }
  }

  public setClearedBeforeTs(ts: number): number {
    const safeTs = Number(ts || 0);
    const nextTs = Math.max(this.getClearedBeforeTs(), Number.isFinite(safeTs) ? safeTs : 0);
    try {
      if (typeof window !== "undefined" && typeof localStorage !== "undefined" && nextTs > 0) {
        localStorage.setItem(CLEARED_BEFORE_TS_KEY, String(nextTs));
      }
    } catch {
      // ignore
    }
    return nextTs;
  }

  private isPendingOrderStatus(status?: string | null): boolean {
    const normalized = String(status || "").toLowerCase().trim();
    return (
      !normalized ||
      normalized === "pending" ||
      normalized === "preparing" ||
      normalized === "in_kitchen" ||
      normalized === "ready" ||
      normalized === "draft" ||
      normalized === "sent_to_cashier" ||
      normalized === "in_checkout"
    );
  }

  private purgeLocalPendingRecords(options: {
    clearedBeforeTs: number;
    cancelledIds: Set<string>;
    includeCompletedLocalPosOrders?: boolean;
    resetTablesToAvailable?: boolean;
  }) {
    const { clearedBeforeTs, cancelledIds, includeCompletedLocalPosOrders, resetTablesToAvailable } =
      options;

    // 1. Filter in-memory table orders
    this.orders = this.orders.filter((o) => {
      if (!o) return false;
      if (o.id && cancelledIds.has(o.id)) return false;
      if (o.kitchenOrderId && cancelledIds.has(o.kitchenOrderId)) return false;
      const ts = new Date(o.created_at || o.updated_at || 0).getTime();
      if (clearedBeforeTs > 0 && !isNaN(ts) && ts > 0 && ts <= clearedBeforeTs) {
        return false;
      }
      return true;
    });

    if (typeof window === "undefined" || typeof localStorage === "undefined") return;

    // 2. Purge offline sync queue so cleared orders NEVER re-upsert to Supabase after reload
    try {
      const queue = this.getOfflineQueue();
      const filteredQueue = queue.filter((op) => {
        if (!op || !op.id) return false;
        if (cancelledIds.has(op.id)) return false;
        const ts = new Date(op.payload?.created_at || op.queued_at || 0).getTime();
        if (clearedBeforeTs > 0 && !isNaN(ts) && ts > 0 && ts <= clearedBeforeTs) return false;
        return true;
      });
      if (filteredQueue.length !== queue.length) {
        this.saveOfflineQueue(filteredQueue);
      }
    } catch {
      // ignore
    }

    // 3. Purge pending/preparing/in_kitchen/ready rows from pos_local_orders (or all if requested)
    try {
      const rawPos = localStorage.getItem(POS_LOCAL_ORDERS_KEY);
      if (rawPos) {
        const parsedPos = JSON.parse(rawPos);
        if (Array.isArray(parsedPos)) {
          const nextPos = includeCompletedLocalPosOrders
            ? []
            : parsedPos.filter((po: any) => {
                if (!po) return false;
                const poId = String(po.id || "");
                const isCancelled = poId && cancelledIds.has(poId);
                if (isCancelled && this.isPendingOrderStatus(po.status)) return false;
                if (this.isPendingOrderStatus(po.status) && clearedBeforeTs > 0) {
                  const ts = new Date(po.created_at || po.updated_at || 0).getTime();
                  if (!isNaN(ts) && ts > 0 && ts <= clearedBeforeTs) return false;
                }
                return true;
              });
          if (nextPos.length !== parsedPos.length) {
            localStorage.setItem(POS_LOCAL_ORDERS_KEY, JSON.stringify(nextPos));
          }
        }
      }
    } catch {
      // ignore
    }

    // 4. Clear held orders, pending cashier handoff, payment notices & old assistance alerts
    if (clearedBeforeTs > 0) {
      try {
        localStorage.removeItem(POS_HELD_ORDERS_KEY);
        localStorage.removeItem(PENDING_CASHIER_ORDER_KEY);
        localStorage.removeItem(TABLE_PAYMENT_NOTICES_KEY);
      } catch {
        // ignore
      }

      try {
        const rawAlerts = localStorage.getItem(CAPTAIN_ASSISTANCE_ALERTS_KEY);
        if (rawAlerts) {
          const parsedAlerts = JSON.parse(rawAlerts);
          if (Array.isArray(parsedAlerts)) {
            const keptAlerts = parsedAlerts.filter((a: any) => {
              const ts = new Date(a?.created_at || 0).getTime();
              return !isNaN(ts) && ts > clearedBeforeTs;
            });
            localStorage.setItem(CAPTAIN_ASSISTANCE_ALERTS_KEY, JSON.stringify(keptAlerts));
          }
        }
      } catch {
        // ignore
      }

      try {
        const rawHistory = localStorage.getItem(CUSTOMER_SELF_ORDERS_HISTORY_KEY);
        if (rawHistory) {
          const parsedHistory = JSON.parse(rawHistory);
          if (Array.isArray(parsedHistory)) {
            const keptHistory = parsedHistory.filter((h: any) => {
              if (!h) return false;
              if (h.id && cancelledIds.has(String(h.id))) return false;
              const ts = new Date(h.created_at || h.submitted_at || 0).getTime();
              if (this.isPendingOrderStatus(h.status) && !isNaN(ts) && ts > 0 && ts <= clearedBeforeTs) {
                return false;
              }
              return true;
            });
            localStorage.setItem(CUSTOMER_SELF_ORDERS_HISTORY_KEY, JSON.stringify(keptHistory));
            window.dispatchEvent(new Event("customer_self_orders_updated"));
          }
        }
      } catch {
        // ignore
      }
    }

    // 5. Reset local dining tables to available when explicitly clearing all pending orders
    if (resetTablesToAvailable) {
      try {
        const rawTables = localStorage.getItem(LOCAL_TABLES_KEY);
        if (rawTables) {
          const parsedTables = JSON.parse(rawTables);
          if (Array.isArray(parsedTables)) {
            const resetTables = parsedTables.map((t: any) => ({
              ...t,
              status: "available",
              status_updated_at: clearedBeforeTs || Date.now(),
            }));
            localStorage.setItem(LOCAL_TABLES_KEY, JSON.stringify(resetTables));
          }
        }
      } catch {
        // ignore
      }
    }
  }

  public applyRemoteClearedBeforeTs(
    remoteTs?: number | null,
    remoteCancelledIds?: string[] | null,
    remotePaidCashierIds?: string[] | null,
  ): boolean {
    const prevTs = this.getClearedBeforeTs();
    const incomingTs = Number(remoteTs || 0);
    const hasIncomingIds = Array.isArray(remoteCancelledIds) && remoteCancelledIds.length > 0;
    const hasIncomingPaid = Array.isArray(remotePaidCashierIds) && remotePaidCashierIds.length > 0;

    if (hasIncomingIds) {
      this.markIdsCancelled(remoteCancelledIds);
    }
    if (hasIncomingPaid) {
      this.markIdsPaidAtCashier(remotePaidCashierIds);
    }

    const effectiveTs = incomingTs > prevTs ? this.setClearedBeforeTs(incomingTs) : prevTs;
    if (effectiveTs <= 0 && !hasIncomingIds) return false;

    const beforeCount = this.orders.length;
    this.purgeLocalPendingRecords({
      clearedBeforeTs: effectiveTs,
      cancelledIds: this.getCancelledIds(),
      resetTablesToAvailable: incomingTs > prevTs,
    });

    if (incomingTs > prevTs || this.orders.length !== beforeCount || hasIncomingIds) {
      this.saveState();
      this.notify();
      return true;
    }
    return false;
  }

  public shouldIgnoreRemoteOrder(orderId?: string | null, createdAt?: string | null): boolean {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return false;
      if (orderId && this.getCancelledIds().has(orderId)) return true;
      const clearedBeforeTs = this.getClearedBeforeTs();
      if (clearedBeforeTs > 0 && createdAt) {
        const orderTs = new Date(createdAt).getTime();
        if (!isNaN(orderTs) && orderTs > 0 && orderTs <= clearedBeforeTs) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  private loadState() {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") {
        this.orders = [];
        return;
      }
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(parsed) ? [...parsed] : [];
      const cancelledIds = this.getCancelledIds();
      const clearedBeforeTs = this.getClearedBeforeTs();
      this.orders = list.filter((o: any) => {
        if (!o) return false;
        if (o.id && cancelledIds.has(o.id)) return false;
        if (o.kitchenOrderId && cancelledIds.has(o.kitchenOrderId)) return false;
        if (clearedBeforeTs > 0) {
          const ts = new Date(o.created_at || o.updated_at || 0).getTime();
          if (!isNaN(ts) && ts > 0 && ts <= clearedBeforeTs) return false;
        }
        return true;
      });
    } catch (e) {
      console.error("Failed to load table orders:", e);
      this.orders = [];
    }
  }

  private saveState() {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.orders));
      window.dispatchEvent(new Event("table-orders-updated"));
      window.dispatchEvent(new Event("force_oven_refresh"));
    } catch (e) {
      console.error("Failed to save table orders:", e);
    }
  }

  private sendRealtimeBroadcast(channelName: string, event: string, payload: Record<string, any>) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      return;
    }
    void (async () => {
      try {
        const channel = supabase.channel(channelName);
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          channel.subscribe(async (status) => {
            if (status === "SUBSCRIBED") {
              try {
                await channel.send({
                  type: "broadcast",
                  event,
                  payload,
                });
              } finally {
                supabase.removeChannel(channel);
                finish();
              }
            }
          });
          setTimeout(() => {
            supabase.removeChannel(channel);
            finish();
          }, 5000);
        });
      } catch (error) {
        console.warn(`Realtime broadcast (${channelName}/${event}) failed; local bridge remains active:`, error);
      }
    })();
  }

  public broadcastOvenPayload(payload: Record<string, any>) {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        const bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.postMessage({
          type: "NEW_OVEN_ORDER",
          payload,
        });
        bc.close();
      } catch {
        // ignore
      }
    }
    this.sendRealtimeBroadcast(OVEN_CHANNEL, "NEW_OVEN_ORDER", payload);
  }

  public broadcastKitchenOrder(order: TableOrder) {
    const payload = {
      id: order.kitchenOrderId || order.id,
      order_id: order.kitchenOrderId || order.id,
      table_id: order.table_id,
      table_number: order.table_number,
      order_type: order.order_type,
      status: "preparing",
      notes: order.notes,
      items: order.items,
      subtotal: Number(order.subtotal || 0),
      tax: Number(order.tax || 0),
      total: Number(order.total || 0),
      created_at: order.created_at,
      kitchen_started_at: order.kitchen_started_at,
    };
    this.broadcastOvenPayload(payload);
  }

  public broadcastCashierOrder(order: TableOrder) {
    const payload = {
      ...order,
      id: order.kitchenOrderId || order.id,
      kitchenOrderId: order.kitchenOrderId || order.id,
      status: "sent_to_cashier",
      sentToCashier: true,
    };
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        const bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.postMessage({
          type: "NEW_CASHIER_ORDER",
          payload,
        });
        bc.close();
      } catch {
        // ignore
      }
    }
    this.sendRealtimeBroadcast(ORDERS_CHANNEL, "NEW_CASHIER_ORDER", payload);
  }

  public broadcastCustomerOrder(payload: Record<string, any>) {
    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        const bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.postMessage({
          type: "NEW_ORDER",
          payload,
        });
        bc.close();
      } catch {
        // ignore
      }
    }
    this.sendRealtimeBroadcast(ORDERS_CHANNEL, "NEW_ORDER", payload);
  }

  private persistKitchenOrderToDatabase(order: TableOrder) {
    if (!order.sentToKitchen) return;

    const permanentId =
      (isValidOrderUuid(order.kitchenOrderId) ? order.kitchenOrderId : null) ||
      (isValidOrderUuid(order.id) ? order.id : null) ||
      generatePermanentOrderUuid();

    if (this.persistingKitchenIds.has(permanentId)) return;
    this.persistingKitchenIds.add(permanentId);

    void (async () => {
      try {
        const cleanNotes = String(order.notes || "")
          .replace(/\[SELF_ORDER_PENDING_CAPTAIN\]/g, "")
          .trim();
        const notesWithKitchen = cleanNotes.includes("[SENT_TO_KITCHEN]")
          ? cleanNotes
          : cleanNotes
            ? `[SENT_TO_KITCHEN] ${cleanNotes}`
            : `[SENT_TO_KITCHEN] طاولة #${order.table_number}`;

        const mappedItems = (order.items || []).map((line: any) => ({
          id: line?.item?.id || line?.id,
          menu_item_id: line?.item?.id || line?.menu_item_id || line?.id,
          lineKey: line?.lineKey,
          name_ar: line?.item?.name_ar || line?.name_ar || line?.name || "صنف",
          price: Number(
            getLineUnitPrice(
              Number(line?.item?.price ?? line?.price ?? 0),
              line?.selectedAdditions,
            ).toFixed(2),
          ),
          quantity: Number(line?.quantity ?? 1),
          notes: line?.notes || "",
          selectedOptions: line?.selectedOptions || [],
          selectedAdditions: line?.selectedAdditions || [],
          requires_oven: Boolean(line?.item?.requires_oven ?? line?.requires_oven),
        }));

        const basePayload: Record<string, any> = {
          id: permanentId,
          subtotal: Number(order.subtotal || 0),
          tax: Number(order.tax || 0),
          total: Number(order.total || 0),
          payment_method: "cash",
          order_type: order.order_type,
          table_id:
            order.table_id && UUID_REGEX.test(order.table_id) ? order.table_id : null,
          status: "preparing",
          notes: notesWithKitchen,
          items: mappedItems,
        };

        const extendedPayload: Record<string, any> = {
          ...basePayload,
          ...(order.pricing_currency ? { pricing_currency: order.pricing_currency } : {}),
          ...(order.payment_currency ? { payment_currency: order.payment_currency } : {}),
          ...(order.payment_exchange_rate !== undefined
            ? { payment_exchange_rate: Number(order.payment_exchange_rate) }
            : {}),
          ...(order.payment_amount !== undefined
            ? { payment_amount: Number(order.payment_amount) }
            : {}),
        };

        let savedId = permanentId;
        const firstTry = await (supabase as any)
          .from("orders")
          .upsert(extendedPayload, { onConflict: "id" })
          .select("id")
          .single();

        if (firstTry.error || !firstTry.data?.id) {
          const secondTry = await (supabase as any)
            .from("orders")
            .upsert(basePayload, { onConflict: "id" })
            .select("id")
            .single();

          if (secondTry.error || !secondTry.data?.id) {
            this.enqueueOfflineOrderSync({
              id: permanentId,
              operation: "upsert",
              payload: extendedPayload,
            });
            this.broadcastKitchenOrder(order);
            return;
          }
          savedId = secondTry.data.id;
        } else {
          savedId = firstTry.data.id;
        }

        const index = this.orders.findIndex(
          (o) => o.id === order.id || o.id === permanentId || o.kitchenOrderId === permanentId,
        );
        if (index >= 0) {
          const updatedItem: TableOrder = {
            ...this.orders[index],
            id: savedId,
            kitchenOrderId: savedId,
            updated_at: new Date().toISOString(),
          };
          this.orders = this.orders.map((o, idx) => (idx === index ? updatedItem : o));
          this.saveState();
          this.notify();
          this.broadcastKitchenOrder(updatedItem);
        }
      } catch (error) {
        console.warn("Kitchen DB bridge failed; queuing offline sync:", error);
        this.enqueueOfflineOrderSync({
          id: permanentId,
          operation: "upsert",
          payload: {
            id: permanentId,
            subtotal: Number(order.subtotal || 0),
            tax: Number(order.tax || 0),
            total: Number(order.total || 0),
            order_type: order.order_type,
            status: "preparing",
            notes: order.notes,
            items: order.items,
          },
        });
      } finally {
        this.persistingKitchenIds.delete(permanentId);
      }
    })();
  }

  private persistCashierOrderToDatabase(order: TableOrder) {
    if (order.status !== "sent_to_cashier" && !order.sentToCashier) return;

    const permanentId =
      (isValidOrderUuid(order.kitchenOrderId) ? order.kitchenOrderId : null) ||
      (isValidOrderUuid(order.id) ? order.id : null) ||
      generatePermanentOrderUuid();

    if (this.persistingCashierIds.has(permanentId)) return;
    this.persistingCashierIds.add(permanentId);

    void (async () => {
      try {
        const cleanNotes = String(order.notes || "")
          .replace(/\[SELF_ORDER_PENDING_CAPTAIN\]/g, "")
          .trim();
        const notesWithCashier = cleanNotes.includes("[SENT_TO_CASHIER]")
          ? cleanNotes
          : cleanNotes
            ? `[SENT_TO_CASHIER] ${cleanNotes}`
            : `[SENT_TO_CASHIER] [طاولة: ${order.table_number}]`;

        const mappedItems = (order.items || []).map((line: any) => ({
          id: line?.item?.id || line?.id,
          menu_item_id: line?.item?.id || line?.menu_item_id || line?.id,
          lineKey: line?.lineKey,
          name_ar: line?.item?.name_ar || line?.name_ar || line?.name || "صنف",
          price: Number(
            getLineUnitPrice(
              Number(line?.item?.price ?? line?.price ?? 0),
              line?.selectedAdditions,
            ).toFixed(2),
          ),
          quantity: Number(line?.quantity ?? 1),
          notes: line?.notes || "",
          selectedOptions: line?.selectedOptions || [],
          selectedAdditions: line?.selectedAdditions || [],
          requires_oven: Boolean(line?.item?.requires_oven ?? line?.requires_oven),
        }));

        const dbStatus = order.kitchenCompleted
          ? "ready"
          : order.sentToKitchen
            ? "preparing"
            : "pending";

        const basePayload: Record<string, any> = {
          id: permanentId,
          subtotal: Number(order.subtotal || 0),
          tax: Number(order.tax || 0),
          total: Number(order.total || 0),
          payment_method: "cash",
          order_type: order.order_type || "dine_in",
          table_id: order.table_id && UUID_REGEX.test(order.table_id) ? order.table_id : null,
          status: dbStatus,
          notes: notesWithCashier,
          items: mappedItems,
        };

        const extendedPayload: Record<string, any> = {
          ...basePayload,
          ...(order.pricing_currency ? { pricing_currency: order.pricing_currency } : {}),
          ...(order.payment_currency ? { payment_currency: order.payment_currency } : {}),
          ...(order.payment_exchange_rate !== undefined
            ? { payment_exchange_rate: Number(order.payment_exchange_rate) }
            : {}),
          ...(order.payment_amount !== undefined
            ? { payment_amount: Number(order.payment_amount) }
            : {}),
          ...(order.captain_confirmed_at
            ? { captain_confirmed_at: order.captain_confirmed_at }
            : {}),
        };

        const firstTry = await (supabase as any)
          .from("orders")
          .upsert(extendedPayload, { onConflict: "id" });

        if (firstTry.error) {
          const secondTry = await (supabase as any)
            .from("orders")
            .upsert(basePayload, { onConflict: "id" });
          if (secondTry.error) {
            this.enqueueOfflineOrderSync({
              id: permanentId,
              operation: "upsert",
              payload: extendedPayload,
            });
          }
        }
      } catch (error) {
        console.warn("Cashier DB bridge failed; queuing offline sync:", error);
        this.enqueueOfflineOrderSync({
          id: permanentId,
          operation: "upsert",
          payload: {
            id: permanentId,
            subtotal: Number(order.subtotal || 0),
            tax: Number(order.tax || 0),
            total: Number(order.total || 0),
            order_type: order.order_type || "dine_in",
            status: order.sentToKitchen ? "preparing" : "pending",
            notes: order.notes,
            items: order.items,
          },
        });
      } finally {
        this.persistingCashierIds.delete(permanentId);
      }
    })();
  }

  public subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  public getAllOrders() {
    return this.orders;
  }

  public getOrderByTableId(tableId: string, tableNumber?: number) {
    return this.orders.find(
      (o) =>
        (o.table_id === tableId ||
          (tableNumber !== undefined &&
            Number(tableNumber) > 0 &&
            Number(tableNumber) !== 999 &&
            Number(o.table_number) === Number(tableNumber))) &&
        ["draft", "sent_to_cashier", "in_checkout"].includes(o.status),
    );
  }

  public getPendingCashierOrders() {
    return this.orders.filter((o) => o.status === "sent_to_cashier");
  }

  public saveOrder(
    orderData: Partial<TableOrder>,
    options?: { skipRemoteSync?: boolean; skipBroadcast?: boolean },
  ): TableOrder {
    const now = new Date().toISOString();
    const existingIndex = this.orders.findIndex(
      (o) =>
        (orderData.id && (o.id === orderData.id || o.kitchenOrderId === orderData.id)) ||
        (orderData.kitchenOrderId &&
          (o.kitchenOrderId === orderData.kitchenOrderId || o.id === orderData.kitchenOrderId)) ||
        (((!!orderData.table_id && o.table_id === orderData.table_id) ||
          (orderData.table_number !== undefined &&
            Number(orderData.table_number) > 0 &&
            Number(orderData.table_number) !== 999 &&
            Number(o.table_number) === Number(orderData.table_number))) &&
          ["draft", "sent_to_cashier", "in_checkout"].includes(o.status)),
    );

    if (existingIndex >= 0) {
      const prev = this.orders[existingIndex];
      const unifiedUuid =
        (isValidOrderUuid(orderData.kitchenOrderId) ? orderData.kitchenOrderId : null) ||
        (isValidOrderUuid(orderData.id) ? orderData.id : null) ||
        (isValidOrderUuid(prev.kitchenOrderId) ? prev.kitchenOrderId : null) ||
        (isValidOrderUuid(prev.id) ? prev.id : null) ||
        generatePermanentOrderUuid();

      const nextSentToKitchen = Boolean(orderData.sentToKitchen ?? prev.sentToKitchen);
      const resolvedKitchenStartedAt = nextSentToKitchen
        ? prev.kitchen_started_at || orderData.kitchen_started_at || now
        : undefined;

      const updated = {
        ...prev,
        ...orderData,
        id: unifiedUuid,
        kitchenOrderId: unifiedUuid,
        submitted_at: prev.submitted_at || orderData.submitted_at || prev.created_at || now,
        captain_confirmed_at:
          orderData.captain_confirmed_at ||
          prev.captain_confirmed_at ||
          (orderData.status === "sent_to_cashier" ? now : undefined),
        kitchen_started_at: resolvedKitchenStartedAt,
        ready_at: orderData.ready_at || prev.ready_at,
        delivered_at: orderData.delivered_at || prev.delivered_at,
        subtotal: Number(orderData.subtotal ?? prev.subtotal ?? 0),
        tax: Number(orderData.tax ?? prev.tax ?? 0),
        total: Number(orderData.total ?? prev.total ?? 0),
        pricing_currency: orderData.pricing_currency || prev.pricing_currency || "USD",
        payment_currency: orderData.payment_currency || prev.payment_currency,
        payment_exchange_rate:
          orderData.payment_exchange_rate ?? prev.payment_exchange_rate,
        payment_amount: orderData.payment_amount ?? prev.payment_amount,
        updated_at: now,
      } as TableOrder;
      this.orders = this.orders.map((item, idx) => (idx === existingIndex ? updated : item));
      if (updated.status === "sent_to_cashier" || updated.sentToCashier) {
        this.writeTablePaymentStatus(
          { tableId: updated.table_id, tableNumber: updated.table_number },
          "awaiting_payment",
          false,
        );
      }
      this.saveState();
      this.syncCustomerHistoryTimestamps(updated);
      this.notify();

      const sendingToKitchenNow = Boolean(orderData.sentToKitchen) && !updated.kitchenCompleted;
      const sendingToCashierNow =
        orderData.status === "sent_to_cashier" || Boolean(orderData.sentToCashier);

      if (sendingToKitchenNow && !options?.skipBroadcast) {
        this.broadcastKitchenOrder(updated);
      }
      if (sendingToKitchenNow && !options?.skipRemoteSync) {
        this.persistKitchenOrderToDatabase(updated);
      }
      if (sendingToCashierNow && !options?.skipBroadcast) {
        this.broadcastCashierOrder(updated);
      }
      if (sendingToCashierNow && !options?.skipRemoteSync && !sendingToKitchenNow) {
        this.persistCashierOrderToDatabase(updated);
      }
      return updated;
    }

    const permanentUuid =
      (isValidOrderUuid(orderData.kitchenOrderId) ? orderData.kitchenOrderId : null) ||
      (isValidOrderUuid(orderData.id) ? orderData.id : null) ||
      generatePermanentOrderUuid();

    const isSentToKitchen = Boolean(orderData.sentToKitchen);
    const isSentToCashier = Boolean(
      orderData.sentToCashier || orderData.status === "sent_to_cashier",
    );
    const newOrder: TableOrder = {
      id: permanentUuid,
      table_id: orderData.table_id || "",
      table_number: Number(orderData.table_number ?? 0),
      table_name: orderData.table_name ?? "",
      items: orderData.items || [],
      order_type: orderData.order_type || "dine_in",
      notes: orderData.notes || "",
      selectedAdditions: orderData.selectedAdditions || [],
      subtotal: Number(orderData.subtotal ?? 0),
      tax: Number(orderData.tax ?? 0),
      total: Number(orderData.total ?? 0),
      pricing_currency: orderData.pricing_currency || "USD",
      payment_currency: orderData.payment_currency,
      payment_exchange_rate: orderData.payment_exchange_rate,
      payment_amount: orderData.payment_amount,
      status: orderData.status || "draft",
      sentToKitchen: isSentToKitchen,
      sentToCashier: isSentToCashier,
      kitchenCompleted: Boolean(orderData.kitchenCompleted),
      kitchenOrderId: permanentUuid,
      submitted_at: orderData.submitted_at || orderData.created_at || now,
      captain_confirmed_at:
        orderData.captain_confirmed_at ||
        (orderData.status === "sent_to_cashier" ? now : undefined),
      kitchen_started_at: isSentToKitchen ? orderData.kitchen_started_at || now : undefined,
      ready_at: orderData.ready_at,
      delivered_at: orderData.delivered_at,
      is_self_order: Boolean(orderData.is_self_order),
      created_at: orderData.created_at || now,
      updated_at: now,
    };

    this.orders = [...this.orders, newOrder];
    if (newOrder.status === "sent_to_cashier" || newOrder.sentToCashier) {
      this.writeTablePaymentStatus(
        { tableId: newOrder.table_id, tableNumber: newOrder.table_number },
        "awaiting_payment",
        false,
      );
    }
    this.saveState();
    this.syncCustomerHistoryTimestamps(newOrder);
    this.notify();

    if (newOrder.sentToKitchen && !newOrder.kitchenCompleted) {
      if (!options?.skipBroadcast) this.broadcastKitchenOrder(newOrder);
      if (!options?.skipRemoteSync) this.persistKitchenOrderToDatabase(newOrder);
    }
    if (isSentToCashier) {
      if (!options?.skipBroadcast) this.broadcastCashierOrder(newOrder);
      if (!options?.skipRemoteSync && !newOrder.sentToKitchen) {
        this.persistCashierOrderToDatabase(newOrder);
      }
    }

    return newOrder;
  }

  public sendOrderToKitchen(orderId: string) {
    const idx = this.orders.findIndex((o) => o.id === orderId || o.kitchenOrderId === orderId);
    if (idx < 0) return;
    const target = this.orders[idx];
    const now = new Date().toISOString();
    const unifiedId =
      (isValidOrderUuid(target.kitchenOrderId) ? target.kitchenOrderId : null) ||
      (isValidOrderUuid(target.id) ? target.id : null) ||
      generatePermanentOrderUuid();
    const updatedTarget: TableOrder = {
      ...target,
      id: unifiedId,
      kitchenOrderId: unifiedId,
      sentToKitchen: true,
      kitchenCompleted: false,
      captain_confirmed_at: target.captain_confirmed_at || now,
      kitchen_started_at: target.kitchen_started_at || now,
      updated_at: now,
    };
    this.orders = this.orders.map((o, i) => (i === idx ? updatedTarget : o));
    this.saveState();
    this.syncCustomerHistoryTimestamps(updatedTarget);
    this.notify();
    this.broadcastKitchenOrder(updatedTarget);
    this.persistKitchenOrderToDatabase(updatedTarget);
  }

  public completeKitchenOrder(orderId: string) {
    const idx = this.orders.findIndex((o) => o.id === orderId || o.kitchenOrderId === orderId);
    if (idx < 0) return;
    const target = this.orders[idx];
    const now = new Date().toISOString();
    const updatedTarget: TableOrder = {
      ...target,
      kitchenCompleted: true,
      ready_at: target.ready_at || now,
      updated_at: now,
    };
    this.orders = this.orders.map((o, i) => (i === idx ? updatedTarget : o));
    this.saveState();
    this.syncCustomerHistoryTimestamps(updatedTarget);
    this.notify();
  }

  public updateStatus(orderId: string, status: TableOrder["status"]) {
    const idx = this.orders.findIndex((o) => o.id === orderId || o.kitchenOrderId === orderId);
    if (idx < 0) return;
    const target = this.orders[idx];
    const now = new Date().toISOString();
    const updatedTarget: TableOrder = {
      ...target,
      status,
      ...(status === "sent_to_cashier"
        ? {
            captain_confirmed_at: target.captain_confirmed_at || now,
            sentToCashier: true,
          }
        : {}),
      ...(status === "completed"
        ? {
            delivered_at: target.delivered_at || now,
          }
        : {}),
      updated_at: now,
    };
    this.orders = this.orders.map((o, i) => (i === idx ? updatedTarget : o));
    if (status === "sent_to_cashier") {
      this.writeTablePaymentStatus(
        { tableId: updatedTarget.table_id, tableNumber: updatedTarget.table_number },
        "awaiting_payment",
        false,
      );
    }
    this.saveState();
    this.syncCustomerHistoryTimestamps(updatedTarget);
    this.notify();
    if (status === "sent_to_cashier") {
      this.broadcastCashierOrder(updatedTarget);
      this.persistCashierOrderToDatabase(updatedTarget);
    }
  }

  private readPaymentStatusMap(): Record<string, TablePaymentNoticeStatus> {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return {};
      const raw = localStorage.getItem(TABLE_PAYMENT_NOTICES_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeTablePaymentStatus(
    params: { tableId?: string | null; tableNumber?: number | null },
    status: TablePaymentNoticeStatus | null,
    shouldNotify = true,
  ) {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return;
      const map = this.readPaymentStatusMap();
      const keys: string[] = [];
      if (params.tableId && String(params.tableId).trim()) {
        keys.push(`id:${String(params.tableId).trim()}`);
      }
      if (
        params.tableNumber !== undefined &&
        params.tableNumber !== null &&
        Number(params.tableNumber) > 0 &&
        Number(params.tableNumber) !== 999
      ) {
        keys.push(`num:${Number(params.tableNumber)}`);
      }
      if (keys.length === 0) return;

      for (const k of keys) {
        if (status === null) {
          delete map[k];
        } else {
          map[k] = status;
        }
      }
      localStorage.setItem(TABLE_PAYMENT_NOTICES_KEY, JSON.stringify(map));
      if (shouldNotify) {
        window.dispatchEvent(new Event("table-orders-updated"));
        this.notify();
      }
    } catch {
      // ignore storage errors
    }
  }

  public getAllTablePaymentStatuses(): Record<string, TablePaymentNoticeStatus> {
    return this.readPaymentStatusMap();
  }

  public getTablePaymentStatus(
    tableId?: string | null,
    tableNumber?: number | null,
  ): TablePaymentNoticeStatus | null {
    const map = this.readPaymentStatusMap();
    if (tableId && map[`id:${tableId}`]) return map[`id:${tableId}`];
    if (
      tableNumber !== undefined &&
      tableNumber !== null &&
      Number(tableNumber) > 0 &&
      Number(tableNumber) !== 999 &&
      map[`num:${Number(tableNumber)}`]
    ) {
      return map[`num:${Number(tableNumber)}`];
    }
    return null;
  }

  public setTablePaymentStatus(params: {
    tableId?: string | null;
    tableNumber?: number | null;
    status: TablePaymentNoticeStatus | null;
  }) {
    this.writeTablePaymentStatus(params, params.status, true);
  }

  public clearTablePaymentStatus(params: {
    tableId?: string | null;
    tableNumber?: number | null;
  }) {
    this.writeTablePaymentStatus(params, null, true);
  }

  public removeOrder(orderId: string) {
    this.markIdsCancelled([orderId]);
    this.orders = this.orders.filter((o) => o.id !== orderId);
    this.saveState();
    this.notify();
  }

  public clearOrder(tableId: string, tableNumber?: number) {
    this.clearTableOrder(tableId, tableNumber);
  }

  public clearTableOrder(tableId: string, tableNumber?: number) {
    const removedIds: string[] = [];
    this.orders = this.orders.filter((o) => {
      if (tableId && o.table_id === tableId) {
        if (o.id) removedIds.push(o.id);
        if (o.kitchenOrderId) removedIds.push(o.kitchenOrderId);
        return false;
      }
      if (
        tableNumber !== undefined &&
        Number(tableNumber) > 0 &&
        Number(tableNumber) !== 999 &&
        Number(o.table_number) === Number(tableNumber)
      ) {
        if (o.id) removedIds.push(o.id);
        if (o.kitchenOrderId) removedIds.push(o.kitchenOrderId);
        return false;
      }
      return true;
    });
    this.markIdsCancelled(removedIds);
    this.saveState();
    this.notify();
  }

  public async cancelTableOrder(params: {
    orderId?: string | null;
    kitchenOrderId?: string | null;
    tableId?: string | null;
    tableNumber?: number | null;
  }) {
    const { orderId, kitchenOrderId, tableId, tableNumber } = params;
    const matchedIds = new Set<string>();
    if (orderId) matchedIds.add(orderId);
    if (kitchenOrderId) matchedIds.add(kitchenOrderId);

    this.orders = this.orders.filter((o) => {
      const match =
        (orderId && (o.id === orderId || o.kitchenOrderId === orderId)) ||
        (kitchenOrderId && (o.id === kitchenOrderId || o.kitchenOrderId === kitchenOrderId)) ||
        (tableId && o.table_id === tableId) ||
        (tableNumber &&
          Number(tableNumber) > 0 &&
          Number(tableNumber) !== 999 &&
          Number(o.table_number) === Number(tableNumber));
      if (match) {
        if (o.id) matchedIds.add(o.id);
        if (o.kitchenOrderId) matchedIds.add(o.kitchenOrderId);
        return false;
      }
      return true;
    });

    this.markIdsCancelled(Array.from(matchedIds));
    this.purgeLocalPendingRecords({
      clearedBeforeTs: 0,
      cancelledIds: matchedIds,
    });
    this.writeTablePaymentStatus({ tableId, tableNumber }, null, false);
    this.saveState();
    this.notify();

    // Sync cancellation/deletion to Supabase:
    // ALWAYS run UPDATE status='cancelled' FIRST because PostgREST can return { error: null }
    // when RLS silently prevents DELETE! Then also attempt DELETE.
    const uuidList = Array.from(matchedIds).filter((id) => UUID_REGEX.test(id));
    for (const uid of uuidList) {
      try {
        await supabase
          .from("orders")
          .update({ status: "cancelled", notes: "[CANCELLED_BY_CAPTAIN] [CASHIER_PAID]" })
          .eq("id", uid);
        await supabase.from("orders").delete().eq("id", uid);
      } catch {
        // ignore network error
      }
    }

    if (tableNumber && Number(tableNumber) > 0) {
      try {
        const { data: pendingRows } = await supabase
          .from("orders")
          .select("id, notes")
          .in("status", PENDING_DB_STATUSES)
          .limit(40);
        if (Array.isArray(pendingRows)) {
          for (const r of pendingRows) {
            const n = String(r.notes || "");
            if (
              n.includes(`[طاولة: ${tableNumber}]`) ||
              new RegExp(`طاولة\\s*#?${tableNumber}(?!\\d)`).test(n)
            ) {
              this.markIdsCancelled([r.id]);
              matchedIds.add(r.id);
              await supabase
                .from("orders")
                .update({ status: "cancelled", notes: "[CANCELLED_BY_CAPTAIN] [CASHIER_PAID]" })
                .eq("id", r.id);
              await supabase.from("orders").delete().eq("id", r.id);
            }
          }
        }
      } catch {
        // ignore
      }
    }

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("restocash-pending-orders-cleared", {
          detail: {
            clearedBeforeTs: this.getClearedBeforeTs(),
            cancelledIds: Array.from(matchedIds),
          },
        }),
      );
      if ("BroadcastChannel" in window) {
        try {
          const bc = new BroadcastChannel("restocash_self_orders_bc");
          bc.postMessage({
            type: "ORDER_COMPLETED_BY_CASHIER",
            payload: params,
          });
          bc.close();
        } catch {
          // ignore
        }
      }
    }
  }

  public async clearAllPendingOrders(options?: { includeCompletedLocalPosOrders?: boolean }) {
    const clearTs = Date.now();
    const existingIds: string[] = [];

    // Collect every known pending ID from tableOrdersStore, offline queue, and pos_local_orders
    this.orders.forEach((o) => {
      if (o.id) existingIds.push(o.id);
      if (o.kitchenOrderId) existingIds.push(o.kitchenOrderId);
    });
    this.getOfflineQueue().forEach((op) => {
      if (op?.id) existingIds.push(op.id);
    });
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const rawPos = localStorage.getItem(POS_LOCAL_ORDERS_KEY);
        const parsedPos = rawPos ? JSON.parse(rawPos) : [];
        if (Array.isArray(parsedPos)) {
          parsedPos.forEach((po: any) => {
            if (po?.id && (options?.includeCompletedLocalPosOrders || this.isPendingOrderStatus(po.status))) {
              existingIds.push(String(po.id));
            }
          });
        }
      } catch {
        // ignore
      }
    }

    this.markIdsCancelled(existingIds);
    this.setClearedBeforeTs(clearTs);
    this.saveOfflineQueue([]);
    this.purgeLocalPendingRecords({
      clearedBeforeTs: clearTs,
      cancelledIds: this.getCancelledIds(),
      includeCompletedLocalPosOrders: options?.includeCompletedLocalPosOrders,
      resetTablesToAvailable: true,
    });
    this.orders = [];
    this.saveState();
    this.notify();

    const broadcastPayload = {
      clearedBeforeTs: clearTs,
      cancelledIds: Array.from(this.getCancelledIds()),
      includeCompletedLocalPosOrders: Boolean(options?.includeCompletedLocalPosOrders),
    };

    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("restocash-pending-orders-cleared", {
          detail: broadcastPayload,
        }),
      );
      if ("BroadcastChannel" in window) {
        try {
          const bc = new BroadcastChannel("restocash_self_orders_bc");
          bc.postMessage({ type: "PENDING_ORDERS_CLEARED", payload: broadcastPayload });
          bc.postMessage({ type: "ORDER_COMPLETED_BY_CASHIER", payload: {} });
          bc.close();
        } catch {
          // ignore
        }
      }
    }

    // Broadcast across tabs/devices via Supabase Realtime immediately
    this.sendRealtimeBroadcast(OVEN_CHANNEL, "PENDING_ORDERS_CLEARED", broadcastPayload);
    this.sendRealtimeBroadcast(ORDERS_CHANNEL, "PENDING_ORDERS_CLEARED", broadcastPayload);

    // Permanently cancel & delete all pending rows in Supabase `orders`
    // Run UPDATE status='cancelled' FIRST (safe against RLS silent DELETE no-ops), then DELETE
    try {
      const { data: pendingRows } = await supabase
        .from("orders")
        .select("id")
        .in("status", PENDING_DB_STATUSES);

      const ids = Array.isArray(pendingRows)
        ? pendingRows.map((r) => r.id).filter(Boolean)
        : [];

      if (ids.length > 0) {
        this.markIdsCancelled(ids);
        await supabase
          .from("orders")
          .update({ status: "cancelled", notes: "[CANCELLED_BY_CAPTAIN] [CASHIER_PAID]" })
          .in("id", ids);
        await supabase.from("orders").delete().in("id", ids);
      } else {
        await supabase
          .from("orders")
          .update({ status: "cancelled", notes: "[CANCELLED_BY_CAPTAIN] [CASHIER_PAID]" })
          .in("status", PENDING_DB_STATUSES);
      }

      // Reset all non-available tables in Supabase to available
      await supabase
        .from("tables")
        .update({ status: "available" } as any)
        .neq("status", "available");

      if (typeof window !== "undefined" && ids.length > 0) {
        window.dispatchEvent(
          new CustomEvent("restocash-pending-orders-cleared", {
            detail: {
              clearedBeforeTs: clearTs,
              cancelledIds: Array.from(this.getCancelledIds()),
              includeCompletedLocalPosOrders: Boolean(options?.includeCompletedLocalPosOrders),
            },
          }),
        );
      }
    } catch {
      // ignore network error; clearedBeforeTs watermark still protects all clients & syncs when online
    }
  }

  public completeCashierOrder(params: {
    orderId?: string | null;
    kitchenOrderId?: string | null;
    tableId?: string | null;
    tableNumber?: number | null;
    keepInKitchen?: boolean;
  }) {
    const { orderId, kitchenOrderId, tableId, tableNumber, keepInKitchen } = params;
    const removedIds: string[] = [];
    if (orderId) removedIds.push(orderId);
    if (kitchenOrderId) removedIds.push(kitchenOrderId);

    let resolvedTableId = tableId || null;
    let resolvedTableNumber = tableNumber ?? null;
    let hasActiveKitchenPrep = false;

    this.orders = this.orders.filter((o) => {
      const match =
        (orderId && (o.id === orderId || o.kitchenOrderId === orderId)) ||
        (kitchenOrderId && (o.id === kitchenOrderId || o.kitchenOrderId === kitchenOrderId)) ||
        (tableId && o.table_id === tableId) ||
        (tableNumber &&
          Number(tableNumber) > 0 &&
          Number(tableNumber) !== 999 &&
          Number(o.table_number) === Number(tableNumber));
      if (match) {
        if (o.id) removedIds.push(o.id);
        if (o.kitchenOrderId) removedIds.push(o.kitchenOrderId);
        if (o.sentToKitchen && !o.kitchenCompleted) {
          hasActiveKitchenPrep = true;
        }
        if (!resolvedTableId && o.table_id) resolvedTableId = o.table_id;
        if ((!resolvedTableNumber || resolvedTableNumber === 999) && o.table_number) {
          resolvedTableNumber = o.table_number;
        }
        return false;
      }
      return true;
    });

    // Always mark as paid at cashier so Cashier & Captain never re-add it as unpaid.
    // NEVER blacklist from Oven when keepInKitchen is true (or order is still preparing in kitchen).
    this.markIdsPaidAtCashier(removedIds);
    if (keepInKitchen === false && !hasActiveKitchenPrep) {
      this.markIdsCancelled(removedIds);
    }

    this.writeTablePaymentStatus(
      { tableId: resolvedTableId, tableNumber: resolvedTableNumber },
      "paid",
      false,
    );
    this.saveState();
    this.notify();

    if (typeof window !== "undefined" && "BroadcastChannel" in window) {
      try {
        const bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.postMessage({
          type: "ORDER_COMPLETED_BY_CASHIER",
          payload: params,
        });
        bc.close();
      } catch {
        // ignore BroadcastChannel error
      }
    }
  }

  public clearAll() {
    void this.clearAllPendingOrders();
  }

  private syncCustomerHistoryTimestamps(order: TableOrder) {
    try {
      if (typeof window === "undefined" || typeof localStorage === "undefined") return;
      const raw = localStorage.getItem("customer_self_orders_history_v1");
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      let dirty = false;
      const updated = parsed.map((entry: any) => {
        if (
          entry?.id === order.id ||
          (order.kitchenOrderId && entry?.id === order.kitchenOrderId)
        ) {
          dirty = true;
          const nextStatus = order.delivered_at
            ? "served"
            : order.ready_at || order.kitchenCompleted
              ? "ready"
              : order.sentToKitchen
                ? "preparing"
                : entry.status;
          return {
            ...entry,
            status: nextStatus,
            submitted_at: entry.submitted_at || order.submitted_at || entry.created_at,
            captain_confirmed_at: entry.captain_confirmed_at || order.captain_confirmed_at || null,
            kitchen_started_at: entry.kitchen_started_at || order.kitchen_started_at || null,
            ready_at: entry.ready_at || order.ready_at || null,
            delivered_at: entry.delivered_at || order.delivered_at || null,
          };
        }
        return entry;
      });
      if (dirty) {
        localStorage.setItem("customer_self_orders_history_v1", JSON.stringify(updated));
        window.dispatchEvent(new Event("customer_self_orders_updated"));
      }
    } catch {
      // ignore localStorage error
    }
  }

  public markKitchenCompletedByTableId(
    tableId?: string | null,
    tableNumber?: number | null,
    orderId?: string | null,
  ) {
    let changed = false;
    const now = new Date().toISOString();
    const nextOrders = this.orders.map((o) => {
      const matched =
        (tableId && o.table_id === tableId) ||
        (tableNumber &&
          Number(tableNumber) > 0 &&
          Number(tableNumber) !== 999 &&
          Number(o.table_number) === Number(tableNumber)) ||
        (orderId && (o.id === orderId || o.kitchenOrderId === orderId));
      if (matched && o.sentToKitchen && !o.kitchenCompleted) {
        changed = true;
        const updated: TableOrder = {
          ...o,
          kitchenCompleted: true,
          ready_at: o.ready_at || now,
          updated_at: now,
        };
        this.syncCustomerHistoryTimestamps(updated);
        return updated;
      }
      return o;
    });
    if (changed) {
      this.orders = nextOrders;
      this.saveState();
      this.notify();
    }
  }

  public markDeliveredByOrderOrTable(params: {
    orderId?: string | null;
    tableId?: string | null;
    tableNumber?: number | null;
  }) {
    const now = new Date().toISOString();
    let changed = false;
    const nextOrders = this.orders.map((o) => {
      const matched =
        (params.orderId && (o.id === params.orderId || o.kitchenOrderId === params.orderId)) ||
        (params.tableId && o.table_id === params.tableId) ||
        (params.tableNumber &&
          Number(params.tableNumber) > 0 &&
          Number(params.tableNumber) !== 999 &&
          Number(o.table_number) === Number(params.tableNumber));
      if (matched) {
        changed = true;
        const updated: TableOrder = {
          ...o,
          delivered_at: o.delivered_at || now,
          ready_at: o.ready_at || now,
          kitchenCompleted: true,
          updated_at: now,
        };
        this.syncCustomerHistoryTimestamps(updated);
        return updated;
      }
      return o;
    });
    if (changed) {
      this.orders = nextOrders;
      this.saveState();
      this.notify();
    }
  }
}

export const tableOrdersStore = new TableOrdersStore();
