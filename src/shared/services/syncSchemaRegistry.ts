/**
 * Versioned ERP Synchronization Schema Registry
 *
 * Central source of truth describing every approved JSON-based ERP collection,
 * map, scalar setting, and string-set synchronized through the Vercel gateway
 * (`/api/sync`) and PostgreSQL atomic delta RPCs.
 *
 * Security invariants:
 * - Only explicitly registered collection names are accepted (never arbitrary
 *   tables, arbitrary SQL, or unrestricted keys).
 * - Sensitive credential fields are always stripped from `users` records.
 * - Protected master collections require an active admin profile for deletions.
 * - Adding a future JSON-based ERP collection requires registering ONE entry here
 *   (and in the matching SQL migration allowlist if the DB RPC is active).
 */

export const SYNC_SCHEMA_VERSION = "2026-12-20.1";

export type SyncCollectionKind = "array" | "map" | "scalar" | "string_set";
export type SyncOperation = "upsert" | "delete" | "set";

export interface SyncCollectionSpec {
  readonly kind: SyncCollectionKind;
  readonly idField?: string;
  readonly allowedOperations: readonly SyncOperation[];
  readonly deleteRequiresAdmin?: boolean;
  readonly stripFields?: readonly string[];
  readonly description: string;
  /** Optional versioned release tag when the collection was registered */
  readonly sinceVersion?: string;
}

const SENSITIVE_USER_FIELDS = [
  "password",
  "password_hash",
  "hashed_password",
  "access_token",
  "refresh_token",
] as const;

export const SYNC_COLLECTION_REGISTRY: Readonly<Record<string, SyncCollectionSpec>> = Object.freeze({
  // --- Core Master Data (admin required for deletions) ---
  accounts: {
    kind: "array",
    idField: "code",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    description: "Chart of accounts (multi-currency)",
  },
  treasuries: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    description: "Cashboxes and treasuries",
  },
  suppliers: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    description: "Suppliers directory",
  },
  employees: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    description: "HR employee records",
  },
  users: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    stripFields: SENSITIVE_USER_FIELDS,
    description: "Managed application user profiles (credentials stripped)",
  },
  permissionTiers: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    description: "Role permission tiers",
  },

  // --- Financial & Voucher Collections ---
  vouchers: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Receipt and payment vouchers",
  },
  customVoucherCategories: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Saved custom voucher categories (receipt/payment, department, account mapping)",
    sinceVersion: SYNC_SCHEMA_VERSION,
  },
  treasuryTransactions: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Treasury ledger transactions",
  },
  journalEntries: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Double-entry accounting journal entries",
  },
  deletedJournalEntries: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Archived deleted journal entries",
  },
  employeeCustodies: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Employee petty cash custodies",
  },

  // --- HR & Payroll ---
  attendance: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Employee attendance logs",
  },
  loans: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Employee advances and loans",
  },
  payrolls: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Employee payroll runs",
  },

  // --- Restaurant & POS Operations ---
  restaurantShifts: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Restaurant cashier shifts",
  },
  restaurantRefundRecords: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Restaurant refund records",
  },
  restaurantOperationalTreasuries: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Restaurant operational treasury links",
  },
  orders: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "ERP orders history",
  },
  localOrders: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Active POS local orders",
  },
  localTables: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Dining tables status",
  },
  sales_invoices: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "POS sales invoices (snake_case)",
  },
  salesInvoices: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Sales invoices",
  },

  // --- Park, Reservations & Gate ---
  parkShifts: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Park cashier shifts",
  },
  parkTicketTransactions: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Park ticket transactions",
  },
  parkTicketItems: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Park ticket catalog items",
  },
  parkCustomers: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Park customer accounts",
  },
  parkOperationalTreasuries: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Park operational treasury links",
  },
  parkGames: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Park games and attractions",
  },
  reservations: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Event and venue reservations",
  },
  gateScanLogs: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Gate QR scan logs",
  },

  // --- Inventory & Warehouses ---
  purchaseOrders: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Purchase orders",
  },
  purchaseInvoices: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Purchase invoices",
  },
  inventoryDocuments: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Inventory documents",
  },
  inventoryItems: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "ERP inventory items",
  },
  menuRecipes: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Menu item BOM recipes",
  },
  reconciliations: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Stocktake reconciliations",
  },
  warehouses: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Warehouses",
  },
  warehouseInventory: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Per-warehouse inventory stock levels",
  },
  warehouseInventoryItems: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Warehouse inventory item catalog",
  },
  warehouseTransfers: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Warehouse transfers",
  },
  warehouseTransactions: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Warehouse stock transactions",
  },

  // --- Mall & Garden ---
  mallShops: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Mall shops and leases",
  },
  mallPayments: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Mall rent payments",
  },
  mallGardenRevenues: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Garden revenues",
  },
  mallGardenExpenses: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Garden expenses",
  },
  mallTerminatedContractsArchive: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert", "delete"],
    description: "Archived terminated mall contracts",
  },

  // --- Audit ---
  auditLogs: {
    kind: "array",
    idField: "id",
    allowedOperations: ["upsert"],
    description: "Append-only operational audit logs",
  },

  // --- Approved Map Collections ---
  userPermissions: {
    kind: "map",
    allowedOperations: ["upsert", "delete"],
    deleteRequiresAdmin: true,
    description: "Per-username permission map",
  },
  extendedInventoryItems: {
    kind: "map",
    allowedOperations: ["upsert", "delete"],
    description: "Extended inventory item metadata map",
  },
  deletedWarehouseIds: {
    kind: "map",
    allowedOperations: ["upsert", "delete"],
    description: "Warehouse deletion tombstones (id -> timestamp)",
  },
  deletedInventoryItemIds: {
    kind: "map",
    allowedOperations: ["upsert", "delete"],
    description: "Inventory item deletion tombstones (id -> timestamp)",
  },

  // --- Approved Scalar Settings ---
  restaurantActiveShift: {
    kind: "scalar",
    allowedOperations: ["set", "delete"],
    description: "Active restaurant shift pointer",
  },
  parkActiveShift: {
    kind: "scalar",
    allowedOperations: ["set", "delete"],
    description: "Active park shift pointer",
  },
  ordersClearedBeforeTs: {
    kind: "scalar",
    allowedOperations: ["set"],
    description: "Pending orders clear watermark timestamp",
  },
  treasuryCleanupEpoch: {
    kind: "scalar",
    allowedOperations: ["set"],
    description: "Treasury cleanup epoch counter",
  },
  treasuryCleanupAt: {
    kind: "scalar",
    allowedOperations: ["set"],
    description: "Treasury cleanup timestamp",
  },
  production_golive_reset_2026_12_06: {
    kind: "scalar",
    allowedOperations: ["set"],
    description: "Go-live reset flag",
  },
  pre_dec4_cleanup_2026_12_04: {
    kind: "scalar",
    allowedOperations: ["set"],
    description: "Historical pre-Dec-4 cleanup flag",
  },

  // --- Approved String Sets ---
  cancelledOrderIds: {
    kind: "string_set",
    allowedOperations: ["set"],
    description: "Cancelled order tombstones",
  },
  paidCashierIds: {
    kind: "string_set",
    allowedOperations: ["set"],
    description: "Paid cashier order IDs",
  },
  deletedEmployeeIds: {
    kind: "string_set",
    allowedOperations: ["set"],
    description: "Deleted employee tombstones",
  },
  deletedPermissionTierIds: {
    kind: "string_set",
    allowedOperations: ["set"],
    description: "Deleted permission tier tombstones",
  },
  deletedUsernames: {
    kind: "string_set",
    allowedOperations: ["set", "delete"],
    description: "Deleted username tombstones with explicit reactivation support",
  },
});

