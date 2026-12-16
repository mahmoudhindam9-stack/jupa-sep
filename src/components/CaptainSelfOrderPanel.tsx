// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tableOrdersStore } from "@/shared/services/tableOrdersStore";
import { resolveOrderCurrencySnapshot, formatOrderAmount } from "@/shared/utils/productOptions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useSettings } from "@/hooks/use-settings";
import { translateToEnglish } from "@/shared/services/translationService";
import { playCaptainAlertSound } from "@/shared/utils/captainAlertSound";
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  Coins,
  MapPin,
  Send,
  Volume2,
  VolumeX,
  XCircle,
  UtensilsCrossed,
  Clock,
  Receipt,
  RefreshCw,
} from "lucide-react";

export interface TableAssistanceAlert {
  id: string;
  table_id: string;
  table_number: number | string;
  table_name?: string;
  zone?: string;
  request_type: "call_captain" | "request_bill";
  customer_name?: string;
  notes?: string;
  created_at: string;
}

const ASSISTANCE_STORAGE_KEY = "restocash_captain_assistance_alerts_v1";

function loadAssistanceAlerts(): TableAssistanceAlert[] {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(ASSISTANCE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAssistanceAlerts(alerts: TableAssistanceAlert[]) {
  try {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return;
    localStorage.setItem(ASSISTANCE_STORAGE_KEY, JSON.stringify(alerts.slice(0, 30)));
  } catch {
    // ignore storage errors
  }
}

export function playCaptainNotificationSound(isUrgent = false) {
  playCaptainAlertSound(isUrgent ? "call_captain" : "new_order");
}

export function parseSelfOrderMetadata(order: any, lang: "ar" | "en" = "ar") {
  const isEn = lang === "en";
  const notesStr = String(order?.notes || "");
  const firstItemMeta = Array.isArray(order?.items) ? order.items[0]?.meta : null;

  const tableMatch = notesStr.match(/\[طاولة:\s*([^\]]+)\]/);
  const zoneMatch = notesStr.match(/\[المكان:\s*([^\]]+)\]/);
  const customerMatch = notesStr.match(/\[العميل:\s*([^\]]+)\]/);

  const rawTableId = String(order?.table_id || firstItemMeta?.table_id || "");
  const strippedNum = rawTableId.replace(/^tbl-/, "").replace(/^tbl_local_/, "");
  const tableNumber =
    order?.table_number ||
    firstItemMeta?.table_number ||
    (tableMatch ? tableMatch[1].trim() : "") ||
    (/^\d+$/.test(strippedNum) ? strippedNum : "");

  const rawTableName =
    order?.table_name ||
    firstItemMeta?.table_name ||
    (tableNumber && tableNumber !== "999"
      ? isEn
        ? `Table ${tableNumber}`
        : `طاولة ${tableNumber}`
      : isEn
        ? "General / Takeaway Order"
        : "طلب عام / سفري");
  const tableName = isEn ? translateToEnglish(rawTableName) : rawTableName;

  const rawZone =
    order?.zone ||
    firstItemMeta?.zone ||
    (zoneMatch ? zoneMatch[1].trim() : "");
  const zone = isEn && rawZone ? translateToEnglish(rawZone) : rawZone;

  const customerName =
    order?.customer_name ||
    firstItemMeta?.customer_name ||
    (customerMatch ? customerMatch[1].trim() : "");

  const rawCleanNotes = notesStr
    .replace(/\[SELF_ORDER_PENDING_CAPTAIN\]/g, "")
    .replace(/\[SELF_ORDER_ACTIVE\]/g, "")
    .replace(/\[SENT_TO_KITCHEN\]/g, "")
    .replace(/\[SENT_TO_CASHIER\]/g, "")
    .replace(/\[CASHIER_PAID\]/g, "")
    .replace(/\[TABLE_ASSISTANCE_CALL\]/g, "")
    .replace(/\[طاولة:[^\]]+\]/g, "")
    .replace(/\[المكان:[^\]]+\]/g, "")
    .replace(/\[العميل:[^\]]+\]/g, "")
    .trim();
  const cleanNotes = isEn
    ? rawCleanNotes
      ? translateToEnglish(rawCleanNotes)
      : "Self-order via Customer QR"
    : rawCleanNotes || "طلب ذاتي عبر باركود العميل";

  const rawLoc = [tableName, zone].filter(Boolean).join(" — ");
  const locationDisplay = rawLoc || (isEn ? "General Table" : "طاولة عامة");

  const sentToKitchen =
    Boolean(order?.sentToKitchen) ||
    notesStr.includes("[SENT_TO_KITCHEN]") ||
    order?.status === "preparing";

  const sentToCashier =
    Boolean(order?.sentToCashier) ||
    notesStr.includes("[SENT_TO_CASHIER]") ||
    order?.status === "sent_to_cashier";

  return {
    tableId:
      rawTableId ||
      (tableNumber && tableNumber !== "سفري" ? `tbl-${tableNumber}` : "tbl-999"),
    tableNumber: Number(tableNumber) || 999,
    tableName,
    zone,
    customerName,
    cleanNotes,
    locationDisplay,
    sentToKitchen,
    sentToCashier,
  };
}

