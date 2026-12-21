import { beforeEach, describe, expect, it, vi } from "vitest";

const { database, mockFrom, mockGetSession } = vi.hoisted(() => {
  const database: {
    row: any;
    writes: Array<{ action: string; filters: Record<string, any>; values?: any }>;
  } = {
    row: null,
    writes: [],
  };

  const from = vi.fn((table: string) => {
    let action = "select";
    let values: any = null;
    const filters: Record<string, any> = {};
    const builder: any = {};

    builder.select = vi.fn(() => builder);
    builder.eq = vi.fn((column: string, value: any) => {
      filters[column] = value;
      return builder;
    });
    builder.is = vi.fn((column: string, value: any) => {
      filters[column] = value;
      return builder;
    });
    builder.update = vi.fn((nextValues: any) => {
      action = "update";
      values = nextValues;
      return builder;
    });
    builder.insert = vi.fn((nextValues: any) => {
      action = "insert";
      values = nextValues;
      return builder;
    });
    builder.upsert = vi.fn((nextValues: any) => {
      action = "upsert";
      values = nextValues;
      return builder;
    });
    builder.delete = vi.fn(() => {
      action = "delete";
      return builder;
    });
    builder.maybeSingle = vi.fn(async () => {
      if (table !== "erp_store_state") return { data: null, error: null };

      if (action === "select") {
        const row = database.row && database.row.id === filters.id ? database.row : null;
        return { data: row ? structuredClone(row) : null, error: null };
      }

      database.writes.push({ action, filters: { ...filters }, values: structuredClone(values) });
      if (action === "insert") {
        if (database.row) {
          return { data: null, error: { code: "23505", message: "duplicate key" } };
        }
        database.row = structuredClone(values);
        return {
          data: { id: database.row.id, updated_at: database.row.updated_at },
          error: null,
        };
      }

      if (action === "update") {
        if (!database.row || database.row.id !== filters.id) {
          return { data: null, error: null };
        }
        for (const [column, expected] of Object.entries(filters)) {
          if ((database.row as any)[column] !== expected) {
            return { data: null, error: null };
          }
        }
        database.row = { ...database.row, ...structuredClone(values) };
        return {
          data: { id: database.row.id, updated_at: database.row.updated_at },
          error: null,
        };
      }

      return { data: null, error: null };
    });

    return builder;
  });

  return {
    database,
    mockFrom: from,
    mockGetSession: vi.fn(),
  };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
    },
    from: (table: string) => mockFrom(table),
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(() => ({})),
      send: vi.fn(() => Promise.resolve("ok")),
    })),
    removeChannel: vi.fn(() => Promise.resolve()),
  },
}));

import {
  pullGlobalErpStateFromSupabase,
  pushGlobalErpStateToSupabase,
  resetCloudSyncCaches,
  mergeById,
} from "./appSync";
import { erpStore } from "./erpStore";

