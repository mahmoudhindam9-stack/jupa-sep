/**
 * ============================================================================
 * TEMPORARY DEMO / TRAINING FEATURE: Role Perspective Preview Switcher
 * ============================================================================
 * Allows presenters to switch the UI perspective between job permission layers
 * (General Manager, Operations Manager, Accountant, Cashier, Captain, Kitchen,
 * Park Cashier, Mall Manager, Warehouse Keeper, HR Manager) from the top bar
 * without altering the real signed-in session.
 *
 * HOW TO REMOVE COMPLETELY LATER (3 quick steps):
 *   1. Set `ENABLE_TEMP_ROLE_PREVIEW_SWITCHER = false` below (instant off), OR
 *   2. Delete this file and `src/features/auth/components/TempRolePreviewSwitcher.tsx`
 *   3. Remove the 3 blocks marked `// TEMP_ROLE_PREVIEW` in:
 *      - `src/shared/services/userAuthorization.ts`
 *      - `src/routes/admin.tsx`
 *      - `src/components/navigation/AppMainNavbar.tsx`
 * ============================================================================
 */

export const ENABLE_TEMP_ROLE_PREVIEW_SWITCHER = false;

export const TEMP_ROLE_PREVIEW_STORAGE_KEY = "restocash_temp_role_preview_v1";

export type TempPreviewRoleId =
  | "super_admin"
  | "manager"
  | "accountant"
  | "cashier"
  | "captain"
  | "kitchen"
  | "park_cashier"
  | "mall_manager"
  | "inventory_keeper"
  | "hr_manager";

export interface TempPreviewRolePreset {
  id: TempPreviewRoleId;
  /** Effective role string used by role-based UI checks */
  role: string;
  labelAr: string;
  labelEn: string;
  scopeAr: string;
  scopeEn: string;
  landingTo: string;
  landingSearch?: Record<string, string>;
  isCashier: boolean;
  canCloseShifts: boolean;
  /** Raw permission flags (hydrated via hydratePagePermissions by caller) */
  rawPermissions: Record<string, boolean>;
}

