import { TEMP_PREVIEW_ROLE_PRESETS } from "@/features/auth/services/tempRolePreview";
import type { PermissionTier, SystemUser, UserPermission } from "./erpTypes";
import { PERMISSION_CATEGORIES } from "./permissionsCatalog";

export const BASE_SYSTEM_ROLE_OPTIONS: Array<{
  value: "super_admin" | "manager" | "cashier" | "captain" | "kitchen";
  labelAr: string;
  labelEn: string;
}> = [
  {
    value: "super_admin",
    labelAr: "المدير العام (Super Admin)",
    labelEn: "General Manager (Super Admin)",
  },
  {
    value: "manager",
    labelAr: "مدير / محاسب / إشراف إداري",
    labelEn: "Manager / Supervisor / Accountant",
  },
  {
    value: "cashier",
    labelAr: "كاشير / نقطة بيع",
    labelEn: "Cashier / POS",
  },
  {
    value: "captain",
    labelAr: "كابتن صالة",
    labelEn: "Floor Captain",
  },
  {
    value: "kitchen",
    labelAr: "شيف مطبخ وفرن",
    labelEn: "Kitchen / Oven",
  },
];

const VALID_BASE_ROLES = new Set([
  "super_admin",
  "admin",
  "manager",
  "cashier",
  "captain",
  "kitchen",
]);

const PRESET_BASE_ROLE_MAP: Record<string, string> = {
  super_admin: "super_admin",
  manager: "manager",
  accountant: "manager",
  cashier: "cashier",
  captain: "captain",
  kitchen: "kitchen",
  park_cashier: "cashier",
  mall_manager: "manager",
  inventory_keeper: "manager",
  hr_manager: "manager",
};

export function sanitizeTierBaseRole(role: unknown): string {
  const norm = String(role || "cashier").trim().toLowerCase();
  if (VALID_BASE_ROLES.has(norm)) return norm;
  if (norm in PRESET_BASE_ROLE_MAP) return PRESET_BASE_ROLE_MAP[norm];
  return "cashier";
}

export function normalizeTierPermissions(
  rawPermissions: Record<string, any> | null | undefined,
  baseRole?: string,
  tierId?: string,
): UserPermission {
  const raw = rawPermissions && typeof rawPermissions === "object" ? rawPermissions : {};
  const isProtectedSuperTier =
    tierId === "super_admin" ||
    String(baseRole || "").trim().toLowerCase() === "super_admin" ||
    String(baseRole || "").trim().toLowerCase() === "admin" ||
    raw.super_admin_full_access === true;

  const result: Record<string, boolean> = {};

  // Initialize all catalog permissions
  for (const cat of PERMISSION_CATEGORIES) {
    for (const item of cat.permissions) {
      if (typeof raw[item.key] === "boolean") {
        result[item.key] = raw[item.key];
      } else {
        result[item.key] = isProtectedSuperTier ? true : false;
      }
    }
  }

  // Copy extra explicit keys and ui_item:* flags
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "boolean") {
      result[k] = v;
    }
  }

  // Ensure mainPageKey stays consistent with enabled sub-permissions
  for (const cat of PERMISSION_CATEGORIES) {
    const anySubExplicitTrue = cat.permissions.some(
      (p) => p.key !== cat.mainPageKey && result[p.key] === true,
    );
    if (anySubExplicitTrue) {
      result[cat.mainPageKey] = true;
    } else if (raw[cat.mainPageKey] === true) {
      result[cat.mainPageKey] = true;
      // If only the category main page key was toggled on with zero sub-keys specified,
      // enable non-superadmin sub-items automatically (unless explicitly set false).
      const hasAnyExplicitSubFlag = cat.permissions.some(
        (p) => p.key !== cat.mainPageKey && typeof raw[p.key] === "boolean",
      );
      if (!hasAnyExplicitSubFlag) {
        for (const p of cat.permissions) {
          if (!p.isSuperAdminOnly && typeof raw[p.key] !== "boolean") {
            result[p.key] = true;
          }
        }
      }
    }
  }

  if (tierId === "super_admin") {
    result.super_admin_full_access = true;
    result.page_hr = true;
    result.page_hr_permissions = true;
    result.users_roles = true;
    result.system_manage_users = true;
  }

  return result as UserPermission;
}

