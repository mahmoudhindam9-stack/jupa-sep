import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Wallet, DollarSign, Coins, Lock, Printer, X, Trash2, BadgePercent } from "lucide-react";
import { Input } from "@/components/ui/input";
import { erpStore, RestaurantShift } from "@/shared/services/erpStore";
import { canCurrentUserCloseShift } from "@/shared/services/userAuthorization";
import { useSettings } from "@/hooks/use-settings";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { printRawHtml } from "@/shared/utils/printAccountingDocument";
import {
  getOrderCurrency,
  getOrderOriginalAmount,
  isOrderWaived,
} from "@/components/treasury/CashierTreasuryModals";

const escapePrintHtml = (value: unknown) =>
  String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);

interface RestaurantCashierTreasuryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenShiftClose?: () => void;
  orders?: any[];
}

export function RestaurantCashierTreasuryModal({
  isOpen,
  onClose,
  onOpenShiftClose,
  orders = [],
}: RestaurantCashierTreasuryModalProps) {
  const { exchangeRates } = useSettings();
  const { toast } = useToast();
  const [refreshTick, setRefreshTick] = useState(0);
  const [waiveTargetOrder, setWaiveTargetOrder] = useState<any | null>(null);
  const [waiveReason, setWaiveReason] = useState(
    "ضيافة / إعفاء فاتورة (Waive) أثناء الوردية المفتوحة",
  );
  useEffect(() => {
    if (isOpen) {
      erpStore.syncRestaurantOperationalTreasuriesWithActiveSafes({
        autoMatch: true,
        save: false,
      });
    }
  }, [isOpen]);

  const erpState = erpStore.getState();
  const activeShift: RestaurantShift | null =
    erpStore.getActiveRestaurantShift() ||
    (erpState.restaurantShifts || []).find((s) => s.status === "open") ||
    null;
  const opWallets = erpStore.getRestaurantOperationalTreasuries();
  const realTreasuries = (erpState.treasuries || []).filter((t) => !t.deleted);
  const canCloseShift = canCurrentUserCloseShift();
  const openingUsd = Number(
    activeShift?.opening_balance_usd ??
      (activeShift?.currency === "SSP" ? 0 : activeShift?.opening_balance || 0),
  );
  const openingSsp = Number(
    activeShift?.opening_balance_ssp ??
      (activeShift?.currency === "SSP" ? activeShift?.opening_balance || 0 : 0),
  );

  const handleVoidActiveShiftOrder = async (order: any) => {
    if (!activeShift || activeShift.status !== "open") {
      toast({
        variant: "destructive",
        title: "تعذر حذف الفاتورة (Void)",
        description: "لا يمكن حذف الفاتورة إلا والوردية مفتوحة.",
      });
      return;
    }
    try {
      const orderCurr = getOrderCurrency(order, erpState.treasuryTransactions) || "USD";
      const orderAmt = getOrderOriginalAmount(
        order,
        exchangeRates,
        erpState.treasuryTransactions,
      );
      erpStore.voidRestaurantOrder({
        order_id: order.id,
        order_number: order.order_number,
        shift_id: activeShift.id,
        amount: orderAmt,
        currency: orderCurr,
        payment_method: order.payment_method || "cash",
        reason: "حذف الفاتورة والإيصال أثناء الوردية المفتوحة (Void)",
        order_snapshot: order,
      });
      try {
        await supabase.from("orders").delete().eq("id", order.id);
      } catch {
        // local handled
      }
      setRefreshTick((t) => t + 1);
      toast({
        title: "تم حذف الفاتورة (Void) ✓",
        description: `تم حذف الإيصال #${order.order_number || order.id} من الوردية المفتوحة مع تسجيل العملية في سجل العمليات.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "تعذر حذف الفاتورة (Void)",
        description: err.message || "حدث خطأ أثناء حذف الفاتورة",
      });
    }
  };

  const handleConfirmWaiveActiveShiftOrder = async () => {
    const order = waiveTargetOrder;
    if (!order) return;
    if (!activeShift || activeShift.status !== "open") {
      toast({
        variant: "destructive",
        title: "تعذر عمل ويف للفاتورة (Waive)",
        description:
          "لا يمكن عمل ويف للفاتورة بعد إغلاق الوردية. يُسمح بالويف فقط خلال نفس الوردية المفتوحة.",
      });
      return;
    }
    try {
      const orderCurr = getOrderCurrency(order, erpState.treasuryTransactions) || "USD";
      const orderAmt = getOrderOriginalAmount(
        order,
        exchangeRates,
        erpState.treasuryTransactions,
      );
      const res = erpStore.waiveRestaurantOrder({
        order_id: order.id,
        order_number: order.order_number,
        shift_id: activeShift.id,
        shift_number: activeShift.shift_number,
        amount: orderAmt,
        currency: orderCurr,
        payment_method: order.payment_method || "cash",
        reason: waiveReason.trim() || "ضيافة / إعفاء فاتورة (Waive) أثناء الوردية المفتوحة",
        created_at: order.created_at,
        order_snapshot: order,
      });
      // Sync zeroed monetary value to Supabase without restoring inventory
      try {
        await supabase
          .from("orders")
          .update({
            total: 0,
            subtotal: 0,
            tax: 0,
            notes: res.updated_notes,
          })
          .eq("id", order.id);
      } catch {
        // local storage already updated
      }
      setWaiveTargetOrder(null);
      setRefreshTick((t) => t + 1);
      toast({
        title: "تم عمل ويف للفاتورة (0.00) ✓",
        description: `تم تصفير قيمة الفاتورة #${order.order_number || order.id} مع بقاء خصم المخزون كما هو.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "تعذر عمل ويف للفاتورة (Waive)",
        description: err.message || "حدث خطأ أثناء تصفير قيمة الفاتورة",
      });
    }
  };

  const shiftOrders = useMemo(() => {
    const allOrders =
      orders && orders.length > 0
        ? orders
        : typeof window !== "undefined"
          ? (() => {
              try {
                return JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
              } catch {
                return [];
              }
            })()
          : [];

    if (!activeShift) return [];
    const shiftStart = new Date(activeShift.start_at || Date.now()).getTime();
    return allOrders.filter((o: any) => {
      if (o.shift_id && o.shift_id === activeShift.id) return true;
      if (o.shift_number && o.shift_number === activeShift.shift_number) return true;
      const orderTime = new Date(o.created_at || Date.now()).getTime();
      return orderTime >= shiftStart - 60000;
    });
  }, [orders, activeShift, isOpen, refreshTick]);

  const totals = useMemo(() => {
    const usdWallet = opWallets.find((w) => w.currency === "USD");
    const sspWallet = opWallets.find((w) => w.currency === "SSP");
    let usdFromOrders = 0;
    let sspFromOrders = 0;
    let count = 0;

    for (const order of shiftOrders) {
      if (order.status === "cancelled" || order.status === "refunded") continue;
      count++;
      const curr = String(
        getOrderCurrency(order, erpState.treasuryTransactions) || "USD",
      ).toUpperCase();
      const amt = Number(
        getOrderOriginalAmount(order, exchangeRates, erpState.treasuryTransactions) || 0,
      );

      if (curr === "SSP") {
        sspFromOrders += amt;
      } else {
        usdFromOrders += amt;
      }
    }

    const walletUsd = Number(usdWallet?.balance || 0);
    const walletSsp = Number(sspWallet?.balance || 0);
    const hasWalletActivity =
      Boolean(activeShift?.wallet_movements && Object.keys(activeShift.wallet_movements).length > 0) ||
      walletUsd !== 0 ||
      walletSsp !== 0;

    return {
      usd: hasWalletActivity ? walletUsd : usdFromOrders,
      ssp: hasWalletActivity ? walletSsp : sspFromOrders,
      count,
      usdLinkedSafe:
        realTreasuries.find((t) => t.id === usdWallet?.linked_real_treasury_id)?.name_ar ||
        "غير مربوطة",
      sspLinkedSafe:
        realTreasuries.find((t) => t.id === sspWallet?.linked_real_treasury_id)?.name_ar ||
        "غير مربوطة",
    };
  }, [shiftOrders, opWallets, activeShift, erpState.treasuryTransactions, exchangeRates, realTreasuries]);

  const handlePrintShiftSummary = () => {
    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8" />
        <title>بيان رصيد محافظ خزينة كاشير المطعم</title>
        <style>
          body { font-family: 'Cairo', 'Tajawal', sans-serif; padding: 20px; color: #0f172a; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
          .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 16px; }
          .box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; }
          th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
          th { background: #f1f5f9; }
        </style>
      </head>
      <body>
        <div class="header">
          <h2>بيان رصيد محافظ خزينة كاشير المطعم</h2>
          <div>${activeShift ? `وردية: ${activeShift.shift_number} — الكاشير: ${activeShift.cashier_name}` : "بدون وردية نشطة"}</div>
          <div>${new Date().toLocaleString("ar-EG")}</div>
        </div>
        <div class="grid">
          <div class="box"><strong>الرصيد الافتتاحي:</strong> $${openingUsd.toLocaleString()} USD${openingSsp > 0 ? `<br/>+ ${openingSsp.toLocaleString()} SSP` : ""}</div>
          <div class="box"><strong>محفظة الدولار (USD):</strong> $${totals.usd.toLocaleString()} USD<br/><small>ترحيل إلى: ${totals.usdLinkedSafe}</small></div>
          <div class="box"><strong>محفظة السوداني (SSP):</strong> ${totals.ssp.toLocaleString()} SSP<br/><small>ترحيل إلى: ${totals.sspLinkedSafe}</small></div>
        </div>
        <table>
          <thead>
            <tr>
              <th>رقم الطلب</th>
              <th>الوقت</th>
              <th>طريقة الدفع</th>
              <th>بيان الأصناف</th>
              <th>المبلغ</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${shiftOrders
              .map((o: any) => {
                const curr = getOrderCurrency(o, erpState.treasuryTransactions);
                const amt = getOrderOriginalAmount(
                  o,
                  exchangeRates,
                  erpState.treasuryTransactions,
                );
                const orderItems = Array.isArray(o.items) ? o.items : Array.isArray(o.order_items) ? o.order_items : [];
                const itemsStatement = orderItems.map((item: any) => {
                  const itemName = item?.name_ar || item?.name || item?.item_name || item?.product_name || "صنف";
                  const quantity = Number(item?.quantity ?? item?.qty ?? 1);
                  const lineTotal = Number(item?.total ?? item?.subtotal ?? quantity * Number(item?.unit_price ?? item?.price ?? 0));
                  return `<div>${escapePrintHtml(itemName)} × ${quantity.toLocaleString()} — ${lineTotal.toLocaleString()} ${escapePrintHtml(curr)}</div>`;
                }).join("") || "—";
                return `<tr>
                  <td>#${escapePrintHtml(o.order_number || o.id)}</td>
                  <td>${o.created_at ? new Date(o.created_at).toLocaleTimeString("ar-EG") : "-"}</td>
                  <td>${o.payment_method === "card" ? "بطاقة بنكية" : o.payment_method === "wallet" ? "محفظة إلكترونية" : "نقدي"}</td>
                  <td style="font-size:10px;line-height:1.5">${itemsStatement}</td>
                  <td>${Number(amt || 0).toLocaleString()} ${escapePrintHtml(curr)}</td>
                  <td>${o.status === "cancelled" || o.status === "refunded" ? "مرتجع" : isOrderWaived(o) ? "ويف / معفاة (0.00)" : "مكتمل"}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </body>
      </html>
    `;
    printRawHtml(html);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-w-3xl p-4 sm:p-5 overflow-hidden bg-background border-border shadow-2xl rounded-3xl"
        dir="rtl"
      >
        {/* Compact Header */}
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600">
              <Wallet size={18} />
            </div>
            <h2 className="text-base font-black flex items-center gap-2">
              <span>خزينة الكاشير الحالية</span>
              {activeShift ? (
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 text-xs">
                  وردية #{activeShift.shift_number} ({activeShift.cashier_name})
                </Badge>
              ) : (
                <Badge variant="destructive" className="text-xs">
                  لا توجد وردية مفتوحة
                </Badge>
              )}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={handlePrintShiftSummary}
              className="rounded-xl gap-1.5 text-xs font-bold h-8 px-3 cursor-pointer"
            >
              <Printer size={13} />
              طباعة تقرير
            </Button>
            {canCloseShift && activeShift && onOpenShiftClose && (
              <Button
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenShiftClose();
                }}
                className="bg-rose-600 hover:bg-rose-700 text-white rounded-xl gap-1.5 text-xs font-bold h-8 px-3 cursor-pointer"
              >
                <Lock size={13} />
                إغلاق الوردية
              </Button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground transition cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-3 pt-2">
          {/* Operational Wallet Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border">
              <div className="flex items-center justify-between text-muted-foreground mb-0.5">
                <span className="text-[11px] font-bold">الرصيد الافتتاحي</span>
                <Wallet size={13} className="text-slate-500" />
              </div>
              <div className="text-sm font-black text-foreground font-mono leading-tight">
                ${openingUsd.toLocaleString()} <span className="text-[10px] font-normal">USD</span>
                {openingSsp > 0 && (
                  <div className="text-xs font-black text-blue-600 dark:text-blue-400">
                    + {openingSsp.toLocaleString()} <span className="text-[10px] font-normal">SSP</span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
              <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 mb-0.5">
                <span className="text-[11px] font-bold">محفظة الدولار (USD)</span>
                <DollarSign size={13} />
              </div>
              <div className="text-base font-black text-emerald-600 dark:text-emerald-400 font-mono">
                ${totals.usd.toLocaleString()} <span className="text-[10px] font-normal">USD</span>
              </div>
              <div className="text-[10px] font-bold text-emerald-800/80 dark:text-emerald-300/80 mt-0.5 truncate">
                ↳ ترحيل إلى: {totals.usdLinkedSafe}
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/25">
              <div className="flex items-center justify-between text-blue-700 dark:text-blue-400 mb-0.5">
                <span className="text-[11px] font-bold">محفظة الجنيه السوداني (SSP)</span>
                <Coins size={13} />
              </div>
              <div className="text-base font-black text-blue-600 dark:text-blue-400 font-mono">
                {totals.ssp.toLocaleString()} <span className="text-[10px] font-normal">SSP</span>
              </div>
              <div className="text-[10px] font-bold text-blue-800/80 dark:text-blue-300/80 mt-0.5 truncate">
                ↳ ترحيل إلى: {totals.sspLinkedSafe}
              </div>
            </div>
          </div>

          {/* Shift Transactions List */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-xs font-black text-foreground">
                حركات ومبيعات الوردية الحالية ({shiftOrders.length})
              </h3>
            </div>

            <div className="border border-border rounded-2xl overflow-hidden">
              <div className="max-h-52 overflow-y-auto divide-y divide-border">
                {shiftOrders.length === 0 ? (
                  <div className="py-12 text-center text-muted-foreground text-sm font-bold">
                    لا توجد مبيعات مسجلة في هذه الوردية حتى الآن
                  </div>
                ) : (
                  shiftOrders.map((order: any) => {
                    const isCancelled =
                      order.status === "cancelled" || order.status === "refunded";
                    const isWaived = isOrderWaived(order);
                    const orderItems = Array.isArray(order.items) ? order.items : Array.isArray(order.order_items) ? order.order_items : [];
                    const orderCurr = getOrderCurrency(order, erpState.treasuryTransactions);
                    const orderAmt = getOrderOriginalAmount(
                      order,
                      exchangeRates,
                      erpState.treasuryTransactions,
                    );

                    return (
                      <div
                        key={order.id}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-y-2 hover:bg-muted/40 transition text-xs"
                      >
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-mono font-black text-primary">
                            #{order.order_number || order.id}
                          </span>
                          <span className="font-bold text-foreground">
                            {order.customer_name ||
                              (order.order_type === "dine-in"
                                ? `طاولة ${order.table_number || ""}`
                                : "عميل نقدي")}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {order.payment_method === "card"
                              ? "بطاقة بنكية"
                              : order.payment_method === "wallet"
                                ? "محفظة إلكترونية"
                                : "نقدي"}
                          </Badge>
                          {isCancelled && (
                            <Badge variant="destructive" className="text-[10px]">
                              مرتجع
                            </Badge>
                          )}
                          {isWaived && (
                            <Badge className="bg-violet-600 text-white text-[10px]">
                              ويف (0.00)
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap justify-end">
                          <span
                            className={`font-black font-mono ${
                              isCancelled
                                ? "line-through text-muted-foreground"
                                : isWaived
                                  ? "text-violet-600 dark:text-violet-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {Number(orderAmt || 0).toLocaleString()} {orderCurr}
                          </span>
                          <span className="text-muted-foreground font-mono">
                            {order.created_at
                              ? new Date(order.created_at).toLocaleTimeString("ar-EG", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : ""}
                          </span>
                          {!isCancelled && !isWaived && activeShift?.status === "open" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setWaiveReason(
                                    "ضيافة / إعفاء فاتورة (Waive) أثناء الوردية المفتوحة",
                                  );
                                  setWaiveTargetOrder(order);
                                }}
                                className="h-6 px-2 rounded-lg text-[10px] font-black gap-1 border-violet-500/45 bg-violet-500/10 hover:bg-violet-500/20 text-violet-700 dark:text-violet-300 cursor-pointer"
                                title="ويف الفاتورة (تصفير القيمة المالية إلى 0.00 مع بقاء خصم المخزون كما هو — متاح فقط أثناء الوردية المفتوحة)"
                              >
                                <BadgePercent size={11} />
                                <span>ويف Waive</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => void handleVoidActiveShiftOrder(order)}
                                className="h-6 px-2 rounded-lg text-[10px] font-black gap-1 border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 cursor-pointer"
                                title="حذف الفاتورة (Void) مع بقاء العملية مسجلة في سجل العمليات"
                              >
                                <Trash2 size={11} />
                                <span>حذف Void</span>
                              </Button>
                            </>
                          )}
                        </div>
                        {orderItems.length > 0 && (
                          <div className="w-full basis-full rounded-xl border border-border/70 bg-muted/20 px-3 py-2">
                            <div className="mb-1 text-[10px] font-black text-muted-foreground">بيان الطلب والأصناف</div>
                            <div className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                              {orderItems.map((item: any, index: number) => {
                                const itemName = item?.name_ar || item?.name || item?.item_name || item?.product_name || "صنف";
                                const quantity = Number(item?.quantity ?? item?.qty ?? 1);
                                const unitPrice = Number(item?.unit_price ?? item?.price ?? 0);
                                const lineTotal = Number(item?.total ?? item?.subtotal ?? quantity * unitPrice);
                                return (
                                  <div key={item?.id || item?.menu_item_id || index} className="flex items-center justify-between gap-2 text-[10px]">
                                    <span className="min-w-0 truncate font-bold text-foreground">{itemName} × {quantity.toLocaleString()}</span>
                                    <span className="shrink-0 font-mono font-black text-muted-foreground">
                                      {lineTotal.toLocaleString()} {orderCurr}
                                      {unitPrice > 0 && <span className="ms-1 font-normal">({unitPrice.toLocaleString()} للوحدة)</span>}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {waiveTargetOrder && (
            <div className="p-3 rounded-2xl border-2 border-violet-500/40 bg-violet-500/10 space-y-2 text-xs">
              <div className="font-black text-violet-800 dark:text-violet-300 flex items-center gap-1.5">
                <BadgePercent size={14} />
                <span>
                  تأكيد ويف الفاتورة #{waiveTargetOrder.order_number || waiveTargetOrder.id} (تصفير
                  القيمة إلى 0.00 دون إرجاع المخزون)
                </span>
              </div>
              <Input
                value={waiveReason}
                onChange={(e) => setWaiveReason(e.target.value)}
                placeholder="سبب الويف / الإعفاء..."
                className="h-8 text-xs font-bold bg-background rounded-xl"
              />
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setWaiveTargetOrder(null)}
                  className="h-7 px-3 rounded-xl text-xs font-bold cursor-pointer"
                >
                  إلغاء
                </Button>
                <Button
                  size="sm"
                  disabled={!waiveReason.trim()}
                  onClick={() => void handleConfirmWaiveActiveShiftOrder()}
                  className="h-7 px-3 rounded-xl text-xs font-black bg-violet-600 hover:bg-violet-700 text-white cursor-pointer"
                >
                  تأكيد ويف الفاتورة (0.00)
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
