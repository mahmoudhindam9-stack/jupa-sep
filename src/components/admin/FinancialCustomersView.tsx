import React, { useEffect, useMemo, useState } from "react";
import { erpStore, type ParkCustomer } from "@/shared/services/erpStore";
import { exportSheetsToXlsx } from "@/shared/utils/financialReportDates";
import { printAccountingDocument } from "@/shared/utils/printAccountingDocument";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneWithCountryCodeInput } from "@/components/ui/phone-country-input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Users,
  Plus,
  Pencil,
  Trash2,
  Search,
  Printer,
  FileSpreadsheet,
  Phone,
  Building2,
  ShieldAlert,
  X,
} from "lucide-react";

interface CustomerFormState {
  name_ar: string;
  phone: string;
  company: string;
  email: string;
  address: string;
  currency: string;
  opening_balance: string;
  account_code: string;
  notes: string;
}

const EMPTY_FORM: CustomerFormState = {
  name_ar: "",
  phone: "",
  company: "",
  email: "",
  address: "",
  currency: "USD",
  opening_balance: "0",
  account_code: "",
  notes: "",
};

export function FinancialCustomersView() {
  const { toast } = useToast();
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const [searchTerm, setSearchTerm] = useState("");

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<ParkCustomer | null>(null);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ParkCustomer | null>(null);

  useEffect(() => {
    const unsub = erpStore.subscribe(() => setErpState({ ...erpStore.getState() }));
    return unsub;
  }, []);

  const customers = useMemo(() => erpStore.getParkCustomers(), [erpState]);

  const accountsByCode = useMemo(() => {
    const map = new Map<string, { balance: number; currency: string }>();
    (erpState.accounts || []).forEach((a) => {
      map.set(a.code, { balance: Number(a.balance || 0), currency: a.currency || "USD" });
    });
    return map;
  }, [erpState.accounts]);

  const filteredCustomers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (!q) return true;
        return (
          c.name_ar.toLowerCase().includes(q) ||
          (c.phone || "").toLowerCase().includes(q) ||
          (c.company || "").toLowerCase().includes(q) ||
          (c.account_code || "").toLowerCase().includes(q) ||
          (c.notes || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name_ar.localeCompare(b.name_ar, "ar"));
  }, [customers, searchTerm]);

  const openAddDialog = () => {
    setEditingCustomer(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditDialog = (cust: ParkCustomer) => {
    setEditingCustomer(cust);
    const acc = cust.account_code ? accountsByCode.get(cust.account_code) : undefined;
    setForm({
      name_ar: cust.name_ar,
      phone: cust.phone || "",
      company: cust.company || "",
      email: cust.email || "",
      address: cust.address || "",
      currency: cust.currency || acc?.currency || "USD",
      opening_balance: String(cust.opening_balance ?? 0),
      account_code: cust.account_code || "",
      notes: cust.notes || "",
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanName = form.name_ar.trim();
    if (!cleanName) {
      setFormError("يرجى إدخال اسم العميل.");
      return;
    }

    try {
      if (editingCustomer) {
        erpStore.updateCustomer(editingCustomer.id, {
          name_ar: cleanName,
          phone: form.phone.trim(),
          company: form.company.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          currency: form.currency || "USD",
          notes: form.notes.trim(),
        });
        toast({
          title: "تم تحديث بيانات العميل",
          description: `تم حفظ التعديلات للعميل "${cleanName}" بنجاح.`,
        });
      } else {
        const res = erpStore.addCustomer(
          cleanName,
          form.phone.trim(),
          form.company.trim(),
          form.account_code.trim() || undefined,
          {
            email: form.email.trim(),
            address: form.address.trim(),
            notes: form.notes.trim(),
            currency: form.currency || "USD",
            opening_balance: Number(form.opening_balance) || 0,
          },
        );
        toast({
          title: "تم إضافة العميل بنجاح",
          description: `تم تسجيل العميل "${cleanName}" وربطه بالحساب (${res.account_code}).`,
        });
      }
      setIsFormOpen(false);
      setEditingCustomer(null);
      setForm(EMPTY_FORM);
    } catch (err: any) {
      setFormError(err?.message || "تعذر حفظ بيانات العميل.");
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    try {
      erpStore.deleteCustomer(deleteTarget.id, { throwOnHistory: true });
      toast({
        title: "تم حذف العميل",
        description: `تم حذف العميل "${deleteTarget.name_ar}" بنجاح.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({
        title: "تعذر حذف العميل",
        description: err?.message || "العميل مرتبط بحركات تاريخية لا يمكن حذفها.",
        variant: "destructive",
      });
    }
  };

  const handleExportExcel = () => {
    const rows = filteredCustomers.map((cust) => {
      const acc = cust.account_code ? accountsByCode.get(cust.account_code) : undefined;
      return {
        "اسم العميل": cust.name_ar,
        "الشركة / الجهة": cust.company || "-",
        "كود الحساب": cust.account_code || "-",
        "رقم الهاتف": cust.phone || "-",
        "البريد الإلكتروني": cust.email || "-",
        العنوان: cust.address || "-",
        العملة: cust.currency || acc?.currency || "USD",
        "الرصيد الحالي": Number(acc?.balance || 0),
        ملاحظات: cust.notes || "",
      };
    });

    exportSheetsToXlsx(`دليل_العملاء_${new Date().toISOString().slice(0, 10)}`, [
      { name: "العملاء", rows },
    ]);
    toast({
      title: "تم التصدير إلى Excel",
      description: `تم تصدير ${filteredCustomers.length} عميل بصيغة .xlsx.`,
    });
  };

  const handlePrint = () => {
    printAccountingDocument({
      title: "دليل العملاء والحسابات المدينة",
      subtitle: `إجمالي العملاء: ${filteredCustomers.length} عميل`,
      columns: [
        { key: "name", label: "اسم العميل" },
        { key: "company", label: "الشركة / الجهة" },
        { key: "account_code", label: "كود الحساب" },
        { key: "phone", label: "الهاتف" },
        { key: "currency", label: "العملة", align: "center" },
        { key: "balance", label: "الرصيد الحالي", align: "left" },
      ],
      rows: filteredCustomers.map((cust) => {
        const acc = cust.account_code ? accountsByCode.get(cust.account_code) : undefined;
        return {
          name: cust.name_ar,
          company: cust.company || "-",
          account_code: cust.account_code || "-",
          phone: cust.phone || "-",
          currency: cust.currency || acc?.currency || "USD",
          balance: Number(acc?.balance || 0).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
        };
      }),
      totals: [{ label: "إجمالي العملاء", value: String(filteredCustomers.length) }],
    });
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            <Users size={18} />
          </div>
          <h2 className="text-base font-black text-foreground">
            دليل العملاء ({customers.length})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={openAddDialog}
            className="h-8 rounded-xl px-3.5 text-xs font-black gap-1.5"
          >
            <Plus size={15} />
            إضافة عميل جديد
          </Button>
          <Button
            size="sm"
            variant="print"
            onClick={handlePrint}
            className="h-8 rounded-xl px-3 text-xs font-bold gap-1.5"
          >
            <Printer size={14} />
            طباعة
          </Button>
          <Button
            size="sm"
            variant="excel"
            onClick={handleExportExcel}
            className="h-8 rounded-xl px-3 text-xs font-bold gap-1.5"
          >
            <FileSpreadsheet size={14} />
            تصدير Excel
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="relative">
          <Search
            size={15}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="بحث باسم العميل أو الشركة أو رقم الهاتف أو كود الحساب..."
            className="pr-9 h-9 text-xs rounded-xl"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <Card className="border-border bg-card overflow-hidden">
        <CardHeader className="py-3 px-4 border-b border-border bg-muted/30">
          <CardTitle className="text-sm font-black">
            قائمة العملاء المسجلين ({filteredCustomers.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {filteredCustomers.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Users className="h-10 w-10 mx-auto text-muted-foreground/50" />
              <p className="text-sm font-bold text-foreground">لا يوجد عملاء مطابقون</p>
              <Button size="sm" onClick={openAddDialog} className="text-xs font-bold rounded-xl">
                <Plus size={14} className="ml-1" />
                إضافة عميل جديد
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-muted/60 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">اسم العميل</th>
                    <th className="p-3">الشركة / الجهة</th>
                    <th className="p-3">كود الحساب</th>
                    <th className="p-3">الهاتف</th>
                    <th className="p-3">العملة</th>
                    <th className="p-3 text-left">الرصيد الحالي</th>
                    <th className="p-3 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredCustomers.map((cust) => {
                    const acc = cust.account_code ? accountsByCode.get(cust.account_code) : undefined;
                    const delCheck = erpStore.canDeleteCustomer(cust.id);
                    return (
                      <tr key={cust.id} className="hover:bg-muted/30 transition">
                        <td className="p-3">
                          <div className="font-bold text-foreground">{cust.name_ar}</div>
                          {cust.notes && (
                            <div className="text-[11px] text-muted-foreground truncate max-w-[220px]">
                              {cust.notes}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-muted-foreground">
                          {cust.company ? (
                            <span className="inline-flex items-center gap-1">
                              <Building2 size={12} />
                              {cust.company}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="p-3 font-mono font-bold text-primary tabular-nums">
                          {cust.account_code || "-"}
                        </td>
                        <td className="p-3 font-mono text-muted-foreground tabular-nums">
                          {cust.phone ? (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={12} />
                              {cust.phone}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="p-3 font-mono font-bold">
                          {cust.currency || acc?.currency || "USD"}
                        </td>
                        <td className="p-3 font-mono font-black text-left tabular-nums" dir="ltr">
                          {Number(acc?.balance || 0).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="edit"
                              onClick={() => openEditDialog(cust)}
                              className="h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg"
                            >
                              <Pencil size={12} />
                              تعديل
                            </Button>
                            <Button
                              size="sm"
                              variant="delete"
                              onClick={() => setDeleteTarget(cust)}
                              className="h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg"
                              title={
                                delCheck.allowed
                                  ? "حذف العميل"
                                  : delCheck.reason || "مرتبط بحركات تاريخية"
                              }
                            >
                              <Trash2 size={12} />
                              حذف
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Dialog */}
      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="max-w-lg text-right rounded-2xl" dir="rtl">
          <DialogHeader className="text-right">
            <DialogTitle className="text-base font-black flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              {editingCustomer ? "تعديل بيانات العميل" : "إضافة عميل جديد"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {editingCustomer
                ? "قم بتحديث بيانات العميل مع الحفاظ على الربط المحاسبي."
                : "سيتم إنشاء حساب محاسبي فرعي (المستوى 4) للعميل تلقائياً تحت بند العملاء."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {formError && (
              <div className="p-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                <ShieldAlert size={15} className="shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-bold">
                  اسم العميل <span className="text-rose-500">*</span>
                </Label>
                <Input
                  value={form.name_ar}
                  onChange={(e) => setForm({ ...form, name_ar: e.target.value })}
                  placeholder="مثال: شركة السلام للتجارة"
                  className="h-9 text-xs rounded-xl"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold">الشركة / الجهة</Label>
                <Input
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder="اسم الشركة (اختياري)"
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-bold">كود الدولة ورقم الهاتف (واتساب)</Label>
                <PhoneWithCountryCodeInput
                  value={form.phone}
                  onChange={(combined) => setForm({ ...form, phone: combined })}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold">العملة</Label>
                <select
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="w-full h-9 rounded-xl border border-input bg-background px-2.5 text-xs font-bold"
                >
                  <option value="USD">USD - دولار أمريكي</option>
                  <option value="EGP">EGP - جنيه مصري</option>
                  <option value="SSP">SSP - جنيه جنوب سوداني</option>
                </select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-bold">البريد الإلكتروني</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="customer@example.com"
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              {!editingCustomer && (
                <>
                  <div className="space-y-1">
                    <Label className="text-xs font-bold">الرصيد الافتتاحي</Label>
                    <Input
                      type="number"
                      step="any"
                      value={form.opening_balance}
                      onChange={(e) => setForm({ ...form, opening_balance: e.target.value })}
                      className="h-9 text-xs rounded-xl font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-bold">كود الحساب (اختياري / تلقائي)</Label>
                    <Input
                      value={form.account_code}
                      onChange={(e) => setForm({ ...form, account_code: e.target.value })}
                      placeholder="يُنشأ تلقائياً تحت 13020"
                      className="h-9 text-xs rounded-xl font-mono"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-bold">العنوان</Label>
                <Input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="المدينة / العنوان"
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-bold">ملاحظات</Label>
                <Input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="ملاحظات إضافية عن العميل..."
                  className="h-9 text-xs rounded-xl"
                />
              </div>
            </div>

            <DialogFooter className="gap-2 pt-2">
              <Button
                type="button"
                variant="close"
                onClick={() => setIsFormOpen(false)}
                className="text-xs font-bold rounded-xl"
              >
                إلغاء
              </Button>
              <Button type="submit" className="text-xs font-black rounded-xl px-5">
                {editingCustomer ? "حفظ التعديلات" : "إضافة العميل"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Guard Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md text-right rounded-2xl" dir="rtl">
          {deleteTarget && (() => {
            const check = erpStore.canDeleteCustomer(deleteTarget.id);
            return (
              <>
                <DialogHeader className="text-right">
                  <DialogTitle className="text-base font-black text-rose-600 flex items-center gap-2">
                    <Trash2 size={18} />
                    {check.allowed ? "تأكيد حذف العميل" : "لا يمكن حذف العميل"}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground">
                    العميل: <strong className="text-foreground">{deleteTarget.name_ar}</strong> (
                    {deleteTarget.account_code || "بدون كود"})
                  </DialogDescription>
                </DialogHeader>

                {check.allowed ? (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    هذا العميل غير مرتبط بأي سندات أو فواتير أو قيود يومية، ويمكن حذفه بأمان.
                  </p>
                ) : (
                  <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 font-bold leading-relaxed">
                    {check.reason}
                  </div>
                )}

                <DialogFooter className="gap-2 pt-2">
                  <Button
                    variant="close"
                    onClick={() => setDeleteTarget(null)}
                    className="text-xs font-bold rounded-xl"
                  >
                    إغلاق
                  </Button>
                  {check.allowed && (
                    <Button
                      variant="delete"
                      onClick={handleConfirmDelete}
                      className="text-xs font-black rounded-xl"
                    >
                      تأكيد الحذف
                    </Button>
                  )}
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
