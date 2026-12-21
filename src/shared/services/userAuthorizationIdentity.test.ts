import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";
import {
  getActiveUserPermissionsSync,
  getCurrentUserIdentitySync,
} from "./userAuthorization";

describe("active user identity source of truth", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    erpStore.state = erpStore.getDefaultState();
  });

  it("uses the current tab session before remembered storage or stale store identity", () => {
    erpStore.state.users = [
      {
        id: "admin-user-id",
        username: "admin",
        email: "admin@juba.com",
        full_name: "Administrator",
        role: "super_admin",
        permissions: { super_admin_full_access: true },
      } as any,
      {
        id: "current-cashier-id",
        username: "cashier_one",
        email: "cashier.one@example.com",
        full_name: "Current Cashier",
        role: "cashier",
        permissions: { page_pos: true },
      } as any,
    ];
    erpStore.state.currentUser = "admin";

    localStorage.setItem("restocash_auth_user", "admin@juba.com");
    localStorage.setItem("restocash_user_role", "super_admin");
    sessionStorage.setItem("restocash_auth_user", "cashier.one@example.com");
    sessionStorage.setItem("restocash_user_role", "cashier");

    const identity = getCurrentUserIdentitySync();
    const permissions = getActiveUserPermissionsSync();

    expect(identity.username).toBe("cashier_one");
    expect(identity.userId).toBe("current-cashier-id");
    expect(identity.fullName).toBe("Current Cashier");
    expect(identity.role).toBe("cashier");
    expect(permissions.page_pos).toBe(true);
    expect(permissions.super_admin_full_access).not.toBe(true);
  });

  it("does not fall back to a different store identity when the stored user is unresolved", () => {
    erpStore.state.users = [
      {
        id: "stale-user-id",
        username: "stale_user",
        email: "stale@example.com",
        full_name: "Stale User",
        role: "admin",
      } as any,
    ];
    erpStore.state.currentUser = "stale_user";
    sessionStorage.setItem("restocash_auth_user", "missing@example.com");
    sessionStorage.setItem("restocash_user_role", "cashier");

    const identity = getCurrentUserIdentitySync();

    expect(identity.username).toBe("missing");
    expect(identity.userId).toBe("missing");
    expect(identity.role).toBe("cashier");
  });
  it("keeps the canonical Mahmoud account on super_admin regardless of legacy admin labels", () => {
    erpStore.state.users = [
      {
        id: "root-admin-stable-id",
        username: "admin",
        email: "admin@juba.com",
        full_name: "محمود هندام",
        role: "admin",
        permissions: { super_admin_full_access: true },
      } as any,
    ];
    sessionStorage.setItem("restocash_auth_user", "admin@juba.com");
    sessionStorage.setItem("restocash_user_role", "admin");

    const identity = getCurrentUserIdentitySync();

    expect(identity.username).toBe("admin");
    expect(identity.role).toBe("super_admin");
  });

});
