import { describe, it, expect, beforeEach } from "vitest";
import { erpStore } from "@/shared/services/erpStore";
import {
  currentUserHasPermission,
  getActiveUserPermissionsSync,
  getCurrentUserIdentitySync,
} from "@/shared/services/userAuthorization";

describe("Local Users-Table Authentication Permissions & Timestamp Tracking", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("honors explicit custom permissions (including explicitly revoked role defaults) for a Users-table user", async () => {
    erpStore.upsertUser({
      id: "u-custom-cashier-1",
      employee_code: "1055",
      full_name: "Staff Member One",
      username: "staff_one",
      email: "staff_one@restocash.com",
      phone: "0912345678",
      role: "cashier",
      password: "Staff@2026",
      must_change_password: false,
      permissions: {
        pos: true,
        page_pos: true,
        page_finance: false,
        treasury: false,
        page_users: false,
        users_roles: false,
      },
      created_at: new Date().toISOString(),
    });

    const savedUser = erpStore
      .getUsers()
      .find((u) => String(u.username || "").toLowerCase() === "staff_one");
    expect(savedUser).toBeDefined();
    expect(savedUser?.password).toBe("Staff@2026");
    expect(savedUser?.updated_at).toBeTruthy();

    localStorage.setItem("restocash_auth_user", "staff_one@restocash.com");
    localStorage.setItem("restocash_user_role", "cashier");
    erpStore.setCurrentUser("staff_one");

    const syncPerms = getActiveUserPermissionsSync();
    expect(syncPerms.pos).toBe(true);
    expect(syncPerms.page_finance).toBe(false);
    expect(syncPerms.treasury).toBe(false);

    expect(await currentUserHasPermission(["pos", "page_pos"])).toBe(true);
    expect(await currentUserHasPermission(["page_finance", "treasury"])).toBe(false);
    expect(await currentUserHasPermission(["users_roles", "super_admin_full_access"])).toBe(false);
  });

  it("keeps the active username stable when remembered storage belongs to another user", () => {
    erpStore.upsertUser({
      id: "u-remembered-user",
      full_name: "Remembered User",
      username: "remembered_user",
      phone: "",
      email: "remembered_user@restocash.com",
      role: "cashier",
      password: "Remembered@2026",
      created_at: new Date().toISOString(),
    });
    erpStore.upsertUser({
      id: "u-active-session-user",
      full_name: "Active Session User",
      username: "active_session_user",
      phone: "",
      email: "active_session_user@restocash.com",
      role: "cashier",
      password: "Active@2026",
      created_at: new Date().toISOString(),
    });

    localStorage.setItem("restocash_auth_user", "remembered_user@restocash.com");
    localStorage.setItem("restocash_user_role", "cashier");
    sessionStorage.setItem("restocash_auth_user", "active_session_user@restocash.com");
    sessionStorage.setItem("restocash_user_role", "cashier");
    erpStore.setCurrentUser("active_session_user");

    expect(getCurrentUserIdentitySync().username).toBe("active_session_user");
    expect(getCurrentUserIdentitySync().fullName).toBe("Active Session User");
  });

  it("respects an all-false explicit permissions object without silently restoring role defaults", async () => {
    erpStore.upsertUser({
      id: "u-restricted-2",
      employee_code: "1056",
      full_name: "Restricted User",
      username: "restricted_user",
      email: "restricted_user@restocash.com",
      phone: "",
      role: "cashier",
      password: "UserPass@9",
      must_change_password: false,
      permissions: {
        pos: false,
        page_pos: false,
        page_captain: false,
        page_kitchen: false,
      },
      created_at: new Date().toISOString(),
    });

    localStorage.setItem("restocash_auth_user", "restricted_user@restocash.com");
    localStorage.setItem("restocash_user_role", "cashier");
    erpStore.setCurrentUser("restricted_user");

    expect(await currentUserHasPermission(["pos", "page_pos"])).toBe(false);
  });
});
