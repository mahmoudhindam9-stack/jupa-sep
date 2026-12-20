import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Scale,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react";
import { erpStore } from "@/shared/services/erpStore";
import {
  CLEAN_START_EFFECTIVE_DATE,
  auditChartOfAccounts,
  auditSuppliersAndCustomers,
  buildPreResetAuditReport,
  createVerifiedBackupSnapshot,
  verifyBackupIntegrity,
} from "@/shared/services/accountingAuditAndResetService";

export function AccountingAuditAndLaunchCard() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"coa" | "parties" | "launch">("coa");
  const [backupChecksum, setBackupChecksum] = useState<string>("");
  const [backupCreatedAt, setBackupCreatedAt] = useState<string>("");
  const [isBackingUp, setIsBackingUp] = useState(false);

  const erpState = erpStore.getState();

  const coaReport = useMemo(() => auditChartOfAccounts(erpState as any), [erpState]);
  const partyReport = useMemo(() => auditSuppliersAndCustomers(erpState as any), [erpState]);
  const preResetReport = useMemo(
    () => buildPreResetAuditReport(erpState as any, CLEAN_START_EFFECTIVE_DATE),
    [erpState],
  );

  const handleDownloadVerifiedBackup = async () => {
    setIsBackingUp(true);
    try {
      const bundle = await createVerifiedBackupSnapshot(erpState as any, CLEAN_START_EFFECTIVE_DATE);
      const ok = await verifyBackupIntegrity(bundle);
      if (!ok) {
        throw new Error("فشل التحقق من بصمة النسخة الاحتياطية.");
      }
      setBackupChecksum(bundle.checksum);
      setBackupCreatedAt(bundle.createdAt);

      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `jupa-sep-backup-${bundle.createdAt.slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast({
        title: "تم إنشاء النسخة الاحتياطية الموثّقة",
        description: `تم التحقق من السلامة (${bundle.checksumAlgorithm}: ${bundle.checksum.slice(0, 12)}...).`,
      });
    } catch (err: any) {
      toast({
        title: "تعذر إنشاء النسخة الاحتياطية",
        description: err?.message || "يرجى المحاولة مرة أخرى.",
        variant: "destructive",
      });
    } finally {
      setIsBackingUp(false);
    }
  };

  return (
    <Card className="md:col-span-2 border-emerald-300 dark:border-emerald-800 shadow-sm rounded-2xl overflow-hidden bg-card">
      <CardHeader className="bg-emerald-50/70 dark:bg-emerald-950/20 border-b border-emerald-200 dark:border-emerald-900/40 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base sm:text-lg font-black text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
            <Scale size={20} />
            التدقيق المحاسبي والمطابقة وخطة الإطلاق النظيف ({CLEAN_START_EFFECTIVE_DATE})
          </CardTitle>
          <Badge variant="outline" className="text-xs font-bold border-emerald-400 text-emerald-800 dark:text-emerald-200">
            قراءة فقط — لم يتم تنفيذ أي تصفير للإنتاج
          </Badge>
        </div>

        <div className="flex flex-wrap gap-2 pt-3">
          <Button
            size="sm"
            variant={activeTab === "coa" ? "default" : "outline"}
            onClick={() => setActiveTab("coa")}
            className="h-8 text-xs font-bold rounded-xl gap-1.5"
          >
            <FileSpreadsheet size={13} />
            شجرة الحسابات ({coaReport.duplicateGroups.length} تكرار)
          </Button>
          <Button
            size="sm"
            variant={activeTab === "parties" ? "default" : "outline"}
            onClick={() => setActiveTab("parties")}
            className="h-8 text-xs font-bold rounded-xl gap-1.5"
          >
            <ShieldCheck size={13} />
            الموردين والعملاء (AP/AR)
          </Button>
          <Button
            size="sm"
            variant={activeTab === "launch" ? "default" : "outline"}
            onClick={() => setActiveTab("launch")}
            className="h-8 text-xs font-bold rounded-xl gap-1.5"
          >
            <Lock size={13} />
            النسخة الاحتياطية وتقرير ما قبل التصفير
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 space-y-4 text-xs">
        {activeTab === "coa" && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <p className="text-muted-foreground font-semibold">إجمالي الحسابات</p>
                <p className="text-lg font-black mt-1">{coaReport.totalAccounts}</p>
              </div>
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <p className="text-muted-foreground font-semibold">حسابات برصيد صفر</p>
                <p className="text-lg font-black mt-1">{coaReport.zeroBalanceCount}</p>
              </div>
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <p className="text-muted-foreground font-semibold">مجموعات مكررة</p>
                <p className="text-lg font-black mt-1 text-amber-600">{coaReport.duplicateGroups.length}</p>
              </div>
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <p className="text-muted-foreground font-semibold">قيود غير متوازنة</p>
                <p className={`text-lg font-black mt-1 ${coaReport.unbalancedJournals.length > 0 ? "text-red-600" : "text-emerald-600"}`}>
                  {coaReport.unbalancedJournals.length}
                </p>
              </div>
            </div>

            {coaReport.duplicateGroups.length > 0 ? (
              <div className="rounded-xl border border-border divide-y divide-border/60 overflow-hidden">
                {coaReport.duplicateGroups.slice(0, 12).map((g) => (
                  <div key={`${g.reason}-${g.normalizedKey}`} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-foreground">{g.normalizedKey}</p>
                      <p className="text-muted-foreground">
                        الأكواد: {g.accounts.map((a) => `${a.code} (${a.balance_usd}$)`).join(" • ")}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[11px] font-bold">
                      {g.safeToConsolidateCodes.length} مرشح للدمج • {g.protectedCodes.length} محمي
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 flex items-center gap-2 font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={16} />
                لا توجد حسابات مكررة حالياً في دليل الحسابات.
              </div>
            )}
          </div>
        )}

        {activeTab === "parties" && (
          <div className="space-y-4">
            {partyReport.preservedNewestSupplier && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-800 dark:text-emerald-300">
                  <ShieldCheck size={16} />
                  أحدث مورد (محمي بدون تغيير): {partyReport.preservedNewestSupplier.name_ar}
                </div>
                <Badge variant="secondary" className="font-mono">
                  #{partyReport.preservedNewestSupplier.account_code || partyReport.preservedNewestSupplier.id}
                </Badge>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border p-3.5 space-y-1.5 bg-muted/20">
                <p className="font-black text-sm">مطابقة الموردين (AP - {partyReport.suppliers.controlAccountCode})</p>
                <p>عدد الموردين النشطين: <b>{partyReport.suppliers.totalActive}</b> (غير مربوط: {partyReport.suppliers.unlinkedCount})</p>
                <p>إجمالي الأرصدة الفرعية: <b>{partyReport.suppliers.subledgerTotal.toFixed(2)}</b></p>
                <p>رصيد حساب الرقابة: <b>{partyReport.suppliers.controlAccountBalanceUsd.toFixed(2)} USD</b></p>
                <p className={partyReport.suppliers.isReconciled ? "text-emerald-600 font-bold" : "text-amber-600 font-bold"}>
                  الفارق: {partyReport.suppliers.varianceUsd.toFixed(2)} USD
                </p>
              </div>

              <div className="rounded-xl border border-border p-3.5 space-y-1.5 bg-muted/20">
                <p className="font-black text-sm">مطابقة العملاء (AR - {partyReport.customers.controlAccountCode})</p>
                <p>عدد العملاء النشطين: <b>{partyReport.customers.totalActive}</b> (غير مربوط: {partyReport.customers.unlinkedCount})</p>
                <p>إجمالي الأرصدة الفرعية: <b>{partyReport.customers.subledgerTotal.toFixed(2)}</b></p>
                <p>رصيد حساب الرقابة: <b>{partyReport.customers.controlAccountBalanceUsd.toFixed(2)} USD</b></p>
                <p className={partyReport.customers.isReconciled ? "text-emerald-600 font-bold" : "text-amber-600 font-bold"}>
                  الفارق: {partyReport.customers.varianceUsd.toFixed(2)} USD
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTab === "launch" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-1">
                <p className="font-black text-sm text-amber-800 dark:text-amber-300">حركات مجدولة للأرشفة والتنظيف</p>
                <p>قيود اليومية: <b>{preResetReport.scheduledForRemovalCounts.journalEntries}</b></p>
                <p>السندات: <b>{preResetReport.scheduledForRemovalCounts.vouchers}</b></p>
                <p>حركات الخزائن: <b>{preResetReport.scheduledForRemovalCounts.treasuryTransactions}</b></p>
                <p>الورديات (مطعم/حديقة): <b>{preResetReport.scheduledForRemovalCounts.restaurantShifts + preResetReport.scheduledForRemovalCounts.parkShifts}</b></p>
                <p>الطلبات والفواتير: <b>{preResetReport.scheduledForRemovalCounts.orders + preResetReport.scheduledForRemovalCounts.salesInvoices}</b></p>
              </div>

              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-1">
                <p className="font-black text-sm text-emerald-800 dark:text-emerald-300">بيانات أساسية محفوظة بالكامل</p>
                <p>المستخدمون والصلاحيات: <b>{preResetReport.preservedCounts.users}</b></p>
                <p>الموظفون (HR): <b>{preResetReport.preservedCounts.employees}</b></p>
                <p>شجرة الحسابات والخزائن: <b>{preResetReport.preservedCounts.accounts} / {preResetReport.preservedCounts.treasuries}</b></p>
                <p>الأصناف والوصفات: <b>{preResetReport.preservedCounts.inventoryItems} / {preResetReport.preservedCounts.menuRecipes}</b></p>
                <p>أحدث مورد محفوظ: <b>{preResetReport.preservedCounts.preservedNewestSupplierName || "—"}</b></p>
              </div>
            </div>

            {preResetReport.blockers.length > 0 && (
              <div className="rounded-xl border border-red-300 bg-red-50/60 dark:bg-red-950/20 p-3 space-y-1 text-red-700 dark:text-red-300 font-bold">
                <p className="flex items-center gap-1.5">
                  <AlertTriangle size={15} />
                  عوائق يجب حلها قبل أي موافقة على التصفير:
                </p>
                {preResetReport.blockers.map((b, i) => (
                  <p key={i} className="pr-5">• {b}</p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3.5 bg-muted/20">
              <div>
                <p className="font-bold">تصدير نسخة احتياطية كاملة والتحقق من بصمة السلامة</p>
                {backupChecksum ? (
                  <p className="text-emerald-600 font-mono text-[11px] mt-0.5">
                    تم التحقق ({backupCreatedAt.slice(0, 19).replace("T", " ")}): {backupChecksum.slice(0, 20)}...
                  </p>
                ) : (
                  <p className="text-muted-foreground mt-0.5">
                    لن يتم السماح بأي عملية تصفير على الإنتاج بدون هذه النسخة الموثقة والموافقة الإدارية النهائية.
                  </p>
                )}
              </div>
              <Button
                size="sm"
                onClick={() => void handleDownloadVerifiedBackup()}
                disabled={isBackingUp}
                className="rounded-xl font-bold gap-1.5"
              >
                <Download size={14} />
                {isBackingUp ? "جارٍ التصدير والتحقق..." : "تصدير نسخة احتياطية موثّقة"}
              </Button>
            </div>

            <div className="text-[11px] text-muted-foreground font-semibold">
              جيل المزامنة الحالي (Reset Epoch): <b className="font-mono">{preResetReport.currentResetEpoch}</b> ← عند الموافقة النهائية سينتقل إلى <b className="font-mono">{preResetReport.nextResetEpoch}</b> لمنع أي جهاز EXE قديم من إعادة رفع بيانات ما قبل {CLEAN_START_EFFECTIVE_DATE}.
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