describe("global ERP snapshot conflict safety", () => {
  beforeEach(() => {
    localStorage.clear();
    resetCloudSyncCaches();
    mockGetSession.mockReset();
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: "user-cloud-1" } } },
    });
    database.writes = [];

    const fresh = erpStore.getDefaultState() as any;
    fresh._updatedAt = Date.now() - 10_000;
    fresh.treasuries = [];
    fresh.vouchers = [];
    fresh.deletedEntities = {};
    erpStore.state = fresh;
  });

  it("refuses an empty/stale device upload until a full cloud snapshot has been confirmed", async () => {
    database.row = {
      id: "global_erp_state",
      updated_at: "2026-12-18T08:00:00.000Z",
      state: {
        _updatedAt: Date.now() - 5_000,
        productionResetEpoch: Number((erpStore.getState() as any).productionResetEpoch || 0),
        deletedEntities: {},
        treasuries: [{ id: "treasury-from-cloud", name_ar: "Cloud USD", balance: 90 }],
        vouchers: [
          {
            id: "voucher-from-cloud",
            type: "receipt",
            amount: 90,
            currency: "USD",
            created_at: "2026-12-18T08:00:00.000Z",
          },
        ],
      },
    };

    // This is the old-device startup case: no cloud read has happened yet.
    const blocked = await pushGlobalErpStateToSupabase({ force: true });
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe("cloud-snapshot-not-confirmed");
    expect(database.writes).toHaveLength(0);

    const pulled = await pullGlobalErpStateFromSupabase({ force: true });
    expect(pulled.ok).toBe(true);
    expect(pulled.applied).toBe(true);
    expect(erpStore.getState().treasuries.some((item: any) => item.id === "treasury-from-cloud")).toBe(
      true,
    );
    expect(erpStore.getState().vouchers.some((item: any) => item.id === "voucher-from-cloud")).toBe(
      true,
    );
  });

  it("keeps archived soft-deleted treasuries when restoring a local snapshot", () => {
    const deletedAt = Date.parse("2026-12-16T10:00:00.000Z");
    const localTombstones = Object.fromEntries(
      Array.from({ length: 25 }, (_, index) => [`treasury-${index + 1}`, deletedAt]),
    );
    const snapshot = {
      ...(erpStore.getDefaultState() as any),
      treasuries: [
        {
          id: "tr-1",
          name_ar: "خزينة الكاشير",
          account_code: "13010130",
          deleted: false,
          updated_at: "2026-12-18T10:00:00.000Z",
        },
        ...Array.from({ length: 27 }, (_, index) => ({
          id: `treasury-${index + 1}`,
          name_ar: `Treasury ${index + 1}`,
          deleted: index < 25,
          updated_at: index < 25 ? "2026-12-15T10:00:00.000Z" : "2026-12-18T10:00:00.000Z",
        })),
      ],
      deletedEntities: { treasuries: localTombstones },
    };
    localStorage.setItem("erp_store_state", JSON.stringify(snapshot));

    const restored = erpStore.loadState() as any;
    const snapshotTreasuryIds = new Set(snapshot.treasuries.map((item: any) => item.id));
    const restoredSnapshotRows = restored.treasuries.filter((item: any) => snapshotTreasuryIds.has(item.id));
    expect(restoredSnapshotRows).toHaveLength(snapshot.treasuries.length);
    expect(restoredSnapshotRows.filter((item: any) => item.deleted)).toHaveLength(25);
    expect(new Set(restored.treasuries.map((item: any) => item.id)).size).toBe(restored.treasuries.length);
    expect(restoredSnapshotRows.some((item: any) => item.id === "treasury-1" && item.deleted)).toBe(true);
  });

  it("keeps a deleted treasury ledger account inactive through direct account edits", () => {
    const previousState = erpStore.state;
    const fresh = erpStore.getDefaultState() as any;
    fresh.treasuries = [
      {
        id: "archived-treasury",
        account_code: "13010156",
        deleted: true,
        balance: 635000,
      },
    ];
    fresh.accounts = [
      {
        code: "13010156",
        name_ar: "خزينة سوداني مؤرشفة",
        type: "asset",
        level: 4,
        parent_code: "13010",
        balance: 635000,
        initial_balance: 0,
        status: "inactive",
        system_binding: "cash_treasury",
      },
    ];
    erpStore.state = fresh;

    try {
      erpStore.updateAccountStatus("13010156", "active");
      expect(erpStore.state.accounts[0].status).toBe("inactive");

      erpStore.updateAccount("13010156", {
        name_ar: "خزينة مؤرشفة بعد تعديل الاسم",
        status: "active",
      });
      expect(erpStore.state.accounts[0].status).toBe("inactive");

      expect(() =>
        erpStore.updateAccount("13010156", { code: "13010999" }),
      ).toThrow("لا يمكن تغيير كود حساب خزينة مؤرشفة");

      // A code that is also referenced by an active treasury is not globally archived.
      erpStore.state.treasuries.push({
        id: "active-treasury-same-code",
        account_code: "13010156",
        deleted: false,
        balance: 0,
      } as any);
      erpStore.updateAccountStatus("13010156", "active");
      expect(erpStore.state.accounts[0].status).toBe("active");
    } finally {
      erpStore.state = previousState;
      localStorage.removeItem("erp_store_state");
    }
  });

  it("retains soft-deleted treasury rows when older local tombstones meet the cloud snapshot", async () => {
    const deletedAt = Date.parse("2026-12-16T10:00:00.000Z");
    const localTombstones = Object.fromEntries(
      Array.from({ length: 25 }, (_, index) => [`treasury-${index + 1}`, deletedAt]),
    );
    const fresh = erpStore.getDefaultState() as any;
    fresh._updatedAt = Date.now() - 10_000;
    fresh.productionResetEpoch = Number(fresh.productionResetEpoch || 0);
    fresh.treasuries = [];
    fresh.deletedEntities = { treasuries: localTombstones };
    erpStore.state = fresh;

    const cloudTreasuries = Array.from({ length: 28 }, (_, index) => ({
      id: `treasury-${index + 1}`,
      name_ar: `Treasury ${index + 1}`,
      deleted: index < 25,
      updated_at: index < 25 ? "2026-12-15T10:00:00.000Z" : "2026-12-18T10:00:00.000Z",
    }));
    database.row = {
      id: "global_erp_state",
      updated_at: "2026-12-18T10:00:00.000Z",
      state: {
        _updatedAt: Date.now() - 5_000,
        productionResetEpoch: Number(fresh.productionResetEpoch || 0),
        deletedEntities: {},
        treasuries: cloudTreasuries,
      },
    };

    const pulled = await pullGlobalErpStateFromSupabase({ force: true });
    expect(pulled.ok).toBe(true);

    const mergedTreasuries = erpStore.getState().treasuries as any[];
    expect(mergedTreasuries).toHaveLength(28);
    expect(mergedTreasuries.filter((item) => item.deleted)).toHaveLength(25);
    expect(mergedTreasuries.some((item) => item.id === "treasury-1" && item.deleted)).toBe(true);
    expect(mergedTreasuries.some((item) => item.id === "treasury-28" && !item.deleted)).toBe(true);

    const pushed = await pushGlobalErpStateToSupabase({ force: true });
    expect(pushed.ok).toBe(true);
    expect(database.row.state.treasuries).toHaveLength(28);
    expect(database.row.state.treasuries.filter((item: any) => item.deleted)).toHaveLength(25);
  });

  it("treats the database full-snapshot retention guard as a retryable conflict", async () => {
    database.row = {
      id: "global_erp_state",
      updated_at: "2026-12-18T10:00:00.000Z",
      state: {
        _updatedAt: Date.now() - 5_000,
        productionResetEpoch: Number((erpStore.getState() as any).productionResetEpoch || 0),
        deletedEntities: {},
        treasuries: [{ id: "treasury-from-cloud", deleted: true }],
      },
    };
    const pulled = await pullGlobalErpStateFromSupabase({ force: true });
    expect(pulled.ok).toBe(true);

    mockFrom.mockImplementationOnce(() => {
      const builder: any = {};
      builder.update = vi.fn(() => builder);
      builder.eq = vi.fn(() => builder);
      builder.is = vi.fn(() => builder);
      builder.select = vi.fn(() => builder);
      builder.maybeSingle = vi.fn(async () => ({
        data: null,
        error: {
          code: "23514",
          message:
            'Blocked possible stale/full-state overwrite: key "treasuries" would shrink from 28 to 3.',
        },
      }));
      return builder;
    });

    const rejected = await pushGlobalErpStateToSupabase({ force: true });
    expect(rejected.ok).toBe(false);
    expect(rejected.conflict).toBe(true);
  });

  it("rejects a stale revision, pulls the concurrent update, and saves the merged result", async () => {
    database.row = {
      id: "global_erp_state",
      updated_at: "2026-12-18T08:00:00.000Z",
      state: {
        _updatedAt: Date.now() - 5_000,
        productionResetEpoch: Number((erpStore.getState() as any).productionResetEpoch || 0),
        deletedEntities: {},
        treasuries: [{ id: "treasury-from-cloud", name_ar: "Cloud USD", balance: 90 }],
        vouchers: [
          {
            id: "voucher-from-cloud",
            type: "receipt",
            amount: 90,
            currency: "USD",
            created_at: "2026-12-18T08:00:00.000Z",
          },
        ],
      },
    };

    await pullGlobalErpStateFromSupabase({ force: true });

    // A valid local offline record is added after the initial cloud read.
    erpStore.state.vouchers.push({
      id: "voucher-created-offline",
      type: "receipt",
      amount: 25,
      currency: "USD",
      created_at: "2026-12-18T08:30:00.000Z",
    } as any);

    // Device A changes the cloud after this device's initial pull.
    database.row = {
      ...database.row,
      updated_at: "2026-12-18T09:00:00.000Z",
      state: {
        ...database.row.state,
        _updatedAt: Date.now(),
        vouchers: [
          ...database.row.state.vouchers,
          {
            id: "voucher-created-on-device-a",
            type: "receipt",
            amount: 40,
            currency: "USD",
            created_at: "2026-12-18T09:00:00.000Z",
          },
        ],
      },
    };

    const staleWrite = await pushGlobalErpStateToSupabase({ force: true });
    expect(staleWrite.ok).toBe(false);
    expect(staleWrite.conflict).toBe(true);
    expect(database.row.state.vouchers.some((item: any) => item.id === "voucher-created-on-device-a")).toBe(
      true,
    );

    // The device must pull/merge the newer cloud revision before retrying.
    const refreshed = await pullGlobalErpStateFromSupabase({ force: true });
    expect(refreshed.ok).toBe(true);
    const mergedVoucherIds = (erpStore.getState().vouchers || []).map((item: any) => item.id);
    expect(mergedVoucherIds).toContain("voucher-from-cloud");
    expect(mergedVoucherIds).toContain("voucher-created-offline");
    expect(mergedVoucherIds).toContain("voucher-created-on-device-a");

    const protectedRetry = await pushGlobalErpStateToSupabase({ force: true });
    expect(protectedRetry.ok).toBe(true);
    const finalCloudIds = (database.row.state.vouchers || []).map((item: any) => item.id);
    expect(finalCloudIds).toContain("voucher-from-cloud");
    expect(finalCloudIds).toContain("voucher-created-offline");
    expect(finalCloudIds).toContain("voucher-created-on-device-a");
    expect(database.row.state.treasuries.some((item: any) => item.id === "treasury-from-cloud")).toBe(
      true,
    );
  });
  it("does not let an offline-only marker make a stale same-ID record beat the cloud version", async () => {
    const sharedCreatedAt = "2026-12-18T07:00:00.000Z";
    const fresh = erpStore.getDefaultState() as any;
    fresh._updatedAt = Date.now() - 20_000;
    fresh.productionResetEpoch = Number(fresh.productionResetEpoch || 0);
    fresh.vouchers = [
      {
        id: "voucher-same-id",
        type: "receipt",
        description: "Old local copy",
        amount: 20,
        currency: "USD",
        created_at: sharedCreatedAt,
      },
    ];
    fresh.deletedEntities = {};
    erpStore.state = fresh;

    // The device was offline, but it made no edits to this record.
    localStorage.setItem("restocash_offline_pending_sync_v1", "1");
    database.row = {
      id: "global_erp_state",
      updated_at: "2026-12-18T09:00:00.000Z",
      state: {
        _updatedAt: Date.now() - 5_000,
        productionResetEpoch: Number(fresh.productionResetEpoch || 0),
        deletedEntities: {},
        vouchers: [
          {
            id: "voucher-same-id",
            type: "receipt",
            description: "New cloud copy",
            amount: 90,
            currency: "USD",
            created_at: sharedCreatedAt,
          },
        ],
      },
    };

    const pulled = await pullGlobalErpStateFromSupabase({ force: true });
    expect(pulled.ok).toBe(true);
    const merged = erpStore.getState().vouchers.find((item: any) => item.id === "voucher-same-id");
    expect(merged?.amount).toBe(90);
    expect(merged?.description).toBe("New cloud copy");
  });

  it("advances _updatedAt past a future-clocked cloud snapshot and treats PostgreSQL 40001 as a conflict", async () => {
    const futureCloudTs = Date.now() + 120_000;
    database.row = {
      id: "global_erp_state",
      updated_at: "2026-12-18T10:00:00.000Z",
      state: {
        _updatedAt: futureCloudTs,
        productionResetEpoch: Number((erpStore.getState() as any).productionResetEpoch || 0),
        deletedEntities: {},
        vouchers: [
          {
            id: "voucher-future-clock",
            type: "receipt",
            amount: 50,
            currency: "USD",
            created_at: "2026-12-18T10:00:00.000Z",
          },
        ],
      },
    };

    const pulled = await pullGlobalErpStateFromSupabase({ force: true });
    expect(pulled.ok).toBe(true);

    // Simulate a Windows PC whose clock is behind the cloud device
    (erpStore.state as any)._updatedAt = Date.now() - 60_000;
    const pushed = await pushGlobalErpStateToSupabase({ force: true });
    expect(pushed.ok).toBe(true);
    expect(database.row.state._updatedAt).toBeGreaterThan(futureCloudTs);

    // Simulate the DB stale-snapshot guard raising PostgreSQL ERRCODE 40001
    mockFrom.mockImplementationOnce(() => {
      const builder: any = {};
      builder.update = vi.fn(() => builder);
      builder.eq = vi.fn(() => builder);
      builder.is = vi.fn(() => builder);
      builder.select = vi.fn(() => builder);
      builder.maybeSingle = vi.fn(async () => ({
        data: null,
        error: {
          code: "40001",
          message:
            "ERP_SYNC_STALE_SNAPSHOT_REJECTED: the incoming ERP snapshot is older than the current cloud revision.",
        },
      }));
      return builder;
    });

    const conflictResult = await pushGlobalErpStateToSupabase({ force: true });
    expect(conflictResult.ok).toBe(false);
    expect(conflictResult.conflict).toBe(true);
  });

});


