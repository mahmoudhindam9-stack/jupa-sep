import React, { useMemo } from "react";
import {
  CASH_DENOMINATIONS,
  CASH_BUNDLE_SIZE,
  DenominationCounts,
  createEmptyDenominationCounts,
  getDenominationBreakdown,
  normalizeDenominationCounts,
  suggestDenominationsForAmount,
} from "@/shared/utils/cashDenominations";
import { Button } from "@/components/ui/button";
import { AlertTriangle, CheckCircle2, Coins, Layers, RotateCcw, Sparkles } from "lucide-react";

export interface DenominationBreakdownGridProps {
  counts: DenominationCounts;
  onChange: (next: DenominationCounts) => void;
  currency?: string;
  availableCounts?: DenominationCounts;
  targetAmount?: number;
  mode?: "receipt" | "payment" | "inventory";
  readOnly?: boolean;
  compact?: boolean;
  title?: string;
  onApplyTotalToAmount?: (total: number) => void;
}

export function DenominationBreakdownGrid({
  counts,
  onChange,
  currency = "SSP",
  availableCounts,
  targetAmount,
  mode = "inventory",
  readOnly = false,
  compact = false,
  title,
  onApplyTotalToAmount,
}: DenominationBreakdownGridProps) {
  const normalized = useMemo(() => normalizeDenominationCounts(counts), [counts]);
  const breakdown = useMemo(() => getDenominationBreakdown(normalized), [normalized]);
  const normalizedAvail = useMemo(
    () => (availableCounts ? normalizeDenominationCounts(availableCounts) : null),
    [availableCounts],
  );

  const excessRows = useMemo(() => {
    if (!normalizedAvail || mode !== "payment") return [];
    return breakdown.rows.filter((r) => r.count > (normalizedAvail[r.key] || 0));
  }, [breakdown.rows, normalizedAvail, mode]);

  const cleanTarget = Number(targetAmount || 0);
  const diff = Number((breakdown.totalAmount - cleanTarget).toFixed(2));
  const hasAmountComparison = cleanTarget > 0 && breakdown.totalBills > 0;

  const handleSetDenomCount = (denomKey: string, rawValue: number) => {
    const clean = Math.max(0, Math.floor(Number.isFinite(rawValue) ? rawValue : 0));
    onChange({
      ...normalized,
      [denomKey]: clean,
    });
  };

  const handleAutoSuggest = () => {
    if (!cleanTarget || cleanTarget <= 0) return;
    const suggested = suggestDenominationsForAmount(
      cleanTarget,
      mode === "payment" ? normalizedAvail : undefined,
    );
    onChange(suggested);
  };

  const handleReset = () => {
    onChange(createEmptyDenominationCounts());
  };

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden">
      {/* Header Bar */}
      <div className="px-3.5 py-2.5 bg-muted/40 border-b border-border flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-black text-foreground truncate">
              {title ||
                (mode === "receipt"
                  ? "فئات النقدية المستلمة"
                  : mode === "payment"
                    ? "فئات النقدية المنصرفة"
                    : "توزيع فئات النقدية")}
            </h4>
            <p className="text-[10px] text-muted-foreground font-semibold">
              الفئات: 1000 / 500 / 100 / 50 / 20 / 10 / 5 / 1 (كل {CASH_BUNDLE_SIZE} ورقة = 1 رزمة)
            </p>
          </div>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-1.5">
            {cleanTarget > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAutoSuggest}
                className="h-7 px-2.5 text-[11px] font-bold rounded-lg gap-1 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                <span>توزيع المبلغ تلقائياً</span>
              </Button>
            )}
            {onApplyTotalToAmount &&
              breakdown.totalAmount > 0 &&
              Math.abs(breakdown.totalAmount - cleanTarget) > 0.009 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onApplyTotalToAmount(breakdown.totalAmount)}
                  className="h-7 px-2.5 text-[11px] font-black rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white whitespace-nowrap shrink-0"
                >
                  اعتماد ({breakdown.totalAmount.toLocaleString()}) كمبلغ
                </Button>
              )}
            {breakdown.totalBills > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleReset}
                className="h-7 px-2 text-[11px] font-bold rounded-lg text-muted-foreground hover:text-destructive gap-1 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
                <span>تصفير</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-muted/25 text-muted-foreground border-b border-border text-[11px]">
            <tr>
              <th className="py-2 px-3 font-bold">الفئة</th>
              <th className="py-2 px-3 font-bold text-center">عدد الأوراق</th>
              <th className="py-2 px-3 font-bold text-center">الرزم (×{CASH_BUNDLE_SIZE})</th>
              {normalizedAvail && (
                <th className="py-2 px-3 font-bold text-center">المتاح بالخزينة</th>
              )}
              <th className="py-2 px-3 font-bold text-left">القيمة ({currency})</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {breakdown.rows.map((row) => {
              const avail = normalizedAvail ? normalizedAvail[row.key] || 0 : null;
              const isOverAvailable =
                mode === "payment" && avail !== null && row.count > avail;

              if (readOnly && row.count === 0 && compact) return null;

              return (
                <tr
                  key={row.key}
                  className={
                    isOverAvailable
                      ? "bg-rose-50/70 dark:bg-rose-950/25"
                      : row.count > 0
                        ? "bg-primary/[0.02]"
                        : "hover:bg-muted/20"
                  }
                >
                  <td className="py-1.5 px-3 font-mono tabular-nums font-black text-foreground whitespace-nowrap">
                    {row.denomination.toLocaleString()} {currency}
                  </td>

                  <td className="py-1.5 px-3 text-center">
                    {readOnly ? (
                      <span className="font-mono tabular-nums font-black">
                        {row.count.toLocaleString()}
                      </span>
                    ) : (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleSetDenomCount(row.key, row.count - 1)}
                          disabled={row.count <= 0}
                          className="w-6 h-7 rounded-md border border-border bg-muted/40 hover:bg-muted text-xs font-black disabled:opacity-40 cursor-pointer"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          step={1}
                          dir="ltr"
                          aria-label={`عدد أوراق فئة ${row.denomination}`}
                          value={row.count === 0 ? "" : row.count}
                          placeholder="0"
                          onChange={(e) =>
                            handleSetDenomCount(row.key, Number(e.target.value || 0))
                          }
                          className={`w-20 h-7 px-2 rounded-md border bg-background text-center font-mono tabular-nums font-black text-xs focus:outline-none focus:ring-2 focus:ring-primary/30 ${
                            isOverAvailable
                              ? "border-rose-500 text-rose-700 dark:text-rose-300"
                              : "border-input text-foreground"
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => handleSetDenomCount(row.key, row.count + 1)}
                          className="w-6 h-7 rounded-md border border-border bg-muted/40 hover:bg-muted text-xs font-black cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    )}
                  </td>

                  <td className="py-1.5 px-3 text-center font-mono tabular-nums text-[11px] whitespace-nowrap">
                    {row.bundles > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-black">
                        {row.bundles} رزمة
                        {row.loose > 0 ? ` + ${row.loose}` : ""}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">
                        {row.count > 0 ? `${row.loose} ورقة` : "—"}
                      </span>
                    )}
                  </td>

                  {normalizedAvail && (
                    <td className="py-1.5 px-3 text-center font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={`font-bold ${
                          isOverAvailable
                            ? "text-rose-600 dark:text-rose-400 font-black"
                            : "text-muted-foreground"
                        }`}
                      >
                        {(avail || 0).toLocaleString()}
                      </span>
                    </td>
                  )}

                  <td className="py-1.5 px-3 text-left font-mono tabular-nums font-black text-foreground whitespace-nowrap">
                    {row.subtotal.toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer Totals */}
      <div className="px-3.5 py-2.5 bg-muted/30 border-t border-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-bold text-muted-foreground">
            إجمالي الأوراق:{" "}
            <strong className="font-mono tabular-nums text-foreground">
              {breakdown.totalBills.toLocaleString()}
            </strong>
          </span>
          <span className="font-bold text-muted-foreground flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            الرزم الكاملة:{" "}
            <strong className="font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
              {breakdown.totalBundles.toLocaleString()} رزمة
            </strong>
            {breakdown.totalLoose > 0 && (
              <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                (+ {breakdown.totalLoose} ورقة فرط)
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {excessRows.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-black text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-2 py-0.5 rounded-md">
              <AlertTriangle className="w-3.5 h-3.5" />
              الكمية المنصرفة تتجاوز المتاح بالخزينة في ({excessRows.map((r) => r.denomination).join("، ")})
            </span>
          )}

          {hasAmountComparison && (
            <span
              className={`inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded-md border ${
                Math.abs(diff) < 0.01
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                  : diff < 0
                    ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
                    : "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800"
              }`}
            >
              {Math.abs(diff) < 0.01 ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>مطابق للمبلغ</span>
                </>
              ) : diff < 0 ? (
                <span>عجز عن المبلغ: {Math.abs(diff).toLocaleString()} {currency}</span>
              ) : (
                <span>زيادة عن المبلغ: +{diff.toLocaleString()} {currency}</span>
              )}
            </span>
          )}

          <div className="font-black text-sm font-mono tabular-nums text-foreground">
            الإجمالي: {breakdown.totalAmount.toLocaleString()} {currency}
          </div>
        </div>
      </div>
    </div>
  );
}
