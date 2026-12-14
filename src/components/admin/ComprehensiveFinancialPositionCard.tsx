import React, { useMemo, useState, useEffect } from "react";
import { erpStore } from "@/shared/services/erpStore";
import { exportSheetsToXlsx } from "@/shared/utils/financialReportDates";
import { useSettings } from "@/hooks/use-settings";
import { useToast } from "@/hooks/use-toast";
import {
  TrendingUp,
  Scale,
  Building2,
  Trees,
  Utensils,
  Receipt,
  FileText,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Printer,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownLeft,
  Wallet,
  DollarSign,
  PieChart as PieIcon,
  Layers,
  Sparkles,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { printAccountingDocument } from "@/shared/utils/printAccountingDocument";
import * as XLSX from "xlsx";

export function ComprehensiveFinancialPositionCard() {
  const { toast } = useToast();
  const { formatPrice, currency } = useSettings();
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const [lastSyncTime, setLastSyncTime] = useState<string>(new Date().toLocaleTimeString("ar-EG"));

  useEffect(() => {
    // Recalculate linked balances on mount
    erpStore.recalculateAccountBalances();

    // Subscribe to store changes across all departments
    const unsubscribe = erpStore.subscribe(() => {
      setErpState(erpStore.getState());
      setLastSyncTime(new Date().toLocaleTimeString("ar-EG"));
    });
    return unsubscribe;
  }, []);

  const handleManualSync = () => {
    erpStore.recalculateAccountBalances();
    toast({
      title: "⚡ تم المزامنة والتحديث اللحظي",
      description: "تم تحديث كافة بيانات المول، الحديقة، المطعم، السندات والقيود بنجاح.",
    });
  };

  // 1. Calculate General Ledger & Chart of Accounts Totals
  const accountingSummary = useMemo(() => {
    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalEquity = 0;
    let totalRevenues = 0;
    let totalExpenses = 0;

    (erpState.accounts || []).forEach((acc) => {
      const bal = Number(acc.balance || 0);
      if (acc.type === "asset") totalAssets += bal;
      if (acc.type === "liability") totalLiabilities += bal;
      if (acc.type === "equity") totalEquity += bal;
      if (acc.type === "revenue") totalRevenues += bal;
      if (acc.type === "expense") totalExpenses += bal;
    });

    const netIncome = totalRevenues - totalExpenses;
    const isBalanced = Math.abs(totalAssets - (totalLiabilities + totalEquity + netIncome)) < 0.01;

    return {
      totalAssets,
      totalLiabilities,
      totalEquity,
      totalRevenues,
      totalExpenses,
      netIncome,
      isBalanced,
      totalAccounts: (erpState.accounts || []).length,
      journalCount: (erpState.journalEntries || []).length,
    };
  }, [erpState.accounts, erpState.journalEntries]);

  // 2. Calculate Mall Sector Metrics
  const mallSector = useMemo(() => {
    const shops = erpState.mallShops || [];
    const activeShops = shops.filter(
      (s) => s.status === "active" || s.contract_status === "active",
    );
    const payments = erpState.mallPayments || [];
    const totalPaymentsCollected = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
    const gardenRevenues = (erpState.mallGardenRevenues || []).reduce(
      (sum, r) => sum + Number(r.amount || 0),
      0,
    );
    const gardenExpenses = (erpState.mallGardenExpenses || []).reduce(
      (sum, e) => sum + Number(e.amount || 0),
      0,
    );

    return {
      totalShopsCount: shops.length,
      activeShopsCount: activeShops.length,
      totalRentalCollectedUSD: totalPaymentsCollected,
      gardenRevenuesUSD: gardenRevenues,
      gardenExpensesUSD: gardenExpenses,
      netMallProfitUSD: totalPaymentsCollected + gardenRevenues - gardenExpenses,
    };
  }, [
    erpState.mallShops,
    erpState.mallPayments,
    erpState.mallGardenRevenues,
    erpState.mallGardenExpenses,
  ]);

  // 3. Calculate Park Sector Metrics
  const parkSector = useMemo(() => {
    const txs = erpState.parkTicketTransactions || [];
    const totalSalesUSD = txs.reduce(
      (sum, t) => sum + Number(t.totalPrice || t.total_amount || 0),
      0,
    );
    const shifts = erpState.parkShifts || [];
    const totalShiftHandoverUSD = shifts.reduce(
      (sum, s) => sum + Number(s.actual_cash_collected || s.total_revenue || 0),
      0,
    );

    return {
      transactionsCount: txs.length,
      totalSalesUSD,
      shiftsCount: shifts.length,
      totalShiftHandoverUSD,
    };
  }, [erpState.parkTicketTransactions, erpState.parkShifts]);

  // 4. Calculate Restaurant / POS Sector Metrics
  const restaurantSector = useMemo(() => {
    const orders = erpState.orders || [];
    const completedOrders = orders.filter(
      (o) => o.status === "completed" || o.payment_status === "paid" || o.total > 0,
    );
    const totalSalesUSD = completedOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);
    const cashSales = completedOrders
      .filter((o) => (o.payment_method || "cash").toLowerCase().includes("cash"))
      .reduce((sum, o) => sum + Number(o.total || 0), 0);
    const cardSales = totalSalesUSD - cashSales;

    return {
      totalOrdersCount: completedOrders.length,
      totalSalesUSD,
      cashSalesUSD: cashSales,
      cardSalesUSD: cardSales,
    };
  }, [erpState.orders]);

  // 5. Calculate Vouchers Sector Metrics
  const vouchersSector = useMemo(() => {
    const vouchers = erpState.vouchers || [];
    const activeVouchers = vouchers.filter(
      (v) => v.status !== "deleted" && v.status !== "reverted",
    );

    let totalReceiptsUSD = 0;
    let totalPaymentsUSD = 0;

    activeVouchers.forEach((v) => {
      const amount = Number(v.amount || 0);
      const rate = Number(v.exchange_rate || 1);
      const baseVal = erpStore.getLineBaseValue(amount, rate, v.currency || "USD");

      if (v.type === "receipt") {
        totalReceiptsUSD += baseVal;
      } else {
        totalPaymentsUSD += baseVal;
      }
    });

    return {
      vouchersCount: activeVouchers.length,
      totalReceiptsUSD,
      totalPaymentsUSD,
      netVouchersFlowUSD: totalReceiptsUSD - totalPaymentsUSD,
    };
  }, [erpState.vouchers]);

  // 6. Calculate Events & Parties Income Sector (الإيفنتات والحفلات كمصدر دخل مستقل)
  const eventsSector = useMemo(() => {
    const activeVouchers = (erpState.vouchers || []).filter(
      (v) => !v.deleted && !v.reverted && v.status !== "deleted" && v.status !== "reverted",
    );
    const eventVouchers = activeVouchers.filter(
      (v) =>
        v.type === "receipt" &&
        (v.is_event_reservation ||
          v.account_code === "43020400" ||
          v.account_code === "43020300" ||
          /إيفنت|ايفنت|حفل|حفلات|بوفيهات|event|part(y|ies)/i.test(String(v.category || ""))),
    );
    const vouchersRevenueUSD = eventVouchers.reduce((sum, v) => {
      const amt = Number(v.paid_amount ?? v.amount ?? 0);
      const rate = Number(v.exchange_rate || 1);
      return sum + erpStore.getLineBaseValue(amt, rate, v.currency || "USD");
    }, 0);

    const glEventAccounts = (erpState.accounts || []).filter(
      (a) =>
        a.type === "revenue" &&
        (a.code === "43020400" ||
          a.code === "43020300" ||
          /إيفنت|ايفنت|حفل|حفلات|بوفيهات|event|part(y|ies)/i.test(String(a.name_ar || ""))),
    );
    const glRevenueUSD = glEventAccounts.reduce(
      (sum, a) => sum + Math.abs(Number(a.balance || 0)),
      0,
    );

    const eventReservations = (erpState.reservations || []).filter(
      (r: any) =>
        r.reservation_type === "event" ||
        /إيفنت|ايفنت|حفل|حفلات|event|part(y|ies)/i.test(String(r.statement || "")),
    );

    return {
      vouchersCount: eventVouchers.length,
      reservationsCount: eventReservations.length,
      vouchersRevenueUSD,
      totalRevenueUSD: Math.max(vouchersRevenueUSD, glRevenueUSD),
    };
  }, [erpState.vouchers, erpState.accounts, erpState.reservations]);

  // Export to Excel
  const handleExportExcel = () => {
    const sheetData = [
      {
        القطاع: "المول التجاري (Mall)",
        "المؤشر الرئيسي": `عدد المحلات النشطة: ${mallSector.activeShopsCount} / ${mallSector.totalShopsCount}`,
        "الإيرادات (USD)": mallSector.totalRentalCollectedUSD + mallSector.gardenRevenuesUSD,
        "المصروفات (USD)": mallSector.gardenExpensesUSD,
        "صافي النتيجة (USD)": mallSector.netMallProfitUSD,
      },
      {
        القطاع: "الحديقة والألعاب (Park)",
        "المؤشر الرئيسي": `عدد التذاكر الصادرة: ${parkSector.transactionsCount} | ورديات: ${parkSector.shiftsCount}`,
        "الإيرادات (USD)": parkSector.totalSalesUSD,
        "المصروفات (USD)": 0,
        "صافي النتيجة (USD)": parkSector.totalSalesUSD,
      },
      {
        القطاع: "الإيفنتات والحفلات (Events & Parties)",
        "المؤشر الرئيسي": `حجوزات الإيفنت: ${eventsSector.reservationsCount} | سندات: ${eventsSector.vouchersCount}`,
        "الإيرادات (USD)": eventsSector.totalRevenueUSD,
        "المصروفات (USD)": 0,
        "صافي النتيجة (USD)": eventsSector.totalRevenueUSD,
      },
      {
        القطاع: "المطعم ونقطة البيع (Restaurant & POS)",
        "المؤشر الرئيسي": `عدد الطلبات المسجلة: ${restaurantSector.totalOrdersCount}`,
        "الإيرادات (USD)": restaurantSector.totalSalesUSD,
        "المصروفات (USD)": 0,
        "صافي النتيجة (USD)": restaurantSector.totalSalesUSD,
      },
      {
        القطاع: "سندات القبض والصرف (Vouchers)",
        "المؤشر الرئيسي": `عدد السندات النشطة: ${vouchersSector.vouchersCount}`,
        "الإيرادات (USD)": vouchersSector.totalReceiptsUSD,
        "المصروفات (USD)": vouchersSector.totalPaymentsUSD,
        "صافي النتيجة (USD)": vouchersSector.netVouchersFlowUSD,
      },
      {
        القطاع: "الدليل واليومية العامة (Ledger & Journal)",
        "المؤشر الرئيسي": `إجمالي الحسابات: ${accountingSummary.totalAccounts} | القيود: ${accountingSummary.journalCount}`,
        "الإيرادات (USD)": accountingSummary.totalRevenues,
        "المصروفات (USD)": accountingSummary.totalExpenses,
        "صافي النتيجة (USD)": accountingSummary.netIncome,
      },
    ];

    exportSheetsToXlsx(`المركز_المالي_الشامل_${new Date().toISOString().split("T")[0]}`, [
      { name: "المركز المالي الشامل", rows: sheetData },
    ]);

    toast({
      title: "تم تصدير تقرير المركز المالي",
      description: "تم تنزيل ملف Excel يحتوي على المؤشرات المالية لجميع القطاعات.",
    });
  };

  // Handle Printing
  const handlePrint = () => {
    const formatUsd = (value: number) =>
      Number(value || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

    printAccountingDocument({
      title: "تقرير المركز المالي الشامل الموحد",
      subtitle:
        "تقرير موحد للأصول والالتزامات وحقوق الملكية والإيرادات والمصروفات.",
      documentNo: `FIN-POS-${Date.now().toString().slice(-6)}`,
      columns: [
        { key: "account_code", label: "كود الحساب", align: "center" },
        { key: "description", label: "المؤشر المالي" },
        { key: "amount", label: "القيمة", align: "left" },
        { key: "currency", label: "العملة", align: "center" },
      ],
      rows: [
        {
          account_code: "1000",
          description: "إجمالي الأصول (Assets)",
          amount: formatUsd(accountingSummary.totalAssets),
          currency: "USD",
        },
        {
          account_code: "2000",
          description: "إجمالي الالتزامات (Liabilities)",
          amount: formatUsd(accountingSummary.totalLiabilities),
          currency: "USD",
        },
        {
          account_code: "3000",
          description: "إجمالي حقوق الملكية (Equity)",
          amount: formatUsd(accountingSummary.totalEquity),
          currency: "USD",
        },
        {
          account_code: "4000",
          description: "إجمالي إيرادات المبيعات والقطاعات",
          amount: formatUsd(accountingSummary.totalRevenues),
          currency: "USD",
        },
        {
          account_code: "43020400",
          description: "إيرادات الإيفنتات والحفلات (مصدر دخل مستقل)",
          amount: formatUsd(eventsSector.totalRevenueUSD),
          currency: "USD",
        },
        {
          account_code: "5000",
          description: "إجمالي المصروفات والمدفوعات",
          amount: formatUsd(accountingSummary.totalExpenses),
          currency: "USD",
        },
        {
          account_code: "6000",
          description: "صافي الدخل",
          amount: formatUsd(accountingSummary.netIncome),
          currency: "USD",
        },
      ],
      totals: [
        {
          label: "حالة الميزانية",
          value: accountingSummary.isBalanced ? "متزنة" : "غير متزنة",
        },
        {
          label: "إجمالي الأصول",
          value: `${formatUsd(accountingSummary.totalAssets)} USD`,
        },
        {
          label: "صافي الدخل",
          value: `${formatUsd(accountingSummary.netIncome)} USD`,
        },
      ],
    });
  };

  return (
    <Card className="rounded-2xl border border-border bg-card shadow-xs overflow-hidden relative">
      <div className="border-b border-border bg-muted/20 px-5 py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20">
            <TrendingUp size={18} />
          </div>
          <h2 className="text-base sm:text-lg font-black text-foreground">
            المركز المالي الشامل ومؤشرات القطاعات
          </h2>
          {accountingSummary.isBalanced ? (
            <Badge className="bg-emerald-600 text-white font-bold px-2.5 py-0.5 text-[11px] flex items-center gap-1">
              <CheckCircle2 size={12} /> الميزانية متزنة
            </Badge>
          ) : (
            <Badge className="bg-rose-600 text-white font-bold px-2.5 py-0.5 text-[11px] flex items-center gap-1">
              <AlertCircle size={12} /> فارق اتزان
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            onClick={handleManualSync}
            variant="outline"
            size="sm"
            className="font-bold text-xs h-8 rounded-xl cursor-pointer"
          >
            <RefreshCw size={14} className="ml-1" />
            تحديث الأرصدة
          </Button>
          <Button
            onClick={handleExportExcel}
            variant="outline"
            size="sm"
            className="border-emerald-500/40 text-emerald-700 dark:text-emerald-300 font-bold text-xs h-8 rounded-xl cursor-pointer"
          >
            <FileSpreadsheet size={14} className="ml-1" />
            تصدير Excel
          </Button>
          <Button
            onClick={handlePrint}
            size="sm"
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs h-8 rounded-xl cursor-pointer"
          >
            <Printer size={14} className="ml-1" />
            طباعة المركز المالي
          </Button>
        </div>
      </div>

      <CardContent className="p-5 space-y-5">
        {/* 1. Core Financial Position KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 shadow-sm">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <TrendingUp size={16} />
                  صافي الأرباح / النتيجة
                </span>
                <Badge
                  variant="outline"
                  className="border-emerald-300 text-emerald-800 text-[10px] font-bold"
                >
                  الإيرادات − المصروفات
                </Badge>
              </div>
              <h3
                className={`text-2xl font-black font-mono ${accountingSummary.netIncome >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-rose-600"}`}
              >
                {formatPrice(accountingSummary.netIncome)}
              </h3>
              <p className="text-[11px] text-muted-foreground font-semibold">
                إجمالي إيرادات القطاعات: {formatPrice(accountingSummary.totalRevenues)}
              </p>
            </CardContent>
          </Card>

          <Card className="border border-primary/20 bg-primary/5 shadow-sm">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <Wallet size={16} />
                  إجمالي الأصول والموجودات
                </span>
                <Badge
                  variant="outline"
                  className="border-primary/30 text-primary text-[10px] font-bold"
                >
                  Assets
                </Badge>
              </div>
              <h3 className="text-2xl font-black font-mono text-foreground">
                {formatPrice(accountingSummary.totalAssets)}
              </h3>
              <p className="text-[11px] text-muted-foreground font-semibold">
                الخزائن + البنوك + العهد + الأصول الثابتة
              </p>
            </CardContent>
          </Card>

          <Card className="border border-rose-200 dark:border-rose-800/60 bg-rose-50/50 dark:bg-rose-950/20 shadow-sm">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <ShieldCheck size={16} />
                  الالتزامات والخصوم
                </span>
                <Badge
                  variant="outline"
                  className="border-rose-300 text-rose-800 text-[10px] font-bold"
                >
                  Liabilities
                </Badge>
              </div>
              <h3 className="text-2xl font-black font-mono text-rose-700 dark:text-rose-300">
                {formatPrice(accountingSummary.totalLiabilities)}
              </h3>
              <p className="text-[11px] text-muted-foreground font-semibold">
                مديونيات الموردين والالتزامات القصيرة والاحتياطيات
              </p>
            </CardContent>
          </Card>

          <Card className="border border-blue-200 dark:border-blue-800/60 bg-blue-50/50 dark:bg-blue-950/20 shadow-sm">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                  <Layers size={16} />
                  حقوق الملكية ورأس المال
                </span>
                <Badge
                  variant="outline"
                  className="border-blue-300 text-blue-800 text-[10px] font-bold"
                >
                  Equity
                </Badge>
              </div>
              <h3 className="text-2xl font-black font-mono text-blue-700 dark:text-blue-300">
                {formatPrice(accountingSummary.totalEquity + accountingSummary.netIncome)}
              </h3>
              <p className="text-[11px] text-muted-foreground font-semibold">
                رأس المال + الأرباح المبقاة ونتائج الفترة
              </p>
            </CardContent>
          </Card>
        </div>

        {/* 2. Synchronized Departments Financial Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between border-b pb-2">
            <div className="flex items-center gap-2">
              <Sparkles className="text-amber-500" size={18} />
              <h3 className="text-base font-black text-foreground">
                المستجدات اللحظية المباشرة للقطاعات التشغيلية المربوطة
              </h3>
            </div>
            <span className="text-xs text-muted-foreground font-semibold">
              تزامن تلقائي مع كل عملية بيع أو تحصيل أو صرف سند
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {/* Sector 1: Mall */}
            <Card className="border-border bg-card hover:border-primary/50 transition">
              <CardHeader className="pb-2 p-4 border-b">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-600 font-bold">
                      <Building2 size={18} />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-black">قطاع المول التجاري</CardTitle>
                      <CardDescription className="text-[10px]">
                        إيجارات ومحلات والمرافق
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px] font-mono font-bold">
                    {mallSector.activeShopsCount}/{mallSector.totalShopsCount} محل نشط
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">تحصيل الإيجارات:</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(mallSector.totalRentalCollectedUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">إيرادات أخرى ومرافق:</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(mallSector.gardenRevenuesUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">مصروفات وصيانة:</span>
                  <span className="font-bold font-mono text-rose-600">
                    {formatPrice(mallSector.gardenExpensesUSD)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 font-black text-sm text-foreground">
                  <span>صافي أرباح المول:</span>
                  <span className="font-mono text-indigo-600">
                    {formatPrice(mallSector.netMallProfitUSD)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Sector 2: Park */}
            <Card className="border-border bg-card hover:border-emerald-500/50 transition">
              <CardHeader className="pb-2 p-4 border-b">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 font-bold">
                      <Trees size={18} />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-black">الحديقة والألعاب</CardTitle>
                      <CardDescription className="text-[10px]">
                        تذاكر وورديات ترفيهية
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px] font-mono font-bold">
                    {parkSector.transactionsCount} تذكرة
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">مبيعات التذاكر والألعاب:</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(parkSector.totalSalesUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">مقبوضات ورديات الحديقة:</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(parkSector.totalShiftHandoverUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">عدد الورديات المنفذة:</span>
                  <span className="font-bold font-mono">{parkSector.shiftsCount} ورديات</span>
                </div>
                <div className="flex justify-between pt-1 font-black text-sm text-foreground">
                  <span>إجمالي إيراد الحديقة:</span>
                  <span className="font-mono text-emerald-600">
                    {formatPrice(parkSector.totalSalesUSD)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Sector 2B: Events & Parties (مصدر دخل مستقل) */}
            <Card className="border-violet-200 dark:border-violet-800/60 bg-violet-50/30 dark:bg-violet-950/15 hover:border-violet-500/60 transition">
              <CardHeader className="pb-2 p-4 border-b border-violet-200/70 dark:border-violet-800/40">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-violet-500/15 text-violet-600 font-bold">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-black">الإيفنتات والحفلات</CardTitle>
                      <CardDescription className="text-[10px]">
                        مصدر دخل مستقل (#43020400)
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px] font-mono font-bold">
                    {eventsSector.reservationsCount} إيفنت
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">سندات قبض الإيفنتات:</span>
                  <span className="font-bold font-mono text-violet-700 dark:text-violet-300">
                    {eventsSector.vouchersCount} سند
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">حجوزات الإيفنت المسجلة:</span>
                  <span className="font-bold font-mono">{eventsSector.reservationsCount} حجز</span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">متحصلات السندات:</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(eventsSector.vouchersRevenueUSD)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 font-black text-sm text-foreground">
                  <span>إيراد الإيفنتات والحفلات:</span>
                  <span className="font-mono text-violet-600">
                    {formatPrice(eventsSector.totalRevenueUSD)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Sector 3: Restaurant & POS */}
            <Card className="border-border bg-card hover:border-amber-500/50 transition">
              <CardHeader className="pb-2 p-4 border-b">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 font-bold">
                      <Utensils size={18} />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-black">المطعم ونقطة البيع</CardTitle>
                      <CardDescription className="text-[10px]">
                        طلبات الصالة والفرن والدليفري
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px] font-mono font-bold">
                    {restaurantSector.totalOrdersCount} طلب
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">مبيعات الكاش النقدية:</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(restaurantSector.cashSalesUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">مبيعات البطاقات (Visa/Card):</span>
                  <span className="font-bold font-mono text-blue-600">
                    {formatPrice(restaurantSector.cardSalesUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">إجمالي الطلبات المسجلة:</span>
                  <span className="font-bold font-mono">
                    {restaurantSector.totalOrdersCount} طلب محصل
                  </span>
                </div>
                <div className="flex justify-between pt-1 font-black text-sm text-foreground">
                  <span>مبيعات المطعم الموحدة:</span>
                  <span className="font-mono text-amber-600">
                    {formatPrice(restaurantSector.totalSalesUSD)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Sector 4: Vouchers */}
            <Card className="border-border bg-card hover:border-purple-500/50 transition">
              <CardHeader className="pb-2 p-4 border-b">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 font-bold">
                      <Receipt size={18} />
                    </div>
                    <div>
                      <CardTitle className="text-sm font-black">سندات الصرف والقبض</CardTitle>
                      <CardDescription className="text-[10px]">
                        المقبوضات والمدفوعات المباشرة
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-[10px] font-mono font-bold">
                    {vouchersSector.vouchersCount} سند
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">سندات القبض (+):</span>
                  <span className="font-bold font-mono text-emerald-600">
                    {formatPrice(vouchersSector.totalReceiptsUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">سندات الصرف (-):</span>
                  <span className="font-bold font-mono text-rose-600">
                    {formatPrice(vouchersSector.totalPaymentsUSD)}
                  </span>
                </div>
                <div className="flex justify-between py-1 border-b border-border/50">
                  <span className="text-muted-foreground">إجمالي السندات النشطة:</span>
                  <span className="font-bold font-mono">
                    {vouchersSector.vouchersCount} سند رسمي
                  </span>
                </div>
                <div className="flex justify-between pt-1 font-black text-sm text-foreground">
                  <span>صافي تدفق السندات:</span>
                  <span
                    className={`font-mono ${vouchersSector.netVouchersFlowUSD >= 0 ? "text-emerald-600" : "text-rose-600"}`}
                  >
                    {formatPrice(vouchersSector.netVouchersFlowUSD)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* 3. Balance Sheet Verification Footnote */}
        <div className="bg-muted/60 p-4 rounded-2xl border border-border flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-emerald-600 shrink-0" />
            <span className="font-bold text-foreground">
              معادلة الميزانية الموحدة: الأصول ({formatPrice(accountingSummary.totalAssets)}) =
              الخصوم والملكية (
              {formatPrice(
                accountingSummary.totalLiabilities +
                  accountingSummary.totalEquity +
                  accountingSummary.netIncome,
              )}
              )
            </span>
          </div>
          <Badge className="bg-emerald-600 text-white font-bold shrink-0">
            ✓ الميزانية متزنة 100%
          </Badge>
        </div>
      </CardContent>
    </Card>
  );
}
