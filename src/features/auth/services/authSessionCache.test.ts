import { afterEach, describe, expect, it } from "vitest";
import {
  getAuthSessionCacheVersion,
  getCachedSupabaseAuthValidation,
  invalidateAuthSessionCache,
  peekValidAuthSessionCache,
  refreshCachedSupabaseToken,
  setCachedLocalAuthValidation,
  setCachedSupabaseAuthValidation,
} from "./authSessionCache";

afterEach(() => {
  invalidateAuthSessionCache("test_cleanup");
});

describe("authSessionCache", () => {
  it("caches a validated Supabase session keyed to the user ID and access token", () => {
    const futureExpirySec = Math.floor(Date.now() / 1000) + 600;
    const session = {
      user: { id: "user-123", email: "manager@example.com" },
      access_token: "token-abc",
      expires_at: futureExpirySec,
    };

    setCachedSupabaseAuthValidation({
      session,
      activeUser: {
        id: "user-123",
        email: "manager@example.com",
        username: "manager",
        role: "manager",
        permissions: { page_restaurant: true, pos: true },
        permissionsManaged: true,
      },
      profile: {
        id: "user-123",
        username: "manager",
        full_name: "Restaurant Manager",
        role: "manager",
        permissions: { page_restaurant: true, pos: true },
      } as any,
    });

    const hit = getCachedSupabaseAuthValidation(session);
    expect(hit).not.toBeNull();
    expect(hit?.supabaseUserId).toBe("user-123");
    expect(hit?.activeUser.username).toBe("manager");
    expect(hit?.activeUser.permissions?.page_restaurant).toBe(true);

    // Peek should allow instant layout remounts across restaurant & admin routes
    const peeked = peekValidAuthSessionCache({ requiresSupabaseSession: true });
    expect(peeked?.activeUser.username).toBe("manager");
  });

  it("fails closed when the Supabase user ID or access token changes", () => {
    const futureExpirySec = Math.floor(Date.now() / 1000) + 600;
    setCachedSupabaseAuthValidation({
      session: {
        user: { id: "user-123", email: "a@example.com" },
        access_token: "token-1",
        expires_at: futureExpirySec,
      },
      activeUser: { username: "alice", role: "cashier", permissions: { pos: true } },
    });

    // Different user must not receive cached permissions
    expect(
      getCachedSupabaseAuthValidation({
        user: { id: "user-999" },
        access_token: "token-1",
      }),
    ).toBeNull();

    // Rotated access token without explicit refresh must force revalidation
    expect(
      getCachedSupabaseAuthValidation({
        user: { id: "user-123" },
        access_token: "token-2",
      }),
    ).toBeNull();
  });

  it("supports in-place token metadata updates on TOKEN_REFRESHED for the same user only", () => {
    const futureExpirySec = Math.floor(Date.now() / 1000) + 600;
    setCachedSupabaseAuthValidation({
      session: {
        user: { id: "user-123" },
        access_token: "token-1",
        expires_at: futureExpirySec,
      },
      activeUser: { username: "cashier1", role: "cashier", permissions: { pos: true } },
    });

    // Rejects refresh for a different user
    expect(
      refreshCachedSupabaseToken({
        user: { id: "other-user" },
        access_token: "token-other",
        expires_at: futureExpirySec + 300,
      }),
    ).toBe(false);

    // Accepts refresh for the same validated user
    expect(
      refreshCachedSupabaseToken({
        user: { id: "user-123" },
        access_token: "token-2",
        expires_at: futureExpirySec + 300,
      }),
    ).toBe(true);

    const hit = getCachedSupabaseAuthValidation({
      user: { id: "user-123" },
      access_token: "token-2",
    });
    expect(hit?.activeUser.username).toBe("cashier1");
  });

  it("invalidates automatically when expired or explicitly cleared on logout/security update", () => {
    const now = Date.now();
    const soonExpirySec = Math.floor((now + 30_000) / 1000);
    setCachedSupabaseAuthValidation({
      session: {
        user: { id: "user-exp" },
        access_token: "token-exp",
        expires_at: soonExpirySec,
      },
      activeUser: { username: "expuser", role: "cashier" },
    });

    // Past expiry returns null and clears cache
    expect(
      getCachedSupabaseAuthValidation(
        { user: { id: "user-exp" }, access_token: "token-exp" },
        now + 60_000,
      ),
    ).toBeNull();

    setCachedLocalAuthValidation({
      localAuthKey: "admin",
      activeUser: { username: "admin", role: "admin" },
    });
    expect(
      peekValidAuthSessionCache({ requiresSupabaseSession: false, currentLocalAuthKey: "admin" })
        ?.activeUser.username,
    ).toBe("admin");
    // Hosted deployments never accept local-only cached sessions
    expect(
      peekValidAuthSessionCache({ requiresSupabaseSession: true, currentLocalAuthKey: "admin" }),
    ).toBeNull();

    const prevVersion = getAuthSessionCacheVersion();
    invalidateAuthSessionCache("sign_out");
    expect(getAuthSessionCacheVersion()).toBeGreaterThan(prevVersion);
    expect(
      peekValidAuthSessionCache({ requiresSupabaseSession: false, currentLocalAuthKey: "admin" }),
    ).toBeNull();
  });
  it("keeps the canonical Mahmoud account super_admin across hosted cache writes and reads", () => {
    const futureExpirySec = Math.floor(Date.now() / 1000) + 600;
    const session = {
      user: { id: "ec634436-407f-4907-9383-e7addbe35fff", email: "admin@juba.com" },
      access_token: "mahmoud-token",
      expires_at: futureExpirySec,
    };
    const legacyProfile = {
      id: "ec634436-407f-4907-9383-e7addbe35fff",
      username: "admin",
      full_name: "محمود هندام",
      email: "admin@juba.com",
      role: "admin",
      permissions: { super_admin_full_access: true },
    } as any;

    setCachedSupabaseAuthValidation({
      session,
      activeUser: {
        id: session.user.id,
        username: "admin",
        full_name: "محمود هندام",
        email: "admin@juba.com",
        role: "admin",
        permissions: { super_admin_full_access: true },
      },
      profile: legacyProfile,
    });

    const hit = getCachedSupabaseAuthValidation(session);
    expect(hit?.activeUser.role).toBe("super_admin");
    expect(hit?.profile?.role).toBe("super_admin");
    expect(
      peekValidAuthSessionCache({ requiresSupabaseSession: true })?.activeUser.role,
    ).toBe("super_admin");
  });

  it("does not promote a different branch administrator while normalizing the auth cache", () => {
    const futureExpirySec = Math.floor(Date.now() / 1000) + 600;
    const session = {
      user: { id: "branch-admin-uuid", email: "branch@example.com" },
      access_token: "branch-token",
      expires_at: futureExpirySec,
    };
    setCachedSupabaseAuthValidation({
      session,
      activeUser: {
        id: "branch-admin-uuid",
        username: "branch_admin",
        full_name: "مدير الفرع",
        email: "branch@example.com",
        role: "admin",
      },
      profile: {
        id: "branch-admin-uuid",
        username: "branch_admin",
        full_name: "مدير الفرع",
        email: "branch@example.com",
        role: "admin",
      } as any,
    });

    expect(getCachedSupabaseAuthValidation(session)?.activeUser.role).toBe("admin");
  });


});
