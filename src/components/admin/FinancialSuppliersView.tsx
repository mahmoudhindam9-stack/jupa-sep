import React, { useEffect, useMemo, useState } from "react";
import { erpStore, type Supplier, type SupplierCategory } from "@/shared/services/erpStore";
import {
  SUPPLIER_CATEGORY_OPTIONS,
  exportSheetsToXlsx,
  getSupplierCategoryMeta,
} from "@/shared/utils/financialReportDates";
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
  Truck,
  Plus,
  Pencil,
  Trash2,
  Search,
  Printer,
  FileSpreadsheet,
  Phone,
  ShieldAlert,
  X,
} from "lucide-react";

interface SupplierFormState {
  name_ar: string;
  category: SupplierCategory | "";
  phone: string;
  email: string;
  address: string;
  currency: string;
  opening_balance: string;
  account_code: string;
  notes: string;
}

const EMPTY_FORM: SupplierFormState = {
  name_ar: "",
  category: "",
  phone: "",
  email: "",
  address: "",
  currency: "USD",
  opening_balance: "0",
  account_code: "",
  notes: "",
};

export function FinancialSuppliersView() {
  const { toast } = useToast();
  const [erpState, setErpState] = useState(() => erpStore.getState());
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"all" | SupplierCategory>("all");

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [form, setForm] = useState<SupplierFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Supplier | null>(null);

  useEffect(() => {
    const unsub = erpStore.subscribe(() => setErpState({ ...erpStore.getState() }));
    return unsub;
  }, []);

  const activeSuppliers = useMemo(
    () => (erpState.suppliers || []).filter((s) => !s.deleted),
    [erpState.suppliers],
  );

  const accountsByCode = useMemo(() => {
    const map = new Map<string, number>();
    (erpState.accounts || []).forEach((a) => {
      map.set(a.code, Number(a.balance || 0));
    });
    return map;
  }, [erpState.accounts]);

  const filteredSuppliers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeSuppliers
      .filter((sup) => {
        const cat = getSupplierCategoryMeta(sup.category).value;
        if (categoryFilter !== "all" && cat !== categoryFilter) return false;
        if (!q) return true;
        return (
          sup.name_ar.toLowerCase().includes(q) ||
          (sup.phone || "").toLowerCase().includes(q) ||
          (sup.account_code || "").toLowerCase().includes(q) ||
          (sup.notes || "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name_ar.localeCompare(b.name_ar, "ar"));
  }, [activeSuppliers, categoryFilter, searchTerm]);

  const categoryCounts = useMemo(() => {
    const counts: Record<SupplierCategory, number> = {
      restaurant: 0,
      park: 0,
      maintenance: 0,
      other: 0,
    };
    activeSuppliers.forEach((s) => {
      const c = getSupplierCategoryMeta(s.category).value;
      counts[c] += 1;
    });
    return counts;
  }, [activeSuppliers]);

  const openAddDialog = () => {
    setEditingSupplier(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditDialog = (sup: Supplier) => {
    setEditingSupplier(sup);
    setForm({
      name_ar: sup.name_ar,
      category: getSupplierCategoryMeta(sup.category).value,
      phone: sup.phone || "",
      email: sup.email || "",
      address: sup.address || "",
      currency: sup.currency || "USD",
      opening_balance: String(sup.opening_balance ?? sup.balance ?? 0),
      account_code: sup.account_code || "",
      notes: sup.notes || "",
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const cleanName = form.name_ar.trim();
    if (!cleanName) {
      setFormError("يرجى إدخال اسم المورد.");
      return;
    }
    if (!form.category) {
      setFormError("تصنيف المورد حقل إلزامي (المطعم، الحديقة، الصيانة، أو أخرى).");
      return;
    }

    try {
      if (editingSupplier) {
        erpStore.updateSupplier(editingSupplier.id, {
          name_ar: cleanName,
          category: form.category,
          phone: form.phone.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          currency: form.currency || "USD",
          notes: form.notes.trim(),
        });
        toast({
          title: "تم تحديث بيانات المورد",
          description: `تم حفظ التعديلات للمورد "${cleanName}" بنجاح.`,
        });
      } else {
        const res = erpStore.addSupplier(
          cleanName,
          form.phone.trim(),
          Number(form.opening_balance) || 0,
          form.account_code.trim() || undefined,
          form.currency || "USD",
          form.category,
          {
            email: form.email.trim(),
            address: form.address.trim(),
            notes: form.notes.trim(),
          },
        );
        toast({
          title: "تم إضافة المورد بنجاح",
          description: `تم تسجيل المورد "${cleanName}" وربطه بالحساب (${res.account_code}).`,
        });
      }
      setIsFormOpen(false);
      setEditingSupplier(null);
      setForm(EMPTY_FORM);
    } catch (err: any) {
      setFormError(err?.message || "تعذر حفظ بيانات المورد.");
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    try {
      erpStore.deleteSupplier(deleteTarget.id, { throwOnHistory: true });
      toast({
        title: "تم حذف المورد",
        description: `تم حذف المورد "${deleteTarget.name_ar}" بنجاح.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({
        title: "تعذر حذف المورد",
        description: err?.message || "المورد مرتبط بحركات تاريخية لا يمكن حذفها.",
        variant: "destructive",
      });
    }
  };

  const handleExportExcel = () => {
    const rows = filteredSuppliers.map((sup) => {
      const cat = getSupplierCategoryMeta(sup.category);
      const liveBal = sup.account_code
        ? accountsByCode.get(sup.account_code) ?? sup.balance
        : sup.balance;
      return {
        "اسم المورد": sup.name_ar,
        التصنيف: `${cat.labelAr} (${cat.labelEn})`,
        "كود الحساب": sup.account_code || "-",
        "رقم الهاتف": sup.phone || "-",
        "البريد الإلكتروني": sup.email || "-",
        العنوان: sup.address || "-",
        العملة: sup.currency || "USD",
        "الرصيد الحالي": Number(liveBal || 0),
        ملاحظات: sup.notes || "",
      };
    });

    exportSheetsToXlsx(`دليل_الموردين_${new Date().toISOString().slice(0, 10)}`, [
      { name: "الموردون", rows },
    ]);
    toast({
      title: "تم التصدير إلى Excel",
      description: `تم تصدير ${filteredSuppliers.length} مورد بصيغة .xlsx.`,
    });
  };

  const handlePrint = () => {
    printAccountingDocument({
      title: "دليل الموردين المصنف",
      subtitle:
        categoryFilter === "all"
          ? `جميع التصنيفات (${filteredSuppliers.length} مورد)`
          : `تصنيف: ${getSupplierCategoryMeta(categoryFilter).labelAr} (${filteredSuppliers.length} مورد)`,
      columns: [
        { key: "name", label: "اسم المورد" },
        { key: "category", label: "التصنيف" },
        { key: "account_code", label: "كود الحساب" },
        { key: "phone", label: "الهاتف" },
        { key: "currency", label: "العملة", align: "center" },
        { key: "balance", label: "الرصيد الحالي", align: "left" },
      ],
      rows: filteredSuppliers.map((sup) => {
        const cat = getSupplierCategoryMeta(sup.category);
        const liveBal = sup.account_code
          ? accountsByCode.get(sup.account_code) ?? sup.balance
          : sup.balance;
        return {
          name: sup.name_ar,
          category: cat.labelAr,
          account_code: sup.account_code || "-",
          phone: sup.phone || "-",
          currency: sup.currency || "USD",
          balance: Number(liveBal || 0).toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          }),
        };
      }),
      totals: [
        { label: "إجمالي الموردين", value: String(filteredSuppliers.length) },
        { label: "موردو المطعم", value: String(categoryCounts.restaurant) },
        { label: "موردو الحديقة والصيانة", value: String(categoryCounts.park + categoryCounts.maintenance) },
      ],
    });
  };

  return (
    <div className="space-y-4" dir="rtl">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <Truck size={18} />
          </div>
          <div>
            <h2 className="text-base font-black text-foreground">
              دليل الموردين ({activeSuppliers.length})
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={openAddDialog}
            className="h-8 rounded-xl px-3.5 text-xs font-black gap-1.5"
          >
            <Plus size={15} />
            إضافة مورد جديد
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

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <div className="relative flex-1">
          <Search
            size={15}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="بحث باسم المورد أو رقم الهاتف أو كود الحساب..."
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

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
              categoryFilter === "all"
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-background text-muted-foreground border-border hover:text-foreground"
            }`}
          >
            الكل ({activeSuppliers.length})
          </button>
          {SUPPLIER_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setCategoryFilter(opt.value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                categoryFilter === opt.value
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              {opt.labelAr} ({categoryCounts[opt.value]})
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <Card className="border-border bg-card overflow-hidden">
        <CardHeader className="py-3 px-4 border-b border-border bg-muted/30">
          <CardTitle className="text-sm font-black">
            قائمة الموردين المسجلين ({filteredSuppliers.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {filteredSuppliers.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Truck className="h-10 w-10 mx-auto text-muted-foreground/50" />
              <p className="text-sm font-bold text-foreground">لا يوجد موردون مطابقون</p>
              <Button size="sm" onClick={openAddDialog} className="text-xs font-bold rounded-xl">
                <Plus size={14} className="ml-1" />
                إضافة أول مورد
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="bg-muted/60 text-muted-foreground font-bold border-b border-border">
                  <tr>
                    <th className="p-3">اسم المورد</th>
                    <th className="p-3">التصنيف</th>
                    <th className="p-3">كود الحساب</th>
                    <th className="p-3">الهاتف</th>
                    <th className="p-3">العملة</th>
                    <th className="p-3 text-left">الرصيد الحالي</th>
                    <th className="p-3 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredSuppliers.map((sup) => {
                    const cat = getSupplierCategoryMeta(sup.category);
                    const liveBal = sup.account_code
                      ? accountsByCode.get(sup.account_code) ?? sup.balance
                      : sup.balance;
                    const delCheck = erpStore.canDeleteSupplier(sup.id);

                    return (
                      <tr key={sup.id} className="hover:bg-muted/30 transition">
                        <td className="p-3">
                          <div className="font-bold text-foreground">{sup.name_ar}</div>
                          {sup.notes && (
                            <div className="text-[11px] text-muted-foreground truncate max-w-[220px]">
                              {sup.notes}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${cat.badgeClass}`}
                          >
                            {cat.labelAr}
                          </span>
                        </td>
                        <td className="p-3 font-mono font-bold text-primary tabular-nums">
                          {sup.account_code || "-"}
                        </td>
                        <td className="p-3 font-mono text-muted-foreground tabular-nums">
                          {sup.phone ? (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={12} />
                              {sup.phone}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td className="p-3 font-mono font-bold">{sup.currency || "USD"}</td>
                        <td className="p-3 font-mono font-black text-left tabular-nums" dir="ltr">
                          {Number(liveBal || 0).toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="edit"
                              onClick={() => openEditDialog(sup)}
                              className="h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg"
                            >
                              <Pencil size={12} />
                              تعديل
                            </Button>
                            <Button
                              size="sm"
                              variant="delete"
                              onClick={() => setDeleteTarget(sup)}
                              className="h-7 px-2.5 text-[11px] font-bold gap-1 rounded-lg"
                              title={
                                delCheck.allowed
                                  ? "حذف المورد"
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
              <Truck className="h-5 w-5 text-primary" />
              {editingSupplier ? "تعديل بيانات المورد" : "إضافة مورد جديد"}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {editingSupplier
                ? "قم بتحديث بيانات المورد وتصنيفه مع الحفاظ على الربط المحاسبي."
                : "سيتم إنشاء حساب محاسبي فرعي (المستوى 4) للمورد تلقائياً تحت بند الموردين."}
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
                  اسم المورد <span className="text-rose-500">*</span>
                </Label>
                <Input
                  value={form.name_ar}
                  onChange={(e) => setForm({ ...form, name_ar: e.target.value })}
                  placeholder="مثال: شركة النيل للتوريدات الغذائية"
                  className="h-9 text-xs rounded-xl"
                  required
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-bold">
                  تصنيف المورد <span className="text-rose-500">*</span>
                </Label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
                  {SUPPLIER_CATEGORY_OPTIONS.map((opt) => {
                    const active = form.category === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setForm({ ...form, category: opt.value })}
                        className={`px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background border-border text-foreground hover:bg-muted/50"
                        }`}
                      >
                        {opt.labelAr}
                      </button>
                    );
                  })}
                </div>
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

              {!editingSupplier && (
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
                      placeholder="يُنشأ تلقائياً تحت 24010"
                      className="h-9 text-xs rounded-xl font-mono"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1">
                <Label className="text-xs font-bold">البريد الإلكتروني</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="supplier@example.com"
                  className="h-9 text-xs rounded-xl"
                />
              </div>

              <div className="space-y-1">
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
                  placeholder="ملاحظات إضافية عن المورد..."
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
                {editingSupplier ? "حفظ التعديلات" : "إضافة المورد"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Guard Dialog */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="max-w-md text-right rounded-2xl" dir="rtl">
          {deleteTarget && (() => {
            const check = erpStore.canDeleteSupplier(deleteTarget.id);
            return (
              <>
                <DialogHeader className="text-right">
                  <DialogTitle className="text-base font-black text-rose-600 flex items-center gap-2">
                    <Trash2 size={18} />
                    {check.allowed ? "تأكيد حذف المورد" : "لا يمكن حذف المورد"}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground">
                    المورد: <strong className="text-foreground">{deleteTarget.name_ar}</strong> (
                    {deleteTarget.account_code || "بدون كود"})
                  </DialogDescription>
                </DialogHeader>

                {check.allowed ? (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    هذا المورد غير مرتبط بأي سندات أو أوامر شراء أو قيود يومية، ويمكن حذفه بأمان.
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