export const TEMP_PREVIEW_ROLE_PRESETS: TempPreviewRolePreset[] = [
  {
    id: "super_admin",
    role: "super_admin",
    labelAr: "المدير العام (Super Admin)",
    labelEn: "General Manager (Super Admin)",
    scopeAr: "صلاحيات كاملة على جميع الأقسام",
    scopeEn: "Full access to all modules",
    landingTo: "/admin",
    isCashier: false,
    canCloseShifts: true,
    rawPermissions: {
      super_admin_full_access: true,
    },
  },
  {
    id: "manager",
    role: "manager",
    labelAr: "مدير التشغيل / الفرع",
    labelEn: "Operations / Branch Manager",
    scopeAr: "المطعم، الحديقة، المول، المخزون، الموارد البشرية والورديات",
    scopeEn: "Restaurant, Park, Mall, Inventory, HR & Shifts",
    landingTo: "/admin",
    isCashier: false,
    canCloseShifts: true,
    rawPermissions: {
      page_restaurant: true,
      orders: true,
      orders_view: true,
      orders_create_custom: true,
      orders_cancel_modify: true,
      orders_manage_carts: true,
      orders_generate_qr: true,
      pos: true,
      pos_access: true,
      pos_create_custom_order: true,
      pos_apply_discounts: true,
      pos_void_items: true,
      captain: true,
      captain_access: true,
      captain_create_order: true,
      captain_transfer_tables: true,
      captain_modify_items: true,
      kitchen: true,
      kitchen_view: true,
      kitchen_change_status: true,
      kitchen_modify_order: true,
      delivery: true,
      delivery_view: true,
      delivery_assign_driver: true,
      delivery_change_status: true,
      restaurant_open_shift: true,
      restaurant_open_shifts_box: true,
      production: true,
      production_view: true,
      page_park: true,
      manage_park_shifts: true,
      park_open_shift: true,
      park_open_shifts_box: true,
      park_reports: true,
      page_mall: true,
      mall_manage_shops: true,
      page_inventory: true,
      inventory: true,
      inventory_view: true,
      inventory_adjust_transfer: true,
      purchasing: true,
      purchasing_view: true,
      page_hr: true,
      hr: true,
      hr_view_attendance: true,
      page_shift_audit: true,
      shift_audit: true,
      page_audit_logs: true,
      audit_logs: true,
      treasury_open_close: true,
      treasury_view: true,
      reports: true,
      reports_view_sales: true,
      reports_export_print: true,
    },
  },
  {
    id: "accountant",
    role: "accountant",
    labelAr: "المحاسب / المدير المالي",
    labelEn: "Accountant / Finance Manager",
    scopeAr: "الإدارة المالية، القيود، السندات، الخزائن والتقارير المالية",
    scopeEn: "Financial Management, Vouchers, Journals & Reports",
    landingTo: "/admin/ledger",
    landingSearch: { tab: "operations" },
    isCashier: false,
    canCloseShifts: true,
    rawPermissions: {
      page_finance: true,
      accounting: true,
      accounting_view: true,
      accounting_post_journal: true,
      journal_approval: true,
      expense_approval: true,
      revenue_approval: true,
      acc_create_account: true,
      acc_edit_account: true,
      acc_delete_account: true,
      treasury: true,
      treasury_view: true,
      treasury_open_close: true,
      treasury_transfer_reconcile: true,
      reports: true,
      reports_view_financials: true,
      reports_export_print: true,
      page_shift_audit: true,
      shift_audit: true,
      page_audit_logs: true,
      audit_logs: true,
    },
  },
  {
    id: "cashier",
    role: "cashier",
    labelAr: "كاشير المطعم (POS)",
    labelEn: "Restaurant Cashier (POS)",
    scopeAr: "نقطة البيع وفتح الوردية وتحصيل الطلبات",
    scopeEn: "POS Terminal, Shift & Order Checkout",
    landingTo: "/pos",
    isCashier: true,
    canCloseShifts: false,
    rawPermissions: {
      page_restaurant: true,
      pos: true,
      pos_access: true,
      pos_create_custom_order: true,
      orders: true,
      orders_view: true,
      restaurant_open_shift: true,
      restaurant_open_shifts_box: true,
      page_restaurant_cashier_treasury: true,
    },
  },
  {
    id: "captain",
    role: "captain",
    labelAr: "كابتن الصالة والطاولات",
    labelEn: "Floor Captain & Tables",
    scopeAr: "شاشة الكابتن، الطاولات، طلبات QR والتنسيق مع المطبخ",
    scopeEn: "Captain Screen, Tables & QR Orders",
    landingTo: "/captain",
    isCashier: false,
    canCloseShifts: false,
    rawPermissions: {
      page_restaurant: true,
      captain: true,
      captain_access: true,
      captain_create_order: true,
      captain_transfer_tables: true,
      captain_modify_items: true,
      orders: true,
      orders_view: true,
      orders_generate_qr: true,
      page_restaurant_tables: true,
    },
  },
  {
    id: "kitchen",
    role: "kitchen",
    labelAr: "شيف المطبخ والفرن",
    labelEn: "Kitchen / Oven Chef",
    scopeAr: "شاشة المطبخ والفرن، تحضير الطلبات والوصفات",
    scopeEn: "Kitchen/Oven KDS, Orders & Recipes",
    landingTo: "/oven",
    isCashier: false,
    canCloseShifts: false,
    rawPermissions: {
      page_restaurant: true,
      kitchen: true,
      kitchen_view: true,
      kitchen_change_status: true,
      kitchen_modify_order: true,
    },
  },
  {
    id: "park_cashier",
    role: "park_cashier",
    labelAr: "كاشير ومسؤول الحديقة",
    labelEn: "Park Cashier & Operator",
    scopeAr: "إدارة الحديقة، نقطة بيع التذاكر، الألعاب والورديات",
    scopeEn: "Garden Management, Tickets POS & Shifts",
    landingTo: "/admin/park",
    landingSearch: { tab: "operations" },
    isCashier: true,
    canCloseShifts: false,
    rawPermissions: {
      page_park: true,
      manage_park_shifts: true,
      park_open_shift: true,
      park_open_shifts_box: true,
      park_reports: true,
      page_park_pos: true,
      page_park_shifts: true,
      page_park_tickets_log: true,
      page_park_customers: true,
      page_park_prices: true,
    },
  },
  {
    id: "mall_manager",
    role: "mall_manager",
    labelAr: "مدير المول والعقود",
    labelEn: "Mall & Leases Manager",
    scopeAr: "إدارة المول، المحلات، المستأجرين، العقود وتقارير الإشغال",
    scopeEn: "Mall Units, Tenants, Contracts & Occupancy",
    landingTo: "/admin/mall",
    landingSearch: { tab: "operations" },
    isCashier: false,
    canCloseShifts: false,
    rawPermissions: {
      page_mall: true,
      mall_manage_shops: true,
      mall_garden_finance: true,
      page_mall_shops: true,
      page_mall_payments: true,
      page_mall_expenses: true,
      page_mall_vouchers: true,
      page_mall_reports: true,
      reports: true,
    },
  },
  {
    id: "inventory_keeper",
    role: "inventory_keeper",
    labelAr: "أمين المخزن والمشتريات",
    labelEn: "Warehouse & Purchasing",
    scopeAr: "المخزون، المستودعات، التحويلات، المشتريات والهالك",
    scopeEn: "Inventory, Warehouses, Transfers & Purchases",
    landingTo: "/admin/inventory",
    landingSearch: { tab: "operations" },
    isCashier: false,
    canCloseShifts: false,
    rawPermissions: {
      page_inventory: true,
      inventory: true,
      inventory_view: true,
      inventory_adjust_transfer: true,
      inventory_waste_dispose: true,
      inv_manage_waste: true,
      inv_manage_suppliers: true,
      inv_print_smart_count: true,
      purchasing: true,
      purchasing_view: true,
      purchasing_add_invoice: true,
      reports: true,
    },
  },
  {
    id: "hr_manager",
    role: "hr_manager",
    labelAr: "مسؤول الموارد البشرية",
    labelEn: "HR & Users Manager",
    scopeAr: "شؤون الموظفين، الحضور، الرواتب، السلف والمستخدمين",
    scopeEn: "Employees, Attendance, Payroll, Loans & Users",
    landingTo: "/admin/hr",
    landingSearch: { tab: "operations" },
    isCashier: false,
    canCloseShifts: false,
    rawPermissions: {
      page_hr: true,
      hr: true,
      hr_view_attendance: true,
      hr_manage_payroll_loans: true,
      users_roles: true,
      system_manage_users: true,
    },
  },
];

