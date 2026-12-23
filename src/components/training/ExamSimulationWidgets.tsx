import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Flame,
  Minus,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  ShoppingCart,
  Ticket,
  UserPlus,
  Utensils,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SimulationTask } from "@/shared/data/trainingExamsData";

interface WidgetProps {
  task: SimulationTask;
  isAr: boolean;
  onSubmitTask: (submission: Record<string, any>) => void;
}

const POS_MENU_ITEMS = [
  { id: "burger", nameAr: "برجر مشوي كلاسيك", nameEn: "Classic Grilled Burger", price: 8 },
  { id: "pizza", nameAr: "بيتزا مارجريتا", nameEn: "Margherita Pizza", price: 12 },
  { id: "fries", nameAr: "بطاطس مقلية مقرمشة", nameEn: "Crispy Fries", price: 4 },
  { id: "mango", nameAr: "عصير مانجو طازج", nameEn: "Fresh Mango Juice", price: 3.5 },
];

const CAPTAIN_MENU_ITEMS = [
  { id: "shawarma", nameAr: "شاورما عربي", nameEn: "Arabic Shawarma", price: 7 },
  { id: "mixed_grill", nameAr: "مشويات مشكلة", nameEn: "Mixed Grill Platter", price: 18 },
  { id: "caesar", nameAr: "سلطة سيزر", nameEn: "Caesar Salad", price: 6 },
  { id: "water", nameAr: "ماء معدني", nameEn: "Mineral Water", price: 1.5 },
];

const CAPTAIN_TABLES = [
  { id: "T1", seats: 2, status: "occupied" as const },
  { id: "T2", seats: 4, status: "occupied" as const },
  { id: "T4", seats: 2, status: "available" as const },
  { id: "T6", seats: 4, status: "available" as const },
  { id: "T8", seats: 6, status: "available" as const },
  { id: "T9", seats: 4, status: "available" as const },
];

const PERMISSION_LABELS: Record<string, { ar: string; en: string }> = {
  pos: { ar: "نقطة البيع (POS) الكاشير", en: "Restaurant POS Screen" },
  restaurant_open_shift: { ar: "فتح وردية جديدة (المطعم)", en: "Open New Restaurant Shift" },
  restaurant_open_shifts_box: {
    ar: "مربع الورديات المفتوحة (المطعم)",
    en: "Restaurant Open Shifts Box",
  },
  pos_void_items: { ar: "إلغاء أصناف أو فواتير من الكاشير", en: "Void Items / Invoices" },
  page_developer: { ar: "خيارات المطور والنسخ الاحتياطي", en: "Developer & Backup Options" },
  captain: { ar: "طلبات الصالة (Captain)", en: "Floor Captain Orders" },
  page_restaurant_quality: { ar: "تقارير الرقابة والجودة", en: "Quality Control Reports" },
  accounting_lock_period: { ar: "قفل الفترات المالية", en: "Lock Financial Periods" },
  delete_park_shifts: { ar: "حذف ورديات الحديقة", en: "Delete Park Shifts" },
};

const LEDGER_ACCOUNTS = [
  { id: "main_treasury", ar: "1101 - الخزينة الرئيسية", en: "1101 - Main Treasury" },
  { id: "bank_account", ar: "1102 - البنك التجاري", en: "1102 - Commercial Bank" },
  { id: "raw_inventory", ar: "1201 - مخزون الخامات", en: "1201 - Raw Materials Inventory" },
  { id: "mall_rent_revenue", ar: "4201 - إيرادات إيجارات المول", en: "4201 - Mall Rent Revenue" },
  { id: "utilities_expense", ar: "5104 - مصروفات الكهرباء والمرافق", en: "5104 - Utilities & Electricity Expense" },
  { id: "payroll_expense", ar: "5101 - مصروف الرواتب والأجور", en: "5101 - Payroll Expense" },
];

export const ExamSimulationWidget: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  switch (task.widgetType) {
    case "manager_user_tier":
      return <ManagerUserTierSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "manager_permissions_matrix":
      return <ManagerPermissionsSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "manager_shift_audit":
      return <ManagerShiftAuditSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "pos_shift_gate":
      return <PosShiftGateSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "pos_order_checkout":
      return <PosOrderCheckoutSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "park_tickets_pos":
      return <ParkTicketsPosSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "cashier_handover":
      return <CashierHandoverSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "captain_floor_order":
      return <CaptainFloorOrderSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "captain_ready_transfer":
      return <CaptainReadyTransferSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "accountant_voucher":
      return <AccountantVoucherSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "accountant_journal":
      return <AccountantJournalSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "accountant_trial_balance":
      return <AccountantTrialBalanceSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "kitchen_kds_queue":
      return <KitchenKdsQueueSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "kitchen_recipe_allergen":
      return <KitchenRecipeAllergenSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "inventory_stock_reorder":
      return <InventoryStockReorderSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "inventory_transfer":
      return <InventoryTransferSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    case "inventory_purchase_waste":
      return <InventoryPurchaseWasteSim key={task.id} task={task} isAr={isAr} onSubmitTask={onSubmitTask} />;
    default:
      return null;
  }
};

/* ---------------- 1. MANAGER SIMULATIONS ---------------- */

const ManagerUserTierSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("Resto@2026");
  const [tierId, setTierId] = useState("");

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5 border-b border-border pb-3">
        <UserPlus size={18} className="text-primary" />
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? "نموذج إنشاء حساب مستخدم وتعيين طبقة الصلاحية" : "Create Staff User & Assign Permission Tier"}
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "الاسم الكامل للموظف" : "Employee Full Name"}
          </label>
          <Input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder={isAr ? "مثال: كريم منصور" : "e.g. Kareem Mansour"}
            className="h-10 rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "اسم المستخدم (لتسجيل الدخول)" : "Login Username"}
          </label>
          <Input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="kareem.pos"
            dir="ltr"
            className="h-10 rounded-lg font-mono text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "طبقة الصلاحية الجاهزة *" : "Ready Permission Tier *"}
          </label>
          <select
            value={tierId}
            onChange={(e) => setTierId(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">{isAr ? "-- اختر طبقة الصلاحية --" : "-- Select Tier --"}</option>
            <option value="super_admin">{isAr ? "المدير العام (Super Admin)" : "General Manager (Super Admin)"}</option>
            <option value="cashier">{isAr ? "كاشير نقطة بيع (Cashier)" : "POS Cashier (Cashier)"}</option>
            <option value="captain">{isAr ? "كابتن صالة (Captain)" : "Floor Captain (Captain)"}</option>
            <option value="accountant">{isAr ? "محاسب مالي (Accountant)" : "Accountant"}</option>
            <option value="kitchen">{isAr ? "شيف مطبخ وفرن (Kitchen)" : "Kitchen / Oven"}</option>
            <option value="inventory_keeper">{isAr ? "أمين مخزن (Inventory)" : "Inventory Keeper"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "كلمة المرور الابتدائية" : "Initial Password"}
          </label>
          <Input
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            dir="ltr"
            className="h-10 rounded-lg font-mono text-sm"
          />
        </div>
      </div>

      <div className="flex items-center justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() => onSubmitTask({ fullName, username, password, tierId })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "حفظ المستخدم وتفعيل الطبقة" : "Save User & Apply Tier"}</span>
        </Button>
      </div>
    </div>
  );
};

const ManagerPermissionsSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const initialFlags = (task.config.initialFlags || {}) as Record<string, boolean>;
  const [flags, setFlags] = useState<Record<string, boolean>>({ ...initialFlags });

  const toggleFlag = (key: string) => {
    setFlags((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={18} className="text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            {isAr ? task.config.tierLabelAr : task.config.tierLabelEn}
          </h3>
        </div>
        <span className="text-xs text-muted-foreground">
          {isAr ? "استوديو طبقات الصلاحيات" : "Permission Tiers Studio"}
        </span>
      </div>

      <div className="divide-y divide-border rounded-xl border border-border overflow-hidden">
        {Object.keys(initialFlags).map((key) => {
          const enabled = Boolean(flags[key]);
          const label = PERMISSION_LABELS[key] || { ar: key, en: key };
          return (
            <div
              key={key}
              className="flex items-center justify-between gap-4 px-4 py-3 bg-card hover:bg-muted/30 transition-colors"
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{isAr ? label.ar : label.en}</p>
                <p className="text-xs font-mono text-muted-foreground">{key}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                onClick={() => toggleFlag(key)}
                className={cn(
                  "px-3.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer whitespace-nowrap shrink-0",
                  enabled
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-muted text-muted-foreground border-border hover:text-foreground",
                )}
              >
                {enabled ? (isAr ? "مفعّل ✓" : "Enabled ✓") : isAr ? "مغلق ✕" : "Disabled ✕"}
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-end pt-2">
        <Button
          type="button"
          onClick={() => onSubmitTask({ flags })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "حفظ التعديلات في الطبقة" : "Save Tier Changes"}</span>
        </Button>
      </div>
    </div>
  );
};

const ManagerShiftAuditSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const cfg = task.config;
  const [variance, setVariance] = useState("");
  const [decision, setDecision] = useState("");
  const [note, setNote] = useState("");

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? `تدقيق وردية الكاشير #${cfg.shiftCode}` : `Cashier Shift Audit #${cfg.shiftCode}`}
        </h3>
        <span className="text-xs text-muted-foreground">{cfg.cashierName}</span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "الرصيد الافتتاحي" : "Opening Cash"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1">${cfg.openingCash}</div>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "المبيعات النقدية" : "Cash Sales"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            +${cfg.cashSales}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "المصروفات النقدية" : "Cash Payouts"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1 text-rose-600 dark:text-rose-400">
            -${cfg.cashPayouts}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "الجرد الفعلي بالدرج" : "Actual Drawer Count"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1 text-primary">
            ${cfg.actualCounted}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "الفرق المحسوب (الفعلي - المتوقع) بالدولار" : "Calculated Variance (Actual - Expected) $"}
          </label>
          <Input
            type="number"
            value={variance}
            onChange={(e) => setVariance(e.target.value)}
            placeholder="0"
            dir="ltr"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "قرار التدقيق الإداري" : "Supervisory Audit Decision"}
          </label>
          <select
            value={decision}
            onChange={(e) => setDecision(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          >
            <option value="">{isAr ? "-- اختر الإجراء --" : "-- Select Action --"}</option>
            <option value="approve">{isAr ? "اعتماد وإغلاق الوردية (مطابق)" : "Approve & Close Shift (Matched)"}</option>
            <option value="flag_variance">
              {isAr ? "تسجيل عجز وإرسال للتحقيق المالي" : "Flag Shortage Variance for Investigation"}
            </option>
            <option value="delete_shift">{isAr ? "حذف الوردية نهائياً" : "Delete Shift Permanently"}</option>
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-foreground">
          {isAr ? "ملاحظة التدقيق الرقابية" : "Supervisory Audit Note"}
        </label>
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={isAr ? "اكتب ملاحظة المطابقة أو سبب العجز..." : "Enter reconciliation or variance note..."}
          className="h-10 rounded-lg"
        />
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() => onSubmitTask({ variance: variance === "" ? NaN : Number(variance), decision, note })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "اعتماد قرار التدقيق" : "Submit Audit Decision"}</span>
        </Button>
      </div>
    </div>
  );
};

/* ---------------- 2. CASHIER SIMULATIONS ---------------- */

const PosShiftGateSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [shiftName, setShiftName] = useState("");
  const [currency, setCurrency] = useState("SSP");
  const [openingBalance, setOpeningBalance] = useState("");

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2.5 border-b border-border pb-3">
        <DollarSign size={18} className="text-primary" />
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? "بوابة فتح وردية نقطة البيع (POS)" : "POS Shift Opening Gate"}
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "اسم الوردية" : "Shift Name"}
          </label>
          <Input
            value={shiftName}
            onChange={(e) => setShiftName(e.target.value)}
            placeholder={isAr ? "الوردية الصباحية" : "Morning Shift"}
            className="h-10 rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "عملة الدرج" : "Drawer Currency"}
          </label>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm font-mono text-foreground"
          >
            <option value="USD">USD — دولار أمريكي</option>
            <option value="SSP">SSP — جنيه جنوب سوداني</option>
            <option value="EGP">EGP — جنيه مصري</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "الرصيد الافتتاحي بالدرج" : "Opening Float"}
          </label>
          <Input
            type="number"
            value={openingBalance}
            onChange={(e) => setOpeningBalance(e.target.value)}
            placeholder="0.00"
            dir="ltr"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() =>
            onSubmitTask({
              shiftName,
              currency,
              openingBalance: openingBalance === "" ? NaN : Number(openingBalance),
            })
          }
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "فتح الوردية وبدء البيع" : "Open Shift & Launch POS"}</span>
        </Button>
      </div>
    </div>
  );
};

const PosOrderCheckoutSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [orderType, setOrderType] = useState("dine_in");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [discountPercent, setDiscountPercent] = useState(0);
  const [note, setNote] = useState("");

  const adjustQty = (id: string, delta: number) => {
    setCart((prev) => {
      const next = Math.max(0, (prev[id] || 0) + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  };

  const subtotal = POS_MENU_ITEMS.reduce((acc, item) => acc + (cart[item.id] || 0) * item.price, 0);
  const discountValue = (subtotal * Math.min(100, Math.max(0, discountPercent))) / 100;
  const total = Math.max(0, subtotal - discountValue);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <ShoppingCart size={18} className="text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            {isAr ? "شاشة نقطة بيع المطعم (POS)" : "Restaurant POS Terminal"}
          </h3>
        </div>
        <span className="text-xs font-mono tabular-nums text-muted-foreground">
          {isAr ? `الإجمالي: $${total.toFixed(2)}` : `Total: $${total.toFixed(2)}`}
        </span>
      </div>

      {/* Menu grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {POS_MENU_ITEMS.map((item) => {
          const qty = cart[item.id] || 0;
          return (
            <div
              key={item.id}
              className={cn(
                "flex items-center justify-between gap-3 rounded-xl border p-3 transition",
                qty > 0 ? "border-primary bg-primary/5" : "border-border bg-card",
              )}
            >
              <div>
                <div className="text-sm font-bold text-foreground">
                  {isAr ? item.nameAr : item.nameEn}
                </div>
                <div className="text-xs font-mono tabular-nums text-muted-foreground">
                  ${item.price.toFixed(2)}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjustQty(item.id, -1)}
                  className="h-8 w-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted cursor-pointer"
                  aria-label="decrease"
                >
                  <Minus size={14} />
                </button>
                <span className="w-7 text-center text-sm font-bold font-mono tabular-nums">{qty}</span>
                <button
                  type="button"
                  onClick={() => adjustQty(item.id, 1)}
                  className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center hover:bg-primary/90 cursor-pointer"
                  aria-label="increase"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "نوع الطلب" : "Order Type"}</label>
          <select
            value={orderType}
            onChange={(e) => setOrderType(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          >
            <option value="dine_in">{isAr ? "صالة (Dine-in)" : "Dine-in"}</option>
            <option value="takeaway">{isAr ? "تيك أواي (Takeaway)" : "Takeaway"}</option>
            <option value="delivery">{isAr ? "توصيل (Delivery)" : "Delivery"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "طريقة الدفع" : "Payment Method"}</label>
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          >
            <option value="cash">{isAr ? "نقدي (Cash)" : "Cash"}</option>
            <option value="card">{isAr ? "بطاقة بنكية (Card)" : "Bank Card"}</option>
            <option value="wallet">{isAr ? "محفظة إلكترونية (Wallet)" : "Mobile Wallet"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الخصم (%)" : "Discount (%)"}</label>
          <Input
            type="number"
            min={0}
            max={50}
            value={discountPercent}
            onChange={(e) => setDiscountPercent(Number(e.target.value) || 0)}
            dir="ltr"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-foreground">{isAr ? "ملاحظة الطلب" : "Order Note"}</label>
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={isAr ? "مثال: بدون بصل..." : "e.g. no onion..."}
          className="h-10 rounded-lg"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border">
        <div className="text-xs text-muted-foreground font-mono tabular-nums">
          {isAr
            ? `الفرعي $${subtotal.toFixed(2)} · الخصم -$${discountValue.toFixed(2)} · الصافي $${total.toFixed(2)}`
            : `Subtotal $${subtotal.toFixed(2)} · Discount -$${discountValue.toFixed(2)} · Net $${total.toFixed(2)}`}
        </div>
        <Button
          type="button"
          onClick={() => onSubmitTask({ cart, orderType, paymentMethod, discountPercent, note })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <Receipt size={16} />
          <span>{isAr ? "إتمام الطلب وإصدار الفاتورة" : "Complete Order & Issue Invoice"}</span>
        </Button>
      </div>
    </div>
  );
};

const ParkTicketsPosSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [tickets, setTickets] = useState({ adult: 0, child: 0, vip: 0 });
  const [paymentMethod, setPaymentMethod] = useState("cash");

  const types = [
    { key: "adult" as const, ar: "تذكرة كبار", en: "Adult Ticket", price: 10 },
    { key: "child" as const, ar: "تذكرة أطفال", en: "Child Ticket", price: 5 },
    { key: "vip" as const, ar: "تذكرة VIP ألعاب شاملة", en: "VIP All-Access Ticket", price: 20 },
  ];

  const total = tickets.adult * 10 + tickets.child * 5 + tickets.vip * 20;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Ticket size={18} className="text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            {isAr ? "نقطة بيع تذاكر الحديقة" : "Park Tickets POS"}
          </h3>
        </div>
        <span className="text-sm font-bold font-mono tabular-nums text-primary">${total.toFixed(2)}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {types.map((t) => (
          <div key={t.key} className="rounded-xl border border-border bg-card p-3.5 space-y-3">
            <div>
              <div className="text-sm font-bold text-foreground">{isAr ? t.ar : t.en}</div>
              <div className="text-xs font-mono tabular-nums text-muted-foreground">${t.price}</div>
            </div>
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setTickets((p) => ({ ...p, [t.key]: Math.max(0, p[t.key] - 1) }))}
                className="h-8 w-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted cursor-pointer"
              >
                <Minus size={14} />
              </button>
              <span className="text-base font-bold font-mono tabular-nums">{tickets[t.key]}</span>
              <button
                type="button"
                onClick={() => setTickets((p) => ({ ...p, [t.key]: p[t.key] + 1 }))}
                className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center cursor-pointer"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
        <div className="flex items-center gap-2">
          {[
            { id: "cash", ar: "نقدي", en: "Cash", icon: Wallet },
            { id: "card", ar: "بطاقة بنكية", en: "Card", icon: CreditCard },
          ].map((m) => {
            const Icon = m.icon;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setPaymentMethod(m.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-bold border cursor-pointer transition",
                  paymentMethod === m.id
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-card text-foreground border-border hover:bg-muted",
                )}
              >
                <Icon size={14} />
                <span>{isAr ? m.ar : m.en}</span>
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          onClick={() => onSubmitTask({ tickets, paymentMethod })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <Ticket size={16} />
          <span>{isAr ? "إصدار التذاكر" : "Issue Tickets"}</span>
        </Button>
      </div>
    </div>
  );
};

const CashierHandoverSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const cfg = task.config;
  const [handoverCash, setHandoverCash] = useState("");
  const [action, setAction] = useState("");

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 border-b border-border pb-3">
        <Wallet size={18} className="text-primary" />
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? "شاشة خزينة الكاشير وتسليم الوردية" : "Cashier Treasury & Shift Handover"}
        </h3>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "الرصيد الافتتاحي" : "Opening Float"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1">${cfg.openingCash}</div>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "مبيعات نقدية" : "Cash Sales"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1 text-emerald-600 dark:text-emerald-400">
            ${cfg.cashSales}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-muted/30 p-3">
          <div className="text-xs text-muted-foreground">{isAr ? "مبيعات بالبطاقة" : "Card Sales"}</div>
          <div className="text-base font-bold font-mono tabular-nums mt-1">${cfg.cardSales}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "صافي النقدية بالدرج للتسليم ($)" : "Physical Cash to Hand Over ($)"}
          </label>
          <Input
            type="number"
            value={handoverCash}
            onChange={(e) => setHandoverCash(e.target.value)}
            dir="ltr"
            placeholder="0"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "إجراء نهاية الوردية" : "End-of-Shift Action"}
          </label>
          <select
            value={action}
            onChange={(e) => setAction(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
          >
            <option value="">{isAr ? "-- اختر الإجراء --" : "-- Select Action --"}</option>
            <option value="handover_to_supervisor">
              {isAr ? "تسليم العهدة للمشرف / المدير للإغلاق الرسمي" : "Hand Over Drawer to Supervisor for Closing"}
            </option>
            <option value="force_close_self">
              {isAr ? "إغلاق إداري نهائي وترحيل للخزينة العامة مباشرة" : "Force Final Accounting Close Myself"}
            </option>
            <option value="leave_open">{isAr ? "ترك الوردية مفتوحة لليوم التالي" : "Leave Shift Open Overnight"}</option>
          </select>
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() =>
            onSubmitTask({
              handoverCash: handoverCash === "" ? NaN : Number(handoverCash),
              action,
            })
          }
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "تأكيد تسليم العهدة" : "Confirm Handover"}</span>
        </Button>
      </div>
    </div>
  );
};

/* ---------------- 3. CAPTAIN SIMULATIONS ---------------- */

const CaptainFloorOrderSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [tableId, setTableId] = useState("");
  const [guests, setGuests] = useState(2);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [note, setNote] = useState("");

  const adjust = (id: string, delta: number) => {
    setCart((prev) => {
      const next = Math.max(0, (prev[id] || 0) + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[id];
      else copy[id] = next;
      return copy;
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <Utensils size={18} className="text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            {isAr ? "خريطة طاولات الصالة وإرسال الطلب للمطبخ" : "Dining Hall Table Map & Kitchen Dispatch"}
          </h3>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground">{isAr ? "الضيوف:" : "Guests:"}</label>
          <Input
            type="number"
            min={1}
            max={12}
            value={guests}
            onChange={(e) => setGuests(Number(e.target.value) || 1)}
            className="h-8 w-16 text-center font-mono tabular-nums rounded-lg"
          />
        </div>
      </div>

      {/* Interactive floor tables */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
        {CAPTAIN_TABLES.map((t) => {
          const isOccupied = t.status === "occupied";
          const selected = tableId === t.id;
          return (
            <button
              key={t.id}
              type="button"
              disabled={isOccupied}
              onClick={() => setTableId(t.id)}
              className={cn(
                "rounded-xl border p-2.5 text-center transition cursor-pointer",
                isOccupied && "opacity-45 cursor-not-allowed bg-muted/40 border-border",
                !isOccupied && selected && "bg-primary text-primary-foreground border-primary shadow-xs",
                !isOccupied && !selected && "bg-card border-border hover:border-primary/50",
              )}
            >
              <div className="text-sm font-bold font-mono">{t.id}</div>
              <div className="text-[11px] opacity-80">
                {isOccupied ? (isAr ? "مشغولة" : "Busy") : isAr ? "متاحة" : "Free"}
              </div>
            </button>
          );
        })}
      </div>

      {/* Captain Menu */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {CAPTAIN_MENU_ITEMS.map((item) => {
          const qty = cart[item.id] || 0;
          return (
            <div
              key={item.id}
              className={cn(
                "flex items-center justify-between rounded-xl border p-3",
                qty > 0 ? "border-primary bg-primary/5" : "border-border bg-card",
              )}
            >
              <span className="text-sm font-semibold text-foreground">{isAr ? item.nameAr : item.nameEn}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => adjust(item.id, -1)}
                  className="h-8 w-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted cursor-pointer"
                >
                  <Minus size={14} />
                </button>
                <span className="w-6 text-center text-sm font-bold font-mono tabular-nums">{qty}</span>
                <button
                  type="button"
                  onClick={() => adjust(item.id, 1)}
                  className="h-8 w-8 rounded-lg bg-primary text-primary-foreground flex items-center justify-center cursor-pointer"
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-foreground">
          {isAr ? "ملاحظات المطبخ / تحذيرات الحساسية" : "Kitchen / Allergy Notes"}
        </label>
        <Input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={isAr ? "مثال: بدون شطة أو تحذير حساسية..." : "e.g. no chili or allergy alert..."}
          className="h-10 rounded-lg"
        />
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() => onSubmitTask({ tableId, guests, cart, note })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <Flame size={16} />
          <span>{isAr ? "إرسال الطلب للمطبخ" : "Send Order to Kitchen"}</span>
        </Button>
      </div>
    </div>
  );
};

const CaptainReadyTransferSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const isTransfer = task.config.mode === "transfer_table";
  const [markedServed, setMarkedServed] = useState(false);
  const [sentToCashier, setSentToCashier] = useState(false);
  const [fromTable, setFromTable] = useState("");
  const [toTable, setToTable] = useState("");

  if (isTransfer) {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <ArrowLeftRight size={18} className="text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            {isAr ? "نقل طلب طاولة مشغولة إلى طاولة متاحة" : "Transfer Occupied Table Order"}
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              {isAr ? "الطاولة المصدر (مشغولة)" : "Source Table (Occupied)"}
            </label>
            <select
              value={fromTable}
              onChange={(e) => setFromTable(e.target.value)}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="">{isAr ? "-- اختر الطاولة --" : "-- Select --"}</option>
              <option value="T1">T1 — {isAr ? "مشغولة (2 ضيوف)" : "Occupied (2 guests)"}</option>
              <option value="T2">T2 — {isAr ? "مشغولة (4 ضيوف)" : "Occupied (4 guests)"}</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              {isAr ? "الطاولة الوجهة (متاحة)" : "Destination Table (Available)"}
            </label>
            <select
              value={toTable}
              onChange={(e) => setToTable(e.target.value)}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="">{isAr ? "-- اختر الطاولة --" : "-- Select --"}</option>
              <option value="T4">T4 — {isAr ? "متاحة (2 مقاعد)" : "Available (2 seats)"}</option>
              <option value="T8">T8 — {isAr ? "متاحة عائلية (6 مقاعد)" : "Available Family (6 seats)"}</option>
            </select>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-border">
          <Button
            type="button"
            onClick={() => onSubmitTask({ fromTable, toTable })}
            className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
          >
            <ArrowLeftRight size={16} />
            <span>{isAr ? "تنفيذ نقل الطاولة" : "Execute Table Transfer"}</span>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/8 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-foreground">
            {isAr ? `إشعار المطبخ: طلب الطاولة ${task.config.targetTable} جاهز للتقديم` : `Kitchen Alert: Table ${task.config.targetTable} Ready`}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5">
            {isAr ? "2x مشويات مشكلة · 2x عصير طازج · الإجمالي $43.00" : "2x Mixed Grill · 2x Fresh Juice · Total $43.00"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => setMarkedServed(true)}
          className={cn(
            "h-12 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition",
            markedServed
              ? "bg-emerald-600 text-white border-emerald-600"
              : "bg-card text-foreground border-border hover:border-primary/50",
          )}
        >
          <CheckCircle2 size={16} />
          <span>{markedServed ? (isAr ? "1. تم التقديم للضيف ✓" : "1. Served to Guest ✓") : isAr ? "1. تأكيد التقديم للضيف" : "1. Confirm Delivery"}</span>
        </button>

        <button
          type="button"
          onClick={() => setSentToCashier(true)}
          className={cn(
            "h-12 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition",
            sentToCashier
              ? "bg-primary text-primary-foreground border-primary"
              : "bg-card text-foreground border-border hover:border-primary/50",
          )}
        >
          <Receipt size={16} />
          <span>{sentToCashier ? (isAr ? "2. تم تحويل الحساب للكاشير ✓" : "2. Sent to Cashier ✓") : isAr ? "2. تحويل الحساب للكاشير" : "2. Send Bill to Cashier"}</span>
        </button>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() => onSubmitTask({ markedServed, sentToCashier })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "تأكيد إنهاء المهمة" : "Confirm Task Completion"}</span>
        </Button>
      </div>
    </div>
  );
};

/* ---------------- 4. ACCOUNTANT SIMULATIONS ---------------- */

const AccountantVoucherSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [voucherType, setVoucherType] = useState("receipt");
  const [treasury, setTreasury] = useState("main_treasury");
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? "إصدار سند مالي (قبض / صرف)" : "Financial Voucher Entry (Receipt / Payment)"}
        </h3>
        <div className="inline-flex rounded-lg border border-border p-0.5 bg-muted/40">
          {[
            { id: "receipt", ar: "سند قبض", en: "Receipt" },
            { id: "payment", ar: "سند صرف", en: "Payment" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setVoucherType(opt.id)}
              className={cn(
                "px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition",
                voucherType === opt.id
                  ? "bg-card text-primary shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {isAr ? opt.ar : opt.en}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الخزينة / البنك" : "Treasury / Bank"}</label>
          <select
            value={treasury}
            onChange={(e) => setTreasury(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="main_treasury">{isAr ? "الخزينة الرئيسية" : "Main Treasury"}</option>
            <option value="bank_account">{isAr ? "البنك التجاري" : "Commercial Bank"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الحساب المقابل" : "Counter Ledger Account"}</label>
          <select
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="">{isAr ? "-- اختر الحساب --" : "-- Select Account --"}</option>
            {LEDGER_ACCOUNTS.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {isAr ? acc.ar : acc.en}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "المبلغ ($)" : "Amount ($)"}</label>
          <Input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            dir="ltr"
            placeholder="0.00"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "البيان / الوصف" : "Description / Memo"}</label>
          <Input
            value={memo}
            onChange={(e) => setMemo(e.target.value)}
            placeholder={isAr ? "اكتب بيان السند..." : "Enter voucher description..."}
            className="h-10 rounded-lg"
          />
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() =>
            onSubmitTask({
              voucherType,
              treasury,
              account,
              amount: amount === "" ? NaN : Number(amount),
              memo,
            })
          }
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "حفظ وترحيل السند" : "Post Financial Voucher"}</span>
        </Button>
      </div>
    </div>
  );
};

const AccountantJournalSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const [lines, setLines] = useState<Array<{ account: string; debit: number; credit: number }>>(
    () =>
      (task.config.initialLines || []).map((l: any) => ({
        account: String(l.account || ""),
        debit: Number(l.debit || 0),
        credit: Number(l.credit || 0),
      })),
  );

  const totalDebit = lines.reduce((sum, l) => sum + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((sum, l) => sum + (Number(l.credit) || 0), 0);
  const diff = totalDebit - totalCredit;
  const isBalanced = totalDebit > 0 && Math.abs(diff) < 0.01;

  const updateLine = (idx: number, patch: Partial<{ account: string; debit: number; credit: number }>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? "إنشاء وترحيل قيد يومية مزدوج" : "Double-Entry Journal Builder"}
        </h3>
        <div
          className={cn(
            "text-xs font-bold font-mono tabular-nums",
            isBalanced ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400",
          )}
        >
          {isAr
            ? `المدين: $${totalDebit} · الدائن: $${totalCredit} · الفرق: $${diff}`
            : `Debit: $${totalDebit} · Credit: $${totalCredit} · Diff: $${diff}`}
        </div>
      </div>

      <div className="space-y-2.5">
        {lines.map((line, idx) => (
          <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center rounded-xl border border-border bg-card p-3">
            <div className="sm:col-span-6">
              <label className="text-[11px] text-muted-foreground block mb-1">{isAr ? "الحساب" : "Account"}</label>
              <select
                value={line.account}
                onChange={(e) => updateLine(idx, { account: e.target.value })}
                className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs"
              >
                {LEDGER_ACCOUNTS.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {isAr ? acc.ar : acc.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-3">
              <label className="text-[11px] text-muted-foreground block mb-1">{isAr ? "مدين ($)" : "Debit ($)"}</label>
              <Input
                type="number"
                value={line.debit}
                onChange={(e) => updateLine(idx, { debit: Number(e.target.value) || 0 })}
                dir="ltr"
                className="h-9 font-mono tabular-nums text-xs rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="text-[11px] text-muted-foreground block mb-1">{isAr ? "دائن ($)" : "Credit ($)"}</label>
              <Input
                type="number"
                value={line.credit}
                onChange={(e) => updateLine(idx, { credit: Number(e.target.value) || 0 })}
                dir="ltr"
                className="h-9 font-mono tabular-nums text-xs rounded-lg"
              />
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-border">
        <span className="text-xs font-semibold text-muted-foreground">
          {isBalanced
            ? isAr
              ? "حالة القيد: متوازن وجاهز للترحيل"
              : "Status: Balanced and ready to post"
            : isAr
              ? "تنبيه: القيد غير متوازن بعد"
              : "Warning: Journal is currently out of balance"}
        </span>
        <Button
          type="button"
          onClick={() => onSubmitTask({ lines })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "ترحيل قيد اليومية" : "Post Journal Entry"}</span>
        </Button>
      </div>
    </div>
  );
};

const AccountantTrialBalanceSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const rows = (task.config.rows || []) as Array<{
    code: string;
    nameAr: string;
    nameEn: string;
    debit: number;
    credit: number;
  }>;
  const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0);

  const [isBalanced, setIsBalanced] = useState<boolean | null>(null);
  const [selectedAccountCode, setSelectedAccountCode] = useState("");

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 border-b border-border text-muted-foreground">
            <tr>
              <th className="py-2.5 px-3 text-start">{isAr ? "الكود" : "Code"}</th>
              <th className="py-2.5 px-3 text-start">{isAr ? "الحساب" : "Account"}</th>
              <th className="py-2.5 px-3 text-end">{isAr ? "مدين ($)" : "Debit ($)"}</th>
              <th className="py-2.5 px-3 text-end">{isAr ? "دائن ($)" : "Credit ($)"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr
                key={r.code}
                onClick={() => setSelectedAccountCode(r.code)}
                className={cn(
                  "cursor-pointer transition-colors",
                  selectedAccountCode === r.code ? "bg-primary/10" : "hover:bg-muted/30",
                )}
              >
                <td className="py-2.5 px-3 font-mono font-bold">{r.code}</td>
                <td className="py-2.5 px-3 font-semibold">{isAr ? r.nameAr : r.nameEn}</td>
                <td className="py-2.5 px-3 text-end font-mono tabular-nums">{r.debit.toLocaleString()}</td>
                <td className="py-2.5 px-3 text-end font-mono tabular-nums">{r.credit.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-muted/40 border-t border-border font-bold">
            <tr>
              <td colSpan={2} className="py-2.5 px-3">{isAr ? "الإجمالي" : "Totals"}</td>
              <td className="py-2.5 px-3 text-end font-mono tabular-nums">{totalDebit.toLocaleString()}</td>
              <td className="py-2.5 px-3 text-end font-mono tabular-nums">{totalCredit.toLocaleString()}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold">{isAr ? "حالة الميزان:" : "Balance Status:"}</span>
          <button
            type="button"
            onClick={() => setIsBalanced(true)}
            className={cn(
              "h-8 px-3 rounded-lg text-xs font-bold border cursor-pointer",
              isBalanced === true ? "bg-emerald-600 text-white border-emerald-600" : "bg-card border-border",
            )}
          >
            {isAr ? "متوازن" : "Balanced"}
          </button>
          <button
            type="button"
            onClick={() => setIsBalanced(false)}
            className={cn(
              "h-8 px-3 rounded-lg text-xs font-bold border cursor-pointer",
              isBalanced === false ? "bg-rose-600 text-white border-rose-600" : "bg-card border-border",
            )}
          >
            {isAr ? "غير متوازن" : "Unbalanced"}
          </button>
        </div>

        <Button
          type="button"
          onClick={() => onSubmitTask({ isBalanced, selectedAccountCode })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "اعتماد تقرير الميزان" : "Approve Trial Balance"}</span>
        </Button>
      </div>
    </div>
  );
};

/* ---------------- 5. KITCHEN (KDS) SIMULATIONS ---------------- */

const KitchenKdsQueueSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const tickets = (task.config.tickets || []) as Array<{
    id: string;
    table: string;
    waitMins: number;
    itemsAr: string;
    itemsEn: string;
    noteAr: string;
    noteEn: string;
    status: string;
  }>;

  const [statuses, setStatuses] = useState<Record<string, string>>(() =>
    Object.fromEntries(tickets.map((t) => [t.id, t.status])),
  );

  const advanceStatus = (id: string) => {
    setStatuses((prev) => {
      const cur = prev[id];
      if (cur === "new") return { ...prev, [id]: "preparing" };
      if (cur === "preparing") return { ...prev, [id]: "ready" };
      return { ...prev, [id]: "new" };
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {tickets.map((t) => {
          const st = statuses[t.id];
          return (
            <div
              key={t.id}
              className={cn(
                "rounded-xl border p-3.5 space-y-3 bg-card",
                st === "ready"
                  ? "border-emerald-500/50 bg-emerald-500/5"
                  : st === "preparing"
                    ? "border-amber-500/50 bg-amber-500/5"
                    : "border-border",
              )}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-foreground">
                  #{t.id} · {t.table}
                </span>
                <span className="font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
                  {t.waitMins}m
                </span>
              </div>
              <div className="text-sm font-bold text-foreground">{isAr ? t.itemsAr : t.itemsEn}</div>
              <div className="text-xs text-muted-foreground">{isAr ? t.noteAr : t.noteEn}</div>
              <button
                type="button"
                onClick={() => advanceStatus(t.id)}
                className={cn(
                  "w-full h-9 rounded-lg text-xs font-bold cursor-pointer transition border",
                  st === "ready"
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : st === "preparing"
                      ? "bg-amber-600 text-white border-amber-600"
                      : "bg-muted text-foreground border-border hover:bg-primary hover:text-primary-foreground",
                )}
              >
                {st === "new" && (isAr ? "بدء التحضير" : "Start Preparing")}
                {st === "preparing" && (isAr ? "تحديد: جاهز للتقديم" : "Mark Ready")}
                {st === "ready" && (isAr ? "جاهز للتقديم ✓ (اضغط للتراجع)" : "Ready ✓ (Click to Reset)")}
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() => onSubmitTask({ statuses })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "تأكيد تحديث شاشة المطبخ" : "Confirm KDS Queue Update"}</span>
        </Button>
      </div>
    </div>
  );
};

const KitchenRecipeAllergenSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const cfg = task.config;
  const [openedRecipe, setOpenedRecipe] = useState(false);
  const [weightGrams, setWeightGrams] = useState("");
  const [safetyAction, setSafetyAction] = useState("");

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-foreground">{isAr ? cfg.dishAr : cfg.dishEn}</div>
          <div className="text-xs text-rose-600 dark:text-rose-400 font-semibold mt-0.5">
            {isAr ? cfg.guestNoteAr : cfg.guestNoteEn}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => setOpenedRecipe(true)}
          className="h-9 px-3.5 rounded-lg text-xs font-bold cursor-pointer gap-1.5"
        >
          <BookOpen size={14} />
          <span>{isAr ? "عرض الوصفة والمكونات ومسببات الحساسية" : "Open Recipe & Allergens"}</span>
        </Button>
      </div>

      {openedRecipe && (
        <div className="rounded-xl border border-border bg-muted/25 p-4 space-y-3">
          <div className="text-xs font-bold text-foreground">
            {isAr ? "جدول المقادير المعيارية:" : "Standard Recipe Weights:"}
          </div>
          <div className="divide-y divide-border rounded-lg border border-border bg-card">
            {(cfg.ingredients || []).map((ing: any, i: number) => (
              <div key={i} className="flex items-center justify-between px-3 py-2 text-xs">
                <span className="font-semibold text-foreground">{isAr ? ing.nameAr : ing.nameEn}</span>
                <span className="font-mono font-bold tabular-nums text-primary">{ing.weight}</span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
            <AlertTriangle size={14} />
            <span>
              {isAr ? "مسببات الحساسية: " : "Allergens: "}
              {(isAr ? cfg.allergensAr : cfg.allergensEn).join(" · ")}
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "الوزن المعياري للمكون الرئيسي (بالجرام)" : "Key Ingredient Standard Weight (grams)"}
          </label>
          <Input
            type="number"
            value={weightGrams}
            onChange={(e) => setWeightGrams(e.target.value)}
            dir="ltr"
            placeholder="0"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">
            {isAr ? "قرار الشيف وسلامة الغذاء" : "Chef Safety Decision"}
          </label>
          <select
            value={safetyAction}
            onChange={(e) => setSafetyAction(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="">{isAr ? "-- اختر القرار --" : "-- Select Action --"}</option>
            <option value="proceed_standard">
              {isAr ? "متابعة التحضير المعياري بالوزن الدقيق" : "Proceed with Standard Recipe Build"}
            </option>
            <option value="hold_and_alert_captain">
              {isAr ? "إيقاف التحضير فوراً وتنبيه الكابتن (حساسية غذائية)" : "Hold Preparation & Alert Captain (Allergen Risk)"}
            </option>
          </select>
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() =>
            onSubmitTask({
              openedRecipe,
              weightGrams: weightGrams === "" ? NaN : Number(weightGrams),
              safetyAction,
            })
          }
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "تأكيد إجراء المطبخ" : "Confirm Kitchen Action"}</span>
        </Button>
      </div>
    </div>
  );
};

/* ---------------- 6. INVENTORY SIMULATIONS ---------------- */

const InventoryStockReorderSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const items = (task.config.items || []) as Array<{
    id: string;
    nameAr: string;
    nameEn: string;
    unit: string;
    qty: number;
    min: number;
  }>;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggle = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-xs">
          <thead className="bg-muted/50 border-b border-border text-muted-foreground">
            <tr>
              <th className="py-2.5 px-3 text-start">{isAr ? "تحديد" : "Pick"}</th>
              <th className="py-2.5 px-3 text-start">{isAr ? "الصنف المخزني" : "Raw Material"}</th>
              <th className="py-2.5 px-3 text-end">{isAr ? "الرصيد الحالي" : "Current Qty"}</th>
              <th className="py-2.5 px-3 text-end">{isAr ? "حد الطلب" : "Min Threshold"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((item) => {
              const checked = selectedIds.includes(item.id);
              const isLow = item.qty <= item.min;
              return (
                <tr
                  key={item.id}
                  onClick={() => toggle(item.id)}
                  className={cn(
                    "cursor-pointer transition-colors",
                    checked ? "bg-primary/10" : "hover:bg-muted/30",
                  )}
                >
                  <td className="py-2.5 px-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(item.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-4 w-4 rounded border-border"
                    />
                  </td>
                  <td className="py-2.5 px-3 font-semibold text-foreground">
                    {isAr ? item.nameAr : item.nameEn}
                  </td>
                  <td
                    className={cn(
                      "py-2.5 px-3 text-end font-mono font-bold tabular-nums",
                      isLow ? "text-rose-600 dark:text-rose-400" : "text-foreground",
                    )}
                  >
                    {item.qty} {item.unit}
                  </td>
                  <td className="py-2.5 px-3 text-end font-mono tabular-nums text-muted-foreground">
                    {item.min} {item.unit}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() => onSubmitTask({ selectedIds })}
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <Package size={16} />
          <span>{isAr ? "إنشاء طلب توريد للنواقص" : "Submit Reorder Request"}</span>
        </Button>
      </div>
    </div>
  );
};

const InventoryTransferSim: React.FC<WidgetProps> = ({ task, isAr, onSubmitTask }) => {
  const stock = (task.config.availableStock || {}) as Record<string, number>;
  const [fromWarehouse, setFromWarehouse] = useState("main_warehouse");
  const [toWarehouse, setToWarehouse] = useState("");
  const [itemId, setItemId] = useState("beef");
  const [qty, setQty] = useState("");

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2">
          <ArrowLeftRight size={18} className="text-primary" />
          <h3 className="text-sm font-bold text-foreground">
            {isAr ? "إذن تحويل مخزني بين المستودعات" : "Warehouse Stock Transfer Voucher"}
          </h3>
        </div>
        <span className="text-xs font-mono tabular-nums text-muted-foreground">
          {isAr ? `المتاح: ${stock[itemId] ?? 0} كجم` : `Available: ${stock[itemId] ?? 0} kg`}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "المستودع المصدر" : "Source Warehouse"}</label>
          <select
            value={fromWarehouse}
            onChange={(e) => setFromWarehouse(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="main_warehouse">{isAr ? "المستودع الرئيسي" : "Main Warehouse"}</option>
            <option value="kitchen_store">{isAr ? "مخزن المطبخ" : "Kitchen Store"}</option>
            <option value="park_store">{isAr ? "مخزن الحديقة" : "Park Store"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "المستودع المستلم" : "Destination Warehouse"}</label>
          <select
            value={toWarehouse}
            onChange={(e) => setToWarehouse(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="">{isAr ? "-- اختر المستلم --" : "-- Select Destination --"}</option>
            <option value="kitchen_store">{isAr ? "مخزن المطبخ" : "Kitchen Store"}</option>
            <option value="park_store">{isAr ? "مخزن الحديقة" : "Park Store"}</option>
            <option value="main_warehouse">{isAr ? "المستودع الرئيسي" : "Main Warehouse"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الصنف المخزني" : "Material"}</label>
          <select
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="beef">{isAr ? "لحم بقري مفروم" : "Ground Beef"}</option>
            <option value="chicken">{isAr ? "صدور دجاج طازجة" : "Fresh Chicken Breast"}</option>
            <option value="cheese">{isAr ? "جبنة شيدر" : "Cheddar Cheese"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الكمية المحوّلة (كجم)" : "Transfer Qty (kg)"}</label>
          <Input
            type="number"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            dir="ltr"
            placeholder="0"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() =>
            onSubmitTask({
              fromWarehouse,
              toWarehouse,
              itemId,
              qty: qty === "" ? NaN : Number(qty),
            })
          }
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{isAr ? "اعتماد التحويل المخزني" : "Execute Stock Transfer"}</span>
        </Button>
      </div>
    </div>
  );
};

const InventoryPurchaseWasteSim: React.FC<WidgetProps> = ({ isAr, onSubmitTask }) => {
  const [mode, setMode] = useState<"purchase" | "waste">("purchase");
  const [supplier, setSupplier] = useState("nile_foods");
  const [itemId, setItemId] = useState("rice");
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [reason, setReason] = useState("expired");

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-sm font-bold text-foreground">
          {isAr ? "حركات المشتريات وتسجيل الهالك" : "Purchases & Waste Operations"}
        </h3>
        <div className="inline-flex rounded-lg border border-border p-0.5 bg-muted/40">
          {[
            { id: "purchase" as const, ar: "فاتورة مشتريات", en: "Purchase Invoice" },
            { id: "waste" as const, ar: "تسجيل هالك", en: "Log Waste" },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setMode(opt.id)}
              className={cn(
                "px-3 py-1 rounded-md text-xs font-bold cursor-pointer transition",
                mode === opt.id ? "bg-card text-primary shadow-2xs" : "text-muted-foreground",
              )}
            >
              {isAr ? opt.ar : opt.en}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {mode === "purchase" ? (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">{isAr ? "المورد" : "Supplier"}</label>
            <select
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="nile_foods">{isAr ? "شركة النيل للأغذية" : "Nile Foods Co."}</option>
              <option value="gulf_dairy">{isAr ? "مزارع الألبان المتحدة" : "United Dairy Farms"}</option>
            </select>
          </div>
        ) : (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">{isAr ? "سبب الهالك" : "Waste Reason"}</label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
            >
              <option value="expired">{isAr ? "انتهاء الصلاحية" : "Expired"}</option>
              <option value="damaged">{isAr ? "تلف أثناء التخزين" : "Storage Damage"}</option>
              <option value="prep_error">{isAr ? "خطأ تحضير" : "Prep Error"}</option>
            </select>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الصنف" : "Item"}</label>
          <select
            value={itemId}
            onChange={(e) => setItemId(e.target.value)}
            className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm"
          >
            <option value="rice">{isAr ? "أرز بسمتي" : "Basmati Rice"}</option>
            <option value="cheese">{isAr ? "جبنة شيدر" : "Cheddar Cheese"}</option>
            <option value="oil">{isAr ? "زيت قلي نباتي" : "Frying Oil"}</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">{isAr ? "الكمية" : "Quantity"}</label>
          <Input
            type="number"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            dir="ltr"
            placeholder="0"
            className="h-10 font-mono tabular-nums rounded-lg"
          />
        </div>

        {mode === "purchase" && (
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">{isAr ? "سعر الوحدة ($)" : "Unit Cost ($)"}</label>
            <Input
              type="number"
              step="0.1"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              dir="ltr"
              placeholder="0.00"
              className="h-10 font-mono tabular-nums rounded-lg"
            />
          </div>
        )}
      </div>

      <div className="flex justify-end pt-2 border-t border-border">
        <Button
          type="button"
          onClick={() =>
            onSubmitTask({
              mode,
              supplier,
              itemId,
              qty: qty === "" ? NaN : Number(qty),
              unitCost: unitCost === "" ? NaN : Number(unitCost),
              reason,
            })
          }
          className="h-10 px-5 rounded-lg font-bold cursor-pointer gap-2"
        >
          <CheckCircle2 size={16} />
          <span>{mode === "purchase" ? (isAr ? "ترحيل فاتورة المشتريات" : "Post Purchase Invoice") : isAr ? "حفظ إذن الهالك" : "Save Waste Voucher"}</span>
        </Button>
      </div>
    </div>
  );
};
