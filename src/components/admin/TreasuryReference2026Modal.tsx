import React, { useMemo, useState } from "react";
import { Search, History, X, ChevronRight, ChevronLeft } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  SSP_TREASURY_2026_EXPECTED_CLOSING,
  SSP_TREASURY_2026_EXPECTED_TOTAL_IN,
  SSP_TREASURY_2026_EXPECTED_TOTAL_OUT,
  SSP_TREASURY_2026_IMPORT_ROWS,
} from "@/shared/data/sspTreasury2026Import";
import {
  USD_TREASURY_2026_EXPECTED_CLOSING,
  USD_TREASURY_2026_EXPECTED_TOTAL_IN,
  USD_TREASURY_2026_EXPECTED_TOTAL_OUT,
  USD_TREASURY_2026_IMPORT_ROWS,
  USD_TREASURY_2026_SHEET_HEADER_CELL,
} from "@/shared/data/usdTreasury2026Import";

interface ReferenceRowView {
  sourceLine: number;
  date: string;
  direction: "in" | "out";
  amount: number;
  note: string;
  category?: string;
  inferred: boolean;
}

const SSP_ROWS: ReferenceRowView[] = SSP_TREASURY_2026_IMPORT_ROWS.map((row) => ({
  sourceLine: row[0],
  date: row[1],
  direction: row[2],
  amount: row[3],
  note: row[4],
  category: row[5] || undefined,
  inferred: row[6] === 1,
}));

const USD_ROWS: ReferenceRowView[] = USD_TREASURY_2026_IMPORT_ROWS.map((row) => ({
  sourceLine: row[0],
  date: row[1],
  direction: row[2],
  amount: row[3],
  note: row[4],
  inferred: row[5] === 1,
}));

const PAGE_SIZE = 100;

