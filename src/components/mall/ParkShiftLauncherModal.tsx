import React, { useState, useEffect, useMemo } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Trees,
  PlusCircle,
  Play,
  Edit,
  Trash2,
  Lock,
  UserCheck,
  Clock,
  DollarSign,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ShoppingBag,
  CheckCircle2,
  Landmark,
  RefreshCw,
} from "lucide-react";
import { erpStore, ParkShift, Employee } from "@/shared/services/erpStore";
import {
  getCurrentUserIdentitySync,
  canCurrentUserEditExchangeRate,
} from "@/shared/services/userAuthorization";
import { shiftAuditService } from "@/features/shifts/services/shiftAuditService";
import { toast } from "sonner";
import { useSettings } from "@/hooks/use-settings";

interface ParkShiftLauncherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPOS?: (shift: ParkShift) => void;
  onRequestCloseShift?: (shift: ParkShift) => void;
}

export function ParkShiftLauncherModal({
  isOpen,
  onClose,
  onOpenPOS,
  onRequestCloseShift,
}: ParkShiftLauncherModalProps) {
  const [state, setState] = useState(erpStore.getState());
  const [isNewShiftFormOpen, setIsNewShiftFormOpen] = useState(false);

  const currentIdentity = useMemo(
    () => getCurrentUserIdentitySync(),
    [isOpen, state.currentUserEmail],
  );
  const isCashier = currentIdentity.isCashier;
  const canCloseShifts = currentIdentity.canCloseShifts;
  const canEditExchangeRate = canCurrentUserEditExchangeRate();
  const { exchangeRates } = useSettings();
  const referenceSspRate = Number(exchangeRates?.SSP || erpStore.getExchangeRate("SSP") || 0);

  // Unified New Shift Form State
  const [autoShiftNumber, setAutoShiftNumber] = useState("");
  const [customShiftNumber, setCustomShiftNumber] = useState("");
  const [openingBalanceUsd, setOpeningBalanceUsd] = useState<string>("0");
  const [openingBalanceSsp, setOpeningBalanceSsp] = useState<string>("0");
  const [shiftCurrency, setShiftCurrency] = useState<"USD" | "SSP" | "EGP">("USD");
  const [shiftExchangeRate, setShiftExchangeRate] = useState<string>("");
  const [selectedCashierType, setSelectedCashierType] = useState<"hr" | "manual">("hr");
  const [selectedHrEmployeeId, setSelectedHrEmployeeId] = useState<string>("");
  const [manualCashierName, setManualCashierName] = useState<string>("");
  const [shiftNotes, setShiftNotes] = useState<string>("");
  const [usdWalletSafeId, setUsdWalletSafeId] = useState<string>("");
  const [sspWalletSafeId, setSspWalletSafeId] = useState<string>("");

  // Edit Shift State (Manager only)
  const [editingShift, setEditingShift] = useState<ParkShift | null>(null);
  const [editShiftNumber, setEditShiftNumber] = useState("");
  const [editCashierName, setEditCashierName] = useState("");
  const [editOpeningBalanceUsd, setEditOpeningBalanceUsd] = useState("0");
  const [editOpeningBalanceSsp, setEditOpeningBalanceSsp] = useState("0");
  const [editExchangeRate, setEditExchangeRate] = useState("");
  const [editNotes, setEditNotes] = useState("");

  // Delete Confirmation State
  const [deletingShift, setDeletingShift] = useState<ParkShift | null>(null);

  useEffect(() => {
    const unsub = erpStore.subscribe(() => {
      setState(erpStore.getState());
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (isOpen) {
      void shiftAuditService.syncOpenShiftsFromSupabase(erpStore);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      const generated = erpStore.generateUniqueParkShiftNumber();
      setAutoShiftNumber(generated);
      const shiftIndex = (state.parkShifts?.length || 0) + 1;
      setCustomShiftNumber(
        `وردية حديقة #${shiftIndex} - ${new Date().toLocaleDateString("ar-EG")}`,
      );
      setOpeningBalanceUsd("0");
      setOpeningBalanceSsp("0");
      setShiftCurrency("USD");
      setShiftExchangeRate(referenceSspRate > 0 ? String(referenceSspRate) : "");
      setShiftNotes("");

      const activeSafeIds = new Set(
        (state.treasuries || []).filter((t) => t && !t.deleted).map((t) => t.id),
      );
      const opWallets = erpStore.syncParkOperationalTreasuriesWithActiveSafes({
        autoMatch: true,
        save: false,
      });
      const usdW = opWallets.find((w) => w.currency === "USD");
      const sspW = opWallets.find((w) => w.currency === "SSP");
      setUsdWalletSafeId(
        usdW?.linked_real_treasury_id && activeSafeIds.has(usdW.linked_real_treasury_id)
          ? usdW.linked_real_treasury_id
          : "",
      );
      setSspWalletSafeId(
        sspW?.linked_real_treasury_id && activeSafeIds.has(sspW.linked_real_treasury_id)
          ? sspW.linked_real_treasury_id
          : "",
      );

      if (isCashier) {
        setSelectedCashierType("manual");
        setManualCashierName(
          currentIdentity.fullName || currentIdentity.username || "كاشير الحديقة",
        );
      } else {
        const cashiers = (state.employees || []).filter(
          (e) =>
            e.status === "active" &&
            (e.job_title?.includes("كاشير") ||
              e.job_title?.includes("مبيعات") ||
              e.department?.includes("الصالة") ||
              e.department?.includes("المبيعات")),
        );
        if (cashiers.length > 0) {
          setSelectedHrEmployeeId(cashiers[0].id);
        } else if (state.employees && state.employees.length > 0) {
          setSelectedHrEmployeeId(state.employees[0].id);
        } else {
          setSelectedCashierType("manual");
          setManualCashierName("كاشير الحديقة");
        }
      }
    }
  }, [isOpen, state.parkShifts?.length, state.employees, isCashier, currentIdentity]);

  const hrEmployees: Employee[] = useMemo(() => {
    return (state.employees || []).filter((e) => e.status === "active");
  }, [state.employees]);

  const realTreasuries = useMemo(() => {
    return (state.treasuries || []).filter((t) => !t.deleted);
  }, [state.treasuries]);

  const cashierActiveShift: ParkShift | null = useMemo(() => {
    if (!isCashier) return null;
    return erpStore.getCashierOpenParkShift();
  }, [isCashier, state.parkShifts, state.parkActiveShift, currentIdentity]);

  const openShifts: ParkShift[] = useMemo(() => {
    const allOpen = (state.parkShifts || []).filter((s) => s.status === "open");
    if (isCashier) {
      return cashierActiveShift ? [cashierActiveShift] : [];
    }
    return allOpen;
  }, [state.parkShifts, isCashier, cashierActiveShift]);

  useEffect(() => {
    if (isOpen) {
      if (isCashier && cashierActiveShift) {
        setIsNewShiftFormOpen(false);
      } else if (openShifts.length === 0) {
        setIsNewShiftFormOpen(true);
      }
    }
  }, [isOpen, openShifts.length, isCashier, cashierActiveShift]);

  const handleStartShift = () => {
    if (!customShiftNumber.trim()) {
      toast.error("يرجى إدخال اسم الوردية");
      return;
    }

    const trimmedRate = shiftExchangeRate.trim();
    const parsedShiftRate = trimmedRate ? Number(trimmedRate) : referenceSspRate;
    if (shiftCurrency !== "USD" && (!Number.isFinite(parsedShiftRate) || parsedShiftRate <= 0)) {
      toast.error(
        "يرجى إدخال معامل صرف صحيح أكبر من صفر أو ضبط المعامل الأساسي في الشريط العلوي",
      );
      return;
    }

    if (isCashier && cashierActiveShift) {
      toast.error("لديك وردية مفتوحة بالفعل");
      return;
    }

    if (!usdWalletSafeId || !sspWalletSafeId) {
      toast.error(
        "يجب ربط محفظة الدولار (USD) ومحفظة الجنيه السوداني (SSP) بالخزينة الخاصة بكل منهما قبل بدء الشفت",
      );
      return;
    }

    let finalCashierName = "";
    let finalCashierId = currentIdentity.userId || undefined;
    const finalCashierUsername = currentIdentity.username || undefined;

    if (isCashier) {
      finalCashierName =
        currentIdentity.fullName ||
        currentIdentity.username ||
        manualCashierName.trim() ||
        "كاشير الحديقة";
    } else if (selectedCashierType === "hr") {
      const emp = hrEmployees.find((e) => e.id === selectedHrEmployeeId);
      finalCashierName = emp ? emp.name : "كاشير الحديقة";
      finalCashierId = emp?.id || currentIdentity.userId;
    } else {
      finalCashierName = manualCashierName.trim() || "كاشير الحديقة";
    }

    const parsedOpeningUsd = Math.max(0, Number(openingBalanceUsd) || 0);
    const parsedOpeningSsp = Math.max(0, Math.round(Number(openingBalanceSsp) || 0));

    try {
      const newShift = erpStore.startNewParkShift({
        auto_shift_number: autoShiftNumber || erpStore.generateUniqueParkShiftNumber(),
        shift_number: customShiftNumber.trim(),
        cashier_name: finalCashierName,
        cashier_id: finalCashierId,
        cashier_username: finalCashierUsername,
        cashier_type: isCashier ? "account" : (selectedCashierType as "hr" | "manual"),
        currency: shiftCurrency,
        exchange_rate: parsedShiftRate > 0 ? parsedShiftRate : 1,
        ssp_exchange_rate: parsedShiftRate > 0 ? parsedShiftRate : 1,
        require_exchange_rate: true,
        wallet_links: {
          USD: usdWalletSafeId,
          SSP: sspWalletSafeId,
        },
        opening_balance_usd: parsedOpeningUsd,
        opening_balance_ssp: parsedOpeningSsp,
        opening_notes: shiftNotes.trim() || undefined,
        notes: shiftNotes.trim() || undefined,
      });

      toast.success(`تم فتح ${newShift.shift_number} — العملة: ${shiftCurrency}`);
      onClose();
      if (onOpenPOS) onOpenPOS(newShift);
    } catch (err: any) {
      toast.error(err.message || "فشل فتح الوردية");
    }
  };

  const handleEnterShift = (shift: ParkShift) => {
    try {
      erpStore.setActiveParkShift(shift.id);
      toast.success(`تم الدخول إلى ${shift.shift_number}`);
      onClose();
      if (onOpenPOS) onOpenPOS(shift);
    } catch (err: any) {
      toast.error(err.message || "حدث خطأ أثناء الدخول للوردية");
    }
  };

  const handleSaveShiftEdit = () => {
    if (!editingShift) return;
    if (!canEditExchangeRate) {
      toast.error("تعديل بيانات الوردية ومعامل الصرف من صلاحيات المدير فقط");
      return;
    }
    if (!editShiftNumber.trim() || !editCashierName.trim()) {
      toast.error("يرجى إدخال اسم الوردية واسم الكاشير");
      return;
    }
    const parsedEditRate = Number(editExchangeRate);
    if (!editExchangeRate.trim() || !Number.isFinite(parsedEditRate) || parsedEditRate <= 0) {
      toast.error("يرجى إدخال معامل صرف صحيح أكبر من صفر");
      return;
    }

    try {
      erpStore.updateParkShift(editingShift.id, {
        shift_number: editShiftNumber.trim(),
        cashier_name: editCashierName.trim(),
        opening_balance_usd: Math.max(0, Number(editOpeningBalanceUsd) || 0),
        opening_balance_ssp: Math.max(0, Math.round(Number(editOpeningBalanceSsp) || 0)),
        exchange_rate: parsedEditRate,
        ssp_exchange_rate: parsedEditRate,
        notes: editNotes.trim() || undefined,
      });
      toast.success("تم تحديث بيانات الوردية ومعامل الصرف");
      setEditingShift(null);
    } catch (err: any) {
      toast.error(err.message || "فشل تعديل بيانات الوردية");
    }
  };

  const handleConfirmDeleteShift = () => {
    if (!deletingShift) return;
    try {
      erpStore.deleteParkShift(deletingShift.id);
      toast.success(`تم حذف ${deletingShift.shift_number}`);
      setDeletingShift(null);
    } catch (err: any) {
      toast.error(err.message || "فشل حذف الوردية");
    }
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-[650px] rounded-3xl max-h-[90vh] overflow-y-auto font-sans antialiased text-right">
          <DialogHeader className="text-right border-b border-border pb-3">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-black text-foreground flex items-center gap-2">
                <Trees size={20} className="text-primary" />
                <span>فتح وردية جديدة — الحديقة</span>
              </DialogTitle>
              <Badge variant="outline" className="text-xs font-bold">
                {openShifts.length} نشطة
              </Badge>
            </div>
          </DialogHeader>

          <div className="space-y-5 py-2">
            {/* OPEN NEW SHIFT FORM */}
            {(!isCashier || !cashierActiveShift) && (
              <div className="p-4 rounded-2xl bg-muted/30 border border-border space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                    <PlusCircle size={16} className="text-primary" />
                    <span>بيانات فتح الوردية</span>
                  </h3>
                  {openShifts.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setIsNewShiftFormOpen(!isNewShiftFormOpen)}
                      className="rounded-xl font-bold text-xs gap-1.5 h-8"
                    >
                      {isNewShiftFormOpen ? (
                        <>
                          <ChevronUp size={14} /> إخفاء
                        </>
                      ) : (
                        <>
                          <ChevronDown size={14} /> فتح وردية جديدة
                        </>
                      )}
                    </Button>
                  )}
                </div>

                {isNewShiftFormOpen && (
                  <div className="space-y-4 pt-2 border-t border-border/60">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs font-black text-foreground">اسم الوردية</Label>
                        <Input
                          value={customShiftNumber}
                          onChange={(e) => setCustomShiftNumber(e.target.value)}
                          placeholder="وردية حديقة صباحية"
                          className="h-10 rounded-xl text-xs font-bold bg-background"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs font-black text-foreground">عملة الوردية</Label>
                        <select
                          value={shiftCurrency}
                          onChange={(e) => setShiftCurrency(e.target.value as any)}
                          className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-black focus:outline-none"
                        >
                          <option value="USD">دولار أمريكي (USD $)</option>
                          <option value="SSP">جنيه سوداني (SSP)</option>
                          <option value="EGP">جنيه مصري (EGP)</option>
                        </select>
                      </div>

                      {shiftCurrency !== "USD" && (
                        <div className="space-y-1.5">
                          <Label className="text-xs font-black text-foreground flex items-center gap-1 flex-wrap">
                            <span>معامل الصرف (1$ = ? {shiftCurrency})</span>
                            <span className="text-[10px] font-bold text-emerald-600">
                              (عند تركه فارغاً يُعتمد المعامل الأساسي)
                            </span>
                          </Label>
                          <Input
                            type="number"
                            min="0.01"
                            step="any"
                            value={shiftExchangeRate}
                            onChange={(e) => setShiftExchangeRate(e.target.value)}
                            placeholder={
                              referenceSspRate > 0
                                ? `افتراضي: ${referenceSspRate.toLocaleString()}`
                                : "أدخل سعر الصرف..."
                            }
                            className="h-10 rounded-xl text-xs font-mono font-black bg-background border-emerald-500/60"
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <Label className="text-xs font-black text-foreground">
                          الرصيد الافتتاحي بالدولار (USD $)
                        </Label>
                        <Input
                          data-testid="park-shift-opening-balance-usd-input"
                          type="number"
                          min="0"
                          step="any"
                          value={openingBalanceUsd}
                          onChange={(e) => setOpeningBalanceUsd(e.target.value)}
                          placeholder="0.00"
                          className="h-10 rounded-xl text-xs font-mono font-bold bg-background"
                        />
                        {usdWalletSafeId && (() => {
                          const linkedUsdSafe = realTreasuries.find(
                            (rt) => rt.id === usdWalletSafeId,
                          );
                          return linkedUsdSafe ? (
                            <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                              يُخصم تلقائياً من: {linkedUsdSafe.name_ar} (الرصيد:{" "}
                              {Number(linkedUsdSafe.balance || 0).toLocaleString()} {linkedUsdSafe.currency})
                            </p>
                          ) : null;
                        })()}
                      </div>

                      <div className="space-y-1.5">
                        <Label className="text-xs font-black text-foreground">
                          الرصيد الافتتاحي بالجنيه السوداني (SSP)
                        </Label>
                        <Input
                          data-testid="park-shift-opening-balance-ssp-input"
                          type="number"
                          min="0"
                          step="any"
                          value={openingBalanceSsp}
                          onChange={(e) => setOpeningBalanceSsp(e.target.value)}
                          placeholder="0"
                          className="h-10 rounded-xl text-xs font-mono font-bold bg-background border-blue-500/40"
                        />
                        {sspWalletSafeId && (() => {
                          const linkedSspSafe = realTreasuries.find(
                            (rt) => rt.id === sspWalletSafeId,
                          );
                          return linkedSspSafe ? (
                            <p className="text-[10px] font-bold text-blue-700 dark:text-blue-400">
                              يُخصم تلقائياً من: {linkedSspSafe.name_ar} (الرصيد:{" "}
                              {Number(linkedSspSafe.balance || 0).toLocaleString()} {linkedSspSafe.currency})
                            </p>
                          ) : null;
                        })()}
                      </div>

                      <div className="space-y-1.5 sm:col-span-2">
                        <Label className="text-xs font-black text-foreground">ملاحظات الفتح</Label>
                        <Input
                          value={shiftNotes}
                          onChange={(e) => setShiftNotes(e.target.value)}
                          placeholder="ملاحظات اختيارية..."
                          className="h-10 rounded-xl text-xs bg-background"
                        />
                      </div>
                    </div>

                    {!isCashier && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-black text-foreground flex items-center gap-1.5">
                            <UserCheck size={14} className="text-primary" />
                            <span>الكاشير المسؤول</span>
                          </Label>
                          <div className="inline-flex rounded-xl bg-muted p-0.5 border border-border text-[11px] font-bold">
                            <button
                              type="button"
                              onClick={() => setSelectedCashierType("hr")}
                              className={`px-3 py-1 rounded-lg transition ${
                                selectedCashierType === "hr"
                                  ? "bg-background text-foreground shadow-xs font-black"
                                  : "text-muted-foreground"
                              }`}
                            >
                              موظف HR
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedCashierType("manual")}
                              className={`px-3 py-1 rounded-lg transition ${
                                selectedCashierType === "manual"
                                  ? "bg-background text-foreground shadow-xs font-black"
                                  : "text-muted-foreground"
                              }`}
                            >
                              إدخال يدوي
                            </button>
                          </div>
                        </div>

                        {selectedCashierType === "hr" ? (
                          <select
                            value={selectedHrEmployeeId}
                            onChange={(e) => setSelectedHrEmployeeId(e.target.value)}
                            className="w-full h-10 px-3 rounded-xl bg-background border border-border text-xs font-bold focus:outline-none"
                          >
                            {hrEmployees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.name} — {emp.job_title || "موظف"}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <Input
                            value={manualCashierName}
                            onChange={(e) => setManualCashierName(e.target.value)}
                            placeholder="اسم الكاشير..."
                            className="h-10 rounded-xl text-xs font-bold bg-background"
                          />
                        )}
                      </div>
                    )}

                    {/* Treasury Wallet Links */}
                    <div className="p-3 rounded-2xl border border-emerald-500/35 bg-emerald-500/5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <Label className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                          <Landmark size={14} />
                          <span>ربط محافظ عملات الكاشير بالخزن الخاصة بها (تلقائي حسب العملة) *</span>
                        </Label>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const synced = erpStore.syncParkOperationalTreasuriesWithActiveSafes({
                                autoMatch: true,
                                forceRematch: true,
                                save: true,
                              });
                              setUsdWalletSafeId(
                                synced.find((w) => w.currency === "USD")?.linked_real_treasury_id || "",
                              );
                              setSspWalletSafeId(
                                synced.find((w) => w.currency === "SSP")?.linked_real_treasury_id || "",
                              );
                              toast.success("تمت مطابقة محافظ الدولار والسوداني مع خزائنها تلقائياً");
                            }}
                            className="h-6 px-2 rounded-lg text-[10px] font-bold gap-1 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 cursor-pointer"
                          >
                            <RefreshCw size={11} />
                            <span>ربط تلقائي بالعملة</span>
                          </Button>
                          <Badge
                            variant={usdWalletSafeId && sspWalletSafeId ? "default" : "destructive"}
                            className="text-[10px]"
                          >
                            {usdWalletSafeId && sspWalletSafeId ? "مربوطة ✓" : "مطلوب الربط"}
                          </Badge>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <Label className="text-[11px] font-bold text-foreground">
                            خزينة محفظة الدولار (USD Safe) *
                          </Label>
                          <select
                            data-testid="park-wallet-usd-select"
                            value={usdWalletSafeId}
                            onChange={(e) => setUsdWalletSafeId(e.target.value)}
                            className="w-full h-9 px-2 rounded-xl bg-background border border-border text-xs font-bold"
                          >
                            <option value="">-- اختر الخزينة الحقيقية لترحيل الدولار --</option>
                            {realTreasuries
                              .filter(
                                (tr) =>
                                  tr.currency === "USD" ||
                                  tr.currency === "MULTI" ||
                                  (tr.containers || []).some((c) => c.currency === "USD"),
                              )
                              .map((tr) => (
                                <option key={tr.id} value={tr.id}>
                                  {tr.name_ar} ({tr.currency})
                                </option>
                              ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-[11px] font-bold text-foreground">
                            خزينة محفظة الجنيه السوداني (SSP Safe) *
                          </Label>
                          <select
                            data-testid="park-wallet-ssp-select"
                            value={sspWalletSafeId}
                            onChange={(e) => setSspWalletSafeId(e.target.value)}
                            className="w-full h-9 px-2 rounded-xl bg-background border border-border text-xs font-bold"
                          >
                            <option value="">-- اختر الخزينة الحقيقية لترحيل السوداني --</option>
                            {realTreasuries
                              .filter(
                                (tr) =>
                                  tr.currency === "SSP" ||
                                  tr.currency === "MULTI" ||
                                  (tr.containers || []).some((c) => c.currency === "SSP"),
                              )
                              .map((tr) => (
                                <option key={tr.id} value={tr.id}>
                                  {tr.name_ar} ({tr.currency})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                      <Button
                        type="button"
                        onClick={handleStartShift}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs gap-2 rounded-xl px-6 h-10 shadow-sm cursor-pointer"
                      >
                        <Play size={15} />
                        <span>فتح الوردية ودخول الكاشير</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* EXISTING OPEN SHIFTS */}
            {openShifts.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-sm font-black text-foreground flex items-center gap-2">
                  <Clock size={16} className="text-primary" />
                  <span>الورديات المفتوحة ({openShifts.length})</span>
                </h3>

                {openShifts.map((shift) => {
                  const activeParkShift = erpStore.getActiveParkShift();
                  const isCurrentlyActive = activeParkShift?.id === shift.id;
                  const shiftTxs = (state.parkTicketTransactions || []).filter(
                    (t) => t.shift_id === shift.id || t.shift_number === shift.shift_number,
                  );
                  const completedTxs = shiftTxs.filter((t) => t.status === "completed");

                  return (
                    <div
                      key={shift.id}
                      className="p-3.5 rounded-2xl border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-xs text-foreground">
                            {shift.shift_number}
                          </span>
                          {isCurrentlyActive ? (
                            <Badge className="bg-emerald-600 text-white text-[10px] font-black gap-1">
                              <CheckCircle2 size={11} /> نشطة الآن
                            </Badge>
                          ) : (
                            <Badge variant="secondary" className="text-[10px] font-bold">
                              مفتوحة
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                          <span className="flex items-center gap-1 font-bold text-foreground">
                            <UserCheck size={12} className="text-emerald-600" />
                            {shift.cashier_name}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 font-mono">
                            <Clock size={12} />
                            {new Date(shift.start_at).toLocaleTimeString("ar-EG")}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 font-mono font-bold text-emerald-600">
                            <DollarSign size={12} />
                            {Number(
                              shift.opening_balance_usd ??
                                (shift.currency === "SSP" ? 0 : shift.opening_balance || 0),
                            ).toLocaleString()}{" "}
                            USD
                            {Number(
                              shift.opening_balance_ssp ??
                                (shift.currency === "SSP" ? shift.opening_balance || 0 : 0),
                            ) > 0
                              ? ` + ${Number(
                                  shift.opening_balance_ssp ??
                                    (shift.currency === "SSP" ? shift.opening_balance || 0 : 0),
                                ).toLocaleString()} SSP`
                              : ""}
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 font-mono font-bold text-amber-600 dark:text-amber-400">
                            1$ = {erpStore.getActiveParkShiftSspRate(shift).toLocaleString()} SSP
                          </span>
                          <span>•</span>
                          <span className="flex items-center gap-1 text-primary font-black">
                            <ShoppingBag size={12} />
                            {completedTxs.length} تذكرة
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Button
                          size="sm"
                          onClick={() => handleEnterShift(shift)}
                          className="bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl text-xs font-black gap-1 cursor-pointer h-8"
                        >
                          <Play size={13} />
                          <span>دخول الوردية</span>
                        </Button>

                        {canEditExchangeRate && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingShift(shift);
                              setEditShiftNumber(shift.shift_number);
                              setEditCashierName(shift.cashier_name);
                              setEditOpeningBalanceUsd(
                                String(
                                  shift.opening_balance_usd ??
                                    (shift.currency === "SSP" ? 0 : shift.opening_balance || 0),
                                ),
                              );
                              setEditOpeningBalanceSsp(
                                String(
                                  shift.opening_balance_ssp ??
                                    (shift.currency === "SSP" ? shift.opening_balance || 0 : 0),
                                ),
                              );
                              setEditExchangeRate(
                                String(erpStore.getActiveParkShiftSspRate(shift)),
                              );
                              setEditNotes(shift.notes || "");
                            }}
                            className="rounded-xl text-xs font-bold gap-1 cursor-pointer h-8"
                          >
                            <Edit size={13} />
                            <span>تعديل</span>
                          </Button>
                        )}

                        {canCloseShifts && onRequestCloseShift && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              erpStore.setActiveParkShift(shift.id);
                              onRequestCloseShift(shift);
                            }}
                            className="rounded-xl text-xs font-bold text-rose-600 border-rose-200 gap-1 cursor-pointer h-8"
                          >
                            <Lock size={13} />
                            <span>إغلاق</span>
                          </Button>
                        )}

                        {!isCashier && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeletingShift(shift)}
                            className="rounded-xl text-xs font-bold text-rose-600 h-8 px-2 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <DialogFooter className="border-t border-border pt-3 sm:justify-between">
            <Button
              variant="outline"
              size="sm"
              onClick={onClose}
              className="rounded-xl text-xs font-bold"
            >
              إغلاق
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* EDIT SHIFT MODAL */}
      {editingShift && (
        <Dialog open={editingShift !== null} onOpenChange={() => setEditingShift(null)}>
          <DialogContent className="sm:max-w-[420px] rounded-3xl text-right">
            <DialogHeader className="text-right">
              <DialogTitle className="text-base font-black">تعديل بيانات الوردية</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 py-2 text-xs">
              <div>
                <Label className="font-bold mb-1 block">اسم الوردية</Label>
                <Input
                  value={editShiftNumber}
                  onChange={(e) => setEditShiftNumber(e.target.value)}
                  className="rounded-xl h-9 font-bold"
                />
              </div>
              <div>
                <Label className="font-bold mb-1 block">الكاشير المسؤول</Label>
                <Input
                  value={editCashierName}
                  onChange={(e) => setEditCashierName(e.target.value)}
                  className="rounded-xl h-9 font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <Label className="font-bold mb-1 block">الرصيد الافتتاحي (USD $)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={editOpeningBalanceUsd}
                    onChange={(e) => setEditOpeningBalanceUsd(e.target.value)}
                    className="rounded-xl h-9 font-mono font-bold"
                  />
                </div>
                <div>
                  <Label className="font-bold mb-1 block">الرصيد الافتتاحي (SSP)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={editOpeningBalanceSsp}
                    onChange={(e) => setEditOpeningBalanceSsp(e.target.value)}
                    className="rounded-xl h-9 font-mono font-bold"
                  />
                </div>
              </div>
              <div>
                <Label className="font-bold mb-1 block">
                  معامل الصرف للوردية (1$ = ? SSP) — صلاحية المدير
                </Label>
                <Input
                  type="number"
                  min="0.01"
                  step="any"
                  value={editExchangeRate}
                  onChange={(e) => setEditExchangeRate(e.target.value)}
                  className="rounded-xl h-9 font-mono font-black border-amber-500/50"
                />
              </div>
              <div>
                <Label className="font-bold mb-1 block">ملاحظات</Label>
                <Input
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="rounded-xl h-9"
                />
              </div>
            </div>
            <DialogFooter className="gap-2 sm:justify-between pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setEditingShift(null)}
                className="rounded-xl"
              >
                إلغاء
              </Button>
              <Button
                size="sm"
                onClick={handleSaveShiftEdit}
                className="bg-primary text-primary-foreground rounded-xl font-bold"
              >
                حفظ
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* DELETE SHIFT CONFIRMATION MODAL */}
      {deletingShift && (
        <Dialog open={deletingShift !== null} onOpenChange={() => setDeletingShift(null)}>
          <DialogContent className="sm:max-w-[400px] rounded-3xl text-right">
            <DialogHeader className="text-right">
              <DialogTitle className="text-base font-black flex items-center gap-2 text-rose-600">
                <AlertTriangle size={18} />
                <span>تأكيد حذف الوردية ({deletingShift.shift_number})</span>
              </DialogTitle>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:justify-between pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDeletingShift(null)}
                className="rounded-xl"
              >
                تراجع
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={handleConfirmDeleteShift}
                className="rounded-xl font-bold"
              >
                تأكيد الحذف
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
