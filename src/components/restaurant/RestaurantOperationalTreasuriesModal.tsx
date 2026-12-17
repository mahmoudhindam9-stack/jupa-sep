import React, { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AlertTriangle, CheckCircle2, Landmark, Wallet, RefreshCw } from "lucide-react";
import { erpStore, type RestaurantOperationalTreasury } from "@/shared/services/erpStore";
import { toast } from "sonner";

interface RestaurantOperationalTreasuriesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function RestaurantOperationalTreasuriesModal({
  isOpen,
  onClose,
}: RestaurantOperationalTreasuriesModalProps) {
  const [state, setState] = useState(erpStore.getState());
  const [opWallets, setOpWallets] = useState<RestaurantOperationalTreasury[]>(
    erpStore.getRestaurantOperationalTreasuries(),
  );

  useEffect(() => {
    const syncLocal = () => {
      setState(erpStore.getState());
      setOpWallets([...erpStore.getRestaurantOperationalTreasuries()]);
    };
    if (isOpen) {
      erpStore.syncRestaurantOperationalTreasuriesWithActiveSafes({
        autoMatch: true,
        save: false,
      });
      syncLocal();
    }
    const unsub = erpStore.subscribe(syncLocal);
    return unsub;
  }, [isOpen]);

  const realTreasuries = (state.treasuries || []).filter((rt) => !rt.deleted);
  const linkCheck = erpStore.areRestaurantOperationalWalletsLinked();

  const handleLinkChange = (opId: string, realId: string) => {
    erpStore.updateRestaurantOperationalTreasuryLink(opId, realId);
    setOpWallets([...erpStore.getRestaurantOperationalTreasuries()]);
    toast.success("تم ربط المحفظة بالخزينة الحقيقية بنجاح");
  };

  const handleSyncActiveSafes = () => {
    const updated = erpStore.syncRestaurantOperationalTreasuriesWithActiveSafes({
      autoMatch: true,
      forceRematch: true,
      save: true,
    });
    setOpWallets([...updated]);
    const stillMissing = updated.filter((w) => !w.linked_real_treasury_id);
    if (stillMissing.length === 0) {
      toast.success("تمت مزامنة محافظ كاشير المطعم مع خزائن الدولار والسوداني الحالية بنجاح");
    } else {
      toast.warning(
        `تمت المزامنة للمتاح. يرجى اختيار خزينة يدوياً لعملة (${stillMissing.map((w) => w.currency).join(" و ")})`,
      );
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[740px] rounded-3xl max-h-[88vh] overflow-y-auto text-right" dir="rtl">
        <DialogHeader className="text-right">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <DialogTitle className="text-base font-black flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <Landmark size={18} />
              <span>إعدادات محافظ كاشير المطعم والربط بالخزائن (USD / SSP)</span>
            </DialogTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleSyncActiveSafes}
              className="h-8 px-3 rounded-xl text-xs font-bold gap-1.5 border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
            >
              <RefreshCw size={13} />
              <span>مزامنة الخزائن الحالية</span>
            </Button>
          </div>
          <DialogDescription className="text-xs">
            تتجمع مبيعات كاشير المطعم خلال الوردية المفتوحة في محفظة كل عملة (USD و SSP)، وعند إنهاء
            وإغلاق الوردية تتحول أرصدة المحافظ تلقائياً للخزائن المرتبطة مع إنشاء القيود المحاسبية آلياً.
          </DialogDescription>
        </DialogHeader>

        {!linkCheck.linked && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span>
              يرجى ربط كل محفظة عملة ({linkCheck.missingCurrencies.join(" و ")}) بالخزينة الخاصة بها قبل
              بدء الوردية.
            </span>
          </div>
        )}

        <div className="space-y-3 py-1 text-xs">
          <div className="overflow-x-auto border border-border rounded-2xl">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-muted/50 border-b border-border font-black text-muted-foreground">
                  <th className="p-3">محفظة الكاشير التشغيلية</th>
                  <th className="p-3">العملة</th>
                  <th className="p-3">الرصيد الحالي</th>
                  <th className="p-3">الحالة</th>
                  <th className="p-3">الخزينة المرتبطة للترحيل</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {opWallets.map((op) => {
                  const compatibleTreasuries = realTreasuries.filter(
                    (rt) =>
                      rt.currency === op.currency ||
                      rt.currency === "MULTI" ||
                      (Array.isArray(rt.containers) &&
                        rt.containers.some((c) => c.currency === op.currency)),
                  );
                  const isLinked = Boolean(
                    op.linked_real_treasury_id &&
                      realTreasuries.some((rt) => rt.id === op.linked_real_treasury_id),
                  );

                  return (
                    <tr key={op.id} className="hover:bg-muted/30 transition">
                      <td className="p-3 font-bold text-foreground">
                        <div className="flex items-center gap-1.5">
                          <Wallet size={14} className="text-emerald-600 shrink-0" />
                          <span>{op.name_ar}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <Badge variant="outline" className="text-[11px] font-mono font-bold">
                          {op.currency}
                        </Badge>
                      </td>
                      <td className="p-3 font-black font-mono text-emerald-700 dark:text-emerald-400">
                        {op.currency === "USD"
                          ? `$${Number(op.balance || 0).toLocaleString()}`
                          : `${Number(op.balance || 0).toLocaleString()} SSP`}
                      </td>
                      <td className="p-3">
                        {isLinked ? (
                          <Badge className="bg-emerald-600 text-white text-[10px] gap-1">
                            <CheckCircle2 size={11} /> مربوطة
                          </Badge>
                        ) : (
                          <Badge variant="destructive" className="text-[10px]">
                            غير مربوطة
                          </Badge>
                        )}
                      </td>
                      <td className="p-3 min-w-[220px]">
                        <Select
                          value={isLinked ? op.linked_real_treasury_id : undefined}
                          onValueChange={(val) => handleLinkChange(op.id, val)}
                        >
                          <SelectTrigger className="h-9 text-xs font-bold rounded-xl">
                            <SelectValue placeholder="اختر الخزينة المستهدفة..." />
                          </SelectTrigger>
                          <SelectContent>
                            {compatibleTreasuries.map((rt) => (
                              <SelectItem key={rt.id} value={rt.id}>
                                {rt.name_ar} ({rt.currency}) — {rt.account_code || rt.id}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <DialogFooter className="sm:justify-between gap-2">
          <div className="text-[11px] text-muted-foreground font-bold self-center">
            {linkCheck.linked
              ? "جميع المحافظ مربوطة وجاهزة لفتح الوردية والترحيل التلقائي عند الإغلاق"
              : "أكمل ربط المحافظ الناقصة للاستمرار"}
          </div>
          <Button
            type="button"
            onClick={onClose}
            className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold cursor-pointer"
          >
            حفظ وإغلاق
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
