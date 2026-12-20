import { beforeEach, describe, expect, it } from "vitest";
import { erpStore } from "./erpStore";
import {
  applyIncomingDeltaChanges,
  applyIncomingErpPayload,
  buildCompactErpPayload,
  resetCloudSyncCaches,
} from "./appSync";
import {
  clearEntityHashBaseline,
  clearOutboxChanges,
  computeIncrementalChanges,
  markSnapshotBaselineSynced,
} from "./centralSyncClient";
import { buildOfficialMallLeaseContractHtml } from "./mallContractService";

describe("Saved Voucher Categories Persistence/Sync & Lease Contract Clause #4", () => {
  beforeEach(() => {
    localStorage.clear();
    erpStore.state = erpStore.getDefaultState();
    resetCloudSyncCaches();
    clearEntityHashBaseline();
    clearOutboxChanges();
  });

  it("1. initializes customVoucherCategories in default state and persists across reloads", () => {
    expect(Array.isArray(erpStore.state.customVoucherCategories)).toBe(true);

    const created = erpStore.addCustomVoucherCategory({
      type: "payment",
      department: "restaurant",
      name: "  غاز   ومستلزمات مطبخ  ",
      account_code: "520101",
    });

    expect(created).toBeDefined();
    expect(created.id).toBeTruthy();
    expect(created.created_at).toBeTruthy();
    expect(erpStore.state.customVoucherCategories).toHaveLength(1);

    // Reload from localStorage
    const reloaded = (erpStore as any).loadState();
    expect(Array.isArray(reloaded.customVoucherCategories)).toBe(true);
    expect(reloaded.customVoucherCategories).toHaveLength(1);
    expect(reloaded.customVoucherCategories[0].id).toBe(created.id);
    expect(reloaded.customVoucherCategories[0].account_code).toBe("520101");
  });

  it("2. deduplicates strictly on (type, department, normalizedName) while preserving stable id/created_at", () => {
    const first = erpStore.addCustomVoucherCategory({
      type: "payment",
      department: "all",
      name: "كهرباء ومياه",
      account_code: "510100",
    });
    const dup = erpStore.addCustomVoucherCategory({
      type: "payment",
      department: "all",
      name: "  كهرباء   ومياه ",
      account_code: "510200",
    });

    // Different type with same name MUST be kept separately
    const receiptVariant = erpStore.addCustomVoucherCategory({
      type: "receipt",
      department: "all",
      name: "كهرباء ومياه",
      account_code: "410100",
    });

    expect(dup.id).toBe(first.id);
    expect(dup.created_at).toBe(first.created_at);
    expect(dup.account_code).toBe("510200");
    expect(receiptVariant.id).not.toBe(first.id);
    expect(erpStore.state.customVoucherCategories).toHaveLength(2);
  });

  it("3. includes customVoucherCategories in compact payload, incremental delta sync, and remote merge dedupe", () => {
    const basePayload = buildCompactErpPayload();
    expect(Array.isArray(basePayload.customVoucherCategories)).toBe(true);
    markSnapshotBaselineSynced(basePayload);

    erpStore.addCustomVoucherCategory({
      type: "receipt",
      department: "mall",
      name: "إيجار إضافي",
      account_code: "410500",
    });

    const nextPayload = buildCompactErpPayload();
    const deltas = computeIncrementalChanges(nextPayload, "dev-A");
    const catDeltas = deltas.filter((d) => d.entityType === "customVoucherCategories");
    expect(catDeltas).toHaveLength(1);
    expect(catDeltas[0].entityType).toBe("customVoucherCategories");
    expect(catDeltas[0].operation).toBe("upsert");

    // Simulate receiving the delta on a second fresh device
    erpStore.state = erpStore.getDefaultState();
    const applied = applyIncomingDeltaChanges(catDeltas);
    expect(applied.applied).toBe(true);
    expect(erpStore.state.customVoucherCategories).toHaveLength(1);
    expect(erpStore.state.customVoucherCategories[0].name).toBe("إيجار إضافي");

    // Simulate duplicate category arriving from another device with different id
    applyIncomingErpPayload({
      _updatedAt: Date.now() + 5000,
      customVoucherCategories: [
        {
          id: "cat-remote-dup",
          type: "receipt",
          department: "mall",
          name: "  إيجار   إضافي ",
          account_code: "410500",
          created_at: new Date().toISOString(),
        },
      ],
    });
    expect(erpStore.state.customVoucherCategories).toHaveLength(1);
  });

  it("4. preserves fixed lease contract Clause #4 verbatim under Section E", () => {
    const html = buildOfficialMallLeaseContractHtml({
      shop_number: "A-101",
      start_date: "2026-12-01",
      end_date: "2027-11-30",
      monthly_rent: 1000,
      currency: "USD",
    } as any);
    const normalized = html.replace(/\s+/g, " ");
    expect(normalized).toContain("OBLIGATION OF THE SECOND PARTY");
    expect(normalized).toContain(
      "To pay the utilities bill, and any charges in relations to his/her commercial activities, including but not limited to Taxes collected by Juba City Council or Government whether at State Level or Government Level associated with commercial activities.",
    );
  });

  it("5. persists and syncs electricity, water, and energy voucher categories across reopen and two devices without altering vouchers or balances", () => {
    const initialVouchersCount = erpStore.state.vouchers.length;
    const initialTreasurySnapshot = JSON.stringify(erpStore.state.treasury);

    const basePayload = buildCompactErpPayload();
    markSnapshotBaselineSynced(basePayload);

    const elec = erpStore.addCustomVoucherCategory({
      type: "payment",
      department: "all",
      name: "كهرباء",
      account_code: "510101",
    });
    const water = erpStore.addCustomVoucherCategory({
      type: "payment",
      department: "all",
      name: "مياه",
      account_code: "510102",
    });
    const energy = erpStore.addCustomVoucherCategory({
      type: "payment",
      department: "all",
      name: "طاقة",
      account_code: "510103",
    });

    // Close & reopen simulation from localStorage
    const reopened = (erpStore as any).loadState();
    expect(reopened.customVoucherCategories.map((c: any) => c.name)).toEqual([
      "كهرباء",
      "مياه",
      "طاقة",
    ]);

    // Delta sync from device A -> device B
    const deltas = computeIncrementalChanges(buildCompactErpPayload(), "device-A");
    const catDeltas = deltas.filter((d) => d.entityType === "customVoucherCategories");
    expect(catDeltas).toHaveLength(3);

    erpStore.state = erpStore.getDefaultState();
    const applied = applyIncomingDeltaChanges(catDeltas);
    expect(applied.applied).toBe(true);
    expect(erpStore.state.customVoucherCategories).toHaveLength(3);
    expect(erpStore.state.customVoucherCategories.map((c) => c.id)).toEqual(
      expect.arrayContaining([elec.id, water.id, energy.id]),
    );

    // Re-applying same deltas produces zero duplicates
    applyIncomingDeltaChanges(catDeltas);
    expect(erpStore.state.customVoucherCategories).toHaveLength(3);

    // Historical vouchers and treasury balances remain untouched
    expect(erpStore.state.vouchers.length).toBe(initialVouchersCount);
    expect(JSON.stringify(erpStore.state.treasury)).toBe(initialTreasurySnapshot);
  });
});