export function CaptainSelfOrderPanel({
  onOpenTableOrder,
}: {
  onOpenTableOrder?: (tableId: string, tableNumber: number, tableName: string) => void;
}) {
  const { lang } = useSettings();
  const isAr = lang !== "en";
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [currency, setCurrency] = useState<Record<string, string>>({});
  const [rate, setRate] = useState<Record<string, any>>({});
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [assistanceAlerts, setAssistanceAlerts] = useState<TableAssistanceAlert[]>(() =>
    loadAssistanceAlerts(),
  );
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const initialLoadDoneRef = useRef<boolean>(false);

  const ordersQuery = useQuery({
    queryKey: ["captain-self-orders"],
    queryFn: async () => {
      let dbOrders: any[] = [];
      let dbAlerts: TableAssistanceAlert[] = [];

      try {
        const { data, error } = await supabase
          .from("orders")
          .select(
            "id,order_number,table_id,total,subtotal,tax,status,items,notes,order_type,created_at,pricing_currency,payment_currency,payment_exchange_rate,payment_amount,customer_tracking_token",
          )
          .in("status", ["pending", "preparing", "ready", "pending_captain", "STATUS_PENDING_CAPTAIN"])
          .order("created_at", { ascending: false })
          .limit(50);

        if (!error && Array.isArray(data)) {
          for (const row of data) {
            const notesStr = String(row.notes || "");
            if (
              notesStr.includes("[CASHIER_PAID]") ||
              row.status === "served" ||
              row.status === "cancelled"
            ) {
              continue;
            }
            const firstItem = Array.isArray(row.items) ? row.items[0] : null;
            if (notesStr.includes("[TABLE_ASSISTANCE_CALL]") || firstItem?.is_assistance_call) {
              const meta = parseSelfOrderMetadata(row, lang);
              dbAlerts.push({
                id: row.id,
                table_id: meta.tableId,
                table_number: meta.tableNumber === 999 ? "General" : meta.tableNumber,
                table_name: meta.tableName,
                zone: meta.zone,
                request_type:
                  firstItem?.request_type ||
                  (notesStr.includes("الفاتورة") ? "request_bill" : "call_captain"),
                customer_name: meta.customerName,
                notes: meta.cleanNotes,
                created_at: row.created_at,
              });
            } else if (
              row.status === "pending_captain" ||
              row.status === "STATUS_PENDING_CAPTAIN" ||
              Boolean(row.customer_tracking_token) ||
              notesStr.includes("[SELF_ORDER_PENDING_CAPTAIN]") ||
              notesStr.includes("[SELF_ORDER_ACTIVE]")
            ) {
              dbOrders.push(row);
            }
          }
        }
      } catch (err) {
        console.warn("Could not query captain self-orders from Supabase:", err);
      }

      if (dbAlerts.length > 0) {
        setAssistanceAlerts((prev) => {
          const byId = new Map<string, TableAssistanceAlert>();
          for (const a of [...dbAlerts, ...prev]) {
            byId.set(a.id, a);
          }
          const merged = Array.from(byId.values());
          saveAssistanceAlerts(merged);
          return merged;
        });
      }

      // Merge any local self-orders that haven't been completed/paid at Cashier yet
      const allLocalOrders = tableOrdersStore.getAllOrders();
      const localById = new Map(allLocalOrders.map((lo) => [lo.id, lo]));
      const localSelfOrders = allLocalOrders.filter(
        (o) => o.is_self_order && o.status !== "completed" && o.status !== "cancelled",
      );

      const byId = new Map<string, any>();
      for (const ord of dbOrders) {
        const localMatch = localById.get(ord.id);
        byId.set(ord.id, {
          ...ord,
          sentToKitchen:
            Boolean(localMatch?.sentToKitchen) ||
            String(ord.notes || "").includes("[SENT_TO_KITCHEN]") ||
            ord.status === "preparing",
          sentToCashier:
            Boolean(localMatch?.sentToCashier) ||
            localMatch?.status === "sent_to_cashier" ||
            localMatch?.status === "in_checkout" ||
            String(ord.notes || "").includes("[SENT_TO_CASHIER]"),
        });
      }
      for (const localOrd of localSelfOrders) {
        if (!byId.has(localOrd.id)) {
          const snap = resolveOrderCurrencySnapshot(localOrd, "USD");
          byId.set(localOrd.id, {
            ...localOrd,
            sentToKitchen: Boolean(localOrd.sentToKitchen),
            sentToCashier:
              Boolean(localOrd.sentToCashier) ||
              localOrd.status === "sent_to_cashier" ||
              localOrd.status === "in_checkout",
            pricing_currency: snap.pricingCurrency,
            payment_currency: snap.paymentCurrency,
            payment_exchange_rate: snap.paymentExchangeRate,
            payment_amount: snap.paymentAmount,
          });
        }
      }

      return Array.from(byId.values()).sort(
        (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
      );
    },
    refetchInterval: 15_000,
  });

  const orders = ordersQuery.data || [];

  // Notify Captain on newly arrived QR orders (only once per order ID, and only if not already processed)
  useEffect(() => {
    if (!ordersQuery.isSuccess) return;

    if (!initialLoadDoneRef.current) {
      orders.forEach((o) => seenOrderIdsRef.current.add(o.id));
      assistanceAlerts.forEach((a) => seenAlertIdsRef.current.add(a.id));
      initialLoadDoneRef.current = true;
      return;
    }

    const existingLocalOrders = tableOrdersStore.getAllOrders();

    for (const ord of orders) {
      if (!seenOrderIdsRef.current.has(ord.id)) {
        seenOrderIdsRef.current.add(ord.id);
        const meta = parseSelfOrderMetadata(ord, lang);
        const alreadyInLocal = existingLocalOrders.find((lo) => lo.id === ord.id);

        if (!alreadyInLocal) {
          const snap = resolveOrderCurrencySnapshot(ord, "USD");
          tableOrdersStore.saveOrder({
            id: ord.id,
            kitchenOrderId: ord.id,
            table_id: meta.tableId,
            table_number: meta.tableNumber,
            table_name: meta.locationDisplay,
            items: (ord.items || []).map((line: any, idx: number) => ({
              ...line,
              item: line?.item || {
                id: line?.menu_item_id || line?.id || `item-${idx}`,
                name_ar: line?.name_ar || line?.name || "صنف",
                name_en: line?.name_en,
                price: Number(line?.price ?? 0),
                category_id: line?.category_id || "all",
                image_url: line?.image_url || null,
                requires_oven: Boolean(line?.requires_oven),
              },
              quantity: Number(line?.quantity ?? 1),
              notes: line?.notes || line?.note || "",
              selectedAdditions: line?.selectedAdditions || [],
            })),
            order_type: ord.order_type || "dine_in",
            notes: ord.notes || meta.cleanNotes,
            selectedAdditions: [],
            subtotal: Number(ord.subtotal ?? ord.total ?? 0),
            tax: Number(ord.tax ?? 0),
            total: Number(ord.total ?? 0),
            pricing_currency: snap.pricingCurrency,
            payment_currency: snap.paymentCurrency,
            payment_exchange_rate: snap.paymentExchangeRate,
            payment_amount: snap.paymentAmount,
            status: meta.sentToCashier ? "sent_to_cashier" : "draft",
            sentToKitchen: meta.sentToKitchen,
            sentToCashier: meta.sentToCashier,
            is_self_order: true,
          });
        }

        if (!meta.sentToKitchen && !meta.sentToCashier) {
          if (soundEnabled) {
            playCaptainNotificationSound(false);
          }

          const snap = resolveOrderCurrencySnapshot(ord, "USD");
          const itemCnt = Array.isArray(ord.items) ? ord.items.length : 0;
          toast({
            title: isAr
              ? `🔔 طلب عميل جديد — ${meta.locationDisplay}`
              : `🔔 New Customer Order — ${meta.locationDisplay}`,
            description: isAr
              ? `إجمالي الطلب: ${formatOrderAmount(Number(ord.total || 0), snap.paymentCurrency, snap.paymentExchangeRate, "ar")} (${itemCnt} أصناف)`
              : `Order Total: ${formatOrderAmount(Number(ord.total || 0), snap.paymentCurrency, snap.paymentExchangeRate, "en")} (${itemCnt} items)`,
          });
        }
      }
    }

    for (const alertItem of assistanceAlerts) {
      if (!seenAlertIdsRef.current.has(alertItem.id)) {
        seenAlertIdsRef.current.add(alertItem.id);
        if (soundEnabled) {
          playCaptainNotificationSound(true);
        }
        const rawTblLabel =
          alertItem.table_name ||
          (isAr ? `طاولة ${alertItem.table_number}` : `Table ${alertItem.table_number}`);
        const displayTblLabel = isAr ? rawTblLabel : translateToEnglish(rawTblLabel);
        const displayZone = alertItem.zone
          ? isAr
            ? alertItem.zone
            : translateToEnglish(alertItem.zone)
          : "";
        const loc = [displayTblLabel, displayZone].filter(Boolean).join(" — ");
        const alertNote = alertItem.notes
          ? isAr
            ? alertItem.notes
            : translateToEnglish(alertItem.notes)
          : "";
        toast({
          title:
            alertItem.request_type === "request_bill"
              ? isAr
                ? `🧾 طلب الفاتورة — ${loc}`
                : `🧾 Bill Request — ${loc}`
              : isAr
                ? `🙋‍♂️ استدعاء الكابتن — ${loc}`
                : `🙋‍♂️ Captain Call — ${loc}`,
          description:
            alertNote ||
            (isAr ? "العميل يطلب المساعدة على الطاولة الآن." : "Customer is requesting assistance at the table."),
        });
      }
    }
  }, [orders, assistanceAlerts, ordersQuery.isSuccess, soundEnabled, toast, isAr, lang]);

  useEffect(() => {
    const ch = supabase
      .channel("captain-self-orders-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
      })
      .subscribe();

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("restocash_self_orders_bc");
      bc.onmessage = (ev) => {
        const msg = ev.data;
        if (
          msg?.type === "NEW_ORDER" ||
          msg?.type === "ORDER_COMPLETED_BY_CASHIER" ||
          msg?.type === "ORDER_SENT_TO_CASHIER"
        ) {
          queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
        } else if (msg?.type === "TABLE_ASSISTANCE_REQUEST" && msg.payload) {
          setAssistanceAlerts((prev) => {
            if (prev.some((a) => a.id === msg.payload.id)) return prev;
            const next = [msg.payload, ...prev];
            saveAssistanceAlerts(next);
            return next;
          });
        }
      };
    }

    const handleStorage = () => {
      setAssistanceAlerts(loadAssistanceAlerts());
      queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
    };

    const unsubStore = tableOrdersStore.subscribe(() => {
      queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
    });

    if (typeof window !== "undefined") {
      window.addEventListener("storage", handleStorage);
      window.addEventListener("captain-assistance-updated", handleStorage);
    }

    return () => {
      supabase.removeChannel(ch);
      bc?.close();
      unsubStore();
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", handleStorage);
        window.removeEventListener("captain-assistance-updated", handleStorage);
      }
    };
  }, [queryClient]);

  const dismissAssistanceAlert = async (id: string) => {
    setAssistanceAlerts((prev) => {
      const next = prev.filter((a) => a.id !== id);
      saveAssistanceAlerts(next);
      return next;
    });
    try {
      await supabase.from("orders").delete().eq("id", id);
    } catch {
      // ignore if local-only alert
    }
    queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
  };

  const buildUpdatedSelfOrderNotes = (
    order: any,
    flags: { sentToKitchen: boolean; sentToCashier: boolean },
  ) => {
    const meta = parseSelfOrderMetadata(order);
    const tags = ["[SELF_ORDER_ACTIVE]"];
    if (flags.sentToKitchen) tags.push("[SENT_TO_KITCHEN]");
    if (flags.sentToCashier) tags.push("[SENT_TO_CASHIER]");
    tags.push(`[طاولة: ${meta.tableNumber === 999 ? "سفري" : meta.tableNumber}]`);
    if (meta.zone) tags.push(`[المكان: ${meta.zone}]`);
    if (meta.customerName) tags.push(`[العميل: ${meta.customerName}]`);
    if (meta.cleanNotes) tags.push(meta.cleanNotes);
    return tags.join(" ");
  };

  const normalizeItemsForCart = (rawItems: any[]) => {
    return (Array.isArray(rawItems) ? rawItems : []).map((line: any, idx: number) => ({
      ...line,
      item: line?.item || {
        id: line?.menu_item_id || line?.id || `item-${idx}`,
        name_ar: line?.name_ar || line?.name || "صنف",
        price: Number(line?.price ?? 0),
        category_id: line?.category_id || "all",
        image_url: line?.image_url || null,
        requires_oven: Boolean(line?.requires_oven),
      },
      quantity: Number(line?.quantity ?? 1),
      notes: line?.notes || line?.note || "",
      selectedAdditions: line?.selectedAdditions || [],
    }));
  };

  // Button 1: Send ONLY to Kitchen (without sending to Cashier yet, and never creating a duplicate row)
  const sendOrderToKitchenOnly = async (order: any) => {
    const meta = parseSelfOrderMetadata(order, lang);
    seenOrderIdsRef.current.add(order.id);

    const existingLocal = tableOrdersStore
      .getAllOrders()
      .find((o) => o.id === order.id || o.table_id === meta.tableId);
    const alreadySentToCashier =
      Boolean(order.sentToCashier) ||
      meta.sentToCashier ||
      existingLocal?.status === "sent_to_cashier" ||
      Boolean(existingLocal?.sentToCashier);

    const updatedNotes = buildUpdatedSelfOrderNotes(order, {
      sentToKitchen: true,
      sentToCashier: alreadySentToCashier,
    });

    const baseSnap = resolveOrderCurrencySnapshot(order, "USD");
    const chosenCurrency = currency[order.id] || baseSnap.paymentCurrency;
    const rawChosenRate = rate[order.id] ?? baseSnap.paymentExchangeRate;
    const chosenRate = chosenCurrency === "USD" ? 1 : Number(rawChosenRate) > 0 ? Number(rawChosenRate) : 1;
    const chosenAmount = Number((Number(order.total ?? 0) * chosenRate).toFixed(2));

    try {
      await supabase
        .from("orders")
        .update({
          status: "preparing",
          notes: updatedNotes,
          pricing_currency: "USD",
          payment_currency: chosenCurrency,
          payment_exchange_rate: chosenRate,
          payment_amount: chosenAmount,
        })
        .eq("id", order.id);
    } catch (e) {
      console.warn("Supabase kitchen status update warning:", e);
    }

    tableOrdersStore.saveOrder({
      id: order.id,
      kitchenOrderId: order.id,
      table_id: meta.tableId,
      table_number: meta.tableNumber,
      table_name: meta.locationDisplay,
      items: normalizeItemsForCart(order.items),
      order_type: order.order_type || "dine_in",
      notes: updatedNotes,
      selectedAdditions: [],
      subtotal: Number(order.subtotal ?? order.total ?? 0),
      tax: Number(order.tax ?? 0),
      total: Number(order.total ?? 0),
      pricing_currency: "USD",
      payment_currency: chosenCurrency,
      payment_exchange_rate: chosenRate,
      payment_amount: chosenAmount,
      status: alreadySentToCashier ? "sent_to_cashier" : "draft",
      sentToKitchen: true,
      sentToCashier: alreadySentToCashier,
      kitchenCompleted: false,
      is_self_order: true,
    });

    queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
    toast({
      title: isAr ? "تم الإرسال إلى المطبخ 👨‍🍳" : "Sent to Kitchen 👨‍🍳",
      description: isAr
        ? `تم إرسال طلب (${meta.locationDisplay}) إلى شاشة المطبخ والفرن للتجهيز.`
        : `Order (${meta.locationDisplay}) sent to Kitchen & Oven screen.`,
    });
  };

  // Button 2: Send ONLY to Cashier (and keep visible until Cashier completes payment & receives cash)
  const sendOrderToCashierOnly = async (order: any) => {
    const meta = parseSelfOrderMetadata(order, lang);
    seenOrderIdsRef.current.add(order.id);

    const existingLocal = tableOrdersStore
      .getAllOrders()
      .find((o) => o.id === order.id || o.table_id === meta.tableId);
    const alreadySentToKitchen =
      Boolean(order.sentToKitchen) ||
      meta.sentToKitchen ||
      Boolean(existingLocal?.sentToKitchen);

    const updatedNotes = buildUpdatedSelfOrderNotes(order, {
      sentToKitchen: alreadySentToKitchen,
      sentToCashier: true,
    });

    const baseSnap = resolveOrderCurrencySnapshot(order, "USD");
    const chosenCurrency = currency[order.id] || baseSnap.paymentCurrency;
    const rawChosenRate = rate[order.id] ?? baseSnap.paymentExchangeRate;
    const chosenRate = chosenCurrency === "USD" ? 1 : Number(rawChosenRate) > 0 ? Number(rawChosenRate) : 1;
    const chosenAmount = Number((Number(order.total ?? 0) * chosenRate).toFixed(2));

    try {
      await supabase
        .from("orders")
        .update({
          notes: updatedNotes,
          pricing_currency: "USD",
          payment_currency: chosenCurrency,
          payment_exchange_rate: chosenRate,
          payment_amount: chosenAmount,
        })
        .eq("id", order.id);
    } catch (e) {
      console.warn("Supabase cashier status update warning:", e);
    }

    tableOrdersStore.saveOrder({
      id: order.id,
      kitchenOrderId: order.id,
      table_id: meta.tableId,
      table_number: meta.tableNumber,
      table_name: meta.locationDisplay,
      items: normalizeItemsForCart(order.items),
      order_type: order.order_type || "dine_in",
      notes: updatedNotes,
      selectedAdditions: [],
      subtotal: Number(order.subtotal ?? order.total ?? 0),
      tax: Number(order.tax ?? 0),
      total: Number(order.total ?? 0),
      pricing_currency: "USD",
      payment_currency: chosenCurrency,
      payment_exchange_rate: chosenRate,
      payment_amount: chosenAmount,
      status: "sent_to_cashier",
      sentToKitchen: alreadySentToKitchen,
      sentToCashier: true,
      kitchenCompleted: Boolean(existingLocal?.kitchenCompleted),
      is_self_order: true,
    });

    if (typeof BroadcastChannel !== "undefined") {
      try {
        const bc = new BroadcastChannel("restocash_self_orders_bc");
        bc.postMessage({ type: "ORDER_SENT_TO_CASHIER", payload: { id: order.id } });
        bc.close();
      } catch {
        // ignore BroadcastChannel error
      }
    }

    queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
    toast({
      title: isAr ? "تم الإرسال إلى الكاشير 💰" : "Sent to Cashier 💰",
      description: isAr
        ? `تم تحويل طلب (${meta.locationDisplay}) إلى الكاشير، وسيختفي تلقائياً فور إنهاء الطلب واستلام النقدية.`
        : `Order (${meta.locationDisplay}) forwarded to Cashier and will clear once paid.`,
    });
  };

  const rejectSelfOrder = async (order: any) => {
    try {
      await supabase.from("orders").update({ status: "cancelled" }).eq("id", order.id);
    } catch (e) {
      console.warn("Failed to cancel order in Supabase:", e);
    }
    tableOrdersStore.removeOrder(order.id);
    queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] });
    toast({
      title: isAr ? "تم إلغاء الطلب الذاتي" : "Self-order cancelled",
      variant: "destructive",
    });
  };

  return (
    <section className="max-w-7xl mx-auto w-full px-4 mt-3 space-y-3" dir={isAr ? "rtl" : "ltr"}>
      {/* Compact Live Monitor Bar when no orders are waiting */}
      {orders.length === 0 && assistanceAlerts.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <BellRing size={15} className="text-indigo-600" />
            <span>
              {isAr
                ? "مستقبل طلبات العملاء الذاتية (QR) وتنبيهات الطاولات نشط هنا في شاشة الكابتن"
                : "Customer QR Self-Orders & Table Alerts receiver active here"}
            </span>
            <span className="text-slate-400">·</span>
            <span className="text-emerald-700 font-semibold">
              {isAr ? "لا توجد طلبات معلقة حالياً" : "No pending orders"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                playCaptainNotificationSound(false);
                toast({
                  title: isAr
                    ? "🔔 تجربة جرس إشعارات الكابتن"
                    : "🔔 Captain Alert Bell Test",
                  description: isAr
                    ? "التنبيه الصوتي يعمل بنجاح وسيصدر تلقائياً فور وصول أي طلب من العميل."
                    : "Audio alert is working and will ring automatically when a customer order arrives.",
                });
              }}
              className="h-7 text-[11px] font-bold gap-1"
            >
              <Volume2 size={13} className="text-indigo-600" />
              {isAr ? "تجربة الجرس" : "Test Bell"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => queryClient.invalidateQueries({ queryKey: ["captain-self-orders"] })}
              className="h-7 text-[11px] font-bold gap-1"
            >
              <RefreshCw size={12} />
              {isAr ? "تحديث" : "Refresh"}
            </Button>
          </div>
        </div>
      )}

      {/* 1. Live Table Assistance Alerts (Call Captain / Request Bill) */}
      {assistanceAlerts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <BellRing size={18} className="text-amber-700 animate-bounce" />
              <h2 className="font-black text-sm sm:text-base text-amber-950">
                {isAr
                  ? `تنبيهات الطاولات المباشرة (${assistanceAlerts.length})`
                  : `Live Table Alerts (${assistanceAlerts.length})`}
              </h2>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {assistanceAlerts.map((alert) => {
              const rawTblName =
                alert.table_name ||
                (isAr ? `طاولة ${alert.table_number}` : `Table ${alert.table_number}`);
              const displayTbl = isAr ? rawTblName : translateToEnglish(rawTblName);
              const displayZone = alert.zone
                ? isAr
                  ? alert.zone
                  : translateToEnglish(alert.zone)
                : "";
              const loc = [displayTbl, displayZone].filter(Boolean).join(" — ");
              const alertNotes = alert.notes
                ? isAr
                  ? alert.notes
                  : translateToEnglish(alert.notes)
                : "";
              return (
                <div
                  key={alert.id}
                  className="bg-white border border-amber-200 rounded-xl p-3 flex items-center justify-between gap-3 shadow-2xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm text-slate-900">
                        {alert.request_type === "request_bill"
                          ? isAr
                            ? "🧾 طلب الحساب / الفاتورة"
                            : "🧾 Bill / Check Request"
                          : isAr
                            ? "🙋‍♂️ استدعاء الكابتن للطاولة"
                            : "🙋‍♂️ Table Calling Captain"}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                      <MapPin size={13} />
                      <span>
                        {isAr ? "المكان:" : "Location:"} {loc}
                      </span>
                    </div>
                    {alertNotes && (
                      <div className="text-xs text-slate-600">{alertNotes}</div>
                    )}
                  </div>
                  <Button
                    size="sm"
                    onClick={() => dismissAssistanceAlert(alert.id)}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold h-8 text-xs shrink-0 gap-1"
                  >
                    <CheckCircle2 size={14} />
                    {isAr ? "تمت الاستجابة" : "Responded"}
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Incoming QR Self-Orders Panel */}
      {orders.length > 0 && (
        <div className="rounded-3xl border border-indigo-200 bg-indigo-50/70 p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <BellRing size={18} className="text-indigo-700" />
                <h2 className="font-black text-lg text-indigo-950">
                  {isAr ? "طلبات العملاء الذاتية عبر الباركود (QR)" : "Customer QR Self-Orders"}
                </h2>
                <span className="text-xs font-black text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-lg tabular-nums">
                  {isAr ? `${orders.length} طلب نشط` : `${orders.length} active`}
                </span>
              </div>
              <p className="text-xs text-indigo-700 mt-1">
                {isAr
                  ? "يمكنك إرسال الطلب للمطبخ للتجهيز أو للكاشير للتحصيل بشكل منفصل، وسيختفي الطلب تلقائياً بعد إنهاء الكاشير للطلب واستلام النقدية."
                  : "Send orders separately to Kitchen for preparation or Cashier for checkout. They clear automatically once paid."}
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSoundEnabled((s) => !s)}
              className="h-8 text-xs font-bold gap-1.5 bg-white"
            >
              {soundEnabled ? (
                <>
                  <Volume2 size={14} className="text-emerald-600" />
                  <span>{isAr ? "التنبيه الصوتي مفعّل" : "Sound Alerts On"}</span>
                </>
              ) : (
                <>
                  <VolumeX size={14} className="text-slate-400" />
                  <span>{isAr ? "التنبيه الصوتي مكتوم" : "Sound Alerts Muted"}</span>
                </>
              )}
            </Button>
          </div>

          <div className="space-y-3">
            {orders.map((order) => {
              const snap = resolveOrderCurrencySnapshot(order, "USD");
              const selected = currency[order.id] || snap.paymentCurrency;
              const selectedRateVal =
                rate[order.id] ?? (selected === snap.paymentCurrency ? snap.paymentExchangeRate : 1);
              const meta = parseSelfOrderMetadata(order, lang);
              const isSentToKitchen = Boolean(order.sentToKitchen) || meta.sentToKitchen;
              const isSentToCashier = Boolean(order.sentToCashier) || meta.sentToCashier;
              const shortNo =
                order.order_number || String(order.id || "").replace(/^ord_/, "").slice(0, 8);
              const createdTime = order.created_at
                ? new Date(order.created_at).toLocaleTimeString(isAr ? "ar-EG" : "en-US", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "";

              return (
                <div
                  key={order.id}
                  className="bg-white border border-indigo-100 rounded-2xl p-4 shadow-2xs space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-base text-slate-900 tabular-nums">
                          {isAr ? `طلب #${shortNo}` : `Order #${shortNo}`}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="inline-flex items-center gap-1 text-xs font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                          <MapPin size={13} className="text-emerald-600" />
                          {isAr ? "المكان:" : "Location:"} {meta.locationDisplay}
                        </span>
                        {isSentToKitchen && (
                          <span className="inline-flex items-center gap-1 text-xs font-black text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                            <ChefHat size={13} className="text-amber-600" />
                            {isAr ? "في المطبخ 👨‍🍳" : "In Kitchen 👨‍🍳"}
                          </span>
                        )}
                        {isSentToCashier && (
                          <span className="inline-flex items-center gap-1 text-xs font-black text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
                            <Send size={12} className="text-indigo-600" />
                            {isAr ? "مرسل للكاشير (في انتظار الدفع) 💰" : "Sent to Cashier (Awaiting Payment) 💰"}
                          </span>
                        )}
                        {createdTime && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 tabular-nums">
                              <Clock size={12} />
                              {createdTime}
                            </span>
                          </>
                        )}
                      </div>

                      {meta.customerName && (
                        <div className="text-xs font-bold text-slate-700">
                          {isAr ? "العميل:" : "Customer:"} {meta.customerName}
                        </div>
                      )}
                      {meta.cleanNotes && (
                        <div className="text-xs text-slate-600">{meta.cleanNotes}</div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
                        <Coins size={13} className="text-slate-500" />
                        <select
                          value={selected}
                          onChange={(e) =>
                            setCurrency((s) => ({ ...s, [order.id]: e.target.value }))
                          }
                          className="h-7 bg-transparent text-xs font-bold focus:outline-none"
                        >
                          <option value="USD">USD</option>
                          <option value="EGP">EGP</option>
                          <option value="SSP">SSP</option>
                          <option value="SAR">SAR</option>
                          <option value="AED">AED</option>
                          <option value="EUR">EUR</option>
                        </select>
                        {selected !== "USD" && (
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-bold text-slate-500">
                              1 USD =
                            </span>
                            <Input
                              type="number"
                              min="0.0001"
                              step="0.0001"
                              value={selectedRateVal}
                              onChange={(e) =>
                                setRate((s) => ({ ...s, [order.id]: e.target.value }))
                              }
                              className="w-20 h-7 text-center text-xs font-bold"
                            />
                          </div>
                        )}
                      </div>

                      {/* Separate Button 1: Send to Kitchen */}
                      <Button
                        size="sm"
                        disabled={isSentToKitchen}
                        onClick={() => sendOrderToKitchenOnly(order)}
                        className={
                          isSentToKitchen
                            ? "h-9 bg-amber-100 text-amber-900 border border-amber-300 font-bold gap-1.5 text-xs opacity-95 cursor-default"
                            : "h-9 bg-amber-600 hover:bg-amber-700 text-white font-bold gap-1.5 text-xs shadow-2xs"
                        }
                      >
                        <ChefHat size={14} />
                        {isSentToKitchen
                          ? isAr
                            ? "تم الإرسال للمطبخ ✓"
                            : "Sent to Kitchen ✓"
                          : isAr
                            ? "إرسال للمطبخ"
                            : "Send to Kitchen"}
                      </Button>

                      {/* Separate Button 2: Send to Cashier */}
                      <Button
                        size="sm"
                        disabled={isSentToCashier}
                        onClick={() => sendOrderToCashierOnly(order)}
                        className={
                          isSentToCashier
                            ? "h-9 bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold gap-1.5 text-xs opacity-95 cursor-default"
                            : "h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-1.5 text-xs shadow-2xs"
                        }
                      >
                        <Send size={13} />
                        {isSentToCashier
                          ? isAr
                            ? "أُرسل للكاشير (بانتظار الدفع) ✓"
                            : "Sent to Cashier (Unpaid) ✓"
                          : isAr
                            ? "إرسال للكاشير"
                            : "Send to Cashier"}
                      </Button>

                      {onOpenTableOrder && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onOpenTableOrder(meta.tableId, meta.tableNumber, meta.tableName)
                          }
                          className="h-9 font-bold gap-1 text-xs"
                        >
                          <Receipt size={13} />
                          {isAr ? "فتح الطاولة" : "Open Table"}
                        </Button>
                      )}

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => rejectSelfOrder(order)}
                        className="h-9 text-rose-600 hover:text-rose-700 hover:bg-rose-50 font-bold gap-1 text-xs"
                      >
                        <XCircle size={14} />
                        {isAr ? "رفض" : "Reject"}
                      </Button>
                    </div>
                  </div>

                  {/* Ordered Items Breakdown */}
                  {Array.isArray(order.items) && order.items.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <div className="flex flex-wrap gap-2">
                        {order.items.map((line: any, idx: number) => {
                          const rawNameAr = line?.item?.name_ar || line?.name_ar || line?.name || "صنف";
                          const rawNameEn = line?.item?.name_en || line?.name_en;
                          const itemName = isAr
                            ? rawNameAr
                            : rawNameEn && !/[\u0600-\u06FF]/.test(String(rawNameEn))
                              ? String(rawNameEn)
                              : translateToEnglish(rawNameAr);
                          const qty = Number(line?.quantity ?? 1);
                          const additions = Array.isArray(line?.selectedAdditions)
                            ? line.selectedAdditions
                                .map((a: any) => {
                                  if (typeof a === "string") return isAr ? a : translateToEnglish(a);
                                  if (isAr) return a?.name_ar || a?.name || "";
                                  const en = a?.name_en;
                                  return en && !/[\u0600-\u06FF]/.test(String(en))
                                    ? String(en)
                                    : translateToEnglish(a?.name_ar || a?.name || "");
                                })
                                .filter(Boolean)
                                .join(" + ")
                            : "";
                          const rawNote = line?.notes || line?.note || "";
                          const lineNote = rawNote
                            ? isAr
                              ? rawNote
                              : translateToEnglish(rawNote)
                            : "";
                          return (
                            <div
                              key={idx}
                              className="bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs flex items-center gap-2"
                            >
                              <UtensilsCrossed size={12} className="text-indigo-600 shrink-0" />
                              <span className="font-black text-slate-900">
                                {qty} × {itemName}
                              </span>
                              {additions && (
                                <span className="text-indigo-700 font-semibold">
                                  ({additions})
                                </span>
                              )}
                              {lineNote && (
                                <span className="text-amber-700 font-semibold">
                                  — {isAr ? "ملاحظة:" : "Note:"} {lineNote}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="mt-2 text-xs font-black text-slate-700 tabular-nums">
                        {isAr ? "الإجمالي:" : "Total:"}{" "}
                        {formatOrderAmount(
                          Number(order.total || 0),
                          selected,
                          selected === "USD" ? 1 : Number(selectedRateVal) || 1,
                          lang,
                        )}
                        {selected !== "USD" ? ` ($${Number(order.total || 0).toFixed(2)})` : ""}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
