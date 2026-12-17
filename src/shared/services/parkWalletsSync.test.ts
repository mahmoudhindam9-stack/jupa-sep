import { describe, it, expect, beforeEach } from "vitest";
import { DEFAULT_PARK_OPERATIONAL_TREASURIES } from "./erpDefaults";
import { erpStore } from "./erpStore";
import { applyIncomingErpPayload } from "./appSync";
import { getDefaultPermissionsForRole } from "./userAuthorization";

function loginAsManager() {
  const managerUser = {
    id: "usr-mgr-park-sync-1",
    username: "manager_park_sync",
    full_name: "مدير الحديقة",
    role: "manager",
    permissions: getDefaultPermissionsForRole("manager"),
    is_active: true,
  };
  localStorage.setItem("local_system_users", JSON.stringify([managerUser]));
  localStorage.setItem("restocash_auth_user", managerUser.username);
  localStorage.setItem("restocash_user_role", "manager");
  erpStore.setCurrentUser(managerUser.username);
}

describe("Park Cashier Operational Wallets & Active Treasury Sync", () => {
  beforeEach(() => {
    localStorage.clear();
    loginAsManager();
    const state = erpStore.getState();
    state.parkShifts = [];
    state.parkActiveShift = null;
    state.parkTicketTransactions = [];
    state.treasuryTransactions = [];
    state.deletedEntities = {};
    state.treasuries = [
      {
        id: "tr-park-usd-1",
        name_ar: "خزينة الحديقة الرئيسية - دولار",
        type: "cash",
        currency: "USD",
        balance: 0,
        opening_balance: 0,
        available_balance: 0,
        is_open: true,
        linked_account_id: "1101",
      },
      {
        id: "tr-park-ssp-1",
        name_ar: "خزينة الحديقة الرئيسية - سوداني",
        type: "cash",
        currency: "SSP",
        balance: 0,
        opening_balance: 0,
        available_balance: 0,
        is_open: true,
        linked_account_id: "1101",
      },
    ];
    state.parkOperationalTreasuries = DEFAULT_PARK_OPERATIONAL_TREASURIES.map((w) => ({ ...w }));
    erpStore.saveState();
  });

  it("exposes exactly two default park operational wallets (USD & SSP) without hardcoded tr-1 links", () => {
    expect(DEFAULT_PARK_OPERATIONAL_TREASURIES).toHaveLength(2);
    expect(DEFAULT_PARK_OPERATIONAL_TREASURIES.map((w) => w.id)).toEqual([
      "opt-cash-usd",
      "opt-cash-ssp",
    ]);
    expect(
      DEFAULT_PARK_OPERATIONAL_TREASURIES.every((w) => w.linked_real_treasury_id === ""),
    ).toBe(true);
  });

  it("purges stale or deleted linked_real_treasury_id values and syncs with active safes", () => {
    const state = erpStore.getState();
    // Simulate legacy deleted / stale safe IDs saved in state
    state.parkOperationalTreasuries = [
      {
        id: "opt-cash-usd",
        name_ar: "محفظة قديمة",
        currency: "USD",
        balance: 40,
        linked_real_treasury_id: "tr-deleted-usd-999",
      },
      {
        id: "opt-cash-ssp",
        name_ar: "محفظة سوداني قديمة",
        currency: "SSP",
        balance: 5000,
        linked_real_treasury_id: "tr-1",
      },
    ];

    // Reading via getter automatically sanitizes deleted / non-existent treasury IDs
    const sanitized = erpStore.getParkOperationalTreasuries();
    expect(sanitized).toHaveLength(2);
    expect(sanitized[0].linked_real_treasury_id).toBe("");
    expect(sanitized[1].linked_real_treasury_id).toBe("");
    expect(sanitized[0].balance).toBe(40);
    expect(sanitized[1].balance).toBe(5000);

    // Auto-sync links directly to current active non-deleted safes
    const synced = erpStore.syncParkOperationalTreasuriesWithActiveSafes({ autoMatch: true });
    expect(synced.find((w) => w.id === "opt-cash-usd")?.linked_real_treasury_id).toBe(
      "tr-park-usd-1",
    );
    expect(synced.find((w) => w.id === "opt-cash-ssp")?.linked_real_treasury_id).toBe(
      "tr-park-ssp-1",
    );
    expect(erpStore.areParkOperationalWalletsLinked().linked).toBe(true);
  });

  it("clears wallet links automatically when a linked real treasury is deleted", () => {
    erpStore.updateParkOperationalTreasuryLink("op-park-usd", "tr-park-usd-1");
    erpStore.updateParkOperationalTreasuryLink("SSP", "tr-park-ssp-1");

    expect(
      erpStore.getParkOperationalTreasuries().find((w) => w.id === "opt-cash-usd")
        ?.linked_real_treasury_id,
    ).toBe("tr-park-usd-1");

    // Delete USD treasury (balance is 0)
    erpStore.deleteTreasury("tr-park-usd-1");

    // Deleted treasury no longer appears in active treasuries
    expect(erpStore.getTreasuries().some((t) => t.id === "tr-park-usd-1")).toBe(false);

    // USD wallet link must be automatically cleared while SSP remains linked
    const walletsAfterDelete = erpStore.getParkOperationalTreasuries();
    expect(walletsAfterDelete.find((w) => w.id === "opt-cash-usd")?.linked_real_treasury_id).toBe(
      "",
    );
    expect(walletsAfterDelete.find((w) => w.id === "opt-cash-ssp")?.linked_real_treasury_id).toBe(
      "tr-park-ssp-1",
    );
    expect(erpStore.areParkOperationalWalletsLinked()).toMatchObject({
      linked: false,
      missingCurrencies: ["USD"],
    });

    // Attempting to manually link to a deleted/non-existent treasury rejects to ""
    erpStore.updateParkOperationalTreasuryLink("opt-cash-usd", "tr-park-usd-1");
    expect(
      erpStore.getParkOperationalTreasuries().find((w) => w.id === "opt-cash-usd")
        ?.linked_real_treasury_id,
    ).toBe("");
  });

  it("strips deleted linked_real_treasury_id when merging incoming appSync payloads", () => {
    const state = erpStore.getState();
    const incomingPayload = {
      _updatedAt: Date.now() + 5000,
      productionResetEpoch: Number(state.productionResetEpoch || 0),
      production_golive_reset_2026_12_06: true,
      treasuries: [
        {
          id: "tr-active-usd",
          name_ar: "خزينة الحديقة الدولار النشطة",
          type: "cash",
          currency: "USD",
          balance: 0,
          opening_balance: 0,
          available_balance: 0,
          is_open: true,
        },
        {
          id: "tr-ghost-deleted",
          name_ar: "خزينة محذوفة",
          type: "cash",
          currency: "SSP",
          balance: 0,
          deleted: true,
        },
      ],
      parkOperationalTreasuries: [
        {
          id: "opt-cash-usd",
          name_ar: "محفظة كاشير الحديقة — دولار (USD)",
          currency: "USD",
          balance: 0,
          linked_real_treasury_id: "tr-active-usd",
        },
        {
          id: "opt-cash-ssp",
          name_ar: "محفظة كاشير الحديقة — سوداني (SSP)",
          currency: "SSP",
          balance: 0,
          linked_real_treasury_id: "tr-ghost-deleted",
        },
      ],
    };

    applyIncomingErpPayload(incomingPayload as any);

    const mergedWallets = erpStore.getParkOperationalTreasuries();
    expect(mergedWallets.find((w) => w.id === "opt-cash-usd")?.linked_real_treasury_id).toBe(
      "tr-active-usd",
    );
    expect(mergedWallets.find((w) => w.id === "opt-cash-ssp")?.linked_real_treasury_id).toBe("");
  });
});