interface TreasuryReference2026ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TreasuryReference2026Modal({
  open,
  onOpenChange,
}: TreasuryReference2026ModalProps) {
  const [currency, setCurrency] = useState<"SSP" | "USD">("SSP");
  const [direction, setDirection] = useState<"all" | "in" | "out">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const fmt = (n: number, curr: "SSP" | "USD") =>
    curr === "SSP"
      ? Math.round(n).toLocaleString("en-US")
      : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const filtered = useMemo(() => {
    const base = currency === "SSP" ? SSP_ROWS : USD_ROWS;
    const q = search.trim().toLowerCase();
    return base.filter((row) => {
      if (direction !== "all" && row.direction !== direction) return false;
      if (!q) return true;
      return (
        row.note.toLowerCase().includes(q) ||
        row.date.includes(q) ||
        (row.category || "").toLowerCase().includes(q) ||
        String(row.sourceLine).includes(q) ||
        String(row.amount).includes(q)
      );
    });
  }, [currency, direction, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  );

  const filteredTotals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const r of filtered) {
      if (r.direction === "in") totalIn += r.amount;
      else totalOut += r.amount;
    }
    return { totalIn, totalOut, net: totalIn - totalOut };
  }, [filtered]);

  const sheetSummary =
    currency === "SSP"
      ? {
          totalIn: SSP_TREASURY_2026_EXPECTED_TOTAL_IN,
          totalOut: SSP_TREASURY_2026_EXPECTED_TOTAL_OUT,
          closing: SSP_TREASURY_2026_EXPECTED_CLOSING,
          count: SSP_ROWS.length,
        }
      : {
          totalIn: USD_TREASURY_2026_EXPECTED_TOTAL_IN,
          totalOut: USD_TREASURY_2026_EXPECTED_TOTAL_OUT,
          closing: USD_TREASURY_2026_EXPECTED_CLOSING,
          count: USD_ROWS.length,
        };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir="rtl"
        className="max-w-5xl max-h-[90vh] flex flex-col gap-3 p-4 sm:p-6 overflow-hidden"
      >
        <DialogHeader className="text-right space-y-1">
          <DialogTitle className="flex items-center gap-2 text-lg font-black">
            <History size={20} className="text-indigo-600" />
            <span>السجل المرجعي التاريخي للخزائن 2026 (للبحث والاطلاع فقط)</span>
          </DialogTitle>
          <DialogDescription className="text-xs font-semibold text-muted-foreground">
            هذه البيانات محفوظة كمرجع تاريخي من شيتات الإكسيل 2026 ولا تؤثر إطلاقاً على أرصدة
            الخزائن الحية أو الحسابات أو المزامنة المركزية.
          </DialogDescription>
        </DialogHeader>

        {/* Currency Switch & Filters */}
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between">
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={currency === "SSP" ? "default" : "outline"}
              onClick={() => {
                setCurrency("SSP");
                setPage(1);
              }}
              className="rounded-xl font-bold text-xs cursor-pointer"
            >
              خزينة السوداني (SSP) — {SSP_ROWS.length.toLocaleString("en-US")}
            </Button>
            <Button
              size="sm"
              variant={currency === "USD" ? "default" : "outline"}
              onClick={() => {
                setCurrency("USD");
                setPage(1);
              }}
              className="rounded-xl font-bold text-xs cursor-pointer"
            >
              خزينة الدولار (USD) — {USD_ROWS.length.toLocaleString("en-US")}
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            {(["all", "in", "out"] as const).map((dir) => (
              <Button
                key={dir}
                size="sm"
                variant={direction === dir ? "secondary" : "ghost"}
                onClick={() => {
                  setDirection(dir);
                  setPage(1);
                }}
                className="rounded-xl text-xs font-bold h-8 px-3 cursor-pointer"
              >
                {dir === "all" ? "الكل" : dir === "in" ? "وارد" : "منصرف"}
              </Button>
            ))}
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-2.5 text-right">
            <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
              إجمالي الوارد ({currency})
            </div>
            <div className="text-sm font-black font-mono text-emerald-800 dark:text-emerald-200">
              {fmt(sheetSummary.totalIn, currency)}
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-2.5 text-right">
            <div className="text-[10px] font-bold text-rose-700 dark:text-rose-300">
              إجمالي المنصرف ({currency})
            </div>
            <div className="text-sm font-black font-mono text-rose-800 dark:text-rose-200">
              {fmt(sheetSummary.totalOut, currency)}
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 p-2.5 text-right">
            <div className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
              صافي صفوف الشيت ({currency})
            </div>
            <div className="text-sm font-black font-mono text-indigo-800 dark:text-indigo-200">
              {fmt(sheetSummary.closing, currency)}
            </div>
          </div>
          <div className="rounded-xl border border-border bg-muted/40 p-2.5 text-right">
            <div className="text-[10px] font-bold text-muted-foreground">
              نتائج البحث ({filtered.length.toLocaleString("en-US")})
            </div>
            <div className="text-xs font-black font-mono text-foreground">
              صافي: {fmt(filteredTotals.net, currency)} {currency}
            </div>
          </div>
        </div>

        {currency === "USD" && (
          <div className="rounded-xl border border-amber-300/70 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
            ملاحظة تدقيقية: مجموع صفوف شيت الدولار الفعلي يعطي صافي{" "}
            <span className="font-mono">{fmt(USD_TREASURY_2026_EXPECTED_CLOSING, "USD")} USD</span>{" "}
            بينما خلية الترويسة L4 في ملف الإكسيل الأصلي تحتوي على{" "}
            <span className="font-mono">{fmt(USD_TREASURY_2026_SHEET_HEADER_CELL, "USD")} USD</span>.
          </div>
        )}

        {/* Search Input */}
        <div className="relative">
          <Search
            size={15}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="ابحث بالبيان أو التاريخ (2026-...) أو التصنيف أو رقم السطر أو المبلغ..."
            className="pr-9 pl-9 text-xs rounded-xl h-9"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setPage(1);
              }}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="مسح البحث"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto rounded-xl border border-border">
          <table className="w-full text-xs text-right border-collapse">
            <thead className="sticky top-0 bg-muted/95 backdrop-blur z-10 border-b border-border">
              <tr>
                <th className="p-2 font-black w-16">#</th>
                <th className="p-2 font-black w-28">التاريخ</th>
                <th className="p-2 font-black w-20">النوع</th>
                <th className="p-2 font-black w-28">المبلغ ({currency})</th>
                {currency === "SSP" && <th className="p-2 font-black w-32">التصنيف</th>}
                <th className="p-2 font-black">البيان</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={currency === "SSP" ? 6 : 5}
                    className="p-8 text-center text-muted-foreground font-semibold"
                  >
                    لا توجد حركات مطابقة للبحث.
                  </td>
                </tr>
              ) : (
                pageRows.map((row) => (
                  <tr
                    key={`${currency}-${row.sourceLine}-${row.direction}`}
                    className="border-b border-border/50 hover:bg-muted/30 transition-colors"
                  >
                    <td className="p-2 font-mono text-muted-foreground">L{row.sourceLine}</td>
                    <td className="p-2 font-mono whitespace-nowrap">
                      {row.date}
                      {row.inferred && (
                        <span
                          className="mr-1 text-[9px] text-amber-600 dark:text-amber-400 font-bold"
                          title="تاريخ مقدّر من السياق"
                        >
                          *
                        </span>
                      )}
                    </td>
                    <td className="p-2">
                      <Badge
                        variant="outline"
                        className={
                          row.direction === "in"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 text-[10px] font-bold"
                            : "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 text-[10px] font-bold"
                        }
                      >
                        {row.direction === "in" ? "وارد" : "منصرف"}
                      </Badge>
                    </td>
                    <td className="p-2 font-mono font-bold whitespace-nowrap">
                      {fmt(row.amount, currency)}
                    </td>
                    {currency === "SSP" && (
                      <td className="p-2 text-muted-foreground">{row.category || "—"}</td>
                    )}
                    <td className="p-2">{row.note}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between text-xs pt-1">
          <div className="text-muted-foreground font-semibold">
            عرض {pageRows.length} من {filtered.length.toLocaleString("en-US")} حركة — صفحة{" "}
            {safePage} من {totalPages}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-8 px-2.5 rounded-xl gap-1 cursor-pointer"
            >
              <ChevronRight size={14} />
              <span>السابق</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="h-8 px-2.5 rounded-xl gap-1 cursor-pointer"
            >
              <span>التالي</span>
              <ChevronLeft size={14} />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
