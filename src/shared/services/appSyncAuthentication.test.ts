import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
    from: vi.fn(() => {
      const chain: any = {};
      chain.select = vi.fn(() => chain);
      chain.eq = vi.fn(() => chain);
      chain.maybeSingle = vi.fn(() => Promise.resolve({ data: null, error: null }));
      chain.upsert = vi.fn(() => Promise.resolve({ data: null, error: null }));
      return chain;
    }),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(() => ({})),
      send: vi.fn(() => Promise.resolve("ok")),
    })),
    removeChannel: vi.fn(() => Promise.resolve()),
  },
}));

import {
  getAppSyncStatus,
  resetCloudSyncCaches,
  syncNowWithCloud,
} from "./appSync";

describe("Cloud sync authentication safety", () => {
  beforeEach(() => {
    localStorage.clear();
    resetCloudSyncCaches();
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({ data: { session: null } });
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  it("serializes manual sync requests behind an active automatic sync", async () => {
    let activeReads = 0;
    let maxConcurrentReads = 0;
    let readCount = 0;

    mockGetSession.mockImplementation(async () => {
      readCount += 1;
      activeReads += 1;
      maxConcurrentReads = Math.max(maxConcurrentReads, activeReads);
      await new Promise((resolve) => setTimeout(resolve, 20));
      activeReads -= 1;
      return { data: { session: null } };
    });

    const automaticSync = syncNowWithCloud();
    const manualSync = syncNowWithCloud({ manual: true });
    const [automaticResult, manualResult] = await Promise.all([automaticSync, manualSync]);

    // The manual request is coalesced into one sequential follow-up pass.
    expect(readCount).toBe(2);
    expect(maxConcurrentReads).toBe(1);
    expect(automaticResult.ok).toBe(false);
    expect(manualResult.ok).toBe(false);
  });

  it("keeps offline edits pending and refuses to report success without a Supabase session", async () => {
    localStorage.setItem("restocash_offline_pending_sync_v1", "1");

    const result = await syncNowWithCloud({ manual: true });
    const status = getAppSyncStatus();

    expect(result.ok).toBe(false);
    expect(result.requiresAuthentication).toBe(true);
    expect(status.hasCloudSession).toBe(false);
    expect(status.connected).toBe(false);
    expect(status.pendingOfflineSync).toBe(true);
  });


  it("does not revoke Supabase sessions on other devices during routine sign-out", () => {
    const routineSignOutFiles = [
      "src/shared/services/appSync.ts",
      "src/routes/login.tsx",
      "src/routes/admin.tsx",
      "src/components/auth/LoginView.tsx",
      "src/features/auth/services/authService.ts",
      "src/shared/services/userAuthorization.ts",
    ];

    for (const path of routineSignOutFiles) {
      const source = readFileSync(path, "utf8");
      expect(source).not.toMatch(/supabase\.auth\.signOut\(\s*\)/);
      expect(source).toContain('signOut({ scope: "local" })');
    }
  });

  it("validates and locally recovers a revoked remembered session before manual sync", () => {
    const source = readFileSync("src/shared/services/appSync.ts", "utf8");
    expect(source).toContain("verifyOrRefreshExistingCloudSession(existingSession)");
    expect(source).toContain("supabase.auth.getUser(session.access_token)");
    expect(source).toContain("supabase.auth.refreshSession()");
    expect(source).toContain('supabase.auth.signOut({ scope: "local" })');
  });

  it("recovers a remotely renamed active user by the same Supabase Auth UUID", () => {
    const source = readFileSync("src/shared/services/appSync.ts", "utf8");

    expect(source).toContain("findActiveLocalUserForCloudSync(existingSession?.user?.id)");
    expect(source).toContain("selectDirectoryUserForCloudSync");
    expect(source).toContain("refreshStaleActiveLocalIdentity(localUser)");
  });

  it("does not mark a signed-out local-only app as cloud-connected", () => {
    const status = getAppSyncStatus();

    expect(status.hasCloudSession).toBe(false);
    expect(status.connected).toBe(false);
    expect(status.mode).toBe("local");
  });
});
