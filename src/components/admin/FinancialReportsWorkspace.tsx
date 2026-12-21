import React, { useEffect, useMemo, useState } from "react";
import { erpStore, type Account, type SupplierCategory } from "@/shared/services/erpStore";
import {
  SUPPLIER_CATEGORY_OPTIONS,
  exportSheetsToXlsx,
  getSupplierCategoryMeta,
  isDateInRange,
  normalizeDateString,
  type FinancialDateRange,
} from "@/shared/utils/financialReportDates";
import { printAccountingDocument } from "@/shared/utils/printAccountingDocument";
import {
  combineTreasuryTransactionsWithJournals,
  computeAnchoredTreasuryPeriodSummary,
} from "@/shared/utils/treasuryReportReconciliation";
import { AccountSearchSelect } from "@/components/AccountSearchSelect";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Printer,
  FileSpreadsheet,
  Search,
  Wallet,
  Truck,
  Users,
  BookOpen,
  ArrowUpRight,
  ArrowDownLeft,
  DollarSign,
  FileText,
} from "lucide-react";

const ACCOUNT_TYPE_LABELS: Record<Account["type"], string> = {
  asset: "أصول",
  liability: "التزامات",
  equity: "حقوق ملكية",
  revenue: "إيرادات",
  expense: "مصروفات",
};

