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

  it("does not mark a signed-out local-only app as cloud-connected", () => {
    const status = getAppSyncStatus();

    expect(status.hasCloudSession).toBe(false);
    expect(status.connected).toBe(false);
    expect(status.mode).toBe("local");
  });
});
