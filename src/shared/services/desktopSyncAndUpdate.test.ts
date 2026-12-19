import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { erpStore } from "./erpStore";
import {
  backupLocalStateToDesktopVault,
  DESKTOP_VAULT_EXTRA_KEYS,
  flushAllLocalDataBeforeUpdate,
  restoreFromDesktopVaultIfNeeded,
} from "./appSync";
import { githubUpdateService } from "./githubUpdateService";

describe("Standalone Desktop Auto-Update & Zero-Data-Loss Vault", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    erpStore.saveState();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("backs up local ERP data to the external desktop vault and restores it if browser storage is cleared", async () => {
    const tr = erpStore.getTreasuries()[0];
    expect(tr).toBeDefined();

    // Create a user-entered reservation that MUST survive updates & cache clears
    const res = erpStore.createReservation({
      customer_name: "عميل نسخة الكمبيوتر",
      customer_phone: "+211912345000",
      currency: "USD",
      exchange_rate: 1,
      treasury_id: tr.id,
      park_tickets_amount: 45,
      restaurant_amount: 55,
      total_amount: 100,
      start_datetime: "2026-12-12T10:00",
      end_datetime: "2026-12-12T22:00",
      statement: "حجز يجب حفظه أثناء التحديث",
    });

    let storedVaultSnapshot: any = null;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/local-vault") && init?.method === "POST") {
        storedVaultSnapshot = JSON.parse(String(init.body || "{}"));
        return new Response(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/local-vault")) {
        return new Response(
          JSON.stringify({
            ok: true,
            exists: Boolean(storedVaultSnapshot),
            snapshot: storedVaultSnapshot,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    }) as any;

    const backedUp = await backupLocalStateToDesktopVault();
    expect(backedUp).toBe(true);
    expect(storedVaultSnapshot?.erpState?.reservations?.some((r: any) => r.id === res.id)).toBe(
      true,
    );

    // Simulate browser localStorage being wiped (e.g. OS/browser reset)
    localStorage.removeItem("erp_store_state");
    erpStore.state = erpStore.getDefaultState();
    expect(erpStore.getReservations()).toHaveLength(0);

    // Startup restore pulls user data back safely from the external desktop vault
    const restored = await restoreFromDesktopVaultIfNeeded();
    expect(restored).toBe(true);
    expect(erpStore.getReservations().some((r) => r.id === res.id)).toBe(true);
  });

  it("flushes entered data and triggers local desktop rebuild (/api/check-update) without erasing localStorage", async () => {
    localStorage.setItem("pos_local_orders", JSON.stringify([{ id: "ORD-KEEP-1", total: 25 }]));
    const calledUrls: string[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calledUrls.push(`${init?.method || "GET"} ${url}`);
      if (url.includes("/api/local-vault")) {
        return new Response(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            mode: "offline-desktop",
            version: "1.3.2",
            buildId: "1.3.2-1000",
            isUpdating: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/check-update")) {
        return new Response(
          JSON.stringify({
            ok: true,
            updated: true,
            buildId: "1.3.2-2000",
            commitSha: "abcdef1234567",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as any;

    const flushResult = await flushAllLocalDataBeforeUpdate();
    expect(flushResult.savedLocally).toBe(true);
    expect(flushResult.savedToVault).toBe(true);

    const updateRes = await githubUpdateService.performUpdate();
    expect(updateRes.success).toBe(true);
    expect(calledUrls.some((u) => u.includes("POST /api/local-vault"))).toBe(true);
    expect(calledUrls.some((u) => u.includes("/api/check-update?force=1"))).toBe(true);

    // CRITICAL: User data in localStorage MUST remain 100% untouched after update!
    expect(localStorage.getItem("pos_local_orders")).toContain("ORD-KEEP-1");
    expect(localStorage.getItem("erp_store_state")).toBeTruthy();
  });

  it("hands off a packaged Windows update to the installer instead of reloading the old EXE", async () => {
    const requestedUrls: string[] = [];

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requestedUrls.push(String(init?.method || "GET") + " " + url);

      if (url.includes("/api/local-vault") && init?.method === "POST") {
        return new Response(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            mode: "windows-exe",
            version: "1.3.4",
            buildId: "1.3.4-1000",
            isUpdating: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/check-update")) {
        return new Response(
          JSON.stringify({
            ok: true,
            installerStarted: true,
            remoteVersion: "1.3.5",
            message: "سيغلق البرنامج ويثبت التحديث ثم يعيد التشغيل.",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as any;

    const result = await githubUpdateService.performUpdate();

    expect(result.success).toBe(true);
    expect(result.message).toContain("يعيد التشغيل");
    expect(requestedUrls.some((url) => url.includes("/api/check-update?force=1"))).toBe(true);
  });
  it("does not poll GitHub in the background while editable source changes are being prepared", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const stopAutoUpdate = githubUpdateService.startZeroTouchAutoUpdate();

    await Promise.resolve();
    stopAutoUpdate();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("preserves offline users, pending sync queue, and table orders in the desktop vault and validates EXE server versions", () => {
    expect(DESKTOP_VAULT_EXTRA_KEYS).toContain("local_system_users");
    expect(DESKTOP_VAULT_EXTRA_KEYS).toContain("restocash_pending_user_sync_v1");
    expect(DESKTOP_VAULT_EXTRA_KEYS).toContain("restocash_table_orders_v1");
    expect(DESKTOP_VAULT_EXTRA_KEYS).toContain("restocash_local_tables_v1");
    expect(DESKTOP_VAULT_EXTRA_KEYS).toContain("restocash_offline_pending_sync_v1");

    const mainCjs = fs.readFileSync(
      path.join(process.cwd(), "installer", "desktop-shell", "main.cjs"),
      "utf8",
    );
    expect(mainCjs).toContain("readExpectedAppVersion()");
    expect(mainCjs).toContain("alreadyRunning.version === expectedVersion");

    const serverMjs = fs.readFileSync(
      path.join(process.cwd(), "installer", "run-local-server.mjs"),
      "utf8",
    );
    expect(serverMjs).toContain(`"$HealthUrl = 'http://127.0.0.1:" + PORT + "/api/health'"`);
  });

});
