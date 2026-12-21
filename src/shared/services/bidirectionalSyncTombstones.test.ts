import { describe, it, expect, beforeEach, vi } from "vitest";
import { buildCompactErpPayload, applyIncomingErpPayload, mergeById } from "./appSync";
import { erpStore } from "./erpStore";
import { localWarehouseStore } from "@/features/inventory/services/warehouseStore";

vi.mock("@/integrations/supabase/client", () => {
  const makeChain = () => {
    const chain: any = {
      select: vi.fn(() => chain),
      in: vi.fn(() => Promise.resolve({ data: [], error: null })),
      eq: vi.fn(() => Promise.resolve({ data: [], error: null })),
      neq: vi.fn(() => Promise.resolve({ data: [], error: null })),
      update: vi.fn(() => chain),
      delete: vi.fn(() => chain),
      upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
      order: vi.fn(() => chain),
      limit: vi.fn(() => Promise.resolve({ data: [], error: null })),
      maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
    };
    return chain;
  };
  return {
    supabase: {
      from: vi.fn(() => makeChain()),
      auth: {
        getSession: vi.fn(() => Promise.resolve({ data: { session: null } })),
      },
      channel: vi.fn(() => ({
        on: vi.fn().mockReturnThis(),
        subscribe: vi.fn((cb?: any) => {
          cb?.("SUBSCRIBED");
          return {};
        }),
        send: vi.fn(() => Promise.resolve("ok")),
      })),
      removeChannel: vi.fn(() => Promise.resolve()),
    },
  };
});

function resetFreshStoreState() {
  localStorage.clear();
  erpStore.state = erpStore.getDefaultState();
  (erpStore.state as any)._updatedAt = Date.now() - 50_000;
  localStorage.setItem("erp_store_state", JSON.stringify(erpStore.state));
}

