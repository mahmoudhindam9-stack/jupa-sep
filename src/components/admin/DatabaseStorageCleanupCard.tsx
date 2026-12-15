import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import {
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  HardDrive,
  RefreshCw,
  Terminal,
  Trash2,
  AlertTriangle,
} from "lucide-react";
import {
  DatabaseCleanupResult,
  DatabaseUsageReport,
  SUPABASE_SQL_EDITOR_URL,
  executeDatabaseMaintenanceCleanup,
  formatBytesReadable,
  generateReclaimSpaceSql,
  inspectDatabaseUsage,
} from "@/shared/services/databaseMaintenanceService";
import { resetCloudSyncCaches, syncNowWithCloud } from "@/shared/services/appSync";

function dateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function DatabaseStorageCleanupCard() {
  const { toast } = useToast();
  const [cutoffDate, setCutoffDate] = useState("2026-12-04");
  const [purgeShiftLogBloat, setPurgeShiftLogBloat] = useState(true);
  const [purgeAllShiftLogs, setPurgeAllShiftLogs] = useState(false);
  const [purgeOldOrders, setPurgeOldOrders] = useState(true);
  const [purgeOldInventoryTx, setPurgeOldInventoryTx] = useState(true);
  const [purgeOldJournals, setPurgeOldJournals] = useState(true);
  const [purgeOldStudioHistory, setPurgeOldStudioHistory] = useState(true);
  const [purgeOldOrderFeedback, setPurgeOldOrderFeedback] = useState(true);
  const [purgeLocalHistory, setPurgeLocalHistory] = useState(true);

  const [usageReport, setUsageReport] = useState<DatabaseUsageReport | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [lastResult, setLastResult] = useState<DatabaseCleanupResult | null>(null);
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const [showSqlBox, setShowSqlBox] = useState(false);

  const handleScanUsage = useCallback(
    async (dateOverride?: string) => {
      setIsScanning(true);
      try {
        const report = await inspectDatabaseUsage(dateOverride || cutoffDate);
        setUsageReport(report);
      } catch (err: any) {
        toast({
          title: "تعذر فحص حجم قاعدة البيانات",
          description: err?.message || "يرجى المحاولة مرة أخرى.",
          variant: "destructive",
        });
      } finally {
        setIsScanning(false);
      }
    },
    [cutoffDate, toast],
  );

  useEffect(() => {
    void handleScanUsage(cutoffDate);
    // Run initial scan once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reclaimSql = useMemo(
    () =>
      generateReclaimSpaceSql({
        cutoffDate,
        purgeAllShiftLogs,
        purgeOldOrders,
        purgeOldInventoryTx,
        purgeOldJournals,
        purgeOldStudioHistory,
        purgeOldOrderFeedback,
      }),
    [
      cutoffDate,
      purgeAllShiftLogs,
      purgeOldOrders,
      purgeOldInventoryTx,
      purgeOldJournals,
      purgeOldStudioHistory,
      purgeOldOrderFeedback,
    ],
  );

  const handleCopySql = () => {
    navigator.clipboard.writeText(reclaimSql);
    toast({
      title: "تم نسخ كود SQL بنجاح",
      description:
        "افتح Supabase SQL Editor والصق الكود واضغط Run لتقليص المساحة الفعلية فوراً عبر VACUUM FULL.",
    });
  };

  const handleRunCleanup = async () => {
    setShowConfirmDialog(false);
    setIsCleaning(true);
    setProgressText("جاري بدء عملية تنظيف البيانات القديمة...");
    try {
      const result = await executeDatabaseMaintenanceCleanup({
        cutoffDate,
        purgeShiftLogBloat,
        purgeAllShiftLogs,
        purgeOldOrders,
        purgeOldInventoryTx,
        purgeOldJournals,
        purgeOldStudioHistory,
        purgeOldOrderFeedback,
        purgeLocalHistory,
        onProgress: (msg) => setProgressText(msg),
      });

      resetCloudSyncCaches();
      setProgressText("جاري مزامنة النسخة المضغوطة مع السحابة...");
      await syncNowWithCloud({ manual: true }).catch(() => undefined);

      setLastResult(result);
      await handleScanUsage(cutoffDate);

      toast({
        title: "تم تنظيف البيانات القديمة بنجاح",
        description: `تم حذف ${result.cloudDeletedTotal} سجل من Supabase و ${result.localRemoved} سجل قديم محلياً.`,
      });
    } catch (err: any) {
      toast({
        title: "تعذر إكمال التنظيف",
        description: err?.message || "تأكد من تسجيل الدخول بحساب مدير ثم أعد المحاولة.",
        variant: "destructive",
      });
    } finally {
      setIsCleaning(false);
      setProgressText("");
    }
  };

  return (
    <>
      <Card className="md:col-span-2 border-amber-300 dark:border-amber-800 shadow-sm rounded-2xl overflow-hidden bg-card">
        <CardHeader className="bg-amber-50/80 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-900/40 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-base sm:text-lg font-black text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <HardDrive size={20} />
              تقليص حجم قاعدة البيانات وحذف البيانات القديمة وغير المطلوبة (Supabase)
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {usageReport?.databaseMb !== null && usageReport?.databaseMb !== undefined && (
                <Badge
                  variant="outline"
                  className={`font-mono text-xs font-black ${
                    usageReport.databaseMb > 450
                      ? "bg-red-100 text-red-700 border-red-300 dark:bg-red-950/50 dark:text-red-300"
                      : "bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300"
                  }`}
                >
                  حجم القاعدة: {usageReport.databaseMb.toFixed(1)} MB / 500 MB
                </Badge>
              )}
              {usageReport && (
                <Badge variant="secondary" className="font-mono text-xs font-bold">
                  حجم حالة ERP: {formatBytesReadable(usageReport.localStateBytes)}
                </Badge>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={isScanning || isCleaning}
                onClick={() => handleScanUsage(cutoffDate)}
                className="h-8 text-xs font-bold gap-1.5 rounded-xl cursor-pointer"
              >
                <RefreshCw size={13} className={isScanning ? "animate-spin" : ""} />
                فحص المساحة
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-4 sm:p-6 space-y-5">
          {/* Live Cloud Table Breakdown */}
          {usageReport && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="border border-border/80 rounded-xl p-3.5 bg-muted/20 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black text-foreground flex items-center gap-1.5">
                    <Database size={14} className="text-amber-600" />
                    تحليل جداول Supabase السحابية
                  </h4>
                  {typeof usageReport.shiftBloatRows === "number" &&
                    usageReport.shiftBloatRows > 0 && (
                      <Badge variant="destructive" className="text-[10px] font-bold">
                        {usageReport.shiftBloatRows.toLocaleString()} سجل مزامنة متراكم
                      </Badge>
                    )}
                </div>

                {!usageReport.hasCloudSession ? (
                  <p className="text-xs text-muted-foreground font-medium py-2">
                    سجّل الدخول بحساب مدير متصل بـ Supabase لعرض عداد الجداول السحابية وتنظيفها.
                  </p>
                ) : (
                  <div className="divide-y divide-border/50 text-xs">
                    {usageReport.cloudTables.map((tbl) => (
                      <div
                        key={tbl.tableName}
                        className="py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-foreground truncate">{tbl.labelAr}</div>
                          {typeof tbl.deadRows === "number" && tbl.deadRows > 50 && (
                            <div className="text-[10px] text-amber-700 dark:text-amber-400">
                              صفوف محذوفة غير محررة: {tbl.deadRows.toLocaleString()} (تحتاج VACUUM
                              FULL)
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                          {typeof tbl.totalBytes === "number" && tbl.totalBytes > 0 && (
                            <Badge variant="outline" className="text-[10px]">
                              {formatBytesReadable(tbl.totalBytes)}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-[10px]">
                            {tbl.totalRows !== null ? `${tbl.totalRows.toLocaleString()} سجل` : "—"}
                          </Badge>
                          {typeof tbl.oldOrBloatRows === "number" && tbl.oldOrBloatRows > 0 && (
                            <Badge className="bg-amber-600 text-white text-[10px]">
                              {tbl.oldOrBloatRows.toLocaleString()} للحذف
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Local ERP State Size Breakdown */}
              <div className="border border-border/80 rounded-xl p-3.5 bg-muted/20 space-y-2.5">
                <h4 className="text-xs font-black text-foreground flex items-center gap-1.5">
                  <HardDrive size={14} className="text-blue-600" />
                  توزيع حجم بيانات ERP المخزنة في{" "}
                  <span className="font-mono">erp_store_state</span>
                </h4>
                <div className="divide-y divide-border/50 text-xs">
                  {usageReport.localBuckets.slice(0, 7).map((bucket) => (
                    <div
                      key={bucket.key}
                      className="py-1.5 flex items-center justify-between gap-2"
                    >
                      <span className="font-bold text-foreground truncate">{bucket.labelAr}</span>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[11px]">
                        <span className="text-muted-foreground">({bucket.count})</span>
                        <Badge variant="outline" className="text-[10px]">
                          {formatBytesReadable(bucket.bytes)}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Cutoff Date & Quick Presets */}
          <div className="bg-muted/30 border border-border/80 rounded-xl p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black shrink-0">حذف العمليات الأقدم من تاريخ:</span>
                <Input
                  type="date"
                  value={cutoffDate}
                  onChange={(e) => {
                    const next = e.target.value || "2026-12-04";
                    setCutoffDate(next);
                    void handleScanUsage(next);
                  }}
                  className="h-9 rounded-xl font-mono font-bold text-xs w-40"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: "قبل 4/12 (بيانات الاختبار)", value: "2026-12-04" },
                  { label: "أقدم من 7 أيام", value: dateDaysAgo(7) },
                  { label: "أقدم من 30 يوماً", value: dateDaysAgo(30) },
                  { label: "أقدم من 90 يوماً", value: dateDaysAgo(90) },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    size="sm"
                    variant={cutoffDate === preset.value ? "default" : "outline"}
                    onClick={() => {
                      setCutoffDate(preset.value);
                      void handleScanUsage(preset.value);
                    }}
                    className="h-8 text-[11px] font-bold rounded-lg cursor-pointer"
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>

            {/* Selectable Cleanup Categories */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-border/60 text-xs">
              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer">
                <span className="font-bold">تنظيف shift_audit_logs المتراكمة والقديمة</span>
                <Switch
                  checked={purgeShiftLogBloat}
                  onCheckedChange={setPurgeShiftLogBloat}
                  disabled={purgeAllShiftLogs}
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-red-50/60 dark:bg-red-950/20 border border-red-200 dark:border-red-900/50 cursor-pointer">
                <span className="font-bold text-red-700 dark:text-red-300">
                  مسح كل shift_audit_logs بالكامل
                </span>
                <Switch checked={purgeAllShiftLogs} onCheckedChange={setPurgeAllShiftLogs} />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer">
                <span className="font-bold">الطلبات والفواتير القديمة (orders)</span>
                <Switch checked={purgeOldOrders} onCheckedChange={setPurgeOldOrders} />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer">
                <span className="font-bold">حركات المخزون القديمة (inventory_tx)</span>
                <Switch checked={purgeOldInventoryTx} onCheckedChange={setPurgeOldInventoryTx} />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer">
                <span className="font-bold">قيود اليومية السحابية القديمة</span>
                <Switch checked={purgeOldJournals} onCheckedChange={setPurgeOldJournals} />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer">
                <span className="font-bold">سجل الاستوديو (الإبقاء على آخر 10)</span>
                <Switch
                  checked={purgeOldStudioHistory}
                  onCheckedChange={setPurgeOldStudioHistory}
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer">
                <span className="font-bold">تقييمات الطلبات القديمة</span>
                <Switch
                  checked={purgeOldOrderFeedback}
                  onCheckedChange={setPurgeOldOrderFeedback}
                />
              </label>

              <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-card border border-border/70 cursor-pointer sm:col-span-2">
                <span className="font-bold">
                  ضغط السجلات القديمة في erp_store_state وحذف النسخة المكررة default
                </span>
                <Switch checked={purgeLocalHistory} onCheckedChange={setPurgeLocalHistory} />
              </label>
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Button
              disabled={isCleaning}
              onClick={() => setShowConfirmDialog(true)}
              className="flex-1 bg-amber-600 hover:bg-amber-700 text-white font-black rounded-xl h-11 gap-2 cursor-pointer"
            >
              {isCleaning ? (
                <RefreshCw size={16} className="animate-spin" />
              ) : (
                <Trash2 size={16} />
              )}
              {isCleaning
                ? progressText || "جاري التنظيف..."
                : `حذف البيانات القديمة قبل ${cutoffDate} وتقليص القاعدة الآن`}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setShowSqlBox((v) => !v)}
              className="font-bold text-xs rounded-xl h-11 gap-1.5 border-amber-300 dark:border-amber-800 cursor-pointer"
            >
              <Terminal size={15} />
              {showSqlBox
                ? "إخفاء كود VACUUM FULL"
                : "كود SQL لتقليص المساحة الفوري (VACUUM FULL)"}
            </Button>
          </div>

          {/* Last Cleanup Result Summary */}
          {lastResult && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-2 text-xs">
              <div className="font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <CheckCircle2 size={15} />
                ملخص آخر عملية تنظيف ({lastResult.cutoffDate}):
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-bold">
                <div>
                  محذوف من Supabase:{" "}
                  <span className="font-mono text-emerald-700 dark:text-emerald-300">
                    {lastResult.cloudDeletedTotal.toLocaleString()} سجل
                  </span>
                </div>
                <div>
                  محذوف من السجلات المحلية:{" "}
                  <span className="font-mono text-emerald-700 dark:text-emerald-300">
                    {lastResult.localRemoved.toLocaleString()} سجل
                  </span>
                </div>
                <div>
                  حجم ERP:{" "}
                  <span className="font-mono text-emerald-700 dark:text-emerald-300">
                    {formatBytesReadable(lastResult.localBytesBefore)} ←{" "}
                    {formatBytesReadable(lastResult.localBytesAfter)}
                  </span>
                </div>
              </div>
              {lastResult.warnings.length > 0 && (
                <div className="text-[11px] text-amber-800 dark:text-amber-300 pt-1 border-t border-emerald-200/70">
                  <div className="font-bold flex items-center gap-1">
                    <AlertTriangle size={12} />
                    ملاحظات:
                  </div>
                  <ul className="list-disc list-inside mt-0.5 space-y-0.5">
                    {lastResult.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {/* Instant Disk Space Reclamation SQL Box (VACUUM FULL) */}
          {showSqlBox && (
            <div className="rounded-xl border border-slate-700 bg-slate-950 text-slate-100 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                    <Terminal size={14} />
                    تحرير المساحة الفعلية على القرص فوراً في Supabase (VACUUM FULL)
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    في PostgreSQL، حذف الصفوف وحده لا يقلل عداد{" "}
                    <strong className="text-white">Database Size (0.551 GB)</strong> فوراً إلا بعد
                    تشغيل <span className="font-mono text-amber-300">VACUUM (FULL, ANALYZE)</span>{" "}
                    في Supabase SQL Editor. انسخ الكود أدناه وشغّله مرة واحدة هناك.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleCopySql}
                    className="h-8 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 gap-1.5 cursor-pointer"
                  >
                    <Copy size={13} />
                    نسخ SQL
                  </Button>
                  <a
                    href={SUPABASE_SQL_EDITOR_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 h-8 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    <ExternalLink size={13} />
                    فتح SQL Editor
                  </a>
                </div>
              </div>
              <pre
                dir="ltr"
                className="text-[11px] leading-relaxed font-mono text-emerald-300 bg-slate-900/90 border border-slate-800 rounded-lg p-3 max-h-64 overflow-auto whitespace-pre-wrap select-all text-left"
              >
                {reclaimSql}
              </pre>
            </div>
          )}

          <p className="text-[11px] text-muted-foreground font-medium leading-relaxed">
            ملاحظة: يتم الحفاظ بالكامل على المستخدمين والصلاحيات، الموظفين، الأصناف وقائمة الطعام،
            دليل الحسابات، الخزائن، وعقود المول. كما تم تحسين المزامنة التلقائية لتقليل استهلاك{" "}
            <span className="font-mono">Egress</span> و{" "}
            <span className="font-mono">Log Ingestion</span> بنسبة تتجاوز 90%.
          </p>
        </CardContent>
      </Card>

      <AlertDialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader className="text-right">
            <AlertDialogTitle className="text-lg font-black text-amber-700 flex items-center gap-2">
              <Trash2 size={20} />
              تأكيد حذف البيانات القديمة وتنظيف قاعدة البيانات
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground mt-2 leading-relaxed">
              سيتم حذف البيانات القديمة المحددة الأقدم من تاريخ{" "}
              <strong className="font-mono text-foreground">{cutoffDate}</strong>
              {purgeAllShiftLogs ? " (مع مسح كامل جدول shift_audit_logs)" : ""} من Supabase ومن
              التخزين المحلي، مع الإبقاء التام على البيانات الأساسية والعمليات الحديثة. هل تريد
              المتابعة؟
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex flex-row gap-2 justify-end mt-4">
            <AlertDialogCancel className="font-bold text-xs">إلغاء</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRunCleanup}
              className="font-bold text-xs bg-amber-600 hover:bg-amber-700 text-white"
            >
              تأكيد الحذف والتنظيف الآن
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