describe("incremental restore conflict watermarks", () => {
  const createdAt = "2026-12-17T18:34:15.175Z";
  const restoreAt = Date.parse("2026-12-21T13:30:00.000Z");

  it("keeps a restored voucher active when an older offline soft-delete is replayed", () => {
    const merged = mergeById(
      [{
        id: "voucher-restored",
        reference_number: "PV-2026-0036",
        amount: 20,
        created_at: createdAt,
        deleted: false,
        _syncRestoreAt: restoreAt,
        _updatedAt: restoreAt,
      }],
      [{
        id: "voucher-restored",
        reference_number: "PV-2026-0036",
        amount: 20,
        created_at: createdAt,
        deleted: true,
      }],
      new Set(),
      undefined,
      { preserveSoftDeleted: true },
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].deleted).toBe(false);
    expect(merged[0]._syncRestoreAt).toBe(restoreAt);
    expect(merged[0].created_at).toBe(createdAt);
  });

  it("lets a verified restored cloud voucher supersede an old local deleted copy", () => {
    const merged = mergeById(
      [{
        id: "voucher-restored",
        reference_number: "PV-2026-0036",
        amount: 20,
        created_at: createdAt,
        deleted: true,
      }],
      [{
        id: "voucher-restored",
        reference_number: "PV-2026-0036",
        amount: 20,
        created_at: createdAt,
        deleted: false,
        _syncRestoreAt: restoreAt,
        _updatedAt: restoreAt,
      }],
      new Set(),
      undefined,
      { preserveSoftDeleted: true },
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].deleted).toBe(false);
    expect(merged[0].created_at).toBe(createdAt);
  });

  it("does not allow an equal-timestamp soft-delete to hide an active voucher", () => {
    const merged = mergeById(
      [{
        id: "voucher-equal-timestamp",
        created_at: createdAt,
        deleted: false,
      }],
      [{
        id: "voucher-equal-timestamp",
        created_at: createdAt,
        deleted: true,
      }],
      new Set(),
      undefined,
      { preserveSoftDeleted: true },
    );

    expect(merged[0].deleted).toBe(false);
  });
});
