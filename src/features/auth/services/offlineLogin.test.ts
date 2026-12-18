import { describe, expect, it } from "vitest";
import { verifyOfflineUserPassword } from "./offlineLogin";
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
});
