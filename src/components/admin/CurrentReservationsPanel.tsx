import React, { useEffect, useMemo, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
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
  QrCode,
  Share2,
  Copy,
  Check,
  ExternalLink,
  ScanLine,
  LayoutGrid,
} from "lucide-react";
import { erpStore, type FinancialReservation } from "@/shared/services/erpStore";
import { printHalfA4ReservationReceipt } from "@/shared/utils/printAccountingDocument";
import {
  DREAM_PARK_LOGO_URL,
  buildReservationInviteLink,
  buildReservationQrToken,
  formatPassDateTime,
  generateReservationPassCode,
  getDefaultWelcomeLines,
  normalizeWelcomeLines,
  printA4FourPartReservationPass,
} from "@/shared/services/reservationPassService";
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
  const [generateQrOnSave, setGenerateQrOnSave] = useState(false);
  const [qrPassCodeDraft, setQrPassCodeDraft] = useState("");
  const [welcomeLine1, setWelcomeLine1] = useState("");
  const [welcomeLine2, setWelcomeLine2] = useState("");
  const [welcomeLine3, setWelcomeLine3] = useState("");

  // QR Pass & Share Modal state
  const [activeQrReservation, setActiveQrReservation] = useState<FinancialReservation | null>(null);
  const [qrEditLine1, setQrEditLine1] = useState("");
  const [qrEditLine2, setQrEditLine2] = useState("");
  const [qrEditLine3, setQrEditLine3] = useState("");
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [isPrinting4Up, setIsPrinting4Up] = useState(false);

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
    const defaults = getDefaultWelcomeLines(lang);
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
    setGenerateQrOnSave(false);
    setQrPassCodeDraft("");
    setWelcomeLine1(defaults[0] || "");
    setWelcomeLine2(defaults[1] || "");
    setWelcomeLine3("");
    setIsModalOpen(true);
  };

  const openEditModal = (res: FinancialReservation) => {
    const passLang: "ar" | "en" = res.issued_lang === "en" ? "en" : "ar";
    const lines = normalizeWelcomeLines(res.welcome_lines, passLang);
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
    setGenerateQrOnSave(Boolean(res.qr_pass_code));
    setQrPassCodeDraft(res.qr_pass_code || "");
    setWelcomeLine1(lines[0] || "");
    setWelcomeLine2(lines[1] || "");
    setWelcomeLine3(lines[2] || "");
    setIsModalOpen(true);
  };

  const openQrPassModal = (res: FinancialReservation) => {
    const passLang: "ar" | "en" = res.issued_lang === "en" ? "en" : "ar";
    const ensured = res.qr_pass_code
      ? res
      : erpStore.ensureReservationQrPass(res.id, {
          issued_lang: passLang,
          welcome_lines: getDefaultWelcomeLines(passLang),
        });
    const lines = normalizeWelcomeLines(ensured.welcome_lines, passLang);
    setActiveQrReservation(ensured);
    setQrEditLine1(lines[0] || "");
    setQrEditLine2(lines[1] || "");
    setQrEditLine3(lines[2] || "");
    setCopiedInvite(false);
  };

  const handleSaveQrWelcomeLines = () => {
    if (!activeQrReservation) return;
    const passLang: "ar" | "en" = activeQrReservation.issued_lang === "en" ? "en" : "ar";
    const lines = [qrEditLine1, qrEditLine2, qrEditLine3].map((l) => l.trim()).filter(Boolean);
    const updated = erpStore.ensureReservationQrPass(activeQrReservation.id, {
      issued_lang: passLang,
      welcome_lines: lines.length > 0 ? lines : getDefaultWelcomeLines(passLang),
    });
    setActiveQrReservation(updated);
    toast({
      title: passLang === "en" ? "QR Welcome Lines Saved" : "تم حفظ العبارات الترحيبية على الباركود",
    });
  };

  const handlePrintA4FourPart = async (res: FinancialReservation) => {
    setIsPrinting4Up(true);
    try {
      await printA4FourPartReservationPass(res);
    } finally {
      setIsPrinting4Up(false);
    }
  };

  const handleCopyInviteLink = async (res: FinancialReservation) => {
    const link = buildReservationInviteLink(res);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInvite(true);
      toast({
        title: res.issued_lang === "en" ? "Invitation Link Copied" : "تم نسخ رابط الدعوة والكيو آر",
        description: link,
      });
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      toast({ title: link });
    }
  };

  const handleShareInviteLink = async (res: FinancialReservation) => {
    const link = buildReservationInviteLink(res);
    const passEn = res.issued_lang === "en";
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: passEn
            ? `Dream Park Juba Invitation — ${res.customer_name}`
            : `دعوة Dream Park Juba — ${res.customer_name}`,
          text: passEn
            ? `Your official Dream Park Juba QR entry pass (${res.reservation_number}):`
            : `بطاقة الدعوة والكيو آر الخاصة بحجزكم في Dream Park Juba (${res.reservation_number}):`,
          url: link,
        });
        return;
      } catch {
        // cancelled or unavailable
      }
    }
    await handleCopyInviteLink(res);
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

  const handleSave = (options?: { printAfterLang?: AppLanguage; openQrAfter?: boolean }) => {
    const parkNum = Math.max(0, Number(parkAmount || 0));
    const restNum = Math.max(0, Number(restaurantAmount || 0));
    const totalNum = totalAmount.trim() !== "" ? Number(totalAmount) : parkNum + restNum;
    const rateNum =
      currency === "USD" ? 1 : Number(exchangeRate) > 0 ? Number(exchangeRate) : getDefaultRateForCurrency(currency);
    const shouldGenerateQr = generateQrOnSave || Boolean(options?.openQrAfter);
    const issuedLang: "ar" | "en" = editingReservation?.issued_lang || (lang === "en" ? "en" : "ar");
    const draftWelcomeLines = [welcomeLine1, welcomeLine2, welcomeLine3]
      .map((l) => l.trim())
      .filter(Boolean);
    const resolvedQrCode = shouldGenerateQr
      ? qrPassCodeDraft.trim() || generateReservationPassCode(editingReservation?.reservation_number || `RES-${Date.now().toString().slice(-4)}`)
      : qrPassCodeDraft.trim() || undefined;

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
          issued_lang: issuedLang,
          qr_pass_code: resolvedQrCode,
          welcome_lines: draftWelcomeLines.length > 0 ? draftWelcomeLines : undefined,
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
          issued_lang: issuedLang,
          qr_pass_code: resolvedQrCode,
          welcome_lines: draftWelcomeLines.length > 0 ? draftWelcomeLines : undefined,
        });
        toast({
          title: isEn ? "Reservation Saved & Deposited" : "تم حفظ الحجز وإيداعه بالخزينة",
          description: isEn
            ? `Reservation ${saved.reservation_number} created and customer auto-saved.`
            : `تم تسجيل الحجز ${saved.reservation_number} وحفظ العميل تلقائياً في قاعدة العملاء وإيداع المبلغ في ${saved.treasury_name}.`,
        });
      }
      setIsModalOpen(false);
      if (options?.printAfterLang) {
        printReceipt(saved, options.printAfterLang);
      }
      if (shouldGenerateQr || options?.openQrAfter) {
        openQrPassModal(saved);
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

          <a
            href="/gate-scanner"
            className="inline-flex items-center justify-center h-8 px-3 rounded-lg border border-teal-700/30 bg-teal-600/10 text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 font-bold text-xs gap-1.5 transition-colors no-underline whitespace-nowrap"
          >
            <ScanLine className="h-3.5 w-3.5" />
            {isEn ? "Gate Security Scanner" : "صفحة أمن البوابة"}
          </a>

          <Button
            size="sm"
            onClick={resetFormForCreate}
            className="h-8 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs gap-1.5 whitespace-nowrap"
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
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-bold text-teal-700 dark:text-teal-400">
                          {res.reservation_number}
                        </span>
                        {res.reservation_type === "event" && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300 border border-violet-300 dark:border-violet-700 text-[10px] font-black">
                            {isEn ? "Event / Party" : "إيفنت / حفلة"}
                          </span>
                        )}
                      </div>
                      {res.linked_voucher_ref && (
                        <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                          {isEn ? "Voucher" : "سند قبض"}: #{res.linked_voucher_ref}
                        </div>
                      )}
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
                          onClick={() => openQrPassModal(res)}
                          className="h-7 px-2 text-[11px] font-bold gap-1 border-teal-600/40 text-teal-800 dark:text-teal-300 hover:bg-teal-500/10"
                          title={isEn ? "QR Pass, Print A4 4-Part & Share Link" : "توليد ومشاركة باركود الحجز وطباعة A4"}
                        >
                          <QrCode className="h-3 w-3" />
                          {isEn ? "QR Pass" : "كيو آر"}
                        </Button>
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
                          title={isEn ? "Print Arabic Receipt (Half A4)" : "طباعة إيصال بالعربية (نصف A4)"}
                        >
                          <Printer className="h-3 w-3" />
                          {isEn ? "AR" : "عربي"}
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

            {/* Generate Reservation QR Code & Welcome Lines Section */}
            <div className="sm:col-span-2 rounded-xl border border-teal-700/25 bg-teal-500/5 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-black text-foreground flex items-center gap-1.5">
                    <QrCode className="h-4 w-4 text-teal-700" />
                    {isEn
                      ? "Event QR Pass & Welcome Lines (Dream Park Juba)"
                      : "توليد باركود / كيو آر للحجز وعبارات الترحيب (Dream Park Juba)"}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {isEn
                      ? "Issued automatically in English (current language) with event schedule, A4 4-part print & shareable invitation link."
                      : "يصدر تلقائياً باللغة الحالية للحجز مع المواعيد وطباعة A4 مقسمة إلى 4 أجزاء ورابط مشاركة للضيوف."}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={generateQrOnSave ? "default" : "outline"}
                  onClick={() => {
                    const next = !generateQrOnSave;
                    setGenerateQrOnSave(next);
                    if (next && !qrPassCodeDraft) {
                      setQrPassCodeDraft(
                        generateReservationPassCode(
                          editingReservation?.reservation_number || `RES-${Date.now().toString().slice(-4)}`,
                        ),
                      );
                    }
                  }}
                  className={`h-8 rounded-lg text-xs font-black gap-1.5 ${
                    generateQrOnSave ? "bg-teal-700 hover:bg-teal-800 text-white" : ""
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {generateQrOnSave
                    ? isEn
                      ? "QR Pass Enabled"
                      : "تم تفعيل توليد الباركود ✓"
                    : isEn
                      ? "Generate Reservation Barcode / QR"
                      : "توليد باركود / كيو آر للحجز"}
                </Button>
              </div>

              {generateQrOnSave && (
                <div className="space-y-2.5 pt-2 border-t border-teal-700/15">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {isEn ? "Pass Code:" : "كود الباركود:"}{" "}
                      <strong className="font-mono text-foreground">{qrPassCodeDraft}</strong>
                    </span>
                    <span>
                      {isEn ? "Issued Language: English" : "لغة الإصدار: العربية"}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-bold">
                      {isEn ? "Welcome Line 1 (Headline on QR Card)" : "السطر الترحيبي الأول (يظهر أعلى الكيو آر)"}
                    </Label>
                    <Input
                      value={welcomeLine1}
                      onChange={(e) => setWelcomeLine1(e.target.value)}
                      placeholder={
                        isEn
                          ? "Welcome to Dream Park Juba!"
                          : "أهلاً ومرحباً بكم في Dream Park Juba!"
                      }
                      className="h-8 text-xs bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-bold">
                      {isEn ? "Welcome Line 2 (Custom Message)" : "السطر الترحيبي الثاني (رسالة خاصة للضيوف)"}
                    </Label>
                    <Input
                      value={welcomeLine2}
                      onChange={(e) => setWelcomeLine2(e.target.value)}
                      placeholder={
                        isEn
                          ? "We are delighted to celebrate with you..."
                          : "يسعدنا استقبالكم ونتمنى لكم أوقاتاً رائعة..."
                      }
                      className="h-8 text-xs bg-background"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] font-bold">
                      {isEn ? "Welcome Line 3 (Optional Extra Note)" : "السطر الترحيبي الثالث (اختياري)"}
                    </Label>
                    <Input
                      value={welcomeLine3}
                      onChange={(e) => setWelcomeLine3(e.target.value)}
                      placeholder={
                        isEn
                          ? "Optional dress code, hall, or family greeting..."
                          : "ملاحظة ترحيبية إضافية أو اسم المناسبة..."
                      }
                      className="h-8 text-xs bg-background"
                    />
                  </div>
                </div>
              )}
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
                onClick={() => handleSave({ printAfterLang: "ar" })}
                className="rounded-lg text-xs font-bold gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                {isEn ? "Save & Print AR" : "حفظ وطباعة عربي"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleSave({ printAfterLang: "en" })}
                className="rounded-lg text-xs font-bold gap-1.5"
              >
                <Printer className="h-3.5 w-3.5" />
                {isEn ? "Save & Print EN" : "حفظ وطباعة EN"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleSave({ openQrAfter: true })}
                className="rounded-lg text-xs font-bold gap-1.5 border-teal-700/40 text-teal-800 dark:text-teal-300"
              >
                <QrCode className="h-3.5 w-3.5" />
                {isEn ? "Save & Generate QR" : "حفظ وتوليد الكيو آر"}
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

      {/* QR Pass, Welcome Lines, A4 4-Part Print & Share Invitation Link Modal */}
      <Dialog
        open={Boolean(activeQrReservation)}
        onOpenChange={(open) => {
          if (!open) setActiveQrReservation(null);
        }}
      >
        {activeQrReservation && (() => {
          const passLang: "ar" | "en" = activeQrReservation.issued_lang === "en" ? "en" : "ar";
          const passEn = passLang === "en";
          const qrToken = buildReservationQrToken(activeQrReservation);
          const inviteUrl = buildReservationInviteLink(activeQrReservation);

          return (
            <DialogContent
              className="sm:max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl"
              dir={passEn ? "ltr" : "rtl"}
            >
              <DialogHeader>
                <DialogTitle className="text-lg font-black flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-teal-700" />
                  {passEn
                    ? `Dream Park Juba Event QR Pass (${activeQrReservation.reservation_number})`
                    : `بطاقة وكيو آر الحجز — Dream Park Juba (${activeQrReservation.reservation_number})`}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {passEn
                    ? "Print on A4 (divided into 4 equal passes) or share the digital invitation link with your guests."
                    : "يمكنك طباعة البطاقة على صفحة A4 مقسمة إلى 4 أجزاء أو مشاركة الرابط المباشر مع الضيوف لمسحه عند البوابة."}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 py-2">
                {/* Live Card Preview */}
                <div className="rounded-xl border-2 border-teal-800/30 bg-white text-slate-900 p-4 flex flex-col items-center text-center space-y-3">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={DREAM_PARK_LOGO_URL}
                      alt="Dream Park Juba"
                      className="w-11 h-11 rounded-full object-cover border border-amber-500/60"
                    />
                    <div className={passEn ? "text-left" : "text-right"}>
                      <div className="text-sm font-black text-teal-900">Dream Park Juba</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {activeQrReservation.reservation_number}
                      </div>
                    </div>
                  </div>

                  <div className="w-full rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 space-y-0.5">
                    <p className="text-xs font-black text-slate-900">
                      {qrEditLine1 || (passEn ? "Welcome to Dream Park Juba!" : "أهلاً ومرحباً بكم في Dream Park Juba!")}
                    </p>
                    {qrEditLine2 && <p className="text-[11px] text-slate-600">{qrEditLine2}</p>}
                    {qrEditLine3 && <p className="text-[11px] text-slate-500">{qrEditLine3}</p>}
                  </div>

                  <div className="p-2.5 rounded-xl border-2 border-teal-800 bg-white">
                    <QRCodeSVG value={qrToken} size={150} level="M" includeMargin />
                  </div>

                  <div className="font-mono text-[11px] font-bold text-slate-700">
                    {activeQrReservation.qr_pass_code}
                  </div>

                  <div className="w-full border-t border-slate-200 pt-2 text-[11px] space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">{passEn ? "Guest:" : "العميل:"}</span>
                      <span className="font-bold text-slate-900">{activeQrReservation.customer_name}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">{passEn ? "Start:" : "البداية:"}</span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatPassDateTime(activeQrReservation.start_datetime, passLang)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">{passEn ? "End:" : "النهاية:"}</span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatPassDateTime(activeQrReservation.end_datetime, passLang)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Controls: Welcome Lines + Share + A4 4-Part Print */}
                <div className="flex flex-col justify-between space-y-4">
                  <div className="space-y-2.5">
                    <div className="text-xs font-black text-foreground">
                      {passEn ? "Custom Welcome Lines on QR Pass" : "العبارات الترحيبية على بطاقة الكيو آر"}
                    </div>
                    <Input
                      value={qrEditLine1}
                      onChange={(e) => setQrEditLine1(e.target.value)}
                      placeholder={passEn ? "Welcome Line 1..." : "السطر الترحيبي الأول..."}
                      className="h-8 text-xs"
                    />
                    <Input
                      value={qrEditLine2}
                      onChange={(e) => setQrEditLine2(e.target.value)}
                      placeholder={passEn ? "Welcome Line 2..." : "السطر الترحيبي الثاني..."}
                      className="h-8 text-xs"
                    />
                    <Input
                      value={qrEditLine3}
                      onChange={(e) => setQrEditLine3(e.target.value)}
                      placeholder={passEn ? "Welcome Line 3 (optional)..." : "السطر الترحيبي الثالث (اختياري)..."}
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleSaveQrWelcomeLines}
                      className="w-full h-8 text-xs font-bold"
                    >
                      {passEn ? "Save Welcome Lines" : "حفظ العبارات الترحيبية"}
                    </Button>
                  </div>

                  {/* Shareable Invite Link */}
                  <div className="space-y-2 pt-3 border-t border-border">
                    <div className="text-xs font-black text-foreground">
                      {passEn ? "Shareable Guest Invitation Link" : "رابط الدعوة القابل للمشاركة"}
                    </div>
                    <Input
                      dir="ltr"
                      readOnly
                      value={inviteUrl}
                      className="h-8 font-mono text-[11px] bg-muted/40 select-all"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCopyInviteLink(activeQrReservation)}
                        className="h-8 text-xs font-bold gap-1.5"
                      >
                        {copiedInvite ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        {passEn ? "Copy Link" : "نسخ الرابط"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void handleShareInviteLink(activeQrReservation)}
                        className="h-8 text-xs font-bold gap-1.5"
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        {passEn ? "Share Link" : "مشاركة الرابط"}
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={inviteUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-bold gap-1.5 no-underline text-foreground"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {passEn ? "Preview Invite" : "معاينة الدعوة"}
                      </a>
                      <a
                        href="/gate-scanner"
                        className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-teal-700/30 bg-teal-600/10 hover:bg-teal-600/20 text-xs font-bold gap-1.5 no-underline text-teal-800 dark:text-teal-300"
                      >
                        <ScanLine className="h-3.5 w-3.5" />
                        {passEn ? "Gate Scanner" : "أمن البوابة"}
                      </a>
                    </div>
                  </div>

                  {/* Print A4 4-Part Primary CTA */}
                  <Button
                    type="button"
                    disabled={isPrinting4Up}
                    onClick={() => void handlePrintA4FourPart(activeQrReservation)}
                    className="w-full h-10 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-black text-xs gap-2"
                  >
                    <LayoutGrid className="h-4 w-4" />
                    {passEn
                      ? "Print A4 Sheet (4 Equal Passes)"
                      : "طباعة صفحة A4 (مقسمة إلى 4 أجزاء)"}
                  </Button>
                </div>
              </div>
            </DialogContent>
          );
        })()}
      </Dialog>
    </div>
  );
}
