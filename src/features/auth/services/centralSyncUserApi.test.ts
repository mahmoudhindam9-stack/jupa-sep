import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
  },
}));

vi.mock("@/shared/services/centralSyncClient", () => ({
  resolveCentralSyncGatewayUrl: () => "https://jupa-sep.vercel.app/api/sync",
  getOrCreateSyncDeviceId: () => "test-device-001",
}));

import {
  invokeCentralManagedUserRpc,
  readCentralProfile,
  readCentralProfiles,
  updateCentralProfileEmail,
} from "./centralSyncUserApi";

describe("Managed-user API uses the Vercel sync gateway", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: "test-access-token" } },
      error: null,
    });
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ok: true, data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it("reads one profile through Vercel, not the Supabase browser client", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, data: [{ id: "profile-1" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(readCentralProfile("00000000-0000-4000-8000-000000000001")).resolves.toEqual({
      id: "profile-1",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/sync?mode=profile&userId=");
    expect(init.headers.Authorization).toBe("Bearer test-access-token");
    expect(init.headers["X-Device-Id"]).toBe("test-device-001");
  });

  it("reads the user directory through the Vercel gateway", async () => {
    await expect(readCentralProfiles()).resolves.toEqual([]);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "https://jupa-sep.vercel.app/api/sync?mode=profiles",
    );
  });

  it("sends managed-user RPC calls to Vercel with the original authenticated JWT", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, data: { id: "profile-2" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      invokeCentralManagedUserRpc("upsert_managed_user_profile", {
        p_user_id: "profile-2",
        p_username: "cashier",
      }),
    ).resolves.toEqual({ id: "profile-2" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://jupa-sep.vercel.app/api/sync");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer test-access-token");
    expect(JSON.parse(init.body)).toMatchObject({
      mode: "user_rpc",
      rpcName: "upsert_managed_user_profile",
      rpcArgs: { p_user_id: "profile-2", p_username: "cashier" },
      deviceId: "test-device-001",
    });
  });

  it("sends optional profile-email updates through Vercel", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, data: { id: "profile-3", email: "user@example.com" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      updateCentralProfileEmail("profile-3", "User@Example.com"),
    ).resolves.toEqual({ id: "profile-3", email: "user@example.com" });
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toMatchObject({
      mode: "profile_email",
      userId: "profile-3",
      email: "user@example.com",
    });
  });

  it("fails closed when no authenticated cloud session exists", async () => {
    mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    await expect(readCentralProfiles()).rejects.toThrow(/يجب تسجيل الدخول/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not report a failed Vercel request as successful", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: "profile-read-denied" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(readCentralProfiles()).rejects.toThrow("profile-read-denied");
  });
});