export function buildDefaultPermissionTiers(): PermissionTier[] {
  return TEMP_PREVIEW_ROLE_PRESETS.map((preset) => {
    const baseRole = sanitizeTierBaseRole(PRESET_BASE_ROLE_MAP[preset.id] || preset.role);
    const seedRaw: Record<string, boolean> = {
      ...preset.rawPermissions,
    };

    // Map high-level module flags onto explicit catalog page_ keys cleanly
    if (preset.id === "super_admin") {
      seedRaw.super_admin_full_access = true;
    }
    if (preset.id === "manager") {
      seedRaw.page_restaurant = true;
      seedRaw.page_restaurant_tables = true;
      seedRaw.page_restaurant_menu = true;
      seedRaw.page_restaurant_inventory = true;
      seedRaw.page_restaurant_rep_shifts = true;
      seedRaw.page_restaurant_quality = true;
      seedRaw.page_restaurant_shift_audit = true;
      seedRaw.page_park = true;
      seedRaw.page_park_shifts = true;
      seedRaw.page_mall = true;
      seedRaw.page_mall_shops = true;
      seedRaw.page_inventory = true;
      seedRaw.page_inventory_items = true;
      seedRaw.page_inventory_warehouses = true;
      seedRaw.page_inventory_transfers = true;
      seedRaw.page_inventory_purchases = true;
      seedRaw.page_hr = true;
      seedRaw.page_hr_employees = true;
      seedRaw.page_hr_attendance = true;
      seedRaw.page_shift_audit = true;
      seedRaw.page_shift_audit_matching = true;
      seedRaw.page_audit_logs = true;
    }
    if (preset.id === "accountant") {
      seedRaw.page_finance = true;
      seedRaw.page_finance_position = true;
      seedRaw.page_finance_ledger = true;
      seedRaw.page_finance_journal = true;
      seedRaw.page_finance_vouchers = true;
      seedRaw.page_finance_accounts = true;
      seedRaw.page_finance_suppliers = true;
      seedRaw.page_finance_customers = true;
      seedRaw.page_finance_treasury = true;
      seedRaw.page_finance_reports = true;
      seedRaw.page_finance_trial = true;
      seedRaw.page_finance_statements = true;
      seedRaw.page_finance_receipts = true;
      seedRaw.page_finance_rep_voucher_register = true;
      seedRaw.page_finance_rep_journal_register = true;
      seedRaw.page_finance_rep_account_statements = true;
      seedRaw.page_finance_rep_treasury_movements = true;
      seedRaw.page_finance_rep_party_statements = true;
      seedRaw.page_finance_rep_analytical = true;
      seedRaw.page_finance_rep_multi_account = true;
      seedRaw.page_shift_audit = true;
      seedRaw.page_shift_audit_matching = true;
      seedRaw.page_shift_audit_variance = true;
      seedRaw.page_audit_logs = true;
    }
    if (preset.id === "mall_manager") {
      seedRaw.page_mall_edit_shops = true;
      seedRaw.page_mall_contracts = true;
      seedRaw.page_mall_new_contract = true;
      seedRaw.page_mall_terminate_contract = true;
      seedRaw.page_mall_archive = true;
    }
    if (preset.id === "inventory_keeper") {
      seedRaw.page_inventory_items = true;
      seedRaw.page_inventory_warehouses = true;
      seedRaw.page_inventory_suppliers = true;
      seedRaw.page_inventory_purchases = true;
      seedRaw.page_inventory_transfers = true;
      seedRaw.page_inventory_transactions = true;
      seedRaw.page_inventory_waste = true;
      seedRaw.page_inventory_expiry = true;
      seedRaw.page_inventory_reports = true;
      seedRaw.page_inventory_rep_stock = true;
      seedRaw.page_inventory_rep_valuation = true;
      seedRaw.page_inventory_rep_movement = true;
      seedRaw.page_inventory_rep_low_stock = true;
      seedRaw.page_inventory_rep_waste = true;
    }
    if (preset.id === "hr_manager") {
      seedRaw.page_hr_employees = true;
      seedRaw.page_hr_attendance = true;
      seedRaw.page_hr_payroll = true;
      seedRaw.page_hr_loans = true;
      seedRaw.page_hr_rep_payroll = true;
      seedRaw.page_hr_rep_attendance = true;
      seedRaw.page_hr_rep_loans = true;
      seedRaw.page_hr_permissions = true;
    }

    // All staff tiers can open Training & Exams page and take their own specialty exam;
    // managers/admins can take all specialty exams and inspect all employee results.
    seedRaw.page_training = true;
    seedRaw.page_training_exams = true;
    if (preset.id === "super_admin" || preset.id === "manager") {
      seedRaw.training_exams_view_results = true;
      seedRaw.training_exams_take_all = true;
      seedRaw.training_exam_manager = true;
      seedRaw.training_exam_cashier = true;
      seedRaw.training_exam_captain = true;
      seedRaw.training_exam_accountant = true;
      seedRaw.training_exam_kitchen = true;
      seedRaw.training_exam_inventory = true;
    } else if (preset.id === "cashier" || preset.id === "park_cashier") {
      seedRaw.training_exam_cashier = true;
    } else if (preset.id === "captain") {
      seedRaw.training_exam_captain = true;
    } else if (preset.id === "kitchen") {
      seedRaw.training_exam_kitchen = true;
    } else if (preset.id === "accountant") {
      seedRaw.training_exam_accountant = true;
    } else if (preset.id === "inventory_keeper") {
      seedRaw.training_exam_inventory = true;
    } else if (preset.id === "mall_manager" || preset.id === "hr_manager") {
      seedRaw.training_exam_manager = true;
      seedRaw.training_exams_view_results = true;
    }

    return {
      id: preset.id,
      nameAr: preset.labelAr,
      nameEn: preset.labelEn,
      descriptionAr: preset.scopeAr,
      baseRole,
      permissions: normalizeTierPermissions(seedRaw, baseRole, preset.id),
      isSystem: true,
      updated_at: "2026-01-01T00:00:00.000Z",
    };
  });
}

