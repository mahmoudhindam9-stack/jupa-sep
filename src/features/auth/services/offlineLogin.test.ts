import { describe, expect, it, beforeEach } from "vitest";
import { verifyOfflineUserPassword } from "./offlineLogin";
import {
  consolidateFirstAdminUsers,
  ensureCurrentManagedUsers,
  isCanonicalFirstAdminCloudProfileMatch,
  resolveCanonicalManagedUserRole,
  PRIMARY_ADMIN_EMAIL,
  PRIMARY_ADMIN_NAME_AR,
  ROOT_DEFAULT_ADMIN,
} from "@/shared/services/erpDefaults";
import { erpStore } from "@/shared/services/erpStore";
import type { SystemUser } from "@/shared/services/erpStore";

const user = (overrides: Partial<SystemUser> = {}): SystemUser =>
  ({
    id: "user-offline-1",
    full_name: "Offline User",
    username: "offline.user",
    email: "offline.user@example.com",
    phone: "",
    role: "cashier",
    password: "Cashier@2468",
    created_at: "2026-12-01T08:00:00.000Z",
    ...overrides,
  }) as SystemUser;

describe("offline Users directory login", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("accepts the password cached in the local Users record without requiring Supabase", () => {
    expect(verifyOfflineUserPassword(user(), "Cashier@2468")).toBe(true);
  });

  it("normalizes Arabic-Indic digits when verifying a locally cached password", () => {
    expect(
      verifyOfflineUserPassword(
        user({ password: "Cashier@2468" }),
        "Cashier@٢٤٦٨",
      ),
    ).toBe(true);
  });

  it("rejects a wrong password and users without a cached password", () => {
    expect(verifyOfflineUserPassword(user(), "Wrong@2468")).toBe(false);
    expect(verifyOfflineUserPassword(user({ password: undefined }), "Cashier@2468")).toBe(false);
  });

  it("allows the initial temporary password only while a first-login reset is still required", () => {
    expect(
      verifyOfflineUserPassword(
        user({ password: undefined, must_change_password: true }),
        "Admin@123456",
      ),
    ).toBe(true);
    expect(
      verifyOfflineUserPassword(
        user({ password: undefined, must_change_password: true }),
        "Admin@123456",
        true,
      ),
    ).toBe(false);
    expect(
      verifyOfflineUserPassword(
        user({ password: undefined, password_changed_at: "2026-12-10T10:00:00.000Z" }),
        "Admin@123456",
      ),
    ).toBe(false);
  });

  it("consolidates duplicate first-admin aliases into the single Mahmoud Hendam account while preserving other admins and staff", () => {
    const users: SystemUser[] = [
      {
        ...ROOT_DEFAULT_ADMIN,
        id: "u-admin",
        username: "admin",
        full_name: "المدير العام (System Admin)",
        email: "admin@restocash.com",
        password: "Admin@12345",
      },
      {
        ...ROOT_DEFAULT_ADMIN,
        id: "u-owner-mahmoud",
        username: "mahmoud.admin",
        full_name: "المدير العام (mahmoudhindam9)",
        email: "mahmoudhindam9@gmail.com",
        phone: "01000000161",
        password: "Admin@12345",
      },
      {
        ...ROOT_DEFAULT_ADMIN,
        id: "11111111-2222-3333-4444-555555555555",
        username: "mahmoud.hendam",
        full_name: "محمود هندام",
        email: "mahmoudhindam9@gmail.com",
        password: "MahmoudStrong@2026",
        password_changed_at: "2026-12-15T12:00:00.000Z",
      },
      {
        id: "second-admin-id",
        username: "branch_manager",
        full_name: "مدير الفرع",
        email: "branch@example.com",
        phone: "01099998888",
        role: "admin",
        password: "Branch@2026",
        created_at: "2026-12-01T00:00:00.000Z",
      },
      user(),
    ];

    const result = consolidateFirstAdminUsers(users);
    expect(result.removedAdmins).toHaveLength(2);
    expect(result.keptAdmin?.full_name).toBe(PRIMARY_ADMIN_NAME_AR);
    expect(result.keptAdmin?.username).toBe("admin");
    expect(result.keptAdmin?.email).toBe("admin@restocash.com");
    expect(result.keptAdmin?.phone).toBe("01000000161");
    expect(result.keptAdmin?.password).toBe("Admin@12345");
    expect(result.users).toHaveLength(3);
    expect(result.users.filter((u) => u.username === "admin")).toHaveLength(1);
    expect(result.users.some((u) => u.username === "mahmoud.admin" || u.username === "mahmoud.hendam")).toBe(false);
    expect(result.users.some((u) => u.username === "branch_manager")).toBe(true);
    expect(result.users.some((u) => u.username === "offline.user")).toBe(true);
    expect(verifyOfflineUserPassword(result.keptAdmin, "Admin@12345")).toBe(true);
  });

  it("renames a single legacy first-admin record to admin without changing its ID, email, or password", () => {
    const legacyAdmin: SystemUser = {
      id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      username: "mahmoud.hendam",
      full_name: "محمود هندام",
      email: PRIMARY_ADMIN_EMAIL,
      phone: "00201000000161",
      role: "super_admin",
      password: "CurrentAdmin@2468",
      permissions: {
        super_admin_full_access: true,
        users_roles: true,
        system_manage_users: true,
      },
      created_at: "2026-12-01T00:00:00.000Z",
    };

    const result = consolidateFirstAdminUsers([legacyAdmin]);

    expect(result.users).toHaveLength(1);
    expect(result.keptAdmin?.username).toBe("admin");
    expect(result.keptAdmin?.full_name).toBe(PRIMARY_ADMIN_NAME_AR);
    expect(result.keptAdmin?.role).toBe("super_admin");
    expect(result.keptAdmin?.id).toBe(legacyAdmin.id);
    expect(result.keptAdmin?.email).toBe(legacyAdmin.email);
    expect(result.keptAdmin?.password).toBe("CurrentAdmin@2468");
    expect(result.removedAdmins.map((u) => u.username)).toEqual(["mahmoud.hendam"]);
    expect(verifyOfflineUserPassword(result.keptAdmin, "CurrentAdmin@2468")).toBe(true);
  });

  it("does not assign the default admin password to unrelated Users-page records lacking a cached password", () => {
    const normalized = ensureCurrentManagedUsers([
      { ...ROOT_DEFAULT_ADMIN, id: "real-admin-uuid" },
      {
        id: "cloud-cashier-uuid",
        username: "synced_cashier",
        full_name: "كاشير متزامن",
        email: "synced@example.com",
        phone: "",
        role: "cashier",
        password: undefined,
        password_changed_at: "2026-12-12T10:00:00.000Z",
        created_at: "2026-12-01T00:00:00.000Z",
      } as SystemUser,
    ]);
    const cashier = normalized.find((u) => u.username === "synced_cashier");
    expect(cashier?.password).toBeUndefined();
    expect(verifyOfflineUserPassword(cashier, "Admin@12345")).toBe(false);
  });

  it("migrates active session and deleted-username tombstones safely during erpStore consolidation", () => {
    const originalUsers = erpStore.state.users;
    const originalCurrent = erpStore.state.currentUser;
    try {
      erpStore.state.users = [
        {
          ...ROOT_DEFAULT_ADMIN,
          id: "u-admin",
          username: "admin",
          full_name: "المدير العام (System Admin)",
          email: "admin@restocash.com",
        },
        {
          ...ROOT_DEFAULT_ADMIN,
          id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
          username: "mahmoud.hendam",
          full_name: "محمود هندام",
          email: "mahmoudhindam9@gmail.com",
          password: "Mahmoud@2026",
        },
      ];
      erpStore.state.currentUser = "admin";
      localStorage.setItem("restocash_auth_user", "admin@restocash.com");
      sessionStorage.setItem("restocash_auth_user", "admin@restocash.com");

      const { keptAdmin, removedAdmins } = erpStore.consolidateFirstAdminAccount();
      expect(keptAdmin?.username).toBe("admin");
      expect(removedAdmins.map((u) => u.username)).toEqual(["mahmoud.hendam"]);
      expect(erpStore.state.currentUser).toBe("admin");
      expect(localStorage.getItem("restocash_auth_user")).toBe("admin@restocash.com");
      expect(sessionStorage.getItem("restocash_auth_user")).toBe("admin@restocash.com");
      const deleted = JSON.parse(localStorage.getItem("restocash_deleted_usernames_v1") || "[]");
      expect(deleted).toContain("mahmoud.hendam");
      expect(deleted).not.toContain("admin");
    } finally {
      erpStore.state.users = originalUsers;
      erpStore.state.currentUser = originalCurrent;
    }
  });
  it("matches a legacy local Mahmoud admin alias to the canonical Vercel admin profile", () => {
    const localLegacyAdmin = user({
      id: "legacy-mahmoud-admin",
      username: "mahmoud.hendam",
      full_name: "محمود هندام",
      full_name_en: "Mahmoud Hindam",
      email: PRIMARY_ADMIN_EMAIL,
      role: "super_admin",
    });
    const canonicalCloudProfile = {
      id: "ec634436-407f-4907-9383-e7addbe35fff",
      username: "admin",
      full_name: "محمود هندام",
      full_name_en: "Mahmoud Hindam",
      email: "admin@juba.com",
      role: "super_admin",
    };

    expect(
      isCanonicalFirstAdminCloudProfileMatch(localLegacyAdmin, canonicalCloudProfile),
    ).toBe(true);
  });

  it("does not match a cashier or a non-canonical hosted username as the first admin", () => {
    const localAdmin = user({
      username: "mahmoud.hendam",
      full_name: "محمود هندام",
      role: "super_admin",
    });
    const canonicalCloudProfile = {
      username: "admin",
      full_name: "محمود هندام",
      email: "admin@juba.com",
      role: "super_admin",
    };

    expect(
      isCanonicalFirstAdminCloudProfileMatch(
        { ...localAdmin, role: "cashier" },
        canonicalCloudProfile,
      ),
    ).toBe(false);
    expect(
      isCanonicalFirstAdminCloudProfileMatch(localAdmin, {
        ...canonicalCloudProfile,
        username: "other_admin",
      }),
    ).toBe(false);
  });

  it("keeps the canonical first admin as super_admin when hosted profile hydration returns legacy admin", () => {
    const staleHostedProfile = {
      id: "ec634436-407f-4907-9383-e7addbe35fff",
      username: "admin",
      full_name: "محمود هندام",
      email: "admin@juba.com",
      role: "admin",
    };

    expect(resolveCanonicalManagedUserRole(staleHostedProfile)).toBe("super_admin");
  });

  it("does not promote an unrelated branch admin during hosted role hydration", () => {
    const branchAdmin = user({
      id: "branch-admin-uuid",
      username: "branch_admin",
      full_name: "مدير الفرع",
      email: "branch@example.com",
      role: "admin",
    });

    expect(resolveCanonicalManagedUserRole(branchAdmin)).toBe("admin");
  });


});
