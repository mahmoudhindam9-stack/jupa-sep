import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearTempRolePreview,
  ENABLE_TEMP_ROLE_PREVIEW_SWITCHER,
  getTempRolePreviewId,
  getTempRolePreviewPreset,
  setTempRolePreview,
  TEMP_PREVIEW_ROLE_PRESETS,
} from "./tempRolePreview";
import {
  getActiveUserPermissionsSync,
  getCurrentUserIdentitySync,
  isDepartmentPermitted,
  signOutCurrentUser,
} from "@/shared/services/userAuthorization";
import { NAVIGATION_DEPARTMENTS } from "@/components/navigation/navigationRegistry";

describe("Temporary Role Perspective Preview Switcher", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  afterEach(() => {
    clearTempRolePreview();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("exposes the temporary feature kill-switch and complete job role presets", () => {
    expect(ENABLE_TEMP_ROLE_PREVIEW_SWITCHER).toBe(true);
    expect(TEMP_PREVIEW_ROLE_PRESETS.length).toBeGreaterThanOrEqual(8);
    const ids = TEMP_PREVIEW_ROLE_PRESETS.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "super_admin",
        "manager",
        "accountant",
        "cashier",
        "captain",
        "kitchen",
        "park_cashier",
        "mall_manager",
        "inventory_keeper",
        "hr_manager",
      ]),
    );
  });

  it("switches active permissions and identity to cashier without overwriting real localStorage session", () => {
    window.localStorage.setItem("restocash_auth_user", "admin");
    window.localStorage.setItem("restocash_user_role", "super_admin");

    setTempRolePreview("cashier");

    expect(getTempRolePreviewId()).toBe("cashier");
    expect(getTempRolePreviewPreset()?.landingTo).toBe("/pos");

    const perms = getActiveUserPermissionsSync();
    expect(perms.pos).toBe(true);
    expect(perms.page_restaurant).toBe(true);
    expect(perms.page_finance).toBe(false);
    expect(perms.page_developer).toBe(false);

    const identity = getCurrentUserIdentitySync();
    expect(identity.role).toBe("cashier");
    expect(identity.isCashier).toBe(true);
    expect(identity.canCloseShifts).toBe(false);

    // Real session remains intact in localStorage
    expect(window.localStorage.getItem("restocash_auth_user")).toBe("admin");
    expect(window.localStorage.getItem("restocash_user_role")).toBe("super_admin");
  });

  it("restricts visible departments according to the selected accountant perspective", () => {
    setTempRolePreview("accountant");

    const perms = getActiveUserPermissionsSync();
    const visibleIds = NAVIGATION_DEPARTMENTS.filter((dept) =>
      isDepartmentPermitted(perms, dept),
    ).map((d) => d.id);

    expect(visibleIds).toContain("financial");
    expect(visibleIds).toContain("shift_audit");
    expect(visibleIds).not.toContain("restaurant");
    expect(visibleIds).not.toContain("hr");
    expect(visibleIds).not.toContain("system");
  });

  it("restores real admin permissions cleanly when temp preview is cleared or user signs out", async () => {
    window.localStorage.setItem("restocash_auth_user", "admin");
    window.localStorage.setItem("restocash_user_role", "super_admin");

    setTempRolePreview("kitchen");
    expect(getActiveUserPermissionsSync().page_finance).toBe(false);

    clearTempRolePreview();
    expect(getTempRolePreviewId()).toBeNull();
    expect(getActiveUserPermissionsSync().super_admin_full_access).toBe(true);

    setTempRolePreview("mall_manager");
    expect(getTempRolePreviewId()).toBe("mall_manager");

    await signOutCurrentUser();
    expect(getTempRolePreviewId()).toBeNull();
  });
});
