import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  from: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
    },
    from: mocks.from,
  },
}));

import { tableOrdersStore } from "./tableOrdersStore";

const ORDER_ID = "00000000-0000-4000-8888-202612190901";
const originalOnline = navigator.onLine;

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value,
  });
}

function enqueueOrder() {
  tableOrdersStore.enqueueOfflineOrderSync({
    id: ORDER_ID,
    operation: "upsert",
    payload: {
      id: ORDER_ID,
      table_id: null,
      order_type: "takeaway",
      status: "pending",
      items: [{ id: "menu-item-1", quantity: 1 }],
      subtotal: 10,
      tax: 0,
      total: 10,
      payment_method: "cash",
      notes: "offline outbox test",
      created_at: "2026-12-19T13:00:00.000Z",
    },
  });
}

describe("POS offline outbox replay safety", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.getSession.mockReset();
    mocks.from.mockReset();
    mocks.upsert.mockReset();
    mocks.upsert.mockResolvedValue({ data: [{ id: ORDER_ID }], error: null });
    mocks.from.mockReturnValue({ upsert: mocks.upsert });
    setOnline(true);
  });

  afterEach(() => {
    setOnline(originalOnline);
  });

  it("retains queued orders while the device is offline", async () => {
    enqueueOrder();
    setOnline(false);

    await expect(tableOrdersStore.flushOfflineOrderQueue()).resolves.toBe(0);

    expect(tableOrdersStore.getOfflineQueue()).toHaveLength(1);
    expect(mocks.getSession).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("retains queued orders until an authenticated cloud session is restored", async () => {
    enqueueOrder();
    mocks.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });

    await expect(tableOrdersStore.flushOfflineOrderQueue()).resolves.toBe(0);

    expect(tableOrdersStore.getOfflineQueue()).toHaveLength(1);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("replays the same permanent order ID only after connectivity and authentication return", async () => {
    enqueueOrder();
    mocks.getSession.mockResolvedValue({
      data: { session: { user: { id: "staff-user-1" } } },
      error: null,
    });

    const synced = await tableOrdersStore.flushOfflineOrderQueue();

    expect(synced).toBe(1);
    expect(mocks.from).toHaveBeenCalledWith("orders");
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.upsert.mock.calls[0][0].id).toBe(ORDER_ID);
    expect(mocks.upsert.mock.calls[0][1]).toEqual({ onConflict: "id" });
    expect(tableOrdersStore.getOfflineQueue()).toHaveLength(0);
  });
});
