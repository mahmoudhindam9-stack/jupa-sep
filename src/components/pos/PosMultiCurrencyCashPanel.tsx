import React from "react";
import { AlertCircle, ArrowLeftRight, Banknote, Coins, DollarSign, Lock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  computeSplitComplement,
  type PosCashCurrency,
  type PosCashPaymentMode,
  type PosCashSettlementResult,
} from "@/shared/utils/posCashSettlement";

interface PosMultiCurrencyCashPanelProps {
  lang?: "ar" | "en";
  accent?: "emerald" | "teal";
  totalUsd: number;
  sspRate: number;
  shiftBaseRate: number;
  canEditExchangeRate: boolean;
  onChangeRate?: (nextRate: number) => void;
  mode: PosCashPaymentMode;
  onModeChange: (nextMode: PosCashPaymentMode) => void;
  tenderedUsdInput: string;
  onTenderedUsdChange: (val: string) => void;
  tenderedSspInput: string;
  onTenderedSspChange: (val: string) => void;
  changeCurrency: PosCashCurrency;
  changeAmountInput: string | null;
  onChangeAmountInput: (currency: PosCashCurrency, value: string) => void;
  settlement: PosCashSettlementResult;
  testIdPrefix?: string;
}

export function PosMultiCurrencyCashPanel({
  lang = "ar",
  accent = "emerald",
  totalUsd,
  sspRate,
  shiftBaseRate,
  canEditExchangeRate,
  onChangeRate,
  mode,
  onModeChange,
  tenderedUsdInput,
  onTenderedUsdChange,
  tenderedSspInput,
  onTenderedSspChange,
  changeCurrency,
  changeAmountInput,
  onChangeAmountInput,
  settlement,
  testIdPrefix = "pos",
}: PosMultiCurrencyCashPanelProps) {
  const isAr = lang === "ar";
  const isTeal = accent === "teal";
  const isRateWarning =
    shiftBaseRate > 0 && Math.abs(sspRate - shiftBaseRate) / shiftBaseRate > 0.1;

  const activeBtnClass = isTeal
    ? "bg-teal-600 text-white shadow-xs"
    : "bg-primary text-primary-foreground shadow-xs";

  const boxClass = isTeal
    ? "bg-teal-500/5 border-teal-500/20"
    : "bg-primary/5 border-primary/20";

  const handleSelectMode = (nextMode: PosCashPaymentMode) => {
    onModeChange(nextMode);
    if (nextMode === "USD") {
      onTenderedUsdChange(totalUsd > 0 ? totalUsd.toFixed(2) : "0");
      onTenderedSspChange("");
      // Keep current changeCurrency (default SSP or USD as cashier prefers)
    } else if (nextMode === "SSP") {
      onTenderedUsdChange("");
      onTenderedSspChange(String(Math.round(totalUsd * sspRate)));
      onChangeCurrencyChange("SSP");
    } else {
      // Split mode: preserve entered USD if any, auto-fill remaining in SSP
      const currentUsd = Math.max(0, parseFloat(tenderedUsdInput) || 0);
      if (currentUsd > 0 && currentUsd < totalUsd) {
        onTenderedSspChange(String(computeSplitComplement(totalUsd, sspRate, "USD", currentUsd)));
      } else {
        const halfUsd = Math.floor(totalUsd / 2);
        onTenderedUsdChange(halfUsd > 0 ? String(halfUsd) : "");
        onTenderedSspChange(String(computeSplitComplement(totalUsd, sspRate, "USD", halfUsd)));
      }
      onChangeCurrencyChange("SSP");
    }
  };

  const quickFillRemainingSsp = () => {
    const usdVal = Math.max(0, parseFloat(tenderedUsdInput) || 0);
    const remSsp = computeSplitComplement(totalUsd, sspRate, "USD", usdVal);
    onTenderedSspChange(String(remSsp));
  };

  const quickFillRemainingUsd = () => {
    const sspVal = Math.max(0, parseFloat(tenderedSspInput) || 0);
    const remUsd = computeSplitComplement(totalUsd, sspRate, "SSP", sspVal);
    onTenderedUsdChange(remUsd.toFixed(2));
  };

  return (
    <div className="space-y-2.5" dir={isAr ? "rtl" : "ltr"}>
      {/* Cash Only Badge */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30">
        <div className="flex items-center gap-2 text-xs font-black text-emerald-800 dark:text-emerald-300">
          <Banknote size={16} className="text-emerald-600 shrink-0" />
          <span>{isAr ? "الدفع نقدي فقط (كاش USD / SSP)" : "Cash Payment Only (USD / SSP)"}</span>
        </div>
        <span className="text-[11px] font-mono font-black text-emerald-700 dark:text-emerald-300 bg-background/80 px-2 py-0.5 rounded-lg border border-emerald-500/25">
          1$ = {sspRate.toLocaleString("en-US")} SSP
        </span>
      </div>

      {/* Payment Currency Mode Switcher: USD | SSP | SPLIT */}
      <div className={`p-3 rounded-2xl border space-y-2.5 ${boxClass}`}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <Label className="text-xs font-black flex items-center gap-1.5">
            <Coins size={14} className={isTeal ? "text-teal-600" : "text-primary"} />
            <span>{isAr ? "طريقة السداد النقدي:" : "Cash Currency Mode:"}</span>
          </Label>
          <div
            className="inline-flex items-center gap-1 rounded-xl bg-background p-0.5 border border-border"
            data-testid={`${testIdPrefix}-checkout-currency-switcher`}
          >
            <button
              type="button"
              onClick={() => handleSelectMode("USD")}
              className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                mode === "USD" ? activeBtnClass : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isAr ? "دولار ($)" : "USD ($)"}
            </button>
            <button
              type="button"
              onClick={() => handleSelectMode("SSP")}
              className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer ${
                mode === "SSP" ? activeBtnClass : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {isAr ? "سوداني (SSP)" : "SSP"}
            </button>
            <button
              type="button"
              data-testid={`${testIdPrefix}-split-currency-btn`}
              onClick={() => handleSelectMode("SPLIT")}
              className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1 ${
                mode === "SPLIT" ? activeBtnClass : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <ArrowLeftRight size={12} />
              <span>{isAr ? "مقسم (USD+SSP)" : "Split (USD+SSP)"}</span>
            </button>
          </div>
        </div>

        {/* Session Opening Exchange Rate (Global Rate) */}
        <div className="space-y-1 pt-1.5 border-t border-border/50">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-foreground flex items-center gap-1">
              {!canEditExchangeRate && <Lock size={11} className="text-amber-600 shrink-0" />}
              <span>
                {isAr
                  ? `معامل الجلسة ($1 = ${shiftBaseRate.toLocaleString("en-US")} SSP):`
                  : `Session Rate ($1 = ${shiftBaseRate.toLocaleString("en-US")} SSP):`}
              </span>
            </span>
            <div className="flex items-center gap-1">
              <Input
                data-testid={`${testIdPrefix}-checkout-exchange-rate-input`}
                type="number"
                step="any"
                min="1"
                value={sspRate}
                readOnly={!canEditExchangeRate}
                disabled={!canEditExchangeRate}
                onChange={(e) => {
                  if (!canEditExchangeRate || !onChangeRate) return;
                  const parsed = parseFloat(e.target.value);
                  if (Number.isFinite(parsed) && parsed > 0) onChangeRate(parsed);
                }}
                className={`w-24 h-7 rounded-lg font-mono font-black text-xs text-center ${
                  !canEditExchangeRate
                    ? "bg-muted text-muted-foreground cursor-not-allowed"
                    : "bg-background"
                }`}
              />
              <span className="text-[11px] font-bold text-muted-foreground">SSP</span>
            </div>
          </div>

          {!canEditExchangeRate ? (
            <div className="text-[10px] font-bold text-muted-foreground flex items-center gap-1">
              <Lock size={10} className="text-amber-600 shrink-0" />
              <span>
                {isAr
                  ? "محسوب تلقائياً على معامل فتح الجلسة (المعامل العام في الأعلى)"
                  : "Locked to session opening exchange rate"}
              </span>
            </div>
          ) : (
            <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
              {isAr
                ? "معامل الجلسة (صلاحية المدير للتعديل لهذا الطلب)"
                : "Session rate (manager override enabled)"}
            </div>
          )}

          {isRateWarning && (
            <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400 text-[11px] font-bold flex items-start gap-1.5">
              <AlertCircle size={13} className="shrink-0 mt-0.5" />
              <span>
                {isAr
                  ? `تنبيه: المعامل (${sspRate}) يتخطى 10% من معامل الجلسة (${shiftBaseRate})`
                  : `Warning: Rate (${sspRate}) deviates >10% from session rate (${shiftBaseRate})`}
              </span>
            </div>
          )}
        </div>

        {/* Paid Amount Inputs */}
        <div className="space-y-2 pt-1.5 border-t border-border/50">
          {(mode === "USD" || mode === "SPLIT") && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-black flex items-center gap-1">
                  <DollarSign size={13} className="text-emerald-600" />
                  <span>
                    {isAr ? "المبلغ المدفوع بالدولار (USD):" : "Cash Received (USD):"}
                  </span>
                </Label>
                {mode === "USD" ? (
                  <button
                    type="button"
                    onClick={() => onTenderedUsdChange(totalUsd.toFixed(2))}
                    className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                  >
                    {isAr ? `المطلوب ($${totalUsd.toFixed(2)})` : `Exact ($${totalUsd.toFixed(2)})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={quickFillRemainingUsd}
                    className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                  >
                    {isAr ? "تعبئة المتبقي بالدولار" : "Fill Remaining USD"}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  data-testid={`${testIdPrefix}-tendered-usd-input`}
                  type="number"
                  step="any"
                  min="0"
                  dir="ltr"
                  value={tenderedUsdInput}
                  onChange={(e) => onTenderedUsdChange(e.target.value)}
                  placeholder={totalUsd.toFixed(2)}
                  className="h-9 rounded-xl font-mono font-black text-sm text-center bg-background"
                />
                <span className="text-xs font-black text-emerald-700 dark:text-emerald-400 shrink-0 px-1.5">
                  USD
                </span>
              </div>
            </div>
          )}

          {(mode === "SSP" || mode === "SPLIT") && (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-xs font-black flex items-center gap-1">
                  <Banknote size={13} className="text-teal-600" />
                  <span>
                    {isAr ? "المبلغ المدفوع بالسوداني (SSP):" : "Cash Received (SSP):"}
                  </span>
                </Label>
                {mode === "SSP" ? (
                  <button
                    type="button"
                    onClick={() => onTenderedSspChange(String(settlement.totalSsp))}
                    className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                  >
                    {isAr
                      ? `المطلوب (${settlement.totalSsp.toLocaleString("en-US")} SSP)`
                      : `Exact (${settlement.totalSsp.toLocaleString("en-US")} SSP)`}
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-fill-remaining-ssp-btn`}
                    onClick={quickFillRemainingSsp}
                    className="text-[10px] font-black text-primary hover:underline cursor-pointer"
                  >
                    {isAr ? "تعبئة المتبقي بالسوداني" : "Fill Remaining SSP"}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  data-testid={`${testIdPrefix}-tendered-ssp-input`}
                  type="number"
                  step="any"
                  min="0"
                  dir="ltr"
                  value={tenderedSspInput}
                  onChange={(e) => onTenderedSspChange(e.target.value)}
                  placeholder={String(settlement.totalSsp)}
                  className="h-9 rounded-xl font-mono font-black text-sm text-center bg-background"
                />
                <span className="text-xs font-black text-teal-700 dark:text-teal-400 shrink-0 px-1.5">
                  SSP
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Dual-currency change: edit either currency and calculate the complement automatically. */}
        <div className="pt-2 border-t border-border/50 space-y-2">
          <div className="space-y-1">
            <Label className="text-xs font-black">
              {isAr ? "الباقي للعميل — أدخل المبلغ في أي عملة:" : "Change to Customer — Enter either currency:"}
            </Label>
            <p className="text-[10px] text-muted-foreground font-semibold">
              {isAr
                ? "اكتب المبلغ بالدولار أو SSP، وسيُحسب المبلغ المكمل في الخانة الأخرى تلقائيًا بمعامل الوردية."
                : "Enter USD or SSP; the other field automatically calculates the remaining change at the active shift rate."}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] font-black text-emerald-700 dark:text-emerald-400">USD ($)</Label>
              <Input
                data-testid={`${testIdPrefix}-change-usd-input`}
                type="number"
                min="0"
                step="0.01"
                dir="ltr"
                value={changeCurrency === "USD" && changeAmountInput !== null
                  ? changeAmountInput
                  : settlement.changeUsd.toFixed(2)}
                onChange={(e) => onChangeAmountInput("USD", e.target.value)}
                className="h-9 rounded-xl font-mono font-black text-sm text-center bg-background"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-black text-teal-700 dark:text-teal-400">SSP</Label>
              <Input
                data-testid={`${testIdPrefix}-change-ssp-input`}
                type="number"
                min="0"
                step="1"
                dir="ltr"
                value={changeCurrency === "SSP" && changeAmountInput !== null
                  ? changeAmountInput
                  : String(settlement.changeSsp)}
                onChange={(e) => onChangeAmountInput("SSP", e.target.value)}
                className="h-9 rounded-xl font-mono font-black text-sm text-center bg-background"
              />
            </div>
          </div>

          <div className="text-[10px] font-bold text-muted-foreground flex items-center justify-between gap-2">
            <span>{isAr ? "إجمالي قيمة الباقي المتاح:" : "Total change available:"}</span>
            <span className="font-mono" dir="ltr">
              ${settlement.changeDueUsd.toFixed(2)} USD = {Math.round(settlement.changeDueUsd * sspRate).toLocaleString("en-US")} SSP
            </span>
          </div>

          {/* Live Settlement Status Box */}
          {!settlement.isSufficient ? (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-black flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertCircle size={14} className="shrink-0" />
                <span>{isAr ? "المتبقي غير المسدد:" : "Remaining Due:"}</span>
              </span>
              <span className="font-mono" dir="ltr">
                ${settlement.remainingUsd.toFixed(2)} USD / {settlement.remainingSsp.toLocaleString("en-US")} SSP
              </span>
            </div>
          ) : !settlement.isChangeValid ? (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-black flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>
                {isAr
                  ? `مبلغ الباقي المدخل أكبر من المستحق بمقدار $${settlement.changeExcessUsd.toFixed(2)}. راجع القيمتين.`
                  : `Entered change exceeds the amount due by $${settlement.changeExcessUsd.toFixed(2)}. Adjust the amounts.`}
              </span>
            </div>
          ) : settlement.changeSsp > 0 || settlement.changeUsd > 0 ? (
            <div
              data-testid={`${testIdPrefix}-change-due-banner`}
              className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-black">
                <span>{isAr ? "إجمالي الباقي المرتجع:" : "Change returned:"}</span>
                <span className="text-sm font-mono font-black text-right" dir="ltr">
                  ${settlement.changeUsd.toFixed(2)} USD + {settlement.changeSsp.toLocaleString("en-US")} SSP
                </span>
              </div>
              {settlement.hasCrossCurrencyChange && (
                <div className="text-[10px] font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between">
                  <span>{isAr ? "صافي تأثير الدرج:" : "Net drawer impact:"}</span>
                  <span className="font-mono" dir="ltr">
                    {settlement.netUsd >= 0 ? "+" : ""}${settlement.netUsd.toFixed(2)} USD | {settlement.netSsp >= 0 ? "+" : ""}
                    {settlement.netSsp.toLocaleString("en-US")} SSP
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-black flex items-center justify-between">
              <span>{isAr ? "✓ المبلغ مطابق تماماً (لا يوجد باقي)" : "✓ Exact amount (no change due)"}</span>
              <span className="font-mono" dir="ltr">
                ${settlement.totalUsd.toFixed(2)} / {settlement.totalSsp.toLocaleString("en-US")} SSP
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
