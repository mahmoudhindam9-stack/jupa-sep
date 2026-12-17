import React, { useEffect, useMemo, useState } from "react";
import { erpStore, Treasury } from "@/shared/services/erpStore";
import {
  CASH_BUNDLE_SIZE,
  DenominationCounts,
  calculateCashTargetVariance,
  createEmptyDenominationCounts,
  getDenominationBreakdown,
  normalizeDenominationCounts,
  suggestDenominationsForAmount,
} from "@/shared/utils/cashDenominations";
import { printAccountingDocument } from "@/shared/utils/printAccountingDocument";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  Banknote,
  Calculator,
  CheckCircle2,
  Coins,
  Layers,
  Printer,
  RotateCcw,
  Save,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const STORAGE_KEY = "restocash_financial_cash_counter_v1";

interface CashCounterSessionState {
  currency: "SSP" | "USD" | "EGP";
  targetAmount: string;
  selectedTreasuryId: string;
  note: string;
  counts: DenominationCounts;
}

export function FinancialCashCounterView() {
  const { toast } = useToast();
  const [erpState, setErpState] = useState(erpStore.getState());

  useEffect(() => {
    return erpStore.subscribe(() => {
      setErpState(erpStore.getState());
    });
  }, []);

  const [session, setSession] = useState<CashCounterSessionState>(() => {
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            currency:
              parsed.currency === "USD" || parsed.currency === "EGP" ? parsed.currency : "SSP",
            targetAmount: typeof parsed.targetAmount === "string" ? parsed.targetAmount : "",
            selectedTreasuryId:
              typeof parsed.selectedTreasuryId === "string" ? parsed.selectedTreasuryId : "",
            note: typeof parsed.note === "string" ? parsed.note : "",
            counts: normalizeDenominationCounts(parsed.counts),
          };
        }
      } catch {
        // ignore storage errors
      }
    }
    return {
      currency: "SSP",
      targetAmount: "",
      selectedTreasuryId: "",
      note: "",
      counts: createEmptyDenominationCounts(),
    };
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // ignore storage quota errors
    }
  }, [session]);

  const activeTreasuries = useMemo<Treasury[]>(
    () => (erpState.treasuries || []).filter((t) => !t.deleted),
    [erpState.treasuries],
  );

  const selectedTreasury = useMemo(
    () => activeTreasuries.find((t) => t.id === session.selectedTreasuryId) || null,
    [activeTreasuries, session.selectedTreasuryId],
  );

  const breakdown = useMemo(() => getDenominationBreakdown(session.counts), [session.counts]);

  const numericTarget = useMemo(() => {
    const clean = Number(String(session.targetAmount || "").replace(/,/g, "").trim());
    return Number.isFinite(clean) && clean > 0 ? clean : 0;
  }, [session.targetAmount]);

  const variance = useMemo(
    () => calculateCashTargetVariance(breakdown.totalAmount, numericTarget),
    [breakdown.totalAmount, numericTarget],
  );

  const setDenomTotalCount = (key: string, nextCount: number) => {
    const clean = Math.max(0, Math.floor(Number.isFinite(nextCount) ? nextCount : 0));
    setSession((prev) => ({
      ...prev,
      counts: {
        ...normalizeDenominationCounts(prev.counts),
        [key]: clean,
      },
    }));
  };

  const setDenomBundlesAndLoose = (key: string, bundles: number, loose: number) => {
    const cleanBundles = Math.max(0, Math.floor(Number.isFinite(bundles) ? bundles : 0));
    const cleanLoose = Math.max(0, Math.floor(Number.isFinite(loose) ? loose : 0));
    setDenomTotalCount(key, cleanBundles * CASH_BUNDLE_SIZE + cleanLoose);
  };

  const handleReset = () => {
    setSession((prev) => ({
      ...prev,
      counts: createEmptyDenominationCounts(),
    }));
    toast({ title: "تم تصفير العداد", description: "تمت إعادة تعيين جميع الفئات إلى صفر." });
  };

  const handleAutoAllocateTarget = () => {
    if (numericTarget <= 0) {
      toast({
        title: "يرجى إدخال المبلغ المستهدف",
        description: "أدخل المبلغ المراد الوصول له أولاً ليتم توزيعه تلقائياً على الفئات.",
        variant: "destructive",
      });
      return;
    }
    setSession((prev) => ({
      ...prev,
      counts: suggestDenominationsForAmount(numericTarget),
    }));
  };

  const getTreasuryCurrencyBalance = (tr: Treasury, curr: string) => {
    if (tr.currency === "MULTI" && Array.isArray(tr.containers)) {
      const container = tr.containers.find(
        (c) => String(c.currency || "").toUpperCase() === curr.toUpperCase(),
      );
      if (container) return Number(container.balance || 0);
    }
    return Number(tr.balance || 0);
  };

  const handlePullTreasuryTarget = () => {
    if (!selectedTreasury) return;
    const bal = getTreasuryCurrencyBalance(selectedTreasury, session.currency);
    setSession((prev) => ({
      ...prev,
      targetAmount: String(bal),
    }));
    toast({
      title: "تم سحب رصيد الخزينة كهدف",
      description: `المبلغ المراد الوصول له: ${bal.toLocaleString()} ${session.currency}`,
    });
  };

  const handlePullTreasuryDenominations = () => {
    if (!selectedTreasury) return;
    const existing = erpStore.getTreasuryDenominations(selectedTreasury.id, session.currency);
    setSession((prev) => ({
      ...prev,
      counts: existing,
    }));
    toast({
      title: "تم جلب فئات الخزينة",
      description: `تم تحميل جرد الفئات الحالية لخزينة ${selectedTreasury.name_ar} (${session.currency}).`,
    });
  };

  const handleSaveToTreasury = () => {
    if (!selectedTreasury) {
      toast({
        title: "اختر خزينة أولاً",
        description: "يرجى اختيار الخزينة المراد حفظ عدّ الفئات إليها.",
        variant: "destructive",
      });
      return;
    }
    try {
      erpStore.setTreasuryDenominations(
        selectedTreasury.id,
        session.currency,
        session.counts,
        { syncBalance: false },
      );
      toast({
        title: "تم حفظ الفئات في الخزينة",
        description: `تم تحديث فئات النقدية لخزينة ${selectedTreasury.name_ar} بإجمالي ${breakdown.totalAmount.toLocaleString()} ${session.currency}.`,
      });
    } catch (err: any) {
      toast({
        title: "تعذر الحفظ",
        description: err?.message || "حدث خطأ أثناء حفظ الفئات للخزينة.",
        variant: "destructive",
      });
    }
  };

  const handlePrintCounter = () => {
    const statusLabel =
      numericTarget <= 0
        ? "عدّ نقدي بدون هدف محدد"
        : variance.status === "match"
          ? "مطابق تماماً للمبلغ المستهدف"
          : variance.status === "shortage"
            ? `عجز بمقدار ${variance.shortageAmount.toLocaleString()} ${session.currency}`
            : `زيادة بمقدار ${variance.surplusAmount.toLocaleString()} ${session.currency}`;

    printAccountingDocument({
      title: `كشف عدّ النقود والفئات والرزم (${session.currency})`,
      subtitle: [
        selectedTreasury ? `الخزينة: ${selectedTreasury.name_ar}` : null,
        session.note.trim() ? `البيان: ${session.note.trim()}` : null,
        `تاريخ الجرد: ${new Date().toLocaleString("ar-EG")}`,
      ]
        .filter(Boolean)
        .join(" | "),
      metaItems: [
        { label: "إجمالي المبلغ المعدود", value: `${breakdown.totalAmount.toLocaleString()} ${session.currency}` },
        { label: "إجمالي الرزم (×100 ورقة)", value: `${breakdown.totalBundles} رزمة (+ ${breakdown.totalLoose} ورقة)` },
        { label: "إجمالي الأوراق", value: breakdown.totalBills.toLocaleString() },
        {
          label: "المبلغ المراد الوصول له",
          value: numericTarget > 0 ? `${numericTarget.toLocaleString()} ${session.currency}` : "غير محدد",
        },
        { label: "نتيجة المطابقة", value: statusLabel },
      ],
      columns: [
        { key: "denom", label: "الفئة", align: "right" },
        { key: "bundles", label: "عدد الرزم (×100)", align: "center" },
        { key: "loose", label: "أوراق فرط", align: "center" },
        { key: "count", label: "إجمالي الأوراق", align: "center" },
        { key: "subtotal", label: `القيمة (${session.currency})`, align: "left" },
      ],
      rows: [
        ...breakdown.rows.map((r) => ({
          denom: `${r.denomination.toLocaleString()} ${session.currency}`,
          bundles: String(r.bundles),
          loose: String(r.loose),
          count: String(r.count),
          subtotal: r.subtotal.toLocaleString(),
        })),
        {
          denom: "الإجمالي الكلي",
          bundles: String(breakdown.totalBundles),
          loose: String(breakdown.totalLoose),
          count: String(breakdown.totalBills),
          subtotal: `${breakdown.totalAmount.toLocaleString()} ${session.currency}`,
        },
      ],
    });
  };

  return (
    <div className="space-y-4 text-right" dir="rtl">
      {/* Header Card */}
      <Card className="rounded-2xl border border-border shadow-xs">
        <CardHeader className="pb-3 border-b border-border/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 flex items-center justify-center shrink-0">
              <Calculator className="w-6 h-6" />
            </div>
            <div>
              <CardTitle className="text-base sm:text-lg font-black text-foreground flex items-center gap-2 flex-wrap">
                <span>عداد النقود وحساب الفئات والرزم</span>
                <Badge
                  variant="outline"
                  className="font-mono text-[11px] font-black border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300"
                >
                  كل {CASH_BUNDLE_SIZE} ورقة = 1 رزمة
                </Badge>
              </CardTitle>
              <p className="text-xs text-muted-foreground font-semibold mt-0.5">
                حساب سريع لفئات 1000 / 500 / 100 / 50 / 20 / 10 / 5 / 1 مع تجميع الرزم وحساب العجز والزيادة
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={session.currency}
              onChange={(e) =>
                setSession((prev) => ({
                  ...prev,
                  currency: e.target.value as "SSP" | "USD" | "EGP",
                }))
              }
              aria-label="عملة العد"
              className="h-9 px-3 rounded-xl border border-input bg-background text-xs font-mono font-black"
            >
              <option value="SSP">SSP (جنيه جنوب سوداني)</option>
              <option value="USD">USD (دولار أمريكي)</option>
              <option value="EGP">EGP (جنيه مصري)</option>
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrintCounter}
              className="h-9 px-3 rounded-xl text-xs font-bold gap-1.5 whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة كشف العد</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleReset}
              className="h-9 px-3 rounded-xl text-xs font-bold text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40 gap-1.5 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span>تصفير الكل</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-4 space-y-4">
          {/* Top KPI Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-border bg-muted/25 p-4">
              <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                <span>إجمالي المبلغ المعدود</span>
                <Banknote className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-foreground">
                {breakdown.totalAmount.toLocaleString()} {session.currency}
              </div>
            </div>

            <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4">
              <div className="flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-indigo-300">
                <span>إجمالي الرزم (كل {CASH_BUNDLE_SIZE} ورقة)</span>
                <Layers className="w-4 h-4" />
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl font-black font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                  {breakdown.totalBundles.toLocaleString()} رزمة
                </span>
                <span className="text-xs font-mono tabular-nums font-bold text-muted-foreground">
                  (+ {breakdown.totalLoose.toLocaleString()} ورقة فرط)
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/25 p-4">
              <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                <span>إجمالي عدد الأوراق النقدية</span>
                <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono tabular-nums text-foreground">
                {breakdown.totalBills.toLocaleString()} ورقة
              </div>
            </div>

            {/* Target Variance Card */}
            <div
              className={`rounded-2xl border p-4 ${
                numericTarget <= 0
                  ? "border-border bg-muted/25"
                  : variance.status === "match"
                    ? "border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 dark:border-emerald-800"
                    : variance.status === "shortage"
                      ? "border-rose-300 bg-rose-50/70 dark:bg-rose-950/30 dark:border-rose-800"
                      : "border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-foreground">
                  {numericTarget <= 0
                    ? "المقارنة مع المبلغ المستهدف"
                    : variance.status === "match"
                      ? "الحالة: مطابق تماماً"
                      : variance.status === "shortage"
                        ? "الحالة: عجز (نقص)"
                        : "الحالة: زيادة (فائض)"}
                </span>
                {numericTarget > 0 && variance.status === "match" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                ) : numericTarget > 0 && variance.status === "shortage" ? (
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                ) : (
                  <TrendingUp className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                )}
              </div>
              <div
                className={`mt-1.5 text-2xl font-black font-mono tabular-nums ${
                  numericTarget <= 0
                    ? "text-muted-foreground"
                    : variance.status === "match"
                      ? "text-emerald-700 dark:text-emerald-300"
                      : variance.status === "shortage"
                        ? "text-rose-700 dark:text-rose-300"
                        : "text-amber-700 dark:text-amber-300"
                }`}
              >
                {numericTarget <= 0
                  ? "أدخل الهدف"
                  : variance.status === "match"
                    ? `0 ${session.currency}`
                    : variance.status === "shortage"
                      ? `-${variance.shortageAmount.toLocaleString()} ${session.currency}`
                      : `+${variance.surplusAmount.toLocaleString()} ${session.currency}`}
              </div>
            </div>
          </div>

          {/* Target Amount & Optional Treasury Integration Toolbar */}
          <div className="rounded-2xl border border-border bg-muted/20 p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            <div className="lg:col-span-4 space-y-1">
              <Label className="text-xs font-black text-foreground">
                المبلغ المراد الوصول له ({session.currency})
              </Label>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={0}
                  step="any"
                  dir="ltr"
                  value={session.targetAmount}
                  onChange={(e) =>
                    setSession((prev) => ({ ...prev, targetAmount: e.target.value }))
                  }
                  placeholder="أدخل المبلغ المطلوب للمقارنة..."
                  className="h-9 font-mono font-black text-sm text-center bg-background"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAutoAllocateTarget}
                  disabled={numericTarget <= 0}
                  className="h-9 px-2.5 rounded-xl text-xs font-bold gap-1 whitespace-nowrap shrink-0"
                  title="توزيع المبلغ المستهدف على الفئات تلقائياً"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>توزيع</span>
                </Button>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-1">
              <Label className="text-xs font-black text-foreground flex items-center gap-1">
                <Wallet className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>ربط اختياري بخزينة (للمطابقة أو حفظ الجرد)</span>
              </Label>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                <select
                  value={session.selectedTreasuryId}
                  onChange={(e) =>
                    setSession((prev) => ({ ...prev, selectedTreasuryId: e.target.value }))
                  }
                  aria-label="اختيار الخزينة"
                  className="flex-1 min-w-0 h-9 px-2.5 rounded-xl border border-input bg-background text-xs font-bold"
                >
                  <option value="">-- عداد مستقل بدون ربط بخزينة --</option>
                  {activeTreasuries.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name_ar} ({Number(t.balance || 0).toLocaleString()} {t.currency})
                    </option>
                  ))}
                </select>
                {selectedTreasury && (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePullTreasuryTarget}
                      className="h-9 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0"
                    >
                      الرصيد كهدف
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePullTreasuryDenominations}
                      className="h-9 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0"
                    >
                      جلب الفئات
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleSaveToTreasury}
                      className="h-9 px-2.5 rounded-xl text-[11px] font-black bg-indigo-600 hover:bg-indigo-700 text-white gap-1 whitespace-nowrap shrink-0"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>اعتماد للخزينة</span>
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-3 space-y-1">
              <Label className="text-xs font-black text-foreground">ملاحظة / بيان العد (اختياري)</Label>
              <Input
                value={session.note}
                onChange={(e) => setSession((prev) => ({ ...prev, note: e.target.value }))}
                placeholder="مثال: جرد نهاية اليوم..."
                className="h-9 text-xs font-bold bg-background"
              />
            </div>
          </div>

          {/* Interactive Denomination & Bundle Counter Table */}
          <div className="rounded-2xl border border-border overflow-hidden bg-card">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-3 px-4 font-black">الفئة النقدية</th>
                    <th className="py-3 px-4 font-black text-center">
                      عدد الرزم (كل {CASH_BUNDLE_SIZE} ورقة)
                    </th>
                    <th className="py-3 px-4 font-black text-center">أوراق فرط (&lt;{CASH_BUNDLE_SIZE})</th>
                    <th className="py-3 px-4 font-black text-center">إجمالي عدد الأوراق</th>
                    <th className="py-3 px-4 font-black text-center">إضافة سريعة</th>
                    <th className="py-3 px-4 font-black text-left">الإجمالي ({session.currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {breakdown.rows.map((row) => (
                    <tr
                      key={row.key}
                      className={row.count > 0 ? "bg-indigo-500/[0.03]" : "hover:bg-muted/20"}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums font-black text-sm text-foreground whitespace-nowrap">
                        {row.denomination.toLocaleString()} {session.currency}
                      </td>

                      {/* Bundle Count Input (x100) */}
                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            dir="ltr"
                            aria-label={`عدد الرزم لفئة ${row.denomination}`}
                            value={row.bundles === 0 ? "" : row.bundles}
                            placeholder="0"
                            onChange={(e) =>
                              setDenomBundlesAndLoose(
                                row.key,
                                Number(e.target.value || 0),
                                row.loose,
                              )
                            }
                            className="w-20 h-8 px-2 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-background text-center font-mono tabular-nums font-black text-xs text-indigo-700 dark:text-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                          />
                          <span className="text-[10px] font-bold text-muted-foreground">رزمة</span>
                        </div>
                      </td>

                      {/* Loose Notes Input (<100) */}
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          dir="ltr"
                          aria-label={`أوراق فرط لفئة ${row.denomination}`}
                          value={row.loose === 0 ? "" : row.loose}
                          placeholder="0"
                          onChange={(e) =>
                            setDenomBundlesAndLoose(
                              row.key,
                              row.bundles,
                              Number(e.target.value || 0),
                            )
                          }
                          className="w-20 h-8 px-2 rounded-lg border border-input bg-background text-center font-mono tabular-nums font-bold text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                      </td>

                      {/* Total Bills Direct Input */}
                      <td className="py-2.5 px-3 text-center">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          dir="ltr"
                          aria-label={`إجمالي الأوراق لفئة ${row.denomination}`}
                          value={row.count === 0 ? "" : row.count}
                          placeholder="0"
                          onChange={(e) =>
                            setDenomTotalCount(row.key, Number(e.target.value || 0))
                          }
                          className="w-24 h-8 px-2 rounded-lg border border-input bg-background text-center font-mono tabular-nums font-black text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                      </td>

                      {/* Quick Increments */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setDenomTotalCount(row.key, row.count + 100)}
                            className="px-2 h-7 rounded-md border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 font-mono text-[11px] font-black cursor-pointer"
                            title="إضافة رزمة كاملة (100 ورقة)"
                          >
                            +رزمة
                          </button>
                          <button
                            type="button"
                            onClick={() => setDenomTotalCount(row.key, row.count + 10)}
                            className="px-2 h-7 rounded-md border border-border bg-muted/40 hover:bg-muted font-mono text-[11px] font-bold cursor-pointer"
                          >
                            +10
                          </button>
                          <button
                            type="button"
                            onClick={() => setDenomTotalCount(row.key, 0)}
                            disabled={row.count === 0}
                            className="px-2 h-7 rounded-md border border-border text-muted-foreground hover:text-destructive disabled:opacity-35 text-[11px] font-bold cursor-pointer"
                          >
                            0
                          </button>
                        </div>
                      </td>

                      {/* Subtotal */}
                      <td className="py-2.5 px-4 text-left font-mono tabular-nums font-black text-sm text-foreground whitespace-nowrap">
                        {row.subtotal.toLocaleString()} {session.currency}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-muted/40 border-t-2 border-border font-black">
                  <tr>
                    <td className="py-3 px-4 text-sm text-foreground">الإجمالي الكلي</td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                      {breakdown.totalBundles.toLocaleString()} رزمة
                    </td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-muted-foreground">
                      {breakdown.totalLoose.toLocaleString()} ورقة
                    </td>
                    <td className="py-3 px-4 text-center font-mono tabular-nums text-foreground">
                      {breakdown.totalBills.toLocaleString()} ورقة
                    </td>
                    <td className="py-3 px-4 text-center text-xs text-muted-foreground">
                      {numericTarget > 0
                        ? variance.status === "match"
                          ? "مطابق"
                          : variance.status === "shortage"
                            ? `عجز: ${variance.shortageAmount.toLocaleString()}`
                            : `زيادة: +${variance.surplusAmount.toLocaleString()}`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-left font-mono tabular-nums text-base text-foreground">
                      {breakdown.totalAmount.toLocaleString()} {session.currency}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