export function mergePermissionTiers(
  localTiers?: PermissionTier[] | null,
  remoteTiers?: PermissionTier[] | null,
  deletedIds?: string[] | null,
): PermissionTier[] {
  const deletedSet = new Set(
    (deletedIds || []).map((id) => String(id || "").trim()).filter((id) => id && id !== "super_admin"),
  );
  const defaults = buildDefaultPermissionTiers();
  const hasInitializedLocal = Array.isArray(localTiers) && localTiers.length > 0;
  const hasInitializedRemote = Array.isArray(remoteTiers) && remoteTiers.length > 0;

  const byId = new Map<string, PermissionTier>();

  if (!hasInitializedLocal && !hasInitializedRemote) {
    for (const def of defaults) {
      if (!deletedSet.has(def.id)) byId.set(def.id, def);
    }
  } else {
    // Ensure super_admin always exists first as guaranteed fallback
    const superDefault = defaults.find((d) => d.id === "super_admin");
    if (superDefault) byId.set(superDefault.id, superDefault);

    // Seed any remaining built-in tiers if they were not explicitly deleted
    for (const def of defaults) {
      if (!deletedSet.has(def.id)) {
        byId.set(def.id, def);
      }
    }

    const applyList = (list: PermissionTier[] | null | undefined) => {
      if (!Array.isArray(list)) return;
      for (const rawTier of list) {
        if (!rawTier || !rawTier.id) continue;
        const id = String(rawTier.id).trim();
        if (!id || (id !== "super_admin" && deletedSet.has(id))) continue;

        const baseRole = sanitizeTierBaseRole(rawTier.baseRole);
        const normalized: PermissionTier = {
          id,
          nameAr: String(rawTier.nameAr || id).trim(),
          nameEn: rawTier.nameEn ? String(rawTier.nameEn).trim() : undefined,
          descriptionAr: rawTier.descriptionAr ? String(rawTier.descriptionAr).trim() : undefined,
          baseRole: id === "super_admin" ? "super_admin" : baseRole,
          permissions: normalizeTierPermissions(rawTier.permissions, baseRole, id),
          isSystem: Boolean(rawTier.isSystem || id === "super_admin"),
          updated_at: rawTier.updated_at || new Date().toISOString(),
        };

        const existing = byId.get(id);
        if (!existing) {
          byId.set(id, normalized);
        } else {
          const existingTs = Date.parse(existing.updated_at || "") || 0;
          const incomingTs = Date.parse(normalized.updated_at || "") || 0;
          if (incomingTs >= existingTs) {
            byId.set(id, normalized);
          }
        }
      }
    };

    applyList(localTiers);
    applyList(remoteTiers);
  }

  return Array.from(byId.values());
}

export function resolveTierForUser(
  user: Pick<SystemUser, "permission_tier_id" | "role"> | null | undefined,
  tiers: PermissionTier[],
): PermissionTier | undefined {
  if (!user || !Array.isArray(tiers) || tiers.length === 0) return undefined;
  if (user.permission_tier_id) {
    const direct = tiers.find((t) => t.id === user.permission_tier_id);
    if (direct) return direct;
  }
  const roleNorm = String(user.role || "").trim().toLowerCase();
  if (roleNorm === "admin" || roleNorm === "super_admin") {
    return tiers.find((t) => t.id === "super_admin") || tiers.find((t) => t.baseRole === "super_admin");
  }
  return tiers.find((t) => t.id === roleNorm) || tiers.find((t) => t.baseRole === roleNorm);
}

export function countEnabledCatalogPermissions(
  permissions: Record<string, any> | null | undefined,
): number {
  if (!permissions) return 0;
  return PERMISSION_CATEGORIES.flatMap((c) => c.permissions).filter(
    (p) => Boolean(permissions[p.key]),
  ).length;
}
