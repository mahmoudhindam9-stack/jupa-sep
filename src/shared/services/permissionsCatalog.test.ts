import { describe, expect, it } from "vitest";
import {
  ALL_CATALOG_PERMISSION_KEYS,
  CATALOG_LABEL_TO_PERMISSION_KEY,
  PERMISSION_CATEGORIES,
} from "./permissionsCatalog";
import {
  SUB_SECTION_TO_MAIN_PAGE,
  getDefaultPermissionsForRole,
  hasAnyRequestedPermission,
  hydratePagePermissions,
} from "./userAuthorization";
import { isSupportedManagedPermissionKey } from "@/features/auth/services/managedUserValidation";

describe("permissionsCatalog completeness and enforcement", () => {
  it("covers all 9 ERP departments with unique permission keys", () => {
    expect(PERMISSION_CATEGORIES.map((c) => c.id)).toEqual([
      "restaurant",
      "mall",
      "park",
      "finance",
      "hr",
      "inventory",
      "shift_audit",
      "developer",
      "training",
    ]);

    const rawKeys = PERMISSION_CATEGORIES.flatMap((c) => c.permissions.map((p) => p.key));
    expect(new Set(rawKeys).size).toBe(rawKeys.length);
    expect(ALL_CATALOG_PERMISSION_KEYS.length).toBe(rawKeys.length);
  });

  it("whitelists every single catalog key in managedUserValidation", () => {
    for (const key of ALL_CATALOG_PERMISSION_KEYS) {
      expect(isSupportedManagedPermissionKey(key), `Missing managed validation key: ${key}`).toBe(
        true,
      );
    }
  });

  it("maps every non-main catalog page item to its parent department in SUB_SECTION_TO_MAIN_PAGE", () => {
    for (const category of PERMISSION_CATEGORIES) {
      for (const item of category.permissions) {
        if (item.kind === "page") {
          expect(
            SUB_SECTION_TO_MAIN_PAGE[item.key],
            `Missing SUB_SECTION_TO_MAIN_PAGE mapping for ${item.key}`,
          ).toBe(category.mainPageKey);
        }
      }
    }
  });

  it("hydrates every catalog key to true for admin default permissions", () => {
    const adminPerms = getDefaultPermissionsForRole("admin");
    for (const key of ALL_CATALOG_PERMISSION_KEYS) {
      expect(adminPerms[key], `Admin missing default permission: ${key}`).toBe(true);
    }
  });

  it("strictly denies any explicitly disabled granular box/report even when super_admin_full_access or siblings are true", () => {
    const granularKeysToVerify = [
      "page_hr_permissions",
      "page_hr_rep_payroll",
      "page_hr_rep_attendance",
      "page_hr_rep_loans",
      "page_finance_suppliers",
      "page_finance_customers",
      "page_finance_rep_voucher_register",
      "page_finance_rep_journal_register",
      "page_finance_rep_account_statements",
      "page_finance_rep_treasury_movements",
      "page_finance_rep_party_statements",
      "page_finance_rep_analytical",
      "page_finance_rep_multi_account",
      "page_restaurant_rep_shifts",
      "page_restaurant_quality",
      "page_restaurant_shift_audit",
      "restaurant_open_shifts_box",
      "page_mall_edit_shops",
      "page_mall_contracts",
      "page_mall_new_contract",
      "page_mall_terminate_contract",
      "page_mall_archive",
      "page_park_cashier_treasury",
      "park_open_shifts_box",
      "page_inventory_rep_stock",
      "page_inventory_rep_valuation",
      "page_inventory_rep_movement",
      "page_inventory_rep_low_stock",
      "page_inventory_rep_waste",
      "page_inventory_rep_food_cost",
      "page_shift_audit_rules",
      "page_audit_log_rules",
      "page_system_github_config",
      "page_system_tables_report",
      "page_system_sql_preview",
    ];

    const baseAdmin = getDefaultPermissionsForRole("admin");

    for (const disabledKey of granularKeysToVerify) {
      const restricted = hydratePagePermissions({
        ...baseAdmin,
        [disabledKey]: false,
      });

      expect(
        hasAnyRequestedPermission(restricted, [disabledKey]),
        `Expected ${disabledKey} to be denied when explicitly set to false`,
      ).toBe(false);

      // Verify an unrelated sibling remains enabled
      const siblingKey =
        disabledKey === "page_hr_permissions" ? "page_hr_employees" : "page_hr_permissions";
      expect(hasAnyRequestedPermission(restricted, [siblingKey])).toBe(true);
    }
  });

  it("maps updated Arabic UI card labels to their exact catalog keys for the live visual permissions studio", () => {
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["الصلاحيات"]).toBe("page_hr_permissions");
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["حسابات المستخدمين"]).toBe("users_roles");
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["الموردون"]).toBe("page_finance_suppliers");
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["العملاء"]).toBe("page_finance_customers");
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["مقارنة الحسابات (حسابين أو أكثر)"]).toBe(
      "page_finance_rep_multi_account",
    );
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["تقارير الرقابة والجودة"]).toBe(
      "page_restaurant_quality",
    );
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["تعديل بيانات المحلات والحقول المخصصة"]).toBe(
      "page_mall_edit_shops",
    );
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["تحليل تكلفة الوجبات"]).toBe(
      "page_inventory_rep_food_cost",
    );
    expect(CATALOG_LABEL_TO_PERMISSION_KEY["معاينة مخطط SQL"]).toBe("page_system_sql_preview");
    expect(
      CATALOG_LABEL_TO_PERMISSION_KEY["مربع الورديات المفتوحة ودخول الوردية (المطعم)"],
    ).toBe("restaurant_open_shifts_box");
    expect(
      CATALOG_LABEL_TO_PERMISSION_KEY["مربع الورديات المفتوحة ودخول الوردية (الحديقة)"],
    ).toBe("park_open_shifts_box");
  });
});