export function getTempRolePreviewId(): TempPreviewRoleId | null {
  if (!ENABLE_TEMP_ROLE_PREVIEW_SWITCHER || typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(TEMP_ROLE_PREVIEW_STORAGE_KEY);
    if (!raw) return null;
    const match = TEMP_PREVIEW_ROLE_PRESETS.find((preset) => preset.id === raw);
    return match ? match.id : null;
  } catch {
    return null;
  }
}

export function getTempRolePreviewPreset(): TempPreviewRolePreset | null {
  const id = getTempRolePreviewId();
  if (!id) return null;
  return TEMP_PREVIEW_ROLE_PRESETS.find((preset) => preset.id === id) || null;
}

export function setTempRolePreview(
  roleId: TempPreviewRoleId | null,
  notify?: () => void,
): TempPreviewRolePreset | null {
  if (!ENABLE_TEMP_ROLE_PREVIEW_SWITCHER || typeof window === "undefined") {
    return null;
  }
  try {
    if (!roleId) {
      window.sessionStorage.removeItem(TEMP_ROLE_PREVIEW_STORAGE_KEY);
    } else {
      const valid = TEMP_PREVIEW_ROLE_PRESETS.find((p) => p.id === roleId);
      if (!valid) return null;
      window.sessionStorage.setItem(TEMP_ROLE_PREVIEW_STORAGE_KEY, valid.id);
    }
  } catch {
    // ignore storage errors
  }

  if (notify) {
    notify();
  } else if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("restocash:permissions-updated"));
  }

  return getTempRolePreviewPreset();
}

export function clearTempRolePreview(notify?: () => void): void {
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(TEMP_ROLE_PREVIEW_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  if (notify) {
    notify();
  } else if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("restocash:permissions-updated"));
  }
}
