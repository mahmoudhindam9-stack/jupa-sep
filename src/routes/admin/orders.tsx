import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ViewModeToggle, useViewMode } from "@/components/ui/view-mode-toggle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useSettings, translations } from "@/hooks/use-settings";
import { translateToEnglish } from "@/shared/services/translationService";
import { resolveOrderCurrencySnapshot, formatOrderAmount } from "@/shared/utils/productOptions";
import { inventoryService } from "@/features/inventory/services/inventoryService";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle,
  Trash2,
  Eye,
  Clock,
  ChefHat,
  TrendingUp,
  CreditCard,
  Pencil,
  ArrowRight,
  ClipboardList,
} from "lucide-react";
import { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/admin/orders")({
  head: () => ({ meta: [{ title: "متابعة الطلبات" }] }),
  component: OrdersPage,
});

type Order = {
  id: string;
  order_number: number;
  created_at: string;
  status: string;
  order_type: string;
  payment_method: string;
  total: number;
  pricing_currency?: string;
  payment_currency?: string;
  payment_exchange_rate?: number;
  payment_amount?: number;
  table_id: string | null;
  notes: string | null;
  items: { id: string; name_ar: string; price: number; quantity: number }[];
};

type Table = { id: string; number: number; name: string | null };

function ElapsedTimer({
  createdAt,
  status,
  deliveredAt,
  lang = "ar",
}: {
  createdAt: string;
  status: string;
  deliveredAt?: string | null;
  lang?: "ar" | "en";
}) {
  const isAr = lang !== "en";
  const [minutes, setMinutes] = useState(0);
  const isFinished =
    ["served", "delivered", "completed", "cancelled"].includes(status) || Boolean(deliveredAt);

  useEffect(() => {
    if (isFinished) {
      if (deliveredAt) {
        const diff = Math.floor(
          (new Date(deliveredAt).getTime() - new Date(createdAt).getTime()) / 60000,
        );
        setMinutes(diff >= 0 ? diff : 0);
      }
      return;
    }
    const calculate = () => {
      const diff = Math.floor((new Date().getTime() - new Date(createdAt).getTime()) / 60000);
      setMinutes(diff >= 0 ? diff : 0);
    };
    calculate();
    const interval = setInterval(calculate, 30000);
    return () => clearInterval(interval);
  }, [createdAt, status, deliveredAt, isFinished]);

  if (isFinished) {
    return deliveredAt ? (
      <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border border-teal-300 bg-teal-50 text-teal-700 tabular-nums">
        <CheckCircle size={11} />
        {isAr ? `${minutes} د` : `${minutes}m`}
      </span>
    ) : null;
  }

  let colorClass = "text-muted-foreground bg-muted";
  if (status === "pending" && minutes > 10) {
    colorClass = "text-destructive bg-destructive/10 border-destructive/20 animate-pulse";
  } else if (status === "pending") {
    colorClass = "text-rose-500 bg-rose-500/10 border-rose-500/20";
  } else if (status === "preparing") {
    colorClass = "text-blue-500 bg-blue-500/10 border-blue-500/20";
  } else if (status === "ready") {
    colorClass = "text-emerald-500 bg-emerald-500/10 border-emerald-500/20";
  }

  return (
    <span
      className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full border ${colorClass}`}
    >
      <Clock size={11} />
      {isAr ? `منذ ${minutes} د` : `${minutes}m ago`}
    </span>
  );
}

function OrdersPage() {
  const { lang, exchangeRates } = useSettings();
  const isAr = lang !== "en";
  const t = translations[lang] || translations["ar"];
  const { toast } = useToast();

  const statusLabels: Record<string, string> = {
    pending: t.status_pending || (isAr ? "قيد الانتظار" : "Pending"),
    preparing: t.status_preparing || (isAr ? "جاري التحضير" : "Preparing"),
    ready: t.status_ready || (isAr ? "جاهز" : "Ready"),
    delivered: isAr ? "تم التسليم" : "Delivered",
    served: t.status_served || (isAr ? "مكتمل" : "Completed"),
    cancelled: isAr ? "ملغي / مرتجع" : "Cancelled / Returned",
  };

  const orderTypeLabels: Record<string, string> = {
    dine_in: t.dine_in || "صالة",
    takeaway: t.takeaway || "تيك أواي",
    delivery: t.delivery || "توصيل",
  };

  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [editNotes, setEditNotes] = useState("");
  const [editTotal, setEditTotal] = useState("");
  const [viewMode, setViewMode] = useViewMode("orders", "list");

  const ordersQuery = useQuery({
    queryKey: ["admin", "orders", statusFilter],
    queryFn: async () => {
      let query = supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(300);

      if (statusFilter) {
        query = query.eq("status", statusFilter);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as any as Order[];
    },
    refetchInterval: 30_000,
  });

  const tablesQuery = useQuery({
    queryKey: ["admin", "tables"],
    queryFn: async () => {
      const { data, error } = await supabase.from("tables").select("id, number, name");
      if (error) return [] as Table[];
      return (data || []) as Table[];
    },
  });

  const tables = tablesQuery.data || [];
  const tablesMap = new Map(tables.map((table) => [table.id, table]));

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const nowIso = new Date().toISOString();
      const payload: Record<string, any> = { status };
      if (status === "preparing") {
        payload.kitchen_started_at = nowIso;
      } else if (status === "ready") {
        payload.ready_at = nowIso;
      } else if (status === "delivered" || status === "served") {
        payload.delivered_at = nowIso;
      }

      const { error } = await (supabase as any).from("orders").update(payload).eq("id", id);
      if (error) {
        const fallbackStatus = status === "delivered" ? "served" : status;
        const { error: fallbackErr } = await supabase
          .from("orders")
          .update({ status: fallbackStatus })
          .eq("id", id);
        if (fallbackErr) throw fallbackErr;
      }

      if (status === "delivered" || status === "served") {
        const { tableOrdersStore } = await import("@/shared/services/tableOrdersStore");
        tableOrdersStore.markDeliveredByOrderOrTable({ orderId: id });
      }

      if (status === "cancelled") {
        const targetOrder = orders.find((o) => o.id === id);
        const notesStr = String(targetOrder?.notes || "");
        const isWaived = Boolean((targetOrder as any)?.is_waived) || notesStr.includes("[WAIVED]");
        if (targetOrder && !isWaived) {
          try {
            const itemsList = Array.isArray(targetOrder.items)
              ? targetOrder.items
              : typeof targetOrder.items === "string"
                ? JSON.parse(targetOrder.items)
                : [];
            await inventoryService.restoreOrderIngredients(
              targetOrder.id,
              itemsList,
              Number(targetOrder.order_number || 0),
            );
          } catch {
            // ignore restore failure if order wasn't tracked
          }
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "inventory"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "inventory_transactions"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "warehouse_inventory"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "warehouse_transactions"] });
      toast({
        title: isAr ? "تم التحديث" : "Updated",
        description: isAr ? "تم تحديث حالة الطلب بنجاح." : "Order status updated successfully.",
      });
    },
    onError: (err: any) => {
      toast({
        title: isAr ? "خطأ" : "Error",
        description: err.message || (isAr ? "فشل تحديث الحالة" : "Failed to update status"),
        variant: "destructive",
      });
    },
  });

  const deleteOrder = useMutation({
    mutationFn: async (id: string) => {
      const targetOrder = orders.find((o) => o.id === id);
      const { error } = await supabase.from("orders").delete().eq("id", id);
      if (error) throw error;

      const notesStr = String(targetOrder?.notes || "");
      const isWaived = Boolean((targetOrder as any)?.is_waived) || notesStr.includes("[WAIVED]");
      if (targetOrder && targetOrder.status !== "cancelled" && !isWaived) {
        try {
          const itemsList = Array.isArray(targetOrder.items)
            ? targetOrder.items
            : typeof targetOrder.items === "string"
              ? JSON.parse(targetOrder.items)
              : [];
          await inventoryService.restoreOrderIngredients(
            targetOrder.id,
            itemsList,
            Number(targetOrder.order_number || 0),
          );
        } catch {
          // ignore restore failure
        }
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "inventory"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "inventory_transactions"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "warehouse_inventory"] });
      queryClient.invalidateQueries({ queryKey: ["admin", "warehouse_transactions"] });
      toast({
        title: isAr ? "تم الحذف" : "Deleted",
        description: isAr ? "تم حذف الطلب بنجاح." : "Order deleted successfully.",
      });
    },
    onError: (err: any) => {
      toast({
        title: isAr ? "خطأ" : "Error",
        description: err.message || (isAr ? "فشل حذف الطلب" : "Failed to delete order"),
        variant: "destructive",
      });
    },
  });

  const deleteAllOrders = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("orders").delete().not("id", "is", null);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      toast({
        title: isAr ? "تم الحذف" : "Deleted",
        description: isAr
          ? "تم حذف جميع الطلبات نهائياً بنجاح."
          : "All orders permanently deleted.",
      });
    },
    onError: (err: any) => {
      toast({
        title: isAr ? "خطأ" : "Error",
        description: err.message || (isAr ? "فشل حذف جميع الطلبات" : "Failed to delete all orders"),
        variant: "destructive",
      });
    },
  });

  const updateOrder = useMutation({
    mutationFn: async ({ id, notes, total }: { id: string; notes: string; total: number }) => {
      const { error } = await supabase.from("orders").update({ notes, total }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin", "orders"] });
      toast({
        title: isAr ? "تم التعديل" : "Updated",
        description: isAr ? "تم تحديث الطلب بنجاح." : "Order updated successfully.",
      });
      setEditingOrder(null);
    },
    onError: (err: any) => {
      toast({
        title: isAr ? "خطأ" : "Error",
        description: err.message || (isAr ? "فشل تعديل الطلب" : "Failed to update order"),
        variant: "destructive",
      });
    },
  });

  const formatOrderPrice = (order: Order) => {
    const snap = resolveOrderCurrencySnapshot(order, "USD", exchangeRates);
    const formatted = formatOrderAmount(
      Number(order?.total || 0),
      snap.paymentCurrency,
      snap.paymentExchangeRate,
      lang,
    );
    return snap.paymentCurrency !== "USD"
      ? `${formatted} ($${Number(order?.total || 0).toFixed(2)})`
      : formatted;
  };

  const orders = ordersQuery.data || [];

  const stats = (() => {
    const pending = orders.filter((o) => o.status === "pending").length;
    const preparing = orders.filter((o) => o.status === "preparing").length;
    const ready = orders.filter((o) => o.status === "ready").length;
    const completedCount = orders.filter((o) => ["served", "completed"].includes(o.status)).length;
    const revenue = orders
      .filter((o) => o.status !== "cancelled")
      .reduce((acc, o) => acc + (o.total || 0), 0);
    return { pending, preparing, ready, completedCount, revenue };
  })();

  return (
    <div className="p-4 space-y-3 bg-background text-foreground min-h-screen" dir={isAr ? "rtl" : "ltr"}>
      {/* Compact Single-Row Header, Filter & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-card px-4 py-3 rounded-2xl shadow-xs border border-border">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-base sm:text-lg font-black text-foreground tracking-tight">
            {isAr ? "إدارة ومتابعة الطلبات" : "Orders Management"}
          </h1>
          <Badge variant="outline" className="font-mono text-xs font-bold">
            {isAr ? `${orders.length} طلب` : `${orders.length} orders`}
          </Badge>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-2">
            <Label className="text-xs font-bold shrink-0">
              {isAr ? "الحالة:" : "Status:"}
            </Label>
            <select
              className={`h-8 rounded-xl border border-input bg-background px-2.5 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-primary ${isAr ? "text-right" : "text-left"}`}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">{isAr ? "جميع الحالات" : "All Statuses"}</option>
              {Object.entries(statusLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <ViewModeToggle mode={viewMode} onChange={setViewMode} />

          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="destructive"
                size="sm"
                className="h-8 px-3 gap-1.5 font-bold rounded-xl shadow-xs text-xs"
              >
                <Trash2 size={14} />
                {isAr ? "حذف الكل" : "Delete All"}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className={`${isAr ? "text-right" : "text-left"} rounded-3xl`} dir={isAr ? "rtl" : "ltr"}>
              <AlertDialogHeader>
                <AlertDialogTitle className={`font-black ${isAr ? "text-right" : "text-left"}`}>
                  {isAr ? "هل أنت متأكد من حذف جميع الطلبات؟" : "Delete all orders?"}
                </AlertDialogTitle>
                <AlertDialogDescription className={isAr ? "text-right" : "text-left"}>
                  {isAr
                    ? "سيتم حذف كافة الطلبات من قاعدة البيانات نهائياً."
                    : "All orders will be permanently deleted from the database."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="gap-2">
                <AlertDialogCancel className="rounded-xl">
                  {isAr ? "إلغاء" : "Cancel"}
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => deleteAllOrders.mutate()}
                  className="bg-destructive hover:bg-destructive/90 rounded-xl text-white"
                >
                  {isAr ? "نعم، احذف الكل" : "Yes, Delete All"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {/* Orders Grid / List */}
      {viewMode === "grid" ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {orders.length === 0 ? (
            <div className="col-span-full bg-white rounded-3xl border border-border/60 p-12 text-center text-muted-foreground text-xs font-bold">
              {isAr ? "لا توجد طلبات مطابقة للبحث الحالي." : "No orders matching your filter."}
            </div>
          ) : (
            orders.map((o) => {
              const table = o.table_id ? tablesMap.get(o.table_id) : null;
              const rawTableDisplay = table
                ? table.name || (isAr ? `طاولة ${table.number}` : `Table ${table.number}`)
                : "-";
              const tableDisplay =
                table && !isAr ? translateToEnglish(rawTableDisplay) : rawTableDisplay;
              return (
                <div
                  key={o.id}
                  className="bg-white rounded-2xl border border-border/60 p-4 shadow-xs space-y-3 flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-slate-900 text-sm">
                      #{String(o.order_number || o.id).slice(-6)}
                    </span>
                    <Badge variant="outline" className="font-bold text-xs">
                      {orderTypeLabels[o.order_type] || o.order_type}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{tableDisplay}</span>
                    <span className="font-black text-emerald-600 text-sm">
                      {formatOrderPrice(o)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t">
                    <select
                      className={`h-8 rounded-lg border border-input bg-background px-2 text-xs font-bold focus:ring-1 focus:ring-primary ${isAr ? "text-right" : "text-left"}`}
                      value={o.status}
                      onChange={(e) => updateStatus.mutate({ id: o.id, status: e.target.value })}
                    >
                      {Object.entries(statusLabels).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1">
                      {o.status === "ready" && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white border-teal-600 text-[11px] font-black"
                          onClick={() => updateStatus.mutate({ id: o.id, status: "delivered" })}
                        >
                          {isAr ? "تسليم" : "Deliver"}
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl text-blue-600 hover:bg-blue-50"
                        onClick={() => setSelectedOrder(o)}
                        title={isAr ? "عرض التفاصيل" : "View Details"}
                      >
                        <Eye size={14} />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8 rounded-xl text-emerald-600 hover:bg-emerald-50"
                        onClick={() => {
                          setEditingOrder(o);
                          setEditNotes(o.notes || "");
                          setEditTotal(o.total ? o.total.toString() : "0");
                        }}
                        title={isAr ? "تعديل الطلب" : "Edit Order"}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        variant="destructive"
                        size="icon"
                        className="h-8 w-8 rounded-xl shadow-xs"
                        onClick={() => deleteOrder.mutate(o.id)}
                        title={isAr ? "حذف الطلب" : "Delete Order"}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-border/60 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className={`w-full ${isAr ? "text-right" : "text-left"} border-collapse`}>
              <thead>
                <tr className="border-b bg-slate-50/75 text-xs text-muted-foreground font-bold">
                  <th className="p-4">{isAr ? "رقم الطلب" : "Order #"}</th>
                  <th className="p-4">{isAr ? "الوقت والمدة" : "Time & Duration"}</th>
                  <th className="p-4">{isAr ? "نوع الطلب" : "Order Type"}</th>
                  <th className="p-4">{isAr ? "الطاولة / العميل" : "Table / Customer"}</th>
                  <th className="p-4">{isAr ? "الإجمالي" : "Total"}</th>
                  <th className="p-4">{isAr ? "الحالة" : "Status"}</th>
                  <th className="p-4 text-center">{isAr ? "الإجراءات" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs font-semibold">
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center py-16 text-muted-foreground">
                      {isAr ? "لا توجد طلبات مطابقة للبحث الحالي." : "No orders matching your filter."}
                    </td>
                  </tr>
                )}
                {orders.map((o) => {
                  const table = o.table_id ? tablesMap.get(o.table_id) : null;
                  const rawTableDisplay = table
                    ? table.name || (isAr ? `طاولة ${table.number}` : `Table ${table.number}`)
                    : "-";
                  const tableDisplay =
                    table && !isAr ? translateToEnglish(rawTableDisplay) : rawTableDisplay;
                  return (
                    <tr key={o.id} className="hover:bg-slate-50/50 transition">
                      <td className="p-4 font-black text-slate-900">
                        #{String(o.order_number || o.id).slice(-6)}
                      </td>
                      <td className="p-4">
                        <div className="text-slate-800">
                          {o.created_at
                            ? new Date(o.created_at).toLocaleTimeString(isAr ? "ar-EG" : "en-US", {
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "-"}
                        </div>
                        <div className="mt-1">
                          <ElapsedTimer
                            createdAt={o.created_at}
                            status={o.status}
                            deliveredAt={(o as any).delivered_at}
                            lang={lang}
                          />
                        </div>
                      </td>
                      <td className="p-4">
                        <Badge variant="outline" className="font-bold">
                          {orderTypeLabels[o.order_type] || o.order_type}
                        </Badge>
                      </td>
                      <td className="p-4 font-bold text-slate-800">{tableDisplay}</td>
                      <td className="p-4 font-black text-emerald-600">
                        {formatOrderPrice(o)}
                      </td>
                      <td className="p-4">
                        <select
                          className={`h-8 rounded-lg border border-input bg-background px-2 text-xs font-bold focus:ring-1 focus:ring-primary ${isAr ? "text-right" : "text-left"}`}
                          value={o.status}
                          onChange={(e) =>
                            updateStatus.mutate({ id: o.id, status: e.target.value })
                          }
                        >
                          {Object.entries(statusLabels).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center justify-center gap-1.5">
                          {o.status === "ready" && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 px-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white border-teal-600 text-[11px] font-black"
                              onClick={() => updateStatus.mutate({ id: o.id, status: "delivered" })}
                            >
                              {isAr ? "تسليم" : "Deliver"}
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 rounded-xl text-blue-600 hover:bg-blue-50"
                            onClick={() => setSelectedOrder(o)}
                            title={isAr ? "عرض التفاصيل" : "View Details"}
                          >
                            <Eye size={15} />
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 rounded-xl text-emerald-600 hover:bg-emerald-50"
                            onClick={() => {
                              setEditingOrder(o);
                              setEditNotes(o.notes || "");
                              setEditTotal(o.total ? o.total.toString() : "0");
                            }}
                            title={isAr ? "تعديل الطلب" : "Edit Order"}
                          >
                            <Pencil size={15} />
                          </Button>
                          <Button
                            variant="destructive"
                            size="icon"
                            className="h-8 w-8 rounded-xl shadow-xs"
                            onClick={() => deleteOrder.mutate(o.id)}
                            title={isAr ? "حذف الطلب" : "Delete Order"}
                          >
                            <Trash2 size={15} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Details Modal */}
      {selectedOrder && (
        <Dialog open={!!selectedOrder} onOpenChange={(open) => !open && setSelectedOrder(null)}>
          <DialogContent className={`max-w-md ${isAr ? "text-right" : "text-left"} rounded-3xl`} dir={isAr ? "rtl" : "ltr"}>
            <DialogHeader>
              <DialogTitle className={`${isAr ? "text-right" : "text-left"} text-lg font-black block border-b pb-2`}>
                {isAr
                  ? `تفاصيل الطلب #${String(selectedOrder.order_number || selectedOrder.id).slice(-6)}`
                  : `Order Details #${String(selectedOrder.order_number || selectedOrder.id).slice(-6)}`}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2 text-xs font-medium">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {isAr ? "التاريخ والوقت:" : "Date & Time:"}
                </span>
                <span className="font-bold">
                  {selectedOrder.created_at
                    ? new Date(selectedOrder.created_at).toLocaleString(isAr ? "ar-EG" : "en-US")
                    : "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {isAr ? "نوع الطلب:" : "Order Type:"}
                </span>
                <span className="font-bold">
                  {orderTypeLabels[selectedOrder.order_type] || selectedOrder.order_type}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {isAr ? "طريقة الدفع:" : "Payment Method:"}
                </span>
                <span className="font-bold">
                  {selectedOrder.payment_method
                    ? isAr
                      ? selectedOrder.payment_method
                      : translateToEnglish(selectedOrder.payment_method)
                    : isAr
                      ? "كاش"
                      : "Cash"}
                </span>
              </div>
              {selectedOrder.notes && (
                <div className="p-2.5 bg-amber-50 rounded-xl text-amber-900 border border-amber-200">
                  <span className="font-bold block mb-1">{isAr ? "ملاحظات:" : "Notes:"}</span>
                  {isAr ? selectedOrder.notes : translateToEnglish(selectedOrder.notes)}
                </div>
              )}
              <div className="border-t pt-3">
                <div className="font-bold text-slate-800 mb-2">
                  {isAr ? "الأصناف:" : "Items:"}
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {Array.isArray(selectedOrder.items) &&
                    selectedOrder.items.map((item: any, idx: number) => {
                      const rawName = item.name_ar || item.name || "صنف";
                      const enName =
                        item.name_en && !/[\u0600-\u06FF]/.test(String(item.name_en))
                          ? String(item.name_en)
                          : translateToEnglish(rawName);
                      return (
                        <div
                          key={idx}
                          className="flex justify-between items-center bg-slate-50 p-2 rounded-xl"
                        >
                          <span>
                            {isAr ? rawName : enName} (x{item.quantity})
                          </span>
                          <span className="font-black">
                            {Number((item.price || 0) * item.quantity).toFixed(2)} $
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
              <div className="border-t pt-3 flex justify-between items-center text-sm font-black">
                <span>{isAr ? "الإجمالي الكلي:" : "Grand Total:"}</span>
                <span className="text-emerald-600">{formatOrderPrice(selectedOrder)}</span>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Edit Modal */}
      {editingOrder && (
        <Dialog open={!!editingOrder} onOpenChange={(open) => !open && setEditingOrder(null)}>
          <DialogContent className={`max-w-md ${isAr ? "text-right" : "text-left"} rounded-3xl`} dir={isAr ? "rtl" : "ltr"}>
            <DialogHeader>
              <DialogTitle className={`${isAr ? "text-right" : "text-left"} text-lg font-black block border-b pb-2`}>
                {isAr
                  ? `تعديل الطلب #${String(editingOrder.order_number || editingOrder.id).slice(-6)}`
                  : `Edit Order #${String(editingOrder.order_number || editingOrder.id).slice(-6)}`}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">
                  {isAr ? "ملاحظات الطلب" : "Order Notes"}
                </Label>
                <Input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder={isAr ? "ملاحظات..." : "Notes..."}
                  className="rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">{isAr ? "الإجمالي" : "Total"}</Label>
                <Input
                  type="number"
                  value={editTotal}
                  onChange={(e) => setEditTotal(e.target.value)}
                  placeholder="0.00"
                  className="rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t">
                <Button
                  variant="outline"
                  onClick={() => setEditingOrder(null)}
                  className="rounded-xl"
                >
                  {isAr ? "إلغاء" : "Cancel"}
                </Button>
                <Button
                  onClick={() =>
                    updateOrder.mutate({
                      id: editingOrder.id,
                      notes: editNotes,
                      total: Number(editTotal) || 0,
                    })
                  }
                  className="rounded-xl"
                >
                  {isAr ? "حفظ التعديلات" : "Save Changes"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