describe("Bidirectional Multi-Device Sync & Deletion Tombstones", () => {
  beforeEach(() => {
    resetFreshStoreState();
  });

  it("does not resurrect tombstoned treasuries or GL accounts from stale rows with later updated_at values", () => {
    const deletedAt = Date.now() - 10_000;
    const staleUpdatedAt = new Date(deletedAt + 5_000).toISOString();
    const staleTreasury: Record<string, any> = {
      id: "tr-retired-cache",
      created_at: staleUpdatedAt,
      updated_at: staleUpdatedAt,
    };
    const treasuryTombstones = { "tr-retired-cache": deletedAt };

    const mergedTreasuries = mergeById(
      [staleTreasury],
      [],
      new Set(),
      undefined,
      {
        deletedTimestamps: treasuryTombstones,
        preserveSoftDeleted: true,
        requireExplicitRestore: true,
      },
    );
    expect(mergedTreasuries).toHaveLength(1);
    expect(mergedTreasuries[0].deleted).toBe(true);
    expect(treasuryTombstones["tr-retired-cache"]).toBe(deletedAt);

    const explicitlyRestoredTreasury = mergeById(
      [{ ...staleTreasury, _syncRestoreAt: deletedAt + 20_000 }],
      [],
      new Set(),
      undefined,
      {
        deletedTimestamps: { "tr-retired-cache": deletedAt },
        preserveSoftDeleted: true,
        requireExplicitRestore: true,
      },
    );
    expect(explicitlyRestoredTreasury).toHaveLength(1);
    expect((explicitlyRestoredTreasury[0] as any).deleted).not.toBe(true);

    const mergedAccounts = mergeById(
      [{ code: "13010101", created_at: staleUpdatedAt, updated_at: staleUpdatedAt }],
      [],
      new Set(),
      undefined,
      {
        deletedTimestamps: { "13010101": deletedAt },
        idExtractor: (account: any) => String(account?.code || ""),
        requireExplicitRestore: true,
      },
    );
    expect(mergedAccounts).toHaveLength(0);
  });

  it("derives a durable tombstone from a remote soft-deleted treasury before merging a newer stale local copy", () => {
    const deletedAt = Date.now() - 60_000;
    const staleLocalUpdatedAt = new Date(deletedAt + 30_000).toISOString();
    const remoteDeletedUpdatedAt = new Date(deletedAt).toISOString();
    const state = erpStore.getState() as any;
    state.treasuries = [
      {
        id: "tr-legacy-remote-delete",
        name_ar: "خزينة قديمة محذوفة من السحابة",
        type: "cash",
        currency: "USD",
        balance: 0,
        deleted: false,
        updated_at: staleLocalUpdatedAt,
      },
    ];
    state.deletedEntities = { treasuries: {}, accounts: {} };

    const incoming = buildCompactErpPayload() as any;
    incoming.treasuries = [
      {
        id: "tr-legacy-remote-delete",
        name_ar: "خزينة قديمة محذوفة من السحابة",
        type: "cash",
        currency: "USD",
        balance: 0,
        deleted: true,
        updated_at: remoteDeletedUpdatedAt,
      },
    ];
    incoming.deletedEntities = { treasuries: {}, accounts: {} };

    applyIncomingErpPayload(incoming);
    const mergedState = erpStore.getState() as any;
    expect(mergedState.deletedEntities.treasuries["tr-legacy-remote-delete"]).toBeGreaterThan(0);
    expect(
      mergedState.treasuries.some(
        (treasury: any) => treasury.id === "tr-legacy-remote-delete" && !treasury.deleted,
      ),
    ).toBe(false);
    expect(erpStore.getTreasuries().some((treasury) => treasury.id === "tr-legacy-remote-delete")).toBe(false);
  });

  it("backfills a missing tombstone for legacy soft-deleted treasury rows before returning active safes", () => {
    const state = erpStore.getDefaultState() as any;
    const legacyDeletedTreasury = {
      ...state.treasuries[0],
      id: "tr-legacy-soft-deleted",
      deleted: true,
      updated_at: new Date(Date.now() - 60_000).toISOString(),
    };
    state.treasuries = [legacyDeletedTreasury];
    state.deletedEntities = { treasuries: {}, accounts: {} };
    localStorage.setItem("erp_store_state", JSON.stringify(state));

    erpStore.state = erpStore.loadState();
    expect((erpStore.state as any).deletedEntities.treasuries[legacyDeletedTreasury.id]).toBeGreaterThan(0);
    expect(erpStore.state.treasuries.some((treasury) => treasury.id === legacyDeletedTreasury.id)).toBe(true);
    expect(erpStore.getTreasuries().some((treasury) => treasury.id === legacyDeletedTreasury.id)).toBe(false);
  });

  it("keeps a deleted treasury deleted when pulling stale DB state, persists the deletion tombstone, survives reload, and deletes it on Device B", () => {
    const oldIso = new Date(Date.now() - 60_000).toISOString();
    const created = erpStore.addTreasury({
      id: "tr-branch-test-1",
      name_ar: "خزينة فرعية للتجربة",
      type: "cash",
      currency: "USD",
      opening_balance: 0,
    });
    // Backdate the treasury as if it already existed on DB and Device B
    const trRef = erpStore.state.treasuries.find((t) => t.id === created.id) as any;
    trRef.created_at = oldIso;
    trRef.updated_at = oldIso;
    erpStore.saveState();

    // Snapshot what Supabase & Device B still have before Device A deletes the treasury
    const staleDbPayload = buildCompactErpPayload();
    staleDbPayload._updatedAt = Date.now() - 30_000;
    expect(staleDbPayload.treasuries.some((t: any) => t.id === created.id)).toBe(true);

    // Device A deletes the treasury
    erpStore.deleteTreasury(created.id);
    expect(erpStore.state.treasuries.some((t) => t.id === created.id)).toBe(false);
    expect((erpStore.state as any).deletedEntities?.treasuries?.[created.id]).toBeGreaterThan(0);

    // Device A syncs against stale Supabase DB (which still contains the treasury)
    applyIncomingErpPayload(staleDbPayload);
    expect(erpStore.state.treasuries.some((t) => t.id === created.id)).toBe(false);

    // Outbound payload pushed from Device A to Supabase must exclude the treasury and carry its tombstone
    const outboundToDb = buildCompactErpPayload();
    expect(outboundToDb.treasuries.some((t: any) => t.id === created.id)).toBe(false);
    expect(outboundToDb.deletedEntities?.treasuries?.[created.id]).toBeGreaterThan(0);

    // Reloading localStorage on Device A must NOT resurrect the deleted treasury
    erpStore.state = erpStore.loadState();
    expect(erpStore.state.treasuries.some((t) => t.id === created.id)).toBe(false);

    // Now simulate Device B (which still has the old treasury locally) receiving Device A's synced payload
    resetFreshStoreState();
    erpStore.state.treasuries.push({
      ...trRef,
      created_at: oldIso,
      updated_at: oldIso,
    });
    expect(erpStore.state.treasuries.some((t) => t.id === created.id)).toBe(true);

    applyIncomingErpPayload(outboundToDb);
    expect(erpStore.state.treasuries.some((t) => t.id === created.id && !t.deleted)).toBe(false);
    expect(erpStore.getTreasuries().some((t) => t.id === created.id)).toBe(false);
    expect((erpStore.state as any).deletedEntities?.treasuries?.[created.id]).toBeGreaterThan(0);
  });

  it("never re-seeds a deleted default treasury after reload or sync", () => {
    const defaultTreasury = erpStore.state.treasuries[0];
    expect(defaultTreasury).toBeDefined();
    if (!defaultTreasury) return;
    defaultTreasury.balance = 0;

    erpStore.deleteTreasury(defaultTreasury.id);
    expect(erpStore.state.treasuries.some((t) => t.id === defaultTreasury.id)).toBe(false);

    const reloaded = erpStore.loadState();
    expect(reloaded.treasuries.some((t) => t.id === defaultTreasury.id)).toBe(false);
  });

  it("preserves newer local edits on Device A against older DB state and propagates them to Device B", () => {
    const oldIso = new Date(Date.now() - 60_000).toISOString();
    const tr = erpStore.addTreasury({
      id: "tr-edit-sync",
      name_ar: "الاسم القديم",
      type: "cash",
      currency: "USD",
      opening_balance: 500,
    });
    const trRef = erpStore.state.treasuries.find((t) => t.id === tr.id) as any;
    trRef.created_at = oldIso;
    trRef.updated_at = oldIso;
    erpStore.saveState();

    const staleDbPayload = buildCompactErpPayload();
    staleDbPayload._updatedAt = Date.now() - 30_000;

    // Device A edits the treasury name and deposits 250
    erpStore.updateTreasury(tr.id, { name_ar: "الاسم المعدل على الجهاز أ" });
    erpStore.depositToTreasury(tr.id, 250, "USD", "إيداع أوفلاين");

    // Device A pulls stale DB snapshot — local edits MUST win
    applyIncomingErpPayload(staleDbPayload);
    const afterPull = erpStore.state.treasuries.find((t) => t.id === tr.id);
    expect(afterPull?.name_ar).toBe("الاسم المعدل على الجهاز أ");
    expect(afterPull?.balance).toBe(750);

    // Propagate Device A's payload to Device B (which had the old name & balance)
    const pushedPayload = buildCompactErpPayload();
    resetFreshStoreState();
    erpStore.state.treasuries.push({
      ...trRef,
      name_ar: "الاسم القديم",
      balance: 500,
      updated_at: oldIso,
    });
    applyIncomingErpPayload(pushedPayload);
    const onDeviceB = erpStore.state.treasuries.find((t) => t.id === tr.id);
    expect(onDeviceB?.name_ar).toBe("الاسم المعدل على الجهاز أ");
    expect(onDeviceB?.balance).toBe(750);
  });

  it("merges concurrent offline operations from Device A and Device B without dropping either side's work", () => {
    const oldIso = new Date(Date.now() - 60_000).toISOString();
    const shopX = {
      id: "shop-offline-x",
      shop_number: "S-99",
      tenant_name: "محل مؤقت",
      status: "vacant",
      monthly_rent: 1000,
      created_at: oldIso,
      updated_at: oldIso,
    };
    erpStore.state.mallShops = [shopX as any];
    erpStore.saveState();

    // Device B snapshot: adds a voucher while offline (still has shopX)
    const deviceBPayload = buildCompactErpPayload();
    deviceBPayload.vouchers = [
      {
        id: "vch-device-b-1",
        type: "receipt",
        amount: 300,
        currency: "USD",
        description: "سند من الجهاز ب",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    // Device A while offline: creates a new treasury and deletes shopX
    const trA = erpStore.addTreasury({
      id: "tr-device-a-1",
      name_ar: "خزينة الجهاز أ",
      type: "cash",
      currency: "USD",
      opening_balance: 100,
    });
    erpStore.deleteMallShop(shopX.id);

    // Bidirectional merge on Device A with Device B's payload
    applyIncomingErpPayload(deviceBPayload);

    // Both Device A's new treasury and Device B's new voucher exist, while shopX stays deleted
    expect(erpStore.state.treasuries.some((t) => t.id === trA.id)).toBe(true);
    expect(erpStore.state.vouchers.some((v) => v.id === "vch-device-b-1")).toBe(true);
    expect(erpStore.state.mallShops.some((s) => s.id === shopX.id)).toBe(false);
  });

  it("keeps soft-deleted vouchers and suppliers deleted across stale DB syncs and propagates soft-deletion to Device B", () => {
    const oldIso = new Date(Date.now() - 60_000).toISOString();
    const { supplier } = erpStore.addSupplier("مورد للتجربة", "0912345678");
    const supRef = erpStore.state.suppliers.find((s) => s.id === supplier.id) as any;
    supRef.created_at = oldIso;
    supRef.updated_at = oldIso;

    const activeTreasuryId = erpStore.state.treasuries[0]?.id || "tr-1";
    const staleVoucher: any = {
      id: "vch-soft-del-1",
      type: "receipt",
      amount: 100,
      currency: "USD",
      treasury_id: activeTreasuryId,
      description: "سند سيتم حذفه",
      deleted: false,
      created_at: oldIso,
      updated_at: oldIso,
    };
    erpStore.state.vouchers.push(staleVoucher);
    erpStore.saveState();

    const staleDbPayload = buildCompactErpPayload();
    staleDbPayload._updatedAt = Date.now() - 30_000;

    // Delete both on Device A
    erpStore.deleteSupplier(supplier.id);
    erpStore.deleteVoucher(staleVoucher.id);
    expect(erpStore.getSuppliers().some((s) => s.id === supplier.id)).toBe(false);
    expect(erpStore.state.vouchers.find((v) => v.id === staleVoucher.id)?.deleted).toBe(true);

    // Pull stale DB state where both have deleted: false
    applyIncomingErpPayload(staleDbPayload);
    expect(erpStore.getSuppliers().some((s) => s.id === supplier.id)).toBe(false);
    expect(erpStore.state.vouchers.find((v) => v.id === staleVoucher.id)?.deleted).toBe(true);

    // Sync to Device B where both are still active
    const outbound = buildCompactErpPayload();
    resetFreshStoreState();
    erpStore.state.suppliers.push({ ...supRef, deleted: false });
    erpStore.state.vouchers.push({ ...staleVoucher, deleted: false });
    applyIncomingErpPayload(outbound);

    expect(erpStore.getSuppliers().some((s) => s.id === supplier.id)).toBe(false);
    expect(erpStore.state.vouchers.find((v) => v.id === staleVoucher.id)?.deleted).toBe(true);
  });

  it("propagates warehouse deletion tombstones across devices and preserves HR employees untouched", () => {
    const initialEmployeeIds = (erpStore.state.employees || []).map((e) => e.id);
    const oldIso = new Date(Date.now() - 60_000).toISOString();

    const wh = localWarehouseStore.createWarehouse({
      name: "مخزن مؤقت للحذف",
      location: "الطابق الثاني",
      is_default: false,
      auto_populate_ingredients: false,
    });
    // Backdate warehouse timestamp to simulate pre-existing DB row
    const list = localWarehouseStore.getWarehouses().map((w) =>
      w.id === wh.id ? { ...w, created_at: oldIso, updated_at: oldIso } : w,
    );
    localWarehouseStore.saveWarehouses(list);

    const staleDbPayload = buildCompactErpPayload();
    expect(staleDbPayload.warehouses.some((w) => w.id === wh.id)).toBe(true);

    // Device A deletes the warehouse
    localWarehouseStore.deleteWarehouse(wh.id);
    expect(localWarehouseStore.getWarehouses().some((w) => w.id === wh.id)).toBe(false);

    // Pulling stale DB state must NOT resurrect the deleted warehouse
    applyIncomingErpPayload(staleDbPayload);
    expect(localWarehouseStore.getWarehouses().some((w) => w.id === wh.id)).toBe(false);

    // Propagate to Device B which still has the warehouse
    const outbound = buildCompactErpPayload();
    expect(outbound.deletedWarehouseIds?.[wh.id]).toBeGreaterThan(0);

    localWarehouseStore.saveWarehouses(list);
    localStorage.removeItem("ydb_deleted_warehouses_v2");
    expect(localWarehouseStore.getWarehouses().some((w) => w.id === wh.id)).toBe(true);

    applyIncomingErpPayload(outbound);
    expect(localWarehouseStore.getWarehouses().some((w) => w.id === wh.id)).toBe(false);

    // HR employees remain completely untouched
    const finalEmployeeIds = (erpStore.state.employees || []).map((e) => e.id);
    for (const empId of initialEmployeeIds) {
      expect(finalEmployeeIds).toContain(empId);
    }
  });
});
