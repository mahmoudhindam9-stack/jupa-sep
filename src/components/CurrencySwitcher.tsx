import { useSettings, Currency } from "@/hooks/use-settings";
import { canCurrentUserEditExchangeRate } from "@/shared/services/userAuthorization";
import { Coins, Check, RefreshCw, AlertTriangle, RotateCcw } from "lucide-react";
import React, { useState, useRef, useEffect } from "react";
import { toast } from "sonner";

interface CurrencySwitcherProps {
  pageKey?: string;
  className?: string;
  compact?: boolean;
  allowedCurrencies?: Currency[];
}

const currencies: { code: Currency; labelAr: string; symbol: string; flag: string }[] = [
  { code: "EGP", labelAr: "جنيه مصري", symbol: "ج.م", flag: "🇪🇬" },
  { code: "USD", labelAr: "دولار أمريكي", symbol: "$", flag: "🇺🇸" },
  { code: "SSP", labelAr: "جنيه سوداني", symbol: "ج.س", flag: "🇸🇸" },
];

export function CurrencySwitcher({
  pageKey,
  className = "",
  compact = false,
  allowedCurrencies,
}: CurrencySwitcherProps) {
  const visibleCurrencies = allowedCurrencies
    ? currencies.filter((c) => allowedCurrencies.includes(c.code))
    : currencies;
  const showEgp = !allowedCurrencies || allowedCurrencies.includes("EGP");
  const showSsp = !allowedCurrencies || allowedCurrencies.includes("SSP");
  const {
    currency,
    changeCurrency,
    exchangeRates,
    actualExchangeRates,
    manualRateOverrides,
    updateExchangeRate,
    resetExchangeRateToLiveActual,
    checkExchangeRateDeviation,
  } = useSettings(pageKey);

  const [isEditingRate, setIsEditingRate] = useState(false);
  const [rateTargetCurrency, setRateTargetCurrency] = useState<"EGP" | "SSP">(
    showEgp ? "EGP" : "SSP",
  );
  const [rateDraft, setRateDraft] = useState<string>("");
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const lastWarnedKeyRef = useRef<string>("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const canEditExchangeRate = canCurrentUserEditExchangeRate();

  const openRateEditorFor = (targetCurr: "EGP" | "SSP") => {
    const resolvedTarget: "EGP" | "SSP" = !showEgp ? "SSP" : targetCurr;
    if (!canEditExchangeRate) {
      toast.info("تعديل معامل الصرف من صلاحيات المدير فقط");
      return;
    }
    setRateTargetCurrency(resolvedTarget);
    setRateDraft(String(exchangeRates[resolvedTarget] ?? ""));
    setIsEditingRate(true);
  };

  const handleCurrencyButtonClick = (clickedCurrency: Currency) => {
    changeCurrency(clickedCurrency);
    if (!canEditExchangeRate) return;
    const targetRateCurr: "EGP" | "SSP" = !showEgp
      ? "SSP"
      : clickedCurrency === "SSP"
        ? "SSP"
        : clickedCurrency === "EGP"
          ? "EGP"
          : rateTargetCurrency || "EGP";
    openRateEditorFor(targetRateCurr);
  };

  useEffect(() => {
    if (isEditingRate && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditingRate, rateTargetCurrency]);

  useEffect(() => {
    if (!isEditingRate) return;
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        finishEditingRate();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [isEditingRate, rateDraft, rateTargetCurrency, actualExchangeRates]);

  const draftNumeric = parseFloat(rateDraft);
  const activeDraftDeviation =
    !isNaN(draftNumeric) && draftNumeric > 0
      ? checkExchangeRateDeviation(rateTargetCurrency, draftNumeric, actualExchangeRates)
      : null;

  const egpDeviation = checkExchangeRateDeviation(
    "EGP",
    Number(exchangeRates.EGP || 0),
    actualExchangeRates,
  );
  const sspDeviation = checkExchangeRateDeviation(
    "SSP",
    Number(exchangeRates.SSP || 0),
    actualExchangeRates,
  );

  const notifyIfExceeding10Percent = (targetCurr: "EGP" | "SSP", enteredValue: number) => {
    const dev = checkExchangeRateDeviation(targetCurr, enteredValue, actualExchangeRates);
    if (!dev.isExceeding10Percent) return;

    const warnKey = `${targetCurr}:${enteredValue}:${dev.actualRate}`;
    if (lastWarnedKeyRef.current === warnKey) return;
    lastWarnedKeyRef.current = warnKey;

    const currName = targetCurr === "EGP" ? "الجنيه المصري (EGP)" : "الجنيه السوداني (SSP)";
    const dirWord = dev.direction === "higher" ? "بزيادة" : "بنقصان";
    toast.warning(
      `تنبيه تجاوز 10% من المعامل الفعلي: تم تعديل معامل ${currName} إلى ${enteredValue} (${dirWord} ${dev.absDeviationPercent}% عن السعر الفعلي اللحظي ${dev.actualRate}).`,
      { duration: 6000 },
    );
  };

  const handleRateInputChange = (value: string) => {
    setRateDraft(value);
    const parsed = parseFloat(value);
    if (!isNaN(parsed) && parsed > 0) {
      updateExchangeRate(rateTargetCurrency, parsed, { isManualOverride: true });
    }
  };

  const finishEditingRate = () => {
    const parsed = parseFloat(rateDraft);
    if (!isNaN(parsed) && parsed > 0) {
      updateExchangeRate(rateTargetCurrency, parsed, { isManualOverride: true });
      notifyIfExceeding10Percent(rateTargetCurrency, parsed);
    }
    setIsEditingRate(false);
  };

  const handleRestoreLiveActual = async (target: "EGP" | "SSP" | "ALL") => {
    setIsRefreshingLive(true);
    try {
      const live = await resetExchangeRateToLiveActual(target);
      if (target === "EGP" || (target === "ALL" && rateTargetCurrency === "EGP")) {
        setRateDraft(String(live.EGP));
      } else if (target === "SSP" || (target === "ALL" && rateTargetCurrency === "SSP")) {
        setRateDraft(String(live.SSP));
      }
      toast.success(
        `تمت المزامنة اللحظية للمعامل الفعلي: 1$ = ${live.EGP} ج.م | 1$ = ${live.SSP} ج.س`,
      );
    } finally {
      setIsRefreshingLive(false);
    }
  };

  const renderRateEditorPopover = () => {
    if (!isEditingRate) return null;
    const actualForTarget = actualExchangeRates[rateTargetCurrency];
    const isOverridden = Boolean(manualRateOverrides[rateTargetCurrency]?.enabled);

    return (
      <div
        className="absolute top-full mt-1.5 end-0 z-50 w-72 sm:w-80 rounded-xl border border-primary/40 bg-card p-2.5 shadow-lg text-xs space-y-2 animate-fadeIn"
        dir="rtl"
      >
        {/* Target currency tabs inside editor */}
        <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-border">
          <div className="inline-flex items-center gap-1 bg-muted/70 p-0.5 rounded-lg">
            {showEgp && (
              <button
                type="button"
                onClick={() => openRateEditorFor("EGP")}
                className={`px-2 py-0.5 rounded-md text-[11px] font-black cursor-pointer transition ${
                  rateTargetCurrency === "EGP"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                🇪🇬 الدولار / ج.م
              </button>
            )}
            {showSsp && (
              <button
                type="button"
                onClick={() => openRateEditorFor("SSP")}
                className={`px-2 py-0.5 rounded-md text-[11px] font-black cursor-pointer transition ${
                  rateTargetCurrency === "SSP"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                🇸🇸 الدولار / ج.س
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={isRefreshingLive}
            onClick={() => handleRestoreLiveActual(rateTargetCurrency)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 text-[10px] font-black cursor-pointer"
            title="استعادة المزامنة التلقائية مع السعر الفعلي اللحظي"
          >
            <RotateCcw className={`w-3 h-3 ${isRefreshingLive ? "animate-spin" : ""}`} />
            <span>فعلي تلقائي ({actualForTarget})</span>
          </button>
        </div>

        {/* Input row */}
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-black text-foreground shrink-0">
            المعامل (1$ =)
          </span>
          <input
            ref={inputRef}
            type="number"
            step="any"
            min="0.01"
            value={rateDraft}
            onChange={(e) => handleRateInputChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                finishEditingRate();
              }
            }}
            dir="ltr"
            className={`flex-1 h-8 px-2 text-center font-mono font-black tabular-nums bg-background border-2 rounded-lg text-xs text-foreground focus:outline-none ${
              activeDraftDeviation?.isExceeding10Percent
                ? "border-amber-500 focus:ring-1 focus:ring-amber-500"
                : "border-primary/50 focus:ring-1 focus:ring-primary"
            }`}
            placeholder="المعامل"
          />
          <span className="font-black text-primary shrink-0">
            {rateTargetCurrency === "EGP" ? "ج.م" : "ج.س"}
          </span>
          <button
            type="button"
            onClick={finishEditingRate}
            className="inline-flex items-center justify-center h-8 px-2.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 font-black text-[11px] transition-colors cursor-pointer shrink-0 gap-1"
            title="حفظ المعامل"
          >
            <Check size={13} />
            <span>حفظ</span>
          </button>
        </div>

        {/* Live Actual Rate Info Line */}
        <div className="flex items-center justify-between text-[10px] font-bold text-muted-foreground px-0.5">
          <span>
            المعامل الفعلي اللحظي:{" "}
            <strong className="font-mono font-black text-foreground">
              1$ = {actualForTarget} {rateTargetCurrency === "EGP" ? "ج.م" : "ج.س"}
            </strong>
          </span>
          <span
            className={
              isOverridden
                ? "text-amber-600 dark:text-amber-400 font-black"
                : "text-emerald-600 dark:text-emerald-400 font-black"
            }
          >
            {isOverridden ? "تعديل يدوي" : "متزامن تلقائياً ●"}
          </span>
        </div>

        {/* 10% Deviation Warning Alert */}
        {activeDraftDeviation?.isExceeding10Percent && (
          <div className="rounded-lg border border-amber-500/50 bg-amber-500/15 p-2 text-[11px] font-bold text-amber-900 dark:text-amber-200 flex items-start gap-1.5 leading-snug">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-black">
                تنبيه: تجاوز 10% عن المعامل الفعلي!
              </div>
              <div className="text-[10px] mt-0.5">
                السعر المدخل ({activeDraftDeviation.enteredRate}){" "}
                {activeDraftDeviation.direction === "higher" ? "أعلى" : "أقل"} من السعر الفعلي (
                {activeDraftDeviation.actualRate}) بنسبة{" "}
                <b className="font-mono">{activeDraftDeviation.absDeviationPercent}%</b>.
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (compact) {
    return (
      <div
        ref={containerRef}
        data-studio-preserve="currency-switcher"
        className={`relative inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${className}`}
      >
        {/* Display Currency Selector */}
        <div className="inline-flex items-center gap-0.5 bg-muted/70 border border-border/80 p-0.5 rounded-lg">
          {visibleCurrencies.map((c) => {
            const isActive = currency === c.code;
            return (
              <button
                key={c.code}
                type="button"
                onClick={() => handleCurrencyButtonClick(c.code)}
                title={`عرض بـ ${c.labelAr} وتعديل المعامل`}
                className={`px-2 py-1 rounded-md text-[11px] font-bold transition-colors flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? "bg-primary text-primary-foreground shadow-2xs"
                    : "text-muted-foreground hover:bg-background/70 hover:text-foreground"
                }`}
              >
                <span>{c.code}</span>
              </button>
            );
          })}
        </div>

        {/* Live Synced Exchange Rate Pills */}
        <div className="inline-flex items-center gap-1 bg-muted/50 border border-border/80 px-1.5 py-0.5 rounded-lg text-[11px] font-mono font-black">
          {showEgp && (
            <button
              type="button"
              onClick={() => openRateEditorFor("EGP")}
              title={
                egpDeviation.isExceeding10Percent
                  ? `تنبيه: معامل الجنيه المصري (${exchangeRates.EGP}) يختلف بـ ${egpDeviation.absDeviationPercent}% عن السعر الفعلي (${actualExchangeRates.EGP}) — اضغط للتعديل`
                  : `معامل الدولار مقابل الجنيه المصري (الفعلي: ${actualExchangeRates.EGP}) — اضغط للتعديل`
              }
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer transition ${
                egpDeviation.isExceeding10Percent
                  ? "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                  : "hover:bg-background text-foreground"
              }`}
            >
              {egpDeviation.isExceeding10Percent ? (
                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
              )}
              <span>1$={Number(exchangeRates.EGP || 0).toLocaleString()}</span>
              <span className="font-sans text-[10px] text-muted-foreground">ج.م</span>
            </button>
          )}

          {showEgp && showSsp && <span className="text-border">|</span>}

          {showSsp && (
            <button
              type="button"
              onClick={() => openRateEditorFor("SSP")}
              title={
                sspDeviation.isExceeding10Percent
                  ? `تنبيه: معامل الجنيه السوداني (${exchangeRates.SSP}) يختلف بـ ${sspDeviation.absDeviationPercent}% عن السعر الفعلي (${actualExchangeRates.SSP}) — اضغط للتعديل`
                  : `معامل الدولار مقابل الجنيه السوداني (الفعلي: ${actualExchangeRates.SSP}) — اضغط للتعديل`
              }
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer transition ${
                sspDeviation.isExceeding10Percent
                  ? "bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/40"
                  : "hover:bg-background text-foreground"
              }`}
            >
              {sspDeviation.isExceeding10Percent ? (
                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
              ) : !showEgp ? (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
              ) : null}
              <span>1$={Number(exchangeRates.SSP || 0).toLocaleString()}</span>
              <span className="font-sans text-[10px] text-muted-foreground">ج.س</span>
            </button>
          )}

          <button
            type="button"
            disabled={isRefreshingLive}
            onClick={() => handleRestoreLiveActual(showEgp ? "ALL" : "SSP")}
            title="تحديث تلقائي ومزامنة فورية مع سعر الصرف الفعلي اللحظي"
            className="p-1 rounded hover:bg-background text-emerald-600 dark:text-emerald-400 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3 h-3 ${isRefreshingLive ? "animate-spin" : ""}`} />
          </button>
        </div>

        {renderRateEditorPopover()}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-studio-preserve="currency-switcher"
      className={`relative flex flex-wrap items-center gap-2 bg-card border border-border px-3 py-1.5 rounded-2xl shadow-sm ${className}`}
    >
      <div className="flex items-center gap-1.5 text-xs font-black text-muted-foreground shrink-0">
        <Coins size={14} className="text-primary" />
        <span className="hidden sm:inline">عملة العرض:</span>
      </div>

      <div className="flex items-center gap-1">
        {visibleCurrencies.map((c) => {
          const isActive = currency === c.code;
          return (
            <button
              key={c.code}
              type="button"
              onClick={() => handleCurrencyButtonClick(c.code)}
              className={`px-2.5 py-1 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? "bg-primary text-primary-foreground shadow-sm scale-105"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <span>{c.flag}</span>
              <span>{c.symbol}</span>
            </button>
          );
        })}
      </div>

      <div className="inline-flex items-center gap-1.5 bg-muted/50 border border-border/80 px-2 py-1 rounded-xl text-xs font-mono font-black">
        {showEgp && (
          <button
            type="button"
            onClick={() => openRateEditorFor("EGP")}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer ${
              egpDeviation.isExceeding10Percent
                ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                : "text-foreground"
            }`}
          >
            {egpDeviation.isExceeding10Percent && (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            )}
            <span>1$ = {Number(exchangeRates.EGP || 0).toLocaleString()} ج.م</span>
          </button>
        )}
        {showEgp && showSsp && <span className="text-border">|</span>}
        {showSsp && (
          <button
            type="button"
            onClick={() => openRateEditorFor("SSP")}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded cursor-pointer ${
              sspDeviation.isExceeding10Percent
                ? "bg-amber-500/20 text-amber-800 dark:text-amber-300"
                : "text-foreground"
            }`}
          >
            {sspDeviation.isExceeding10Percent && (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            )}
            <span>1$ = {Number(exchangeRates.SSP || 0).toLocaleString()} ج.س</span>
          </button>
        )}
        <button
          type="button"
          disabled={isRefreshingLive}
          onClick={() => handleRestoreLiveActual(showEgp ? "ALL" : "SSP")}
          title="مزامنة فورية مع سعر الصرف الفعلي اللحظي"
          className="p-1 rounded hover:bg-background text-emerald-600 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingLive ? "animate-spin" : ""}`} />
        </button>
      </div>

      {renderRateEditorPopover()}
    </div>
  );
}