function fmtNum(n: number): string {
  return (Number(n) || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// ============================================================================
// 1. TREASURY MOVEMENTS REPORT (حركة الخزائن والبنوك)
// ============================================================================
export function TreasuryMovementsReportView({
  dateRange,
  onOpenDetailedModal,
}: {
  dateRange: FinancialDateRange;
  onOpenDetailedModal?: () => void;
}) {
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const [selectedTreasuryId, setSelectedTreasuryId] = useState<string>("all");
  const [currencyFilter, setCurrencyFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    return erpStore.subscribe(() => setErpState({ ...erpStore.getState() }));
  }, []);

  const treasuries = useMemo(
    () => (erpState.treasuries || []).filter((t) => !t.deleted),
    [erpState.treasuries],
  );

  const allCombinedTransactions = useMemo(
    () =>
      combineTreasuryTransactionsWithJournals({
        baseTransactions: erpState.treasuryTransactions || [],
        journalEntries: erpState.journalEntries || [],
        treasuries,
        vouchers: erpState.vouchers || [],
        fallbackBranchId: erpState.currentBranchId || "branch-1",
      }),
    [erpState.treasuryTransactions, erpState.journalEntries, erpState.vouchers, erpState.currentBranchId, treasuries],
  );

  const periodBounds = useMemo(() => {
    const startMs = dateRange.from
      ? new Date(`${dateRange.from}T00:00:00`).getTime()
      : null;
    const endMs = dateRange.to
      ? new Date(`${dateRange.to}T23:59:59`).getTime()
      : null;
    return {
      startLimitMs: startMs !== null && !isNaN(startMs) ? startMs : null,
      endLimitMs: endMs !== null && !isNaN(endMs) ? endMs : null,
    };
  }, [dateRange.from, dateRange.to]);

  const anchoredSummaries = useMemo(() => {
    const targetTreasuries =
      selectedTreasuryId === "all"
        ? treasuries
        : treasuries.filter((t) => t.id === selectedTreasuryId);
    return targetTreasuries.map((tr) =>
      computeAnchoredTreasuryPeriodSummary({
        treasury: tr,
        allTransactions: allCombinedTransactions,
        startLimitMs: periodBounds.startLimitMs,
        endLimitMs: periodBounds.endLimitMs,
        convertAmount: (amount, fromCurr, toCurr, customFromRate) =>
          erpStore.convertAmountBetweenCurrencies(amount, fromCurr, toCurr, customFromRate),
      }),
    );
  }, [treasuries, selectedTreasuryId, allCombinedTransactions, periodBounds]);

  const combinedTransactions = useMemo(() => {
    const rows: Array<{
      id: string;
      date: string;
      sortTimestamp: number;
      treasury_id: string;
      treasury_name: string;
      direction: "in" | "out";
      typeLabel: string;
      amount: number;
      currency: string;
      reference: string;
      note: string;
    }> = [];

    allCombinedTransactions.forEach((tx) => {
      const dateStr = normalizeDateString(tx.date || tx.created_at);
      if (!isDateInRange(dateStr, dateRange.from, dateRange.to)) return;
      const tr = treasuries.find((t) => t.id === tx.treasury_id);
      const isOut =
        tx.type === "withdrawal" ||
        tx.type === "transfer_out" ||
        tx.type === "expense" ||
        tx.type === "purchase" ||
        tx.type === "reconciliation";
      rows.push({
        id: tx.id,
        date: dateStr,
        sortTimestamp: Date.parse(String(tx.date || tx.created_at || tx.timestamp || "")) || 0,
        treasury_id: tx.treasury_id,
        treasury_name: tr?.name_ar || tx.treasury_id,
        direction: isOut ? "out" : "in",
        typeLabel:
          tx.id.startsWith("gl-")
            ? isOut
              ? "قيد دائن (صادر)"
              : "قيد مدين (وارد)"
            : tx.type === "transfer_in"
              ? "تحويل وارد"
              : tx.type === "transfer_out"
                ? "تحويل صادر"
                : tx.type === "sales"
                  ? "مبيعات"
                  : tx.type === "expense"
                    ? "مصروف"
                    : tx.type === "purchase"
                      ? "مشتريات"
                      : isOut
                        ? "سحب / صرف"
                        : "إيداع / قبض",
        amount: Number(tx.amount) || 0,
        currency: tx.currency || tr?.currency || "EGP",
        reference: tx.related_entity_id || tx.id.slice(0, 10),
        note: tx.note || "-",
      });
    });

    return rows
      .filter((r) => {
        if (selectedTreasuryId !== "all" && r.treasury_id !== selectedTreasuryId) return false;
        if (currencyFilter !== "all" && r.currency !== currencyFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          return (
            r.treasury_name.toLowerCase().includes(q) ||
            r.note.toLowerCase().includes(q) ||
            r.reference.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (a.sortTimestamp !== b.sortTimestamp) return b.sortTimestamp - a.sortTimestamp;
        return String(b.id || "").localeCompare(String(a.id || ""));
      });
  }, [allCombinedTransactions, treasuries, dateRange, selectedTreasuryId, currencyFilter, searchQuery]);

  const totalsByCurrency = useMemo(() => {
    const map: Record<string, { inSum: number; outSum: number; net: number }> = {};
    combinedTransactions.forEach((tx) => {
      if (!map[tx.currency]) map[tx.currency] = { inSum: 0, outSum: 0, net: 0 };
      if (tx.direction === "in") {
        map[tx.currency].inSum += tx.amount;
        map[tx.currency].net += tx.amount;
      } else {
        map[tx.currency].outSum += tx.amount;
        map[tx.currency].net -= tx.amount;
      }
    });
    return map;
  }, [combinedTransactions]);

  const handlePrint = () => {
    const closingTotals = anchoredSummaries.map((s) => ({
      label: `رصيد آخر المدة (${s.name_ar})`,
      value: `${fmtNum(s.closingBalance)} ${s.currency}`,
    }));
    printAccountingDocument({
      title: "تقرير حركة الخزائن والبنوك",
      subtitle: `الفترة من ${dateRange.from} إلى ${dateRange.to} (${dateRange.labelAr})`,
      metaItems: [
        { label: "من تاريخ", value: dateRange.from },
        { label: "إلى تاريخ", value: dateRange.to },
        { label: "عدد الحركات", value: String(combinedTransactions.length) },
      ],
      columns: [
        { key: "date", label: "التاريخ" },
        { key: "treasury", label: "الخزينة / البنك" },
        { key: "type", label: "نوع الحركة" },
        { key: "reference", label: "المرجع" },
        { key: "inAmt", label: "وارد (+)", align: "left" },
        { key: "outAmt", label: "صادر (-)", align: "left" },
        { key: "currency", label: "العملة", align: "center" },
        { key: "note", label: "البيان" },
      ],
      rows: combinedTransactions.map((tx) => ({
        date: tx.date,
        treasury: tx.treasury_name,
        type: tx.typeLabel,
        reference: tx.reference,
        inAmt: tx.direction === "in" ? fmtNum(tx.amount) : "-",
        outAmt: tx.direction === "out" ? fmtNum(tx.amount) : "-",
        currency: tx.currency,
        note: tx.note,
      })),
      totals: [
        ...Object.entries(totalsByCurrency).map(([curr, vals]) => ({
          label: `صافي الحركة (${curr})`,
          value: `${fmtNum(vals.net)} ${curr}`,
        })),
        ...closingTotals,
      ],
      landscape: true,
    });
  };

  const handleExportExcel = () => {
    exportSheetsToXlsx(`حركة_الخزائن_${dateRange.from}_${dateRange.to}`, [
      {
        name: "حركة الخزائن",
        rows: combinedTransactions.map((tx) => ({
          التاريخ: tx.date,
          "الخزينة / البنك": tx.treasury_name,
          "نوع الحركة": tx.typeLabel,
          المرجع: tx.reference,
          وارد: tx.direction === "in" ? tx.amount : 0,
          صادر: tx.direction === "out" ? tx.amount : 0,
          العملة: tx.currency,
          البيان: tx.note,
        })),
      },
      {
        name: "أرصدة الخزائن",
        rows: anchoredSummaries.map((s) => ({
          "اسم الخزينة": s.name_ar,
          النوع: s.type === "bank" ? "بنك" : "خزينة نقدية",
          "كود الحساب": s.account_code || "-",
          العملة: s.currency,
          "رصيد أول المدة": s.openingBalance,
          "الوارد (+)": s.totalInflow,
          "الصادر (-)": s.totalOutflow,
          "رصيد آخر المدة": s.closingBalance,
          "الرصيد الحالي": s.currentLiveBalance,
        })),
      },
    ]);
  };

  return (
    <div className="space-y-4">
      {/* Treasury Balances Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {treasuries.map((t) => (
          <Card key={t.id} className="border-border bg-card">
            <CardContent className="p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground truncate">{t.name_ar}</div>
                <div className="text-[11px] font-mono text-muted-foreground">
                  {t.account_code || "-"}
                </div>
              </div>
              <div className="text-left font-mono font-black text-sm text-primary tabular-nums shrink-0" dir="ltr">
                {fmtNum(t.balance)} {t.currency}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Filters & Actions */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-sm font-black flex items-center gap-2">
            <Wallet className="h-4 w-4 text-primary" />
            سجل حركة الخزائن والبنوك ({combinedTransactions.length} حركة)
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="print" onClick={handlePrint} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
              <Printer size={14} />
              طباعة التقرير
            </Button>
            <Button size="sm" variant="excel" onClick={handleExportExcel} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
              <FileSpreadsheet size={14} />
              تصدير Excel
            </Button>
            {onOpenDetailedModal && (
              <Button size="sm" variant="outline" onClick={onOpenDetailedModal} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
                <FileText size={14} />
                تقرير مفصل متعدد الخزائن
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="h-4 w-4 absolute right-3 top-2.5 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالبيان أو المرجع أو اسم الخزينة..."
                className="pr-9 h-9 text-xs rounded-xl"
              />
            </div>
            <select
              value={selectedTreasuryId}
              onChange={(e) => setSelectedTreasuryId(e.target.value)}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
            >
              <option value="all">جميع الخزائن والبنوك</option>
              {treasuries.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name_ar} ({t.currency})
                </option>
              ))}
            </select>
            <select
              value={currencyFilter}
              onChange={(e) => setCurrencyFilter(e.target.value)}
              className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
            >
              <option value="all">جميع العملات</option>
              <option value="USD">USD</option>
              <option value="EGP">EGP</option>
              <option value="SSP">SSP</option>
            </select>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-xs text-right">
              <thead className="bg-muted/60 text-muted-foreground font-bold border-b border-border">
                <tr>
                  <th className="p-3">التاريخ</th>
                  <th className="p-3">الخزينة / البنك</th>
                  <th className="p-3">النوع</th>
                  <th className="p-3">المرجع</th>
                  <th className="p-3 text-emerald-700 dark:text-emerald-400">وارد (+)</th>
                  <th className="p-3 text-rose-700 dark:text-rose-400">صادر (-)</th>
                  <th className="p-3">العملة</th>
                  <th className="p-3">البيان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {combinedTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-muted-foreground">
                      لا توجد حركات خزائن خلال الفترة من {dateRange.from} إلى {dateRange.to}.
                    </td>
                  </tr>
                ) : (
                  combinedTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-muted/30">
                      <td className="p-3 font-mono tabular-nums">{tx.date}</td>
                      <td className="p-3 font-bold">{tx.treasury_name}</td>
                      <td className="p-3">{tx.typeLabel}</td>
                      <td className="p-3 font-mono text-primary">{tx.reference}</td>
                      <td className="p-3 font-mono font-bold text-emerald-600 tabular-nums">
                        {tx.direction === "in" ? fmtNum(tx.amount) : "-"}
                      </td>
                      <td className="p-3 font-mono font-bold text-rose-600 tabular-nums">
                        {tx.direction === "out" ? fmtNum(tx.amount) : "-"}
                      </td>
                      <td className="p-3 font-mono font-bold">{tx.currency}</td>
                      <td className="p-3 text-muted-foreground max-w-xs truncate">{tx.note}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// ============================================================================
// 2. SUPPLIER & CUSTOMER STATEMENTS REPORT (كشوف حسابات الموردين والعملاء)
// ============================================================================
export function PartyStatementsReportView({
  dateRange,
}: {
  dateRange: FinancialDateRange;
}) {
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const [partyKind, setPartyKind] = useState<"suppliers" | "customers">("suppliers");
  const [categoryFilter, setCategoryFilter] = useState<"all" | SupplierCategory>("all");
  const [selectedPartyId, setSelectedPartyId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    return erpStore.subscribe(() => setErpState({ ...erpStore.getState() }));
  }, []);

  const partySummaries = useMemo(() => {
    const journals = erpState.journalEntries || [];
    const accounts = erpState.accounts || [];

    const buildMetrics = (
      id: string,
      name: string,
      accountCode: string,
      currency: string,
      isDebitNature: boolean,
      category?: SupplierCategory,
      phone?: string,
    ) => {
      const acc = accounts.find((a) => a.code === accountCode);
      const initialBal = Number(acc?.initial_balance || 0);
      let priorDr = 0;
      let priorCr = 0;
      let periodDr = 0;
      let periodCr = 0;

      const movements: Array<{
        id: string;
        date: string;
        reference: string;
        description: string;
        debit: number;
        credit: number;
        currency: string;
        runningBalance: number;
      }> = [];

      const sorted = [...journals].sort((a, b) => (a.date || "").localeCompare(b.date || ""));
      sorted.forEach((je) => {
        const dStr = normalizeDateString(je.date);
        (je.lines || []).forEach((line, idx) => {
          if (!accountCode || line.account_code !== accountCode) return;
          const dr = Number(line.debit || 0);
          const cr = Number(line.credit || 0);
          if (dr === 0 && cr === 0) return;

          if (dateRange.from && dStr && dStr < dateRange.from) {
            priorDr += dr;
            priorCr += cr;
          } else if (isDateInRange(dStr, dateRange.from, dateRange.to)) {
            periodDr += dr;
            periodCr += cr;
            movements.push({
              id: `${je.id}-${idx}`,
              date: dStr,
              reference: je.reference || je.id.slice(0, 8),
              description: line.description || je.description || "حركة مالية",
              debit: dr,
              credit: cr,
              currency: line.currency || je.currency || currency,
              runningBalance: 0,
            });
          }
        });
      });

      const openingBalance = isDebitNature
        ? initialBal + priorDr - priorCr
        : initialBal + priorCr - priorDr;

      let running = openingBalance;
      movements.forEach((m) => {
        running += isDebitNature ? m.debit - m.credit : m.credit - m.debit;
        m.runningBalance = running;
      });

      return {
        id,
        name,
        accountCode,
        currency,
        category,
        phone: phone || "",
        openingBalance,
        periodDebit: periodDr,
        periodCredit: periodCr,
        closingBalance: running,
        txCount: movements.length,
        movements,
      };
    };

    if (partyKind === "suppliers") {
      return (erpState.suppliers || [])
        .filter((s) => !s.deleted)
        .filter((s) => {
          const cat = getSupplierCategoryMeta(s.category).value;
          if (categoryFilter !== "all" && cat !== categoryFilter) return false;
          if (searchQuery.trim()) {
            const q = searchQuery.trim().toLowerCase();
            return (
              s.name_ar.toLowerCase().includes(q) ||
              (s.account_code || "").toLowerCase().includes(q)
            );
          }
          return true;
        })
        .map((s) =>
          buildMetrics(
            s.id,
            s.name_ar,
            s.account_code || "",
            s.currency || "USD",
            false,
            getSupplierCategoryMeta(s.category).value,
            s.phone,
          ),
        );
    }

    return erpStore
      .getParkCustomers()
      .filter((c) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.trim().toLowerCase();
        return (
          c.name_ar.toLowerCase().includes(q) ||
          (c.company || "").toLowerCase().includes(q) ||
          (c.account_code || "").toLowerCase().includes(q)
        );
      })
      .map((c) =>
        buildMetrics(
          c.id,
          c.name_ar,
          c.account_code || "",
          c.currency || "USD",
          true,
          undefined,
          c.phone,
        ),
      );
  }, [erpState, partyKind, categoryFilter, searchQuery, dateRange]);

  const selectedParty = useMemo(
    () => partySummaries.find((p) => p.id === selectedPartyId) || null,
    [partySummaries, selectedPartyId],
  );

  const handlePrint = () => {
    if (selectedParty) {
      printAccountingDocument({
        title: `كشف حساب ${partyKind === "suppliers" ? "مورد" : "عميل"} — ${selectedParty.name}`,
        subtitle: `الفترة من ${dateRange.from} إلى ${dateRange.to} | كود الحساب: ${selectedParty.accountCode}`,
        metaItems: [
          { label: "الاسم", value: selectedParty.name },
          { label: "كود الحساب", value: selectedParty.accountCode || "-" },
          { label: "الرصيد الافتتاحي", value: `${fmtNum(selectedParty.openingBalance)} ${selectedParty.currency}` },
          { label: "الرصيد الختامي", value: `${fmtNum(selectedParty.closingBalance)} ${selectedParty.currency}` },
        ],
        columns: [
          { key: "date", label: "التاريخ" },
          { key: "reference", label: "المرجع" },
          { key: "description", label: "البيان" },
          { key: "debit", label: "مدين", align: "left" },
          { key: "credit", label: "دائن", align: "left" },
          { key: "running", label: "الرصيد التراكمي", align: "left" },
        ],
        rows: selectedParty.movements.map((m) => ({
          date: m.date,
          reference: m.reference,
          description: m.description,
          debit: m.debit > 0 ? fmtNum(m.debit) : "-",
          credit: m.credit > 0 ? fmtNum(m.credit) : "-",
          running: fmtNum(m.runningBalance),
        })),
        totals: [
          { label: "الرصيد الافتتاحي", value: fmtNum(selectedParty.openingBalance) },
          { label: "إجمالي المدين", value: fmtNum(selectedParty.periodDebit) },
          { label: "الرصيد الختامي", value: fmtNum(selectedParty.closingBalance) },
        ],
      });
      return;
    }

    printAccountingDocument({
      title: partyKind === "suppliers" ? "ملخص كشوف حسابات الموردين" : "ملخص كشوف حسابات العملاء",
      subtitle: `الفترة من ${dateRange.from} إلى ${dateRange.to}`,
      columns: [
        { key: "name", label: partyKind === "suppliers" ? "اسم المورد" : "اسم العميل" },
        { key: "accountCode", label: "كود الحساب" },
        { key: "opening", label: "رصيد بداية الفترة", align: "left" },
        { key: "debit", label: "مدين الفترة", align: "left" },
        { key: "credit", label: "دائن الفترة", align: "left" },
        { key: "closing", label: "الرصيد الختامي", align: "left" },
      ],
      rows: partySummaries.map((p) => ({
        name: p.name,
        accountCode: p.accountCode || "-",
        opening: fmtNum(p.openingBalance),
        debit: fmtNum(p.periodDebit),
        credit: fmtNum(p.periodCredit),
        closing: fmtNum(p.closingBalance),
      })),
    });
  };

  const handleExportExcel = () => {
    if (selectedParty) {
      exportSheetsToXlsx(`كشف_حساب_${selectedParty.name}_${dateRange.from}_${dateRange.to}`, [
        {
          name: "كشف الحساب",
          rows: selectedParty.movements.map((m) => ({
            التاريخ: m.date,
            المرجع: m.reference,
            البيان: m.description,
            مدين: m.debit,
            دائن: m.credit,
            "الرصيد التراكمي": m.runningBalance,
            العملة: m.currency,
          })),
        },
      ]);
      return;
    }

    exportSheetsToXlsx(
      `كشوف_${partyKind === "suppliers" ? "الموردين" : "العملاء"}_${dateRange.from}_${dateRange.to}`,
      [
        {
          name: partyKind === "suppliers" ? "الموردون" : "العملاء",
          rows: partySummaries.map((p) => ({
            الاسم: p.name,
            التصنيف: p.category ? getSupplierCategoryMeta(p.category).labelAr : "-",
            "كود الحساب": p.accountCode || "-",
            "رصيد بداية الفترة": p.openingBalance,
            "مدين الفترة": p.periodDebit,
            "دائن الفترة": p.periodCredit,
            "الرصيد الختامي": p.closingBalance,
            "عدد الحركات": p.txCount,
          })),
        },
      ],
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPartyKind("suppliers");
              setSelectedPartyId("");
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-black border transition cursor-pointer inline-flex items-center gap-1.5 ${
              partyKind === "suppliers"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-background text-foreground border-border hover:bg-muted/50"
            }`}
          >
            <Truck size={14} />
            كشوف حسابات الموردين
          </button>
          <button
            type="button"
            onClick={() => {
              setPartyKind("customers");
              setSelectedPartyId("");
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-black border transition cursor-pointer inline-flex items-center gap-1.5 ${
              partyKind === "customers"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-background text-foreground border-border hover:bg-muted/50"
            }`}
          >
            <Users size={14} />
            كشوف حسابات العملاء
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="print" onClick={handlePrint} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
            <Printer size={14} />
            {selectedParty ? "طباعة كشف الحساب" : "طباعة الملخص"}
          </Button>
          <Button size="sm" variant="excel" onClick={handleExportExcel} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
            <FileSpreadsheet size={14} />
            تصدير Excel
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 rounded-xl border border-border bg-card p-3">
        <div className="relative">
          <Search className="h-4 w-4 absolute right-3 top-2.5 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={partyKind === "suppliers" ? "بحث باسم المورد..." : "بحث باسم العميل..."}
            className="pr-9 h-9 text-xs rounded-xl"
          />
        </div>
        {partyKind === "suppliers" && (
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as "all" | SupplierCategory)}
            className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
          >
            <option value="all">جميع تصنيفات الموردين</option>
            {SUPPLIER_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.labelAr}
              </option>
            ))}
          </select>
        )}
        <select
          value={selectedPartyId}
          onChange={(e) => setSelectedPartyId(e.target.value)}
          className="h-9 rounded-xl border border-input bg-background px-3 text-xs font-bold"
        >
          <option value="">-- عرض الملخص الشامل للجميع --</option>
          {partySummaries.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.accountCode || "-"})
            </option>
          ))}
        </select>
      </div>

      {/* Selected Party Statement OR Summary Table */}
      {selectedParty ? (
        <Card className="border-border bg-card overflow-hidden">
          <CardHeader className="py-3 px-4 border-b border-border bg-muted/30 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-black">
                كشف حساب تفصيلي: {selectedParty.name} ({selectedParty.accountCode})
              </CardTitle>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSelectedPartyId("")}
              className="h-7 text-xs font-bold rounded-lg"
            >
              عرض كل {partyKind === "suppliers" ? "الموردين" : "العملاء"}
            </Button>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <div className="text-muted-foreground">رصيد بداية الفترة</div>
                <div className="font-mono font-black text-sm mt-1 tabular-nums">
                  {fmtNum(selectedParty.openingBalance)} {selectedParty.currency}
                </div>
              </div>
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <div className="text-muted-foreground">إجمالي المدين</div>
                <div className="font-mono font-black text-sm mt-1 text-emerald-600 tabular-nums">
                  {fmtNum(selectedParty.periodDebit)}
                </div>
              </div>
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <div className="text-muted-foreground">إجمالي الدائن</div>
                <div className="font-mono font-black text-sm mt-1 text-rose-600 tabular-nums">
                  {fmtNum(selectedParty.periodCredit)}
                </div>
              </div>
              <div className="rounded-xl border border-primary/30 p-3 bg-primary/5">
                <div className="text-muted-foreground">الرصيد الختامي</div>
                <div className="font-mono font-black text-sm mt-1 text-primary tabular-nums">
                  {fmtNum(selectedParty.closingBalance)} {selectedParty.currency}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-xs text-right">
                <thead className="bg-muted/60 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">المرجع</th>
                    <th className="p-3">البيان</th>
                    <th className="p-3 text-emerald-700 dark:text-emerald-400">مدين</th>
                    <th className="p-3 text-rose-700 dark:text-rose-400">دائن</th>
                    <th className="p-3">الرصيد التراكمي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selectedParty.movements.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground">
                        لا توجد حركات خلال الفترة المحددة ({dateRange.from} إلى {dateRange.to}).
                      </td>
                    </tr>
                  ) : (
                    selectedParty.movements.map((m) => (
                      <tr key={m.id} className="hover:bg-muted/30">
                        <td className="p-3 font-mono tabular-nums">{m.date}</td>
                        <td className="p-3 font-mono text-primary">{m.reference}</td>
                        <td className="p-3">{m.description}</td>
                        <td className="p-3 font-mono text-emerald-600 font-bold tabular-nums">
                          {m.debit > 0 ? fmtNum(m.debit) : "-"}
                        </td>
                        <td className="p-3 font-mono text-rose-600 font-bold tabular-nums">
                          {m.credit > 0 ? fmtNum(m.credit) : "-"}
                        </td>
                        <td className="p-3 font-mono font-black tabular-nums">
                          {fmtNum(m.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border bg-card overflow-hidden">
          <CardHeader className="py-3 px-4 border-b border-border bg-muted/30">
            <CardTitle className="text-sm font-black">
              {partyKind === "suppliers" ? "ملخص أرصدة وحركات الموردين" : "ملخص أرصدة وحركات العملاء"} (
              {partySummaries.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-muted/60 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">الاسم</th>
                    {partyKind === "suppliers" && <th className="p-3">التصنيف</th>}
                    <th className="p-3">كود الحساب</th>
                    <th className="p-3">رصيد بداية الفترة</th>
                    <th className="p-3 text-emerald-700 dark:text-emerald-400">مدين الفترة</th>
                    <th className="p-3 text-rose-700 dark:text-rose-400">دائن الفترة</th>
                    <th className="p-3">الرصيد الختامي</th>
                    <th className="p-3 text-center">كشف تفصيلي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {partySummaries.length === 0 ? (
                    <tr>
                      <td colSpan={partyKind === "suppliers" ? 8 : 7} className="p-8 text-center text-muted-foreground">
                        لا توجد سجلات مطابقة.
                      </td>
                    </tr>
                  ) : (
                    partySummaries.map((p) => (
                      <tr key={p.id} className="hover:bg-muted/30">
                        <td className="p-3 font-bold text-foreground">{p.name}</td>
                        {partyKind === "suppliers" && (
                          <td className="p-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                                getSupplierCategoryMeta(p.category).badgeClass
                              }`}
                            >
                              {getSupplierCategoryMeta(p.category).labelAr}
                            </span>
                          </td>
                        )}
                        <td className="p-3 font-mono text-primary font-bold tabular-nums">
                          {p.accountCode || "-"}
                        </td>
                        <td className="p-3 font-mono tabular-nums">{fmtNum(p.openingBalance)}</td>
                        <td className="p-3 font-mono text-emerald-600 font-bold tabular-nums">
                          {fmtNum(p.periodDebit)}
                        </td>
                        <td className="p-3 font-mono text-rose-600 font-bold tabular-nums">
                          {fmtNum(p.periodCredit)}
                        </td>
                        <td className="p-3 font-mono font-black tabular-nums">
                          {fmtNum(p.closingBalance)} {p.currency}
                        </td>
                        <td className="p-3 text-center">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedPartyId(p.id)}
                            className="h-7 px-2.5 text-[11px] font-bold rounded-lg"
                          >
                            عرض ({p.txCount})
                          </Button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ============================================================================
// 3. GENERAL LEDGER REPORT (دفتر الأستاذ العام — مفلتر بالفترة)
// ============================================================================
export function GeneralLedgerFilteredReportView({
  dateRange,
}: {
  dateRange: FinancialDateRange;
}) {
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const accounts = erpState.accounts || [];
  const [selectedAccountCode, setSelectedAccountCode] = useState<string>(
    () => accounts[0]?.code || "",
  );

  useEffect(() => {
    return erpStore.subscribe(() => setErpState({ ...erpStore.getState() }));
  }, []);

  useEffect(() => {
    if (!selectedAccountCode && accounts.length > 0) {
      setSelectedAccountCode(accounts[0].code);
    }
  }, [accounts, selectedAccountCode]);

  const currentAccount = useMemo(
    () => accounts.find((a) => a.code === selectedAccountCode) || accounts[0] || null,
    [accounts, selectedAccountCode],
  );

  const ledgerData = useMemo(() => {
    if (!currentAccount) {
      return {
        openingBalance: 0,
        totalDebit: 0,
        totalCredit: 0,
        closingBalance: 0,
        currency: "USD",
        lines: [] as Array<{
          id: string;
          date: string;
          reference: string;
          description: string;
          debit: number;
          credit: number;
          currency: string;
          runningBalance: number;
        }>,
      };
    }

    const isDebitNature = currentAccount.type === "asset" || currentAccount.type === "expense";
    const initialBal = Number(currentAccount.initial_balance || 0);
    let priorDr = 0;
    let priorCr = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    const periodRows: Array<{
      id: string;
      date: string;
      reference: string;
      description: string;
      debit: number;
      credit: number;
      currency: string;
      runningBalance: number;
    }> = [];

    const sortedJournals = [...(erpState.journalEntries || [])].sort((a, b) =>
      (a.date || "").localeCompare(b.date || ""),
    );

    sortedJournals.forEach((je) => {
      const dStr = normalizeDateString(je.date);
      (je.lines || []).forEach((l, idx) => {
        if (l.account_code !== currentAccount.code) return;
        const dr = Number(l.debit || 0);
        const cr = Number(l.credit || 0);
        if (dr === 0 && cr === 0) return;

        if (dateRange.from && dStr && dStr < dateRange.from) {
          priorDr += dr;
          priorCr += cr;
        } else if (isDateInRange(dStr, dateRange.from, dateRange.to)) {
          totalDebit += dr;
          totalCredit += cr;
          periodRows.push({
            id: `${je.id}-${idx}`,
            date: dStr,
            reference: je.reference || je.id.slice(0, 8),
            description: l.description || je.description || "-",
            debit: dr,
            credit: cr,
            currency: l.currency || je.currency || currentAccount.currency || "USD",
            runningBalance: 0,
          });
        }
      });
    });

    const openingBalance = isDebitNature
      ? initialBal + priorDr - priorCr
      : initialBal + priorCr - priorDr;

    let running = openingBalance;
    periodRows.forEach((row) => {
      running += isDebitNature ? row.debit - row.credit : row.credit - row.debit;
      row.runningBalance = running;
    });

    return {
      openingBalance,
      totalDebit,
      totalCredit,
      closingBalance: running,
      currency: currentAccount.currency || "USD",
      lines: periodRows,
    };
  }, [currentAccount, erpState.journalEntries, dateRange]);

  const handlePrint = () => {
    if (!currentAccount) return;
    printAccountingDocument({
      title: `دفتر الأستاذ العام — ${currentAccount.name_ar}`,
      subtitle: `كود الحساب: ${currentAccount.code} | الفترة من ${dateRange.from} إلى ${dateRange.to}`,
      metaItems: [
        { label: "كود الحساب", value: currentAccount.code },
        { label: "اسم الحساب", value: currentAccount.name_ar },
        { label: "الرصيد الافتتاحي للفترة", value: `${fmtNum(ledgerData.openingBalance)} ${ledgerData.currency}` },
        { label: "عدد الحركات", value: String(ledgerData.lines.length) },
      ],
      columns: [
        { key: "date", label: "التاريخ" },
        { key: "reference", label: "المرجع" },
        { key: "description", label: "البيان" },
        { key: "debit", label: "مدين", align: "left" },
        { key: "credit", label: "دائن", align: "left" },
        { key: "runningBalance", label: "الرصيد التراكمي", align: "left" },
      ],
      rows: ledgerData.lines.map((l) => ({
        date: l.date,
        reference: l.reference,
        description: l.description,
        debit: l.debit > 0 ? fmtNum(l.debit) : "-",
        credit: l.credit > 0 ? fmtNum(l.credit) : "-",
        runningBalance: fmtNum(l.runningBalance),
      })),
      totals: [
        { label: "إجمالي المدين", value: `${fmtNum(ledgerData.totalDebit)} ${ledgerData.currency}` },
        { label: "إجمالي الدائن", value: `${fmtNum(ledgerData.totalCredit)} ${ledgerData.currency}` },
        { label: "الرصيد الختامي", value: `${fmtNum(ledgerData.closingBalance)} ${ledgerData.currency}` },
      ],
    });
  };

  const handleExportExcel = () => {
    if (!currentAccount) return;
    exportSheetsToXlsx(
      `دفتر_الاستاذ_${currentAccount.code}_${dateRange.from}_${dateRange.to}`,
      [
        {
          name: currentAccount.name_ar || "الأستاذ العام",
          rows: ledgerData.lines.map((l) => ({
            التاريخ: l.date,
            المرجع: l.reference,
            البيان: l.description,
            العملة: l.currency,
            مدين: l.debit,
            دائن: l.credit,
            "الرصيد التراكمي": l.runningBalance,
          })),
        },
      ],
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
      <Card className="lg:col-span-1 border-border bg-card">
        <CardHeader className="pb-3 border-b border-border">
          <CardTitle className="text-sm font-black flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            اختيار الحساب
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-bold">الحساب المحاسبي</Label>
            <AccountSearchSelect
              value={currentAccount?.code || ""}
              onChange={(code) => setSelectedAccountCode(code)}
              accounts={accounts}
              placeholder="ابحث بكود أو اسم الحساب..."
            />
          </div>

          {currentAccount && (
            <div className="space-y-2.5 pt-2 border-t border-border text-xs">
              <div className="flex justify-between">
                <span className="text-muted-foreground">الكود:</span>
                <span className="font-mono font-bold text-primary">{currentAccount.code}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">التصنيف:</span>
                <Badge variant="outline">{ACCOUNT_TYPE_LABELS[currentAccount.type]}</Badge>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">رصيد بداية الفترة:</span>
                <span className="font-mono font-bold tabular-nums">
                  {fmtNum(ledgerData.openingBalance)} {ledgerData.currency}
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="lg:col-span-3 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Card className="border-border bg-card">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-muted-foreground">مدين الفترة</div>
                <div className="text-base font-black font-mono text-emerald-600 mt-0.5 tabular-nums">
                  {fmtNum(ledgerData.totalDebit)} {ledgerData.currency}
                </div>
              </div>
              <ArrowUpRight className="h-5 w-5 text-emerald-600" />
            </CardContent>
          </Card>

          <Card className="border-border bg-card">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-muted-foreground">دائن الفترة</div>
                <div className="text-base font-black font-mono text-rose-600 mt-0.5 tabular-nums">
                  {fmtNum(ledgerData.totalCredit)} {ledgerData.currency}
                </div>
              </div>
              <ArrowDownLeft className="h-5 w-5 text-rose-600" />
            </CardContent>
          </Card>

          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <div className="text-xs text-muted-foreground">الرصيد الختامي</div>
                <div className="text-base font-black font-mono text-primary mt-0.5 tabular-nums">
                  {fmtNum(ledgerData.closingBalance)} {ledgerData.currency}
                </div>
              </div>
              <DollarSign className="h-5 w-5 text-primary" />
            </CardContent>
          </Card>
        </div>

        <Card className="border-border bg-card overflow-hidden">
          <CardHeader className="py-3 px-4 border-b border-border flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-black">
              حركات دفتر الأستاذ ({ledgerData.lines.length})
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="print" onClick={handlePrint} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
                <Printer size={14} />
                طباعة
              </Button>
              <Button size="sm" variant="excel" onClick={handleExportExcel} className="h-8 text-xs font-bold gap-1.5 rounded-xl">
                <FileSpreadsheet size={14} />
                تصدير Excel
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-muted/60 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">التاريخ</th>
                    <th className="p-3">المرجع</th>
                    <th className="p-3">البيان</th>
                    <th className="p-3 text-emerald-700 dark:text-emerald-400">مدين</th>
                    <th className="p-3 text-rose-700 dark:text-rose-400">دائن</th>
                    <th className="p-3">الرصيد التراكمي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ledgerData.lines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground">
                        لا توجد حركات مسجلة لهذا الحساب خلال الفترة ({dateRange.from} إلى {dateRange.to}).
                      </td>
                    </tr>
                  ) : (
                    ledgerData.lines.map((line) => (
                      <tr key={line.id} className="hover:bg-muted/30">
                        <td className="p-3 font-mono tabular-nums">{line.date}</td>
                        <td className="p-3 font-mono text-primary">{line.reference}</td>
                        <td className="p-3">{line.description}</td>
                        <td className="p-3 font-mono font-bold text-emerald-600 tabular-nums">
                          {line.debit > 0 ? fmtNum(line.debit) : "-"}
                        </td>
                        <td className="p-3 font-mono font-bold text-rose-600 tabular-nums">
                          {line.credit > 0 ? fmtNum(line.credit) : "-"}
                        </td>
                        <td className="p-3 font-mono font-black tabular-nums">
                          {fmtNum(line.runningBalance)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
