import React, { useEffect, useMemo, useState } from "react";
import { Plus, Printer, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { AccountSearchSelect } from "@/components/AccountSearchSelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { erpStore, isLevel4Account } from "@/shared/services/erpStore";
import type { Account, TreasuryAccount } from "@/shared/services/erpTypes";
import { printAccountingDocument } from "@/shared/utils/printAccountingDocument";

type ExpenseDepartment = "mall" | "park" | "restaurant" | "admin";
type ExpenseCurrency = "USD" | "EGP" | "SSP";

interface DailyExpenseLineDraft {
  id: string;
  description: string;
  amount: string;
  currency: ExpenseCurrency;
  exchange_rate: string;
  treasury_id: string;
  account_code: string;
}

interface DailyExpenseBatchModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
  department: ExpenseDepartment;
}

const DEPARTMENT_LABELS: Record<ExpenseDepartment, string> = {
  mall: "جوبا مول",
  park: "حديقة جوبا",
  restaurant: "مطعم جوبا",
  admin: "الإدارة",
};

const CURRENCIES: ExpenseCurrency[] = ["EGP", "USD", "SSP"];

function makeLine(
  currency: ExpenseCurrency,
  treasuryId: string,
  accountCode: string,
): DailyExpenseLineDraft {
  return {
    id: `daily-expense-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    description: "",
    amount: "",
    currency,
    exchange_rate: String(
      erpStore.getExchangeRate(currency) || (currency === "USD" ? 1 : ""),
    ),
    treasury_id: treasuryId,
    account_code: accountCode,
  };
}

function isTreasuryActive(treasury: TreasuryAccount) {
  return (
    !treasury.deleted &&
    treasury.status !== "inactive" &&
    treasury.status !== "closed"
  );
}

function supportsCurrency(treasury: TreasuryAccount, currency: string) {
  const treasuryCurrency = String(treasury.currency || "").toUpperCase();
  // Voucher posting updates the treasury's main balance, not an individual MULTI drawer.
  return treasuryCurrency === currency;
}

export function DailyExpenseBatchModal({
  open,
  onClose,
  onSaved,
  department,
}: DailyExpenseBatchModalProps) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [treasuries, setTreasuries] = useState<TreasuryAccount[]>([]);
  const [lines, setLines] = useState<DailyExpenseLineDraft[]>([]);
  const [saving, setSaving] = useState(false);

  const expenseAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          account.type === "expense" &&
          account.status === "active" &&
          isLevel4Account(account),
      ),
    [accounts],
  );

  const activeTreasuries = useMemo(
    () => treasuries.filter(isTreasuryActive),
    [treasuries],
  );

  const totalsByCurrency = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const line of lines) {
      totals[line.currency] =
        (totals[line.currency] || 0) + Math.max(0, Number(line.amount) || 0);
    }
    return Object.entries(totals).filter(([, amount]) => amount > 0);
  }, [lines]);

  const hasTreasuryMismatch = lines.some(
    (line) =>
      !activeTreasuries.some(
        (treasury) =>
          treasury.id === line.treasury_id && supportsCurrency(treasury, line.currency),
      ),
  );

  useEffect(() => {
    if (!open) return;

    const state = erpStore.getState();
    const nextAccounts = state.accounts || [];
    const nextTreasuries = (state.treasuries || []).filter(isTreasuryActive);
    const firstExpenseAccount = nextAccounts.find(
      (account) =>
        account.type === "expense" &&
        account.status === "active" &&
        isLevel4Account(account),
    );
    const preferredTreasury =
      nextTreasuries.find((treasury) => treasury.currency === "EGP") ||
      nextTreasuries.find((treasury) => treasury.currency !== "MULTI") ||
      nextTreasuries[0];
    const rawCurrency = String(preferredTreasury?.currency || "EGP").toUpperCase();
    const preferredCurrency: ExpenseCurrency = CURRENCIES.includes(rawCurrency as ExpenseCurrency)
      ? (rawCurrency as ExpenseCurrency)
      : "EGP";

    setAccounts(nextAccounts);
    setTreasuries(nextTreasuries);
    setLines([
      makeLine(
        preferredCurrency,
        preferredTreasury && supportsCurrency(preferredTreasury, preferredCurrency)
          ? preferredTreasury.id
          : nextTreasuries.find((treasury) => supportsCurrency(treasury, preferredCurrency))?.id || "",
        firstExpenseAccount?.code || "",
      ),
    ]);
  }, [open]);

  const resolveTreasuryForCurrency = (currency: ExpenseCurrency) =>
    activeTreasuries.find((treasury) => supportsCurrency(treasury, currency));

  const updateLine = (id: string, patch: Partial<DailyExpenseLineDraft>) => {
    setLines((current) =>
      current.map((line) => (line.id === id ? { ...line, ...patch } : line)),
    );
  };

  const addLine = () => {
    const previous = lines[lines.length - 1];
    const currency = previous?.currency || "EGP";
    const treasury =
      activeTreasuries.find(
        (item) => item.id === previous?.treasury_id && supportsCurrency(item, currency),
      ) || resolveTreasuryForCurrency(currency);
    const accountCode = previous?.account_code || expenseAccounts[0]?.code || "";
    setLines((current) => [
      ...current,
      makeLine(currency, treasury?.id || "", accountCode),
    ]);
  };

  const handleCurrencyChange = (line: DailyExpenseLineDraft, currency: ExpenseCurrency) => {
    const treasury = resolveTreasuryForCurrency(currency);
    updateLine(line.id, {
      currency,
      exchange_rate: String(
        erpStore.getExchangeRate(currency) || (currency === "USD" ? 1 : ""),
      ),
      treasury_id: treasury?.id || "",
    });
  };

  const handleTreasuryChange = (line: DailyExpenseLineDraft, treasuryId: string) => {
    const treasury = activeTreasuries.find((item) => item.id === treasuryId);
    if (!treasury) {
      updateLine(line.id, { treasury_id: "" });
      return;
    }

    if (supportsCurrency(treasury, line.currency)) {
      updateLine(line.id, { treasury_id: treasury.id });
      return;
    }

    const nextCurrency =
      CURRENCIES.find((currency) => supportsCurrency(treasury, currency)) || line.currency;
    updateLine(line.id, {
      treasury_id: treasury.id,
      currency: nextCurrency,
      exchange_rate: String(
        erpStore.getExchangeRate(nextCurrency) || (nextCurrency === "USD" ? 1 : ""),
      ),
    });
  };

  const handleSave = () => {
    if (saving) return;
    setSaving(true);
    try {
      if (expenseAccounts.length === 0) {
        throw new Error("لا يوجد حساب مصروفات نشط من المستوى الرابع في دليل الحسابات.");
      }

      const result = erpStore.createDailyExpenseBatch(
        lines.map((line) => ({
          description: line.description.trim(),
          amount: Number(line.amount),
          currency: line.currency,
          exchange_rate: Number(line.exchange_rate),
          treasury_id: line.treasury_id,
          account_code: line.account_code,
        })),
        {
          department,
          cost_center: DEPARTMENT_LABELS[department],
          category: "مصروفات يومية متكررة",
        },
      );

      const accountByCode = new Map(accounts.map((account) => [account.code, account]));
      const treasuryById = new Map(treasuries.map((treasury) => [treasury.id, treasury]));
      const printRows = result.vouchers.map((voucher: any, index: number) => ({
        index: index + 1,
        voucher: voucher.reference_number || voucher.id,
        statement: voucher.description || "—",
        account: `${voucher.account_code || "—"} - ${accountByCode.get(voucher.account_code)?.name_ar || "—"}`,
        treasury: treasuryById.get(voucher.treasury_id)?.name_ar || "—",
        amount: `${Number(voucher.paid_amount ?? voucher.amount ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${voucher.currency || ""}`,
        journal: voucher.journal_reference || "—",
      }));

      printAccountingDocument({
        title: "كشف مجموعة المصروفات اليومية المتكررة",
        subtitle: `مرجع المجموعة: ${result.batch_reference} | القسم: ${DEPARTMENT_LABELS[department]}`,
        documentNo: result.batch_reference,
        columns: [
          { key: "index", label: "#", align: "center" },
          { key: "voucher", label: "رقم السند", align: "center" },
          { key: "statement", label: "البيان المستقل", align: "right" },
          { key: "account", label: "الحساب المحاسبي", align: "right" },
          { key: "treasury", label: "الخزينة", align: "right" },
          { key: "amount", label: "المبلغ والعملة", align: "left" },
          { key: "journal", label: "رقم القيد", align: "center" },
        ],
        rows: printRows,
        metaItems: [
          { label: "عدد السندات المستقلة", value: String(result.vouchers.length) },
          { label: "مرجع المجموعة", value: result.batch_reference },
        ],
        noTranslateColumns: ["voucher", "statement", "account", "treasury", "journal"],
        landscape: true,
      });

      toast.success(
        `تم ترحيل ${result.vouchers.length} سندات مستقلة بنجاح. مرجع المجموعة: ${result.batch_reference}`,
      );
      setLines([]);
      onClose();
      onSaved?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ المصروفات اليومية.");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5"
      dir="rtl"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/30 px-5 py-4">
          <div>
            <h3 className="text-base font-black text-foreground sm:text-lg">
              تسجيل مصروفات يومية متعددة
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              كل سطر يُرحّل كسند وقيد مستقلين، مع ربط السندات بمرجع مجموعة واحد لحماية تعدد العملات والخزائن.
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose}>
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-black text-foreground">
              القسم: {DEPARTMENT_LABELS[department]} | عدد البنود: {lines.length}
            </div>
            <Button
              type="button"
              size="sm"
              onClick={addLine}
              disabled={lines.length >= 50}
              className="h-8 gap-1.5 rounded-xl bg-blue-600 text-xs font-black text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              إضافة سطر مصروف
            </Button>
          </div>

          {lines.map((line, index) => {
            const compatibleTreasuries = activeTreasuries.filter((treasury) =>
              supportsCurrency(treasury, line.currency),
            );
            return (
              <div
                key={line.id}
                className="space-y-3 rounded-xl border border-border bg-muted/20 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-foreground">
                    بند المصروف رقم {index + 1}
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={lines.length <= 1}
                    onClick={() =>
                      setLines((current) => current.filter((item) => item.id !== line.id))
                    }
                    className="h-8 w-8 text-rose-600"
                    title="حذف السطر"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  {compatibleTreasuries.length === 0 && (
                    <p className="lg:col-span-12 text-xs font-bold text-rose-600">
                      لا توجد خزينة نشطة مستقلة بعملة {line.currency}. اختر عملة تتوفر لها خزينة، ولا يمكن ترحيل المصروف إلى خزينة متعددة العملات بهذا المسار.
                    </p>
                  )}
                  <div className="space-y-1 lg:col-span-3">
                    <label className="text-[11px] font-black text-foreground">البيان المستقل</label>
                    <Input
                      value={line.description}
                      onChange={(event) => updateLine(line.id, { description: event.target.value })}
                      placeholder="مثال: مياه شرب / نقل / نظافة..."
                      className="h-9 text-xs font-bold"
                    />
                  </div>

                  <div className="space-y-1 lg:col-span-3">
                    <label className="text-[11px] font-black text-foreground">الحساب المحاسبي</label>
                    <AccountSearchSelect
                      value={line.account_code}
                      onChange={(accountCode) => updateLine(line.id, { account_code: accountCode })}
                      accounts={expenseAccounts}
                      level4Only={true}
                      compact={true}
                      ariaLabel={`حساب بند المصروف ${index + 1}`}
                      placeholder="رقم أو اسم حساب المصروف..."
                    />
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-[11px] font-black text-foreground">المبلغ</label>
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      value={line.amount}
                      onChange={(event) => updateLine(line.id, { amount: event.target.value })}
                      placeholder="0.00"
                      className="h-9 text-left font-mono text-xs font-black"
                      dir="ltr"
                    />
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-[11px] font-black text-foreground">العملة</label>
                    <select
                      value={line.currency}
                      onChange={(event) =>
                        handleCurrencyChange(line, event.target.value as ExpenseCurrency)
                      }
                      className="h-9 w-full rounded-lg border border-input bg-background px-2 text-xs font-black"
                    >
                      <option value="EGP">EGP — جنيه</option>
                      <option value="USD">USD — دولار</option>
                      <option value="SSP">SSP — جنيه جنوبي</option>
                    </select>
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <label className="text-[11px] font-black text-foreground">معامل الصرف</label>
                    <Input
                      type="number"
                      min="0.0001"
                      step="0.01"
                      value={line.exchange_rate}
                      disabled={line.currency === "USD"}
                      onChange={(event) =>
                        updateLine(line.id, { exchange_rate: event.target.value })
                      }
                      className="h-9 text-left font-mono text-xs font-black"
                      dir="ltr"
                    />
                  </div>

                  <div className="space-y-1 lg:col-span-4">
                    <label className="text-[11px] font-black text-foreground">الخزينة المتوافقة مع العملة</label>
                    <select
                      value={line.treasury_id}
                      onChange={(event) => handleTreasuryChange(line, event.target.value)}
                      className="h-9 w-full rounded-lg border border-input bg-background px-2 text-xs font-bold"
                    >
                      <option value="">اختر الخزينة</option>
                      {compatibleTreasuries.map((treasury) => (
                        <option key={treasury.id} value={treasury.id}>
                          {treasury.name_ar} ({treasury.currency}) — الرصيد: {Number(treasury.balance || 0).toLocaleString("en-US")}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/30 p-3">
            <span className="text-xs font-black text-foreground">إجمالي المجموعة حسب العملة:</span>
            {totalsByCurrency.length > 0 ? (
              totalsByCurrency.map(([currency, amount]) => (
                <span key={currency} className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-black tabular-nums">
                  {amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
                </span>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">لم يتم إدخال مبالغ بعد</span>
            )}
          </div>

          {expenseAccounts.length === 0 && (
            <p className="text-xs font-bold text-rose-600">
              لا توجد حسابات مصروفات نشطة من المستوى الرابع. أضف حساب المصروفات من دليل الحسابات أولاً.
            </p>
          )}
          {activeTreasuries.length === 0 && (
            <p className="text-xs font-bold text-rose-600">
              لا توجد خزائن نشطة يمكن الترحيل إليها.
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/30 px-5 py-3.5">
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            إغلاق
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saving || expenseAccounts.length === 0 || activeTreasuries.length === 0 || hasTreasuryMismatch || lines.length === 0}
            className="gap-2 rounded-xl bg-emerald-600 text-xs font-black text-white hover:bg-emerald-700"
          >
            <Printer className="h-4 w-4" />
            حفظ وترحيل وطباعة المجموعة
          </Button>
        </div>
      </div>
    </div>
  );
}
