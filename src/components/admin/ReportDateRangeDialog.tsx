import React, { useEffect, useState } from "react";
import {
  REPORT_DATE_PRESETS,
  resolveFinancialDatePreset,
  type FinancialDatePresetKey,
  type FinancialDateRange,
} from "@/shared/utils/financialReportDates";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CalendarDays, CheckCircle2, AlertCircle } from "lucide-react";

interface ReportDateRangeDialogProps {
  open: boolean;
  reportTitle: string;
  initialRange?: FinancialDateRange | null;
  onCancel?: () => void;
  onOpenChange?: (open: boolean) => void;
  onConfirm: (range: FinancialDateRange) => void;
}

export function ReportDateRangeDialog({
  open,
  reportTitle,
  initialRange,
  onCancel,
  onOpenChange,
  onConfirm,
}: ReportDateRangeDialogProps) {
  const defaultRange = initialRange || resolveFinancialDatePreset("this_month");
  const [selectedPreset, setSelectedPreset] = useState<FinancialDatePresetKey>(defaultRange.preset);
  const [fromDate, setFromDate] = useState<string>(defaultRange.from);
  const [toDate, setToDate] = useState<string>(defaultRange.to);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    onCancel?.();
    onOpenChange?.(false);
  };

  useEffect(() => {
    if (open) {
      const base = initialRange || resolveFinancialDatePreset("this_month");
      setSelectedPreset(base.preset);
      setFromDate(base.from);
      setToDate(base.to);
      setError(null);
    }
  }, [open, initialRange]);

  const handleSelectPreset = (presetKey: Exclude<FinancialDatePresetKey, "custom">) => {
    const resolved = resolveFinancialDatePreset(presetKey);
    setSelectedPreset(presetKey);
    setFromDate(resolved.from);
    setToDate(resolved.to);
    setError(null);
  };

  const handleConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromDate || !toDate) {
      setError("يرجى تحديد تاريخ البداية وتاريخ النهاية.");
      return;
    }
    if (fromDate > toDate) {
      setError("تاريخ البداية يجب أن يكون أسبق من أو مساوياً لتاريخ النهاية.");
      return;
    }
    const presetMeta = REPORT_DATE_PRESETS.find((p) => p.key === selectedPreset);
    onConfirm({
      from: fromDate,
      to: toDate,
      preset: selectedPreset,
      labelAr: presetMeta ? presetMeta.labelAr : `فترة مخصصة (${fromDate} إلى ${toDate})`,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          handleClose();
        } else {
          onOpenChange?.(true);
        }
      }}
    >
      <DialogContent className="max-w-lg text-right rounded-2xl" dir="rtl">
        <DialogHeader className="text-right">
          <DialogTitle className="text-base font-black flex items-center gap-2 text-foreground">
            <CalendarDays className="h-5 w-5 text-primary shrink-0" />
            <span>تحديد الفترة الزمنية — {reportTitle}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            اختر فترة سريعة أو حدد نطاق تاريخ مخصص قبل عرض التقرير.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4">
          {/* Quick Presets Grid */}
          <div className="space-y-2">
            <Label className="text-xs font-bold text-foreground">اختيار سريع للفترة</Label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {REPORT_DATE_PRESETS.map((preset) => {
                const isActive = selectedPreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handleSelectPreset(preset.key)}
                    className={`px-3 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer flex items-center justify-between gap-1.5 ${
                      isActive
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-card text-foreground border-border hover:bg-muted/60"
                    }`}
                  >
                    <span>{preset.labelAr}</span>
                    {isActive && <CheckCircle2 size={14} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Date Range */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border bg-muted/30 p-3.5">
            <div className="space-y-1">
              <Label htmlFor="report-date-from" className="text-xs font-bold">
                من تاريخ
              </Label>
              <Input
                id="report-date-from"
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setSelectedPreset("custom");
                  setError(null);
                }}
                className="h-9 text-xs font-mono bg-card rounded-xl tabular-nums"
                required
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="report-date-to" className="text-xs font-bold">
                إلى تاريخ
              </Label>
              <Input
                id="report-date-to"
                type="date"
                value={toDate}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setSelectedPreset("custom");
                  setError(null);
                }}
                className="h-9 text-xs font-mono bg-card rounded-xl tabular-nums"
                required
              />
            </div>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <DialogFooter className="gap-2 pt-1">
            <Button
              type="button"
              variant="close"
              onClick={handleClose}
              className="text-xs font-bold rounded-xl"
            >
              إلغاء
            </Button>
            <Button type="submit" className="text-xs font-black rounded-xl px-5">
              عرض التقرير
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
