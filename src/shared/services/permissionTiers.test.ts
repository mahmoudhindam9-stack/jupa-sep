import { beforeEach, describe, expect, it } from "vitest";
import {
  buildDefaultPermissionTiers,
  mergePermissionTiers,
  resolveTierForUser,
  sanitizeTierBaseRole,
} from "./permissionTiers";
import { erpStore } from "./erpStore";
import { ensureCurrentManagedUsers, ROOT_DEFAULT_ADMIN } from "./erpDefaults";
import type { PermissionTier, SystemUser } from "./erpTypes";

describe("permissionTiers & erpStore tier safety", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("builds all 10 default permission tiers with valid database base roles", () => {
    const tiers = buildDefaultPermissionTiers();
    expect(tiers).toHaveLength(10);

    const allowedBaseRoles = new Set([
      "super_admin",
      "admin",
      "manager",
      "cashier",
      "captain",
      "kitchen",
    ]);

    for (const tier of tiers) {
      expect(allowedBaseRoles.has(tier.baseRole)).toBe(true);
      expect(tier.nameAr.trim().length).toBeGreaterThan(0);
    }

    const superTier = tiers.find((t) => t.id === "super_admin");
    expect(superTier?.permissions.super_admin_full_access).toBe(true);
    expect(superTier?.permissions.page_hr_permissions).toBe(true);
    expect(sanitizeTierBaseRole("unknown_role")).toBe("cashier");
  });

  it("creates and updates custom tiers and syncs linked users without overwriting passwords or emails", () => {
    const cashierBase = buildDefaultPermissionTiers().find((t) => t.id === "cashier")!;
    const customTier: PermissionTier = {
      id: "evening_cashier_test",
      nameAr: "كاشير مسائي اختباري",
      nameEn: "Evening Cashier Test",
      baseRole: "cashier",
      permissions: {
        ...cashierBase.permissions,
        page_park: true,
        page_park_shifts: true,
        page_finance: false,
      },
      isSystem: false,
    };

    erpStore.upsertPermissionTier(customTier, { syncLinkedUsers: false });

    const assignedUser: SystemUser = {
      id: "user-evening-1",
      username: "sara_evening",
      email: "sara.custom@example.com",
      full_name: "سارة المسائية",
      phone: "01001234567",
      role: "cashier",
      permission_tier_id: "evening_cashier_test",
      password: "MySecretPassword!2026",
      permissions: { ...customTier.permissions },
      created_at: "2026-01-01T00:00:00.000Z",
    };
    erpStore.upsertUser(assignedUser);

    // Update the tier permissions via upsertPermissionTier
    const { savedTier, updatedUsers } = erpStore.upsertPermissionTier(
      {
        ...customTier,
        permissions: {
          ...customTier.permissions,
          restaurant_open_shifts_box: false,
          page_restaurant_rep_shifts: true,
        },
      },
      { syncLinkedUsers: true },
    );

    expect(savedTier.permissions.page_restaurant_rep_shifts).toBe(true);
    expect(savedTier.permissions.restaurant_open_shifts_box).toBe(false);
    expect(updatedUsers).toHaveLength(1);

    const persistedUser = erpStore
      .getUsers()
      .find((u) => u.username === "sara_evening");
    expect(persistedUser).toBeDefined();
    expect(persistedUser?.password).toBe("MySecretPassword!2026");
    expect(persistedUser?.email).toBe("sara.custom@example.com");
    expect(persistedUser?.permission_tier_id).toBe("evening_cashier_test");
    expect(persistedUser?.permissions?.page_restaurant_rep_shifts).toBe(true);
    expect(persistedUser?.permissions?.restaurant_open_shifts_box).toBe(false);
    expect(resolveTierForUser(persistedUser, erpStore.getPermissionTiers())?.id).toBe(
      "evening_cashier_test",
    );
  });

  it("protects super_admin from deletion and detaches deleted custom tiers safely without losing user passwords", () => {
    expect(erpStore.deletePermissionTier("super_admin")).toBe(false);
    expect(erpStore.getPermissionTierById("super_admin")).toBeDefined();

    const cashierBase = buildDefaultPermissionTiers().find((t) => t.id === "cashier")!;
    erpStore.upsertPermissionTier({
      id: "temp_tier_delete",
      nameAr: "طبقة مؤقتة للحذف",
      baseRole: "cashier",
      permissions: { ...cashierBase.permissions },
      isSystem: false,
    });
    erpStore.upsertUser({
      id: "user-temp-tier",
      username: "omar_temp",
      email: "omar.temp@example.com",
      full_name: "عمر مؤقت",
      phone: "01009998877",
      role: "cashier",
      permission_tier_id: "temp_tier_delete",
      password: "KeepMyPassword99",
      permissions: { ...cashierBase.permissions },
      created_at: "2026-01-01T00:00:00.000Z",
    });

    expect(erpStore.deletePermissionTier("temp_tier_delete")).toBe(true);
    expect(erpStore.getPermissionTierById("temp_tier_delete")).toBeUndefined();

    const merged = mergePermissionTiers(
      erpStore.getState().permissionTiers,
      null,
      erpStore.getState().deletedPermissionTierIds,
    );
    expect(merged.some((t) => t.id === "temp_tier_delete")).toBe(false);

    const persistedUser = erpStore.getUsers().find((u) => u.username === "omar_temp");
    expect(persistedUser?.permission_tier_id).toBeUndefined();
    expect(persistedUser?.password).toBe("KeepMyPassword99");
    expect(persistedUser?.email).toBe("omar.temp@example.com");
  });

  it("never deletes the root admin account when another user is assigned admin or super_admin role", () => {
    const combined = ensureCurrentManagedUsers([
      { ...ROOT_DEFAULT_ADMIN, id: "real-admin-uuid", email: "admin@juba.com" },
      {
        id: "second-super-uuid",
        username: "gm_assistant",
        email: "gm_assistant@restocash.com",
        full_name: "نائب المدير العام",
        phone: "01008887766",
        role: "super_admin",
        permission_tier_id: "super_admin",
        password: "GmPassword!2026",
        permissions: { ...ROOT_DEFAULT_ADMIN.permissions },
        created_at: "2026-01-01T00:00:00.000Z",
      },
    ]);

    expect(combined.some((u) => u.username === "admin")).toBe(true);
    expect(combined.some((u) => u.username === "gm_assistant")).toBe(true);
  });
});