export function getSyncCollectionSpec(entityType: string): SyncCollectionSpec | null {
  if (!entityType || !Object.prototype.hasOwnProperty.call(SYNC_COLLECTION_REGISTRY, entityType)) {
    return null;
  }
  return SYNC_COLLECTION_REGISTRY[entityType];
}

/**
 * Merge protected treasury cleanup markers monotonically across devices.
 * A stale or missing value must never roll back the cleanup boundary already
 * applied to this device. The server independently enforces the same rule.
 */
export function mergeMonotonicSyncScalar(
  entityType: string,
  currentValue: unknown,
  incomingValue: unknown,
): unknown {
  if (entityType === "treasuryCleanupEpoch") {
    const current = Number(currentValue ?? 0);
    const incoming = Number(incomingValue ?? 0);
    const currentSafe = Number.isFinite(current) ? current : 0;
    return Number.isFinite(incoming) ? Math.max(currentSafe, incoming) : currentSafe;
  }

  if (entityType === "treasuryCleanupAt") {
    if (typeof incomingValue !== "string" || !incomingValue.trim()) return currentValue ?? null;
    const incomingMs = Date.parse(incomingValue);
    if (!Number.isFinite(incomingMs)) return currentValue ?? null;
    if (typeof currentValue !== "string" || !currentValue.trim()) return incomingValue;
    const currentMs = Date.parse(currentValue);
    return !Number.isFinite(currentMs) || incomingMs > currentMs ? incomingValue : currentValue;
  }

  return incomingValue;
}

export function isRegisteredSyncEntity(entityType: string): boolean {
  return getSyncCollectionSpec(entityType) !== null;
}

export function isSyncOperationAllowed(entityType: string, operation: string): boolean {
  const spec = getSyncCollectionSpec(entityType);
  if (!spec) return false;
  return spec.allowedOperations.includes(operation as SyncOperation);
}

export function sanitizeRegisteredPayload(entityType: string, payload: any): any {
  const spec = getSyncCollectionSpec(entityType);
  if (!spec?.stripFields || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }
  const copy: Record<string, any> = { ...payload };
  for (const field of spec.stripFields) {
    if (field in copy) {
      delete copy[field];
    }
  }
  return copy;
}

export function listRegisteredArrayIdFields(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [key, spec] of Object.entries(SYNC_COLLECTION_REGISTRY)) {
    if (spec.kind === "array" && spec.idField) {
      map[key] = spec.idField;
    }
  }
  return map;
}

export function listRegisteredByKind(kind: SyncCollectionKind): string[] {
  return Object.entries(SYNC_COLLECTION_REGISTRY)
    .filter(([, spec]) => spec.kind === kind)
    .map(([key]) => key);
}
