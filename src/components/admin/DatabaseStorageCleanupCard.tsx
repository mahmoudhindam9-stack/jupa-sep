import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Copy, Database, ExternalLink, HardDrive, RefreshCw, Terminal } from "lucide-react";
import {
  DatabaseUsageReport,
  SUPABASE_SQL_EDITOR_URL,
  formatBytesReadable,
  generateReclaimSpaceSql,
  inspectDatabaseUsage,
} from "@/shared/services/databaseMaintenanceService";
import { AccountingAuditAndLaunchCard } from "./AccountingAuditAndLaunchCard";

export function DatabaseStorageCleanupCard() {
  const { toast } = useToast();
  const [usageReport, setUsageReport] = useState<DatabaseUsageReport | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [showSqlBox, setShowSqlBox] = useState(false);

  const handleScanUsage = useCallback(async () => {
    setIsScanning(true);
    try {
      const report = await inspectDatabaseUsage();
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
  }, [toast]);

  useEffect(() => {
    void handleScanUsage();
  }, [handleScanUsage]);

  const reclaimSql = useMemo(() => generateReclaimSpaceSql({}), []);

  const handleCopySql = () => {
    navigator.clipboard.writeText(reclaimSql);
    toast({
      title: "تم نسخ تقرير SQL للقراءة فقط",
      description: "الكود يحتوي على SELECT فقط ولا يحذف أو يعدّل أي سجل.",
    });
  };

  return (
    <>
      <Card className="md:col-span-2 border-amber-300 dark:border-amber-800 shadow-sm rounded-2xl overflow-hidden bg-card">
        <CardHeader className="bg-amber-50/80 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-900/40 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <CardTitle className="text-base sm:text-lg font-black text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <HardDrive size={20} />
              فحص مساحة قاعدة البيانات (قراءة فقط)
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
                disabled={isScanning}
                onClick={() => void handleScanUsage()}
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

          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/15 p-4 space-y-1.5">
            <div className="font-black text-sm text-emerald-800 dark:text-emerald-300">
              حماية سجل البيانات مفعّلة
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              تم إيقاف الحذف المحلي والسحابي بالكامل من أداة الصيانة. لا يمكن حذف الطلبات أو
              حركات المخزون أو سجلات الموظفين والورديات أو السندات والقيود أو سجل Developer Studio
              من هذه الشاشة. هذه الأداة تعرض أحجام التخزين فقط.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Button
              type="button"
              disabled={isScanning}
              onClick={() => void handleScanUsage()}
              variant="outline"
              className="flex-1 font-black rounded-xl h-11 gap-2 cursor-pointer"
            >
              <RefreshCw size={16} className={isScanning ? "animate-spin" : ""} />
              {isScanning ? "جاري فحص المساحة..." : "تحديث تقرير المساحة"}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => setShowSqlBox((value) => !value)}
              className="font-bold text-xs rounded-xl h-11 gap-1.5 border-amber-300 dark:border-amber-800 cursor-pointer"
            >
              <Terminal size={15} />
              {showSqlBox ? "إخفاء تقرير SQL" : "عرض تقرير SQL (قراءة فقط)"}
            </Button>
          </div>

          {/* Instant Disk Space Reclamation SQL Box (VACUUM FULL) */}
          {showSqlBox && (
            <div className="rounded-xl border border-slate-700 bg-slate-950 text-slate-100 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-black text-amber-400 flex items-center gap-1.5">
                    <Terminal size={14} />
                    تقرير حجم القاعدة والجداول (قراءة فقط)
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    هذا التقرير ينفّذ استعلامات <strong className="text-white">SELECT فقط</strong>.
                    لا يحتوي على DELETE أو TRUNCATE أو DROP أو VACUUM أو أي تعديل على البيانات.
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
                    نسخ التقرير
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
            الصيانة في هذه الشاشة قراءة فقط. عمليات تصحيح البيانات تتم بقيود عكسية أو تحديثات
            موثّقة، ولا تُمحى السجلات الأصلية.
          </p>
        </CardContent>
      </Card>
      <AccountingAuditAndLaunchCard />
    </>
  );
}
