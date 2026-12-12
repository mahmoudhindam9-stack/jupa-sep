import React, { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  Edit3,
  Plus,
  Printer,
  Trash2,
  UserPlus,
  Utensils,
  Ticket,
  Landmark,
  CheckCircle2,
  Phone,
  Search,
} from "lucide-react";
import { erpStore, type FinancialReservation } from "@/shared/services/erpStore";
import { printHalfA4ReservationReceipt } from "@/shared/utils/printAccountingDocument";
import { translator, type AppLanguage } from "@/shared/services/translationService";
import { useSettings } from "@/hooks/use-settings";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CurrentReservationsPanel() {
  const { toast } = useToast();
  const { exchangeRates } = useSettings();
  const [lang, setLang] = useState<AppLanguage>(() => translator.getLanguage());
  const isEn = lang === "en";

  const [refreshTick, setRefreshTick] = useState(0);
  const [showSettled, setShowSettled] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingReservation, setEditingReservation] = useState<FinancialReservation | null>(null);

  // Form fields
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [currency, setCurrency] = useState<"USD" | "SSP" | "EGP">("USD");
  const [exchangeRate, setExchangeRate] = useState("");
  const [treasuryId, setTreasuryId] = useState("");
  const [parkAmount, setParkAmount] = useState("");
  const [restaurantAmount, setRestaurantAmount] = useState("");
  const [totalAmount, setTotalAmount] = useState("");
  const [totalManualOverride, setTotalManualOverride] = useState(false);
  const [startDatetime, setStartDatetime] = useState("");
  const [endDatetime, setEndDatetime] = useState("");
  const [statement, setStatement] = useState("");

  useEffect(() => {
    const unsubStore = erpStore.subscribe(() => setRefreshTick((t) => t + 1));
    const unsubLang = translator.subscribe((nextLang) => setLang(nextLang));
    return () => {
      unsubStore();
      unsubLang();
    };
  }, []);

  const treasuries = useMemo(
    () => (erpStore.getTreasuries() || []).filter((t: any) => !t.deleted),
    [refreshTick],
  );

  const customers = useMemo(() => erpStore.getParkCustomers() || [], [refreshTick]);

  const allReservations = useMemo(
    () => erpStore.getReservations({ includeSettled: true }),
    [refreshTick],
  );

  const activeReservations = useMemo(
    () => allReservations.filter((r) => r.status !== "settled" && Number(r.remaining_amount || 0) > 0.009),
    [allReservations],
  );

  const settledReservations = useMemo(
    () => allReservations.filter((r) => r.status === "settled" || Number(r.remaining_amount || 0) <= 0.009),
    [allReservations],
  );

  const visibleReservations = useMemo(() => {
    const source = showSettled ? settledReservations : activeReservations;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (r) =>
        r.customer_name.toLowerCase().includes(q) ||
        r.customer_phone.toLowerCase().includes(q) ||
        r.reservation_number.toLowerCase().includes(q) ||
        (r.statement || "").toLowerCase().includes(q),
    );
  }, [showSettled, activeReservations, settledReservations, searchQuery]);

  const activeSummaryUsd = useMemo(
    () => activeReservations.reduce((sum, r) => sum + Number(r.remaining_amount_usd || 0), 0),
    [activeReservations],
  );

  const getDefaultRateForCurrency = (curr: string): number => {
    const code = String(curr || "USD").toUpperCase();
    if (code === "USD") return 1;
    if (code === "SSP") {
      return Number(exchangeRates?.SSP || erpStore.getExchangeRate("SSP") || 3000);
    }
    if (code === "EGP") {
      return Number(exchangeRates?.EGP || erpStore.getExchangeRate("EGP") || 50);
    }
    return Number(erpStore.getExchangeRate(code) || 1);
  };

  const resetFormForCreate = () => {
    const now = new Date();
    const end = new Date(now.getTime() + 4 * 60 * 60 * 1000);
    setEditingReservation(null);
    setCustomerName("");
    setCustomerPhone("");
    setCurrency("USD");
    setExchangeRate("1");
    setTreasuryId(treasuries[0]?.id || "");
    setParkAmount("");
    setRestaurantAmount("");
    setTotalAmount("");
    setTotalManualOverride(false);
    setStartDatetime(toLocalDateTimeInput(now));
    setEndDatetime(toLocalDateTimeInput(end));
    setStatement("");
    setIsModalOpen(true);
  };

  const openEditModal = (res: FinancialReservation) => {
    setEditingReservation(res);
    setCustomerName(res.customer_name);
    setCustomerPhone(res.customer_phone);
    setCurrency((res.currency as "USD" | "SSP" | "EGP") || "USD");
    setExchangeRate(String(res.exchange_rate || 1));
    setTreasuryId(res.treasury_id || treasuries[0]?.id || "");
    setParkAmount(res.park_tickets_amount ? String(res.park_tickets_amount) : "");
    setRestaurantAmount(res.restaurant_amount ? String(res.restaurant_amount) : "");
    setTotalAmount(String(res.total_amount || 0));
    setTotalManualOverride(
      Math.abs((res.park_tickets_amount || 0) + (res.restaurant_amount || 0) - res.total_amount) > 0.01,
    );
    setStartDatetime(res.start_datetime || "");
    setEndDatetime(res.end_datetime || "");
    setStatement(res.statement || "");
    setIsModalOpen(true);
  };

  const handleCurrencyChange = (nextCurr: "USD" | "SSP" | "EGP") => {
    setCurrency(nextCurr);
    setExchangeRate(String(getDefaultRateForCurrency(nextCurr)));
  };

  const handleAllocationChange = (field: "park" | "restaurant", rawVal: string) => {
    const nextPark = field === "park" ? rawVal : parkAmount;
    const nextRest = field === "restaurant" ? rawVal : restaurantAmount;
    if (field === "park") setParkAmount(rawVal);
    else setRestaurantAmount(rawVal);

    if (!totalManualOverride) {
      const sum = (Number(nextPark) || 0) + (Number(nextRest) || 0);
      setTotalAmount(sum > 0 ? String(Number(sum.toFixed(2))) : "");
    }
  };

  const printReceipt = (res: FinancialReservation, targetLang: AppLanguage) => {
    printHalfA4ReservationReceipt({
      referenceNumber: res.reservation_number,
      customerName: res.customer_name,
      customerPhone: res.customer_phone,
      currency: res.currency,
      exchangeRate: res.exchange_rate,
      treasuryName: res.treasury_name,
      totalAmount: res.total_amount,
      parkAmount: res.park_tickets_amount,
      restaurantAmount: res.restaurant_amount,
      settledAmount: res.settled_amount,
      remainingAmount: res.remaining_amount,
      startDatetime: res.start_datetime,
      endDatetime: res.end_datetime,
      description: res.statement,
      status: res.status,
      createdBy: res.created_by,
      createdAt: res.created_at,
      lang: targetLang,
    });
  };

  const handleSave = (printAfterLang?: AppLanguage) => {
    const parkNum = Math.max(0, Number(parkAmount || 0));
    const restNum = Math.max(0, Number(restaurantAmount || 0));
    const totalNum = totalAmount.trim() !== "" ? Number(totalAmount) : parkNum + restNum;
    const rateNum =
      currency === "USD" ? 1 : Number(exchangeRate) > 0 ? Number(exchangeRate) : getDefaultRateForCurrency(currency);

    try {
      let saved: FinancialReservation;
      if (editingReservation) {
        saved = erpStore.updateReservation(editingReservation.id, {
          customer_name: customerName,
          customer_phone: customerPhone,
          currency,
          exchange_rate: rateNum,
          treasury_id: treasuryId,
          park_tickets_amount: parkNum,
          restaurant_amount: restNum,
          total_amount: totalNum,
          start_datetime: startDatetime,
          end_datetime: endDatetime,
          statement,
        });
        toast({
          title: isEn ? "Reservation Updated" : "تم تعديل الحجز بنجاح",
          description: isEn
            ? `Reservation ${saved.reservation_number} has been updated.`
            : `تم تحديث بيانات الحجز رقم ${saved.reservation_number} بنجاح.`,
        });
      } else {
        saved = erpStore.createReservation({
          customer_name: customerName,
          customer_phone: customerPhone,
          currency,
          exchange_rate: rateNum,
          treasury_id: treasuryId,
          park_tickets_amount: parkNum,
          restaurant_amount: restNum,
          total_amount: totalNum,
          start_datetime: startDatetime,
          end_datetime: endDatetime,
          statement,
        });
        toast({
          title: isEn ? "Reservation Saved & Deposited" : "تم حفظ الحجز وإيداعه بالخزينة",
          description: isEn
            ? `Reservation ${saved.reservation_number} created and customer auto-saved.`
            : `تم تسجيل الحجز ${saved.reservation_number} وحفظ العميل تلقائياً في قاعدة العملاء وإيداع المبلغ في ${saved.treasury_name}.`,
        });
      }
      setIsModalOpen(false);
      if (printAfterLang) {
        printReceipt(saved, printAfterLang);
      }
    } catch (err: any) {
      toast({
        title: isEn ? "Validation Error" : "تعذر حفظ الحجز",
        description: err?.message || (isEn ? "Please review the reservation fields." : "يرجى مراجعة بيانات الحجز."),
        variant: "destructive",
      });
    }
  };

  const handleDelete = (res: FinancialReservation) => {
    try {
      erpStore.deleteReservation(res.id);
      toast({
        title: isEn ? "Reservation Deleted" : "تم إلغاء الحجز",
        description: isEn
          ? `Reservation ${res.reservation_number} was reversed and removed.`
          : `تم إلغاء الحجز ${res.reservation_number} وعكس الإيداع من الخزينة.`,
      });
    } catch (err: any) {
      toast({
        title: isEn ? "Cannot Delete Reservation" : "تعذر حذف الحجز",
        description: err?.message || "",
        variant: "destructive",
      });
    }
  };

  const formatDateTimeShort = (dt: string) => {
    if (!dt) return "—";
    try {
      return new Date(dt).toLocaleString(isEn ? "en-US" : "ar-EG", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return dt;
    }
  };

  return (
    <div
      className="rounded-2xl border border-border/80 bg-card shadow-xs overflow-hidden print:hidden"
      dir={isEn ? "ltr" : "rtl"}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-border/70 bg-muted/20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-600/25 bg-teal-600/10 text-teal-700 dark:text-teal-400">
            <CalendarClock className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-black text-foreground">
              {isEn ? "Current Reservations" : "الحجوزات الحالية"}
            </h3>
            <p className="text-xs text-muted-foreground">
              {isEn
                ? `Active unsettled reservations: ${activeReservations.length} • Remaining Balance: $${activeSummaryUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                : `الحجوزات القائمة لحين تصفيتها: ${activeReservations.length} حجز • الرصيد المتبقي: $${activeSummaryUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className={`h-3.5 w-3.5 text-muted-foreground absolute top-1/2 -translate-y-1/2 ${
                isEn ? "left-2.5" : "right-2.5"
              }`}
            />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isEn ? "Search name, phone, #..." : "بحث بالاسم، الهاتف، الرقم..."}
              className={`h-8 text-xs w-44 rounded-lg ${isEn ? "pl-8" : "pr-8"}`}
            />
          </div>

          <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setShowSettled(false)}
              className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                !showSettled
                  ? "bg-teal-700 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isEn ? `Current (${activeReservations.length})` : `الحالية (${activeReservations.length})`}
            </button>
            <button
              type="button"
              onClick={() => setShowSettled(true)}
              className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                showSettled
                  ? "bg-teal-700 text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isEn ? `Settled (${settledReservations.length})` : `المصفّاة (${settledReservations.length})`}
            </button>
          </div>

          <Button
            size="sm"
            onClick={resetFormForCreate}
            className="h-8 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            {isEn ? "New Reservation" : "فتح حجز جديد"}
          </Button>
        </div>
      </div>

      {/* Content */}
      <div className="p-4">
        {visibleReservations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-8 px-4 text-center">
            <p className="text-sm font-bold text-muted-foreground">
              {showSettled
                ? isEn
                  ? "No settled reservations yet."
                  : "لا توجد حجوزات مصفّاة حتى الآن."
                : isEn
                  ? "No active reservations right now. Click 'New Reservation' to create one."
                  : "لا توجد حجوزات حالية قيد الانتظار. اضغط على «فتح حجز جديد» لتسجيل حجز."}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-muted-foreground font-bold">
                  <th className={`py-2.5 px-3 ${isEn ? "text-left" : "text-right"}`}>
                    {isEn ? "Reservation / Customer" : "رقم الحجز / العميل"}
                  </th>
                  <th className={`py-2.5 px-3 ${isEn ? "text-left" : "text-right"}`}>
                    {isEn ? "Schedule & Statement" : "موعد الحجز والبيان"}
                  </th>
                  <th className={`py-2.5 px-3 ${isEn ? "text-left" : "text-right"}`}>
                    {isEn ? "Treasury" : "الخزينة"}
                  </th>
                  <th className={`py-2.5 px-3 ${isEn ? "text-right" : "text-left"}`}>
                    {isEn ? "Park / Restaurant" : "حديقة / مطعم"}
                  </th>
                  <th className={`py-2.5 px-3 ${isEn ? "text-right" : "text-left"}`}>
                    {isEn ? "Total / Remaining" : "الإجمالي / المتبقي"}
                  </th>
                  <th className="py-2.5 px-3 text-center">{isEn ? "Actions" : "إجراءات"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {visibleReservations.map((res) => (
                  <tr key={res.id} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-3 align-top">
                      <div className="font-mono font-bold text-teal-700 dark:text-teal-400">
                        {res.reservation_number}
                      </div>
                      <div className="font-black text-foreground mt-0.5">{res.customer_name}</div>
                      <div className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5 font-mono">
                        <Phone className="h-3 w-3 shrink-0" />
                        <span>{res.customer_phone}</span>
                      </div>
                    </td>

                    <td className="py-3 px-3 align-top max-w-[230px]">
                      <div className="text-[11px] text-foreground font-semibold">
                        <span>{isEn ? "From:" : "من:"} </span>
                        <span className="font-mono">{formatDateTimeShort(res.start_datetime)}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        <span>{isEn ? "To:" : "إلى:"} </span>
                        <span className="font-mono">{formatDateTimeShort(res.end_datetime)}</span>
                      </div>
                      {res.statement && (
                        <div className="text-[11px] text-muted-foreground mt-1 line-clamp-2">
                          {res.statement}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top">
                      <div className="flex items-center gap-1.5 font-bold text-foreground">
                        <Landmark className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span>{res.treasury_name}</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">
                        {res.status === "settled"
                          ? isEn
                            ? "Fully Settled"
                            : "تمت التصفية بالكامل"
                          : res.status === "partially_settled"
                            ? isEn
                              ? "Partially Settled"
                              : "تصفية جزئية"
                            : isEn
                              ? "Active (Deposited)"
                              : "حجز قائم (أُودع بالخزينة)"}
                      </div>
                    </td>

                    <td className={`py-3 px-3 align-top font-mono tabular-nums ${isEn ? "text-right" : "text-left"}`}>
                      <div className="flex items-center justify-end gap-1 text-teal-700 dark:text-teal-400 font-semibold">
                        <Ticket className="h-3 w-3 shrink-0" />
                        <span>
                          {Number(res.park_tickets_amount || 0).toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          {res.currency}
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-1 text-amber-700 dark:text-amber-400 font-semibold mt-0.5">
                        <Utensils className="h-3 w-3 shrink-0" />
                        <span>
                          {Number(res.restaurant_amount || 0).toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{" "}
                          {res.currency}
                        </span>
                      </div>
                    </td>

                    <td className={`py-3 px-3 align-top font-mono tabular-nums ${isEn ? "text-right" : "text-left"}`}>
                      <div className="font-black text-foreground">
                        {Number(res.total_amount || 0).toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}
                        {res.currency}
                      </div>
                      <div
                        className={`text-[11px] font-bold mt-0.5 ${
                          res.remaining_amount <= 0.01
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        {isEn ? "Rem:" : "المتبقي:"}{" "}
                        {Number(res.remaining_amount || 0).toLocaleString("en-US", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{" "}
                        {res.currency}
                      </div>
                      {res.currency !== "USD" && (
                        <div className="text-[10px] text-muted-foreground">
                          ≈ ${Number(res.remaining_amount_usd || 0).toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 align-top">
                      <div className="flex items-center justify-center gap-1 flex-wrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openEditModal(res)}
                          className="h-7 px-2 text-[11px] font-bold gap-1"
                          title={isEn ? "Edit reservation" : "تعديل الحجز"}
                        >
                          <Edit3 className="h-3 w-3" />
                          {isEn ? "Edit" : "تعديل"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => printReceipt(res, "ar")}
                          className="h-7 px-2 text-[11px] font-bold gap-1"
                          title="طباعة إيصال بالعربية (نصف A4)"
                        >
                          <Printer className="h-3 w-3" />
                          عربي
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => printReceipt(res, "en")}
                          className="h-7 px-2 text-[11px] font-bold gap-1"
                          title="Print English Receipt (Half A4)"
                        >
                          <Printer className="h-3 w-3" />
                          EN
                        </Button>
                        {Number(res.settled_amount || 0) <= 0.005 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDelete(res)}
                            className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10"
                            title={isEn ? "Cancel & Delete" : "إلغاء وحذف"}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Reservation Modal */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent
          className="sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl"
          dir={isEn ? "ltr" : "rtl"}
        >
          <DialogHeader>
            <DialogTitle className="text-lg font-black flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-teal-700" />
              {editingReservation
                ? isEn
                  ? `Edit Reservation (${editingReservation.reservation_number})`
                  : `تعديل الحجز (${editingReservation.reservation_number})`
                : isEn
                  ? "New Financial Reservation"
                  : "فتح حجز جديد"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {isEn
                ? "Customer details are saved automatically to the Customers database, and the reservation deposit enters the selected treasury immediately."
                : "يتم حفظ بيانات العميل تلقائياً في قاعدة العملاء، ويدخل مبلغ الحجز في الخزينة المختارة فوراً ليُصفّى لاحقاً في وردية الحديقة أو المطعم دون تكرار."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 py-2">
            {/* Customer Name */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-teal-700" />
                {isEn ? "Customer Name *" : "اسم العميل *"}
              </Label>
              <Input
                list="reservation-existing-customers"
                value={customerName}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomerName(val);
                  const matched = customers.find(
                    (c: any) => c.name_ar?.trim().toLowerCase() === val.trim().toLowerCase(),
                  );
                  if (matched?.phone && !customerPhone) {
                    setCustomerPhone(matched.phone);
                  }
                }}
                placeholder={isEn ? "Full customer name" : "اكتب اسم العميل (يُحفظ تلقائياً)..."}
                className="h-9 text-xs font-semibold"
              />
              <datalist id="reservation-existing-customers">
                {customers.map((c: any) => (
                  <option key={c.id} value={c.name_ar} />
                ))}
              </datalist>
            </div>

            {/* Customer Phone */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-teal-700" />
                {isEn ? "Phone Number *" : "رقم التليفون *"}
              </Label>
              <Input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder={isEn ? "e.g. +211 9xx xxx xxx" : "رقم هاتف العميل..."}
                className="h-9 text-xs font-mono font-semibold"
              />
            </div>

            {/* Currency */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">
                {isEn ? "Reservation Currency *" : "عملة الحجز *"}
              </Label>
              <select
                value={currency}
                onChange={(e) => handleCurrencyChange(e.target.value as "USD" | "SSP" | "EGP")}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-bold"
              >
                <option value="USD">{isEn ? "USD — US Dollar ($)" : "USD — دولار أمريكي ($)"}</option>
                <option value="SSP">
                  {isEn ? "SSP — South Sudanese Pound" : "SSP — جنيه جنوب سوداني"}
                </option>
                <option value="EGP">{isEn ? "EGP — Egyptian Pound" : "EGP — جنيه مصري"}</option>
              </select>
            </div>

            {/* Exchange Rate (if non-USD) or Treasury */}
            {currency !== "USD" ? (
              <div className="space-y-1.5">
                <Label className="text-xs font-bold">
                  {isEn ? `Exchange Rate (1 USD = ? ${currency})` : `معامل الصرف (1 دولار = ؟ ${currency})`}
                </Label>
                <Input
                  type="number"
                  step="any"
                  min="0.01"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  className="h-9 text-xs font-mono font-bold"
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label className="text-xs font-bold flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-teal-700" />
                  {isEn ? "Receiving Treasury *" : "اختيار الخزينة المستلمة *"}
                </Label>
                <select
                  value={treasuryId}
                  onChange={(e) => setTreasuryId(e.target.value)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-bold"
                >
                  {treasuries.map((tr: any) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name_ar} ({tr.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Treasury row when currency !== USD */}
            {currency !== "USD" && (
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-bold flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-teal-700" />
                  {isEn ? "Receiving Treasury *" : "اختيار الخزينة المستلمة *"}
                </Label>
                <select
                  value={treasuryId}
                  onChange={(e) => setTreasuryId(e.target.value)}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs font-bold"
                >
                  {treasuries.map((tr: any) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.name_ar} ({tr.currency})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Park Tickets Allocation */}
            <div className="space-y-1.5 rounded-xl border border-teal-600/25 bg-teal-500/5 p-3">
              <Label className="text-xs font-bold flex items-center gap-1.5 text-teal-800 dark:text-teal-300">
                <Ticket className="h-3.5 w-3.5" />
                {isEn ? "Park Entry Tickets (Park Shift)" : "حجز تذاكر الدخول (يدخل في وردية الحديقة)"}
              </Label>
              <Input
                type="number"
                step="any"
                min="0"
                value={parkAmount}
                onChange={(e) => handleAllocationChange("park", e.target.value)}
                placeholder="0.00"
                className="h-9 text-sm font-mono font-black bg-background"
              />
            </div>

            {/* Restaurant Allocation */}
            <div className="space-y-1.5 rounded-xl border border-amber-600/25 bg-amber-500/5 p-3">
              <Label className="text-xs font-bold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                <Utensils className="h-3.5 w-3.5" />
                {isEn ? "Restaurant Booking (Restaurant Shift)" : "جزء حجز المطعم (يدخل في وردية المطعم)"}
              </Label>
              <Input
                type="number"
                step="any"
                min="0"
                value={restaurantAmount}
                onChange={(e) => handleAllocationChange("restaurant", e.target.value)}
                placeholder="0.00"
                className="h-9 text-sm font-mono font-black bg-background"
              />
            </div>

            {/* Total Reservation Amount */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs font-bold">
                {isEn
                  ? `Total Reservation Amount (${currency}) *`
                  : `إجمالي مبلغ الحجز (${currency}) *`}
              </Label>
              <Input
                type="number"
                step="any"
                min="0.01"
                value={totalAmount}
                onChange={(e) => {
                  setTotalManualOverride(true);
                  setTotalAmount(e.target.value);
                }}
                placeholder="0.00"
                className="h-10 text-base font-mono font-black"
              />
              {currency !== "USD" && Number(totalAmount) > 0 && Number(exchangeRate) > 0 && (
                <p className="text-[11px] text-muted-foreground font-mono">
                  ≈ ${(Number(totalAmount) / Number(exchangeRate)).toLocaleString("en-US", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{" "}
                  USD
                </p>
              )}
            </div>

            {/* Start Date & Time */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">
                {isEn ? "Start Date & Time *" : "تاريخ ووقت ابتداء الحجز *"}
              </Label>
              <Input
                type="datetime-local"
                value={startDatetime}
                onChange={(e) => setStartDatetime(e.target.value)}
                className="h-9 text-xs font-mono"
              />
            </div>

            {/* End Date & Time */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">
                {isEn ? "End Date & Time *" : "تاريخ ووقت انتهاء الحجز *"}
              </Label>
              <Input
                type="datetime-local"
                value={endDatetime}
                onChange={(e) => setEndDatetime(e.target.value)}
                className="h-9 text-xs font-mono"
              />
            </div>

            {/* Statement / Notes */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs font-bold">
                {isEn ? "Statement / Details" : "البيان / تفاصيل الحجز"}
              </Label>
              <textarea
                value={statement}
                onChange={(e) => setStatement(e.target.value)}
                rows={2}
                placeholder={
                  isEn
                    ? "Enter booking statement, table or family group details..."
                    : "اكتب بيان الحجز وتفاصيل التذاكر أو طاولة المطعم..."
                }
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsModalOpen(false)}
              className="rounded-lg text-xs font-bold"
            >
              {isEn ? "Cancel" : "إلغاء"}
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleSave("ar")}
                className="rounded-lg text-xs font-bold gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                {isEn ? "Save & Print AR" : "حفظ وطباعة عربي"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleSave("en")}
                className="rounded-lg text-xs font-bold gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                {isEn ? "Save & Print EN" : "حفظ وطباعة EN"}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => handleSave()}
                className="rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-black gap-1.5"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {editingReservation
                  ? isEn
                    ? "Save Changes"
                    : "حفظ التعديلات"
                  : isEn
                    ? "Save Reservation"
                    : "حفظ الحجز"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
