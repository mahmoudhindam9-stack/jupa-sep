// @ts-nocheck
import { Order, MenuItem, InventoryItem } from "../types";
import { localWarehouseStore } from "../../features/inventory/services/warehouseStore";
import { inventoryService } from "../../features/inventory/services/inventoryService";
import { ORACLE_MIGRATION_ACCOUNTS } from "../data/oracleAccounts";
import { shiftAuditService } from "../../features/shifts/services/shiftAuditService";
import {
  computeRentStartDate,
  getDueMonthlyRentPeriods,
  isDateInFreeGracePeriod,
} from "./mallContractService";
import type { PosCashSettlementResult } from "../utils/posCashSettlement";
import { mergeDirectoryUsersByStableId } from "../utils/managedUserDirectoryMerge";
import {
  addDenominationCounts,
  createEmptyDenominationCounts,
  formatDenominationsSummaryAr,
  hasAnyDenominations,
  normalizeDenominationCounts,
  subtractDenominationCounts,
  sumDenominations,
  type DenominationCounts,
} from "../utils/cashDenominations";
export * from "./erpTypes";
export * from "./erpDefaults";
import { getOrCreateSyncDeviceId } from "./centralSyncClient";
import {
  isLevel4Account,
  type Account,
  type AttendanceRecord,
  type AuditLog,
  type Branch,
  type Employee,
  type EmployeeLoan,
  type ERPStoreState,
  type ExtendedInventoryItem,
  type FinancialReservation,
  type GateScanLogEntry,
  type InventoryDocument,
  type InventoryDocumentItem,
  type InventorySettings,
  type JournalEntry,
  type JournalLine,
  type MallCustomFieldDefinition,
  type MallGardenExpense,
  type MallGardenRevenue,
  type MallRentalPayment,
  type MallShop,
  type MallShopsSyncReport,
  type MenuItemQualitySpecs,
  type ParkCustomer,
  type ParkOperationalTreasury,
  type ParkShift,
  type ParkTicketCartItem,
  type ParkTicketItem,
  type ParkTicketTransaction,
  type PayrollRecord,
  type PermissionTier,
  type PurchaseOrder,
  type RestaurantOperationalTreasury,
  type RestaurantRefundRecord,
  type RestaurantShift,
  type Supplier,
  type SystemUser,
  type TerminatedContractRecord,
  type Treasury,
  type TreasuryAccount,
  type TreasuryContainer,
  type TreasuryReconciliation,
  type TreasuryTransaction,
  type UserPermission,
  type Voucher,
  type VoucherSplitLine,
} from "./erpTypes";
import {
  buildDefaultPermissionTiers,
  mergePermissionTiers,
  normalizeTierPermissions,
  sanitizeTierBaseRole,
} from "./permissionTiers";
import {
  buildLinkedMahmoudEmployee,
  DEFAULT_ACCOUNTS,
  DEFAULT_BRANCHES,
  DEFAULT_COST_CENTERS,
  DEFAULT_EMPLOYEES,
  DEFAULT_EXPIRY_SEED,
  DEFAULT_GARDEN_EXPENSES,
  DEFAULT_GARDEN_REVENUES,
  DEFAULT_MALL_CUSTOM_FIELDS,
  DEFAULT_MALL_PAYMENTS,
  consolidateFirstAdminUsers,
  DEFAULT_MALL_SHOPS,
  DEFAULT_PARK_CUSTOMERS,
  DEFAULT_PARK_OPERATIONAL_TREASURIES,
  DEFAULT_PARK_TICKET_ITEMS,
  DEFAULT_PERMISSIONS,
  DEFAULT_RESTAURANT_OPERATIONAL_TREASURIES,
  DEFAULT_SUPPLIERS,
  DEFAULT_TREASURIES,
  detectMallShopLocationFromNumber,
  EGP_SEED_TRANSACTIONS,
  ensureCurrentManagedUsers,
  ensureEmployeesWithUniqueCodes,
  formatMallShopSerial,
  generateNextUniqueEmployeeCode,
  isFirstAdminAliasUser,
  LEGACY_DEFAULT_EMPLOYEE_IDS,
  LEGACY_DEFAULT_USER_IDS,
  MAHMOUD_HENDAM_EMPLOYEE_ID,
  normalizeMallShopRecord,
  ORACLE_MALL_COMPOUND_ACCOUNTS,
  OWNER_DEFAULT_ADMIN,
  ROOT_DEFAULT_ADMIN,
  SEED_AH_JOURNAL_ENTRIES,
  USD_SEED_TRANSACTIONS,
} from "./erpDefaults";

export const PRODUCTION_GOLIVE_RESET_FLAG = "production_golive_reset_2026_12_06";
export const PRODUCTION_GOLIVE_RESET_EPOCH = 1796572800000; // 2026-12-06T16:00:00.000Z

export class ERPStore {
  state;
  listeners = [];
  private idbDb: IDBDatabase | null = null;
  private idbSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private idbPendingData: any = null;
  constructor() {
    this.state = this.loadState();
    this.state.parkOperationalTreasuries = this.ensureParkOperationalTreasuriesList(
      this.state.parkOperationalTreasuries,
    );
    this.state.restaurantOperationalTreasuries = this.ensureRestaurantOperationalTreasuriesList(
      this.state.restaurantOperationalTreasuries,
    );
    this.syncMallShops(false);
    this.state.employees = ensureEmployeesWithUniqueCodes(this.state.employees);
    const startupConsolidated = consolidateFirstAdminUsers(
      Array.isArray(this.state.users) ? this.state.users : [],
    );
    this.state.users = ensureCurrentManagedUsers(
      startupConsolidated.users,
      this.state.employees,
    );
    if (startupConsolidated.removedAdmins.length > 0 && startupConsolidated.keptAdmin) {
      this.migrateReferencesAfterAdminConsolidation(
        startupConsolidated.keptAdmin,
        startupConsolidated.removedAdmins,
      );
    }
    const activeLocalUsername = String(this.state.currentUser || "")
      .trim()
      .toLowerCase();
    if (
      activeLocalUsername &&
      !this.state.users.some(
        (user: any) =>
          String(user.username || "")
            .trim()
            .toLowerCase() === activeLocalUsername,
      )
    ) {
      this.state.currentUser = "";
    }
    this.state.legacy_users_purged_2026_10_10 = true;
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("erp_store_state", JSON.stringify(this.state));
      } catch {
        /* IndexedDB will persist the cleaned state. */
      }
    }
    // Legacy reset flags are compatibility metadata only. Missing flags on an older
    // EXE/local snapshot must never trigger deletion or zeroing of existing business data.
    this.state.park_sales_hard_zero_reset_v4_2026_09_03 = true;
    this.state.financial_transactions_zero_reset_2026_10_26 = true;
    if (!this.state.production_golive_reset_2026_12_06) {
      this.state.production_golive_reset_2026_12_06 = true;
      this.state.productionResetEpoch = Math.max(
        Number(this.state.productionResetEpoch || 0),
        PRODUCTION_GOLIVE_RESET_EPOCH,
      );
      this.saveState();
      this.saveToIDB(this.state);
    }
    const isInternalSyncShift = (s: any): boolean => {
      if (!s || typeof s !== "object") return false;
      const id = String(s.id || "").trim();
      const shiftNum = String(s.shift_number || s.auto_shift_number || "").trim().toUpperCase();
      const cashier = String(s.cashier_name || "").trim().toLowerCase();
      return (
        id === "GLOBAL_USERS_DIRECTORY_SYNC_V1" ||
        id === "all-park-reset" ||
        shiftNum === "USERS_DIRECTORY_SYNC" ||
        shiftNum === "GLOBAL_USERS_DIRECTORY_SYNC_V1" ||
        cashier === "usersdirectorysync"
      );
    };

    // Clean and validate park shifts: ensure integrity without arbitrary suppression
    if (this.state.parkShifts && this.state.parkShifts.length > 0) {
      const validShifts = this.state.parkShifts.filter((s: any) => {
        return Boolean(s && s.id && (s.shift_number || s.auto_shift_number) && !isInternalSyncShift(s));
      });
      if (validShifts.length !== this.state.parkShifts.length) {
        shiftAuditService.logShiftAction({
          shift_id: "cleanup-init",
          shift_type: "park",
          shift_number: "فحص التهيئة",
          action: "FILTER_ANOMALY",
          details: `تم تنظيف ${this.state.parkShifts.length - validShifts.length} وردية تالفة بدون معرف أو رقم`,
        });
      }
      this.state.parkShifts = validShifts;

      // Ensure active session pointer is valid and open
      if (this.state.parkActiveShift) {
        const activeExists = this.state.parkShifts.some(
          (s) => s.id === this.state.parkActiveShift?.id,
        );
        if (!activeExists || this.state.parkActiveShift.status !== "open" || isInternalSyncShift(this.state.parkActiveShift)) {
          this.state.parkActiveShift = null;
        }
      }
      this.saveState();
    }
    if (this.state.restaurantShifts && this.state.restaurantShifts.length > 0) {
      const validRestShifts = this.state.restaurantShifts.filter((s: any) => !isInternalSyncShift(s));
      const hadBadActive = isInternalSyncShift(this.state.restaurantActiveShift);
      if (validRestShifts.length !== this.state.restaurantShifts.length || hadBadActive) {
        this.state.restaurantShifts = validRestShifts;
        if (hadBadActive) {
          this.state.restaurantActiveShift = null;
        }
        this.saveState();
      }
    } else if (isInternalSyncShift(this.state.restaurantActiveShift)) {
      this.state.restaurantActiveShift = null;
      this.saveState();
    }
    // Keep all historical sales/treasury records intact during startup.
    this.recalculateAccountBalances();
    this.syncAllCashierOperationalWalletsWithActiveSafes({ autoMatch: true, save: false });
    this.initIndexedDB();

    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if ((e.key === "erp_store_state" || e.key === "restocash_erp_state") && e.newValue) {
          try {
            const newState = JSON.parse(e.newValue);
            const currentResetEpoch = Number(this.state.productionResetEpoch || 0);
            const incomingResetEpoch = Number(newState.productionResetEpoch || 0);
            if (currentResetEpoch > incomingResetEpoch) {
              return;
            }
            const originalUsers = Array.isArray(newState.users) ? newState.users : [];
            const cleanedUsers = ensureCurrentManagedUsers(originalUsers);
            const normalizedCurrentUser = String(newState.currentUser || "")
              .trim()
              .toLowerCase();
            const cleanedCurrentUser = cleanedUsers.some(
              (user: any) =>
                String(user.username || "")
                  .trim()
                  .toLowerCase() === normalizedCurrentUser,
            )
              ? newState.currentUser
              : "";
            const accountsChanged =
              cleanedUsers.length !== originalUsers.length ||
              cleanedCurrentUser !== (newState.currentUser || "");
            this.state = {
              ...newState,
              users: cleanedUsers,
              currentUser: cleanedCurrentUser,
              legacy_users_purged_2026_10_10: true,
            };
            this.deduplicateSalesTreasuryTransactions(false);
            if (accountsChanged) this.saveState();
            else this.notify();
          } catch (err) {
            console.error("Failed to parse ERP state from storage event:", err);
          }
        }
      });
    }
  }

  saveToIDB(data) {
    if (typeof window === "undefined" || !window.indexedDB) return;
    this.idbPendingData = data;
    if (this.idbSaveTimer) return;
    this.idbSaveTimer = setTimeout(() => {
      this.idbSaveTimer = null;
      const latestData = this.idbPendingData;
      this.idbPendingData = null;
      if (!latestData) return;

      const writeWithDb = (db: IDBDatabase) => {
        try {
          const tx = db.transaction("kv", "readwrite");
          const store = tx.objectStore("kv");
          store.put(latestData, "erp_store_state");
        } catch (err) {
          this.idbDb = null;
          console.warn("IndexedDB write failed:", err);
        }
      };

      if (this.idbDb) {
        writeWithDb(this.idbDb);
        return;
      }

      try {
        const request = window.indexedDB.open("ERP_STORE_DB", 1);
        request.onupgradeneeded = (e: any) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains("kv")) {
            db.createObjectStore("kv");
          }
        };
        request.onsuccess = (e: any) => {
          this.idbDb = e.target.result;
          writeWithDb(this.idbDb!);
        };
      } catch (err) {
        console.warn("IndexedDB open failed:", err);
      }
    }, 180);
  }

  initIndexedDB() {
    if (typeof window === "undefined" || !window.indexedDB) return;
    try {
      const request = window.indexedDB.open("ERP_STORE_DB", 1);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("kv")) {
          db.createObjectStore("kv");
        }
      };
      request.onsuccess = (e) => {
        try {
          const db = e.target.result;
          const tx = db.transaction("kv", "readonly");
          const store = tx.objectStore("kv");
          const getReq = store.get("erp_store_state");
          getReq.onsuccess = () => {
            if (getReq.result) {
              const idbState = getReq.result;
              // Missing legacy markers are not evidence that stored data should be reset.
              // Upgrade marker metadata in-place and keep the actual IndexedDB snapshot.
              let compatibilityMetadataChanged = false;
              for (const key of [
                "financial_transactions_zero_reset_2026_10_26",
                "park_sales_hard_zero_reset_v4_2026_09_03",
                "production_golive_reset_2026_12_06",
              ]) {
                if (idbState[key] !== true) {
                  idbState[key] = true;
                  compatibilityMetadataChanged = true;
                }
              }
              const safeIdbEpoch = Math.max(
                Number(idbState.productionResetEpoch || 0),
                PRODUCTION_GOLIVE_RESET_EPOCH,
              );
              if (Number(idbState.productionResetEpoch || 0) !== safeIdbEpoch) {
                idbState.productionResetEpoch = safeIdbEpoch;
                compatibilityMetadataChanged = true;
              }
              if (compatibilityMetadataChanged) this.saveToIDB(idbState);

              const cleanedIdbEmployees = ensureEmployeesWithUniqueCodes(idbState.employees);
              idbState.employees = cleanedIdbEmployees;
              const originalIdbUsers = Array.isArray(idbState.users) ? idbState.users : [];
              const cleanedIdbUsers = ensureCurrentManagedUsers(originalIdbUsers, cleanedIdbEmployees);
              const idbCurrentName = String(idbState.currentUser || "")
                .trim()
                .toLowerCase();
              const cleanedIdbCurrentUser = cleanedIdbUsers.some(
                (user: any) =>
                  String(user.username || "")
                    .trim()
                    .toLowerCase() === idbCurrentName,
              )
                ? idbState.currentUser
                : "";
              const idbUserStateChanged =
                cleanedIdbUsers.length !== originalIdbUsers.length ||
                cleanedIdbCurrentUser !== (idbState.currentUser || "") ||
                idbState.legacy_users_purged_2026_10_10 !== true;
              if (idbUserStateChanged) {
                idbState.users = cleanedIdbUsers;
                idbState.currentUser = cleanedIdbCurrentUser;
                idbState.legacy_users_purged_2026_10_10 = true;
                this.saveToIDB(idbState);
              }

              // Preserve the complete audit trail from the desktop vault.

              const idbEntriesCount = idbState.journalEntries?.length || 0;
              const currentEntriesCount = this.state.journalEntries?.length || 0;
              const idbUpdated = idbState._updatedAt || 0;
              const currentUpdated = this.state._updatedAt || 0;

              const hasLocalErpSnapshot =
                typeof window !== "undefined" &&
                Boolean(window.localStorage?.getItem("erp_store_state"));
              if (!hasLocalErpSnapshot || idbEntriesCount > currentEntriesCount || idbUpdated > currentUpdated) {
                const isSyncShift = (s: any) => {
                  if (!s || typeof s !== "object") return false;
                  const id = String(s.id || "").trim();
                  const num = String(s.shift_number || s.auto_shift_number || "").trim().toUpperCase();
                  const cashier = String(s.cashier_name || "").trim().toLowerCase();
                  return (
                    id === "GLOBAL_USERS_DIRECTORY_SYNC_V1" ||
                    id === "all-park-reset" ||
                    num === "USERS_DIRECTORY_SYNC" ||
                    num === "GLOBAL_USERS_DIRECTORY_SYNC_V1" ||
                    cashier === "usersdirectorysync"
                  );
                };
                const cleanedIdbShifts = (idbState.parkShifts || []).filter((s: any) => {
                  return Boolean(s && s.id && (s.shift_number || s.auto_shift_number) && !isSyncShift(s));
                });
                const cleanedIdbRestaurantShifts = (idbState.restaurantShifts || []).filter(
                  (s: any) => !isSyncShift(s),
                );
                this.state = {
                  ...this.getDefaultState(),
                  ...idbState,
                  employees: cleanedIdbEmployees,
                  auditLogs: Array.isArray(idbState.auditLogs) ? idbState.auditLogs : [],
                  users: ensureCurrentManagedUsers(idbState.users, cleanedIdbEmployees),
                  currentUser: ensureCurrentManagedUsers(idbState.users, cleanedIdbEmployees).some(
                    (user: any) =>
                      String(user.username || "")
                        .trim()
                        .toLowerCase() ===
                      String(idbState.currentUser || "")
                        .trim()
                        .toLowerCase(),
                  )
                    ? idbState.currentUser
                    : "",
                  legacy_users_purged_2026_10_10: true,
                  parkShifts: cleanedIdbShifts,
                  parkActiveShift:
                    !isSyncShift(idbState.parkActiveShift)
                      ? idbState.parkActiveShift || null
                      : null,
                  restaurantShifts: cleanedIdbRestaurantShifts,
                  restaurantActiveShift: isSyncShift(idbState.restaurantActiveShift)
                    ? null
                    : idbState.restaurantActiveShift || null,
                  parkTicketTransactions: idbState.parkTicketTransactions || [],
                  park_sales_hard_zero_reset_v4_2026_09_03: true,
                };
                this.syncMallShops(false);
                this.recalculateAccountBalances();
                this.saveState();
                this.saveToIDB(this.state);
                this.notify();
              }
            }
          };
        } catch (err) {
          console.warn("IndexedDB read failed:", err);
        }
      };
    } catch (err) {
      console.warn("IndexedDB init failed:", err);
    }
  }
  loadState() {
    if (typeof window === "undefined" || typeof localStorage === "undefined")
      return this.getDefaultState();
    try {
      if (!localStorage.getItem("restocash_force_logout_2026_10_29_v3")) {
        localStorage.removeItem("restocash_auth_user");
        localStorage.removeItem("restocash_user_role");
        sessionStorage.removeItem("restocash_auth_user");
        sessionStorage.removeItem("restocash_user_role");
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("sb-") && key.endsWith("-auth-token")) {
            localStorage.removeItem(key);
          }
        }
        for (const key of Object.keys(sessionStorage)) {
          if (key.startsWith("sb-") && key.endsWith("-auth-token")) {
            sessionStorage.removeItem(key);
          }
        }
        localStorage.setItem("restocash_force_logout_2026_10_29_v3", "1");
      }
    } catch {}
    const raw = localStorage.getItem("erp_store_state");
    if (raw)
      try {
        const parsed = JSON.parse(raw);
        // The old one-time user bootstrap marker is metadata only. Preserve valid
        // users and their links when an older EXE opens an existing ERP snapshot.
        parsed.wipe_all_users_clean_2026_10_12_v4 = true;
        // Preserve audit history during state loading; maintenance is not a deletion path.
        let treasuries =
          parsed.treasuries?.map((t) => {
            const currency = t.currency;
            return {
              ...t,
              currency: currency || "EGP",
              branch_id: "branch-1",
              name_ar: t.id === "tr-3" ? "خزينة الكاش الإضافية" : t.name_ar,
              available_balance: t.available_balance ?? t.balance,
              responsible_employee: t.responsible_employee ?? "غير محدد",
              status: t.status ?? "active",
              deleted: !!t.deleted,
            };
          }) || DEFAULT_TREASURIES;
        const defaultSalesContainers = [
          {
            id: "cnt-cash-egp",
            name: "كاش مصري",
            currency: "EGP",
            balance: 0,
          },
          {
            id: "cnt-card-egp",
            name: "فيزا مصري",
            currency: "EGP",
            balance: 0,
          },
          {
            id: "cnt-wallet-egp",
            name: "محفظة مصري",
            currency: "EGP",
            balance: 0,
          },
          {
            id: "cnt-cash-usd",
            name: "كاش دولار",
            currency: "USD",
            balance: 0,
          },
          {
            id: "cnt-card-usd",
            name: "فيزا دولار",
            currency: "USD",
            balance: 0,
          },
          {
            id: "cnt-wallet-usd",
            name: "محفظة دولار",
            currency: "USD",
            balance: 0,
          },
          {
            id: "cnt-cash-ssp",
            name: "كاش سوداني",
            currency: "SSP",
            balance: 0,
          },
          {
            id: "cnt-card-ssp",
            name: "فيزا سوداني",
            currency: "SSP",
            balance: 0,
          },
          {
            id: "cnt-wallet-ssp",
            name: "محفظة سوداني",
            currency: "SSP",
            balance: 0,
          },
        ];
        const parsedDeletedEntities: Record<string, Record<string, number>> =
          parsed.deletedEntities && typeof parsed.deletedEntities === "object"
            ? parsed.deletedEntities
            : {};
        // Older snapshots may contain a soft-deleted treasury row without its matching
        // tombstone. Backfill that marker so an offline device cannot restore it later.
        const treasuryTombstones = parsedDeletedEntities.treasuries || (parsedDeletedEntities.treasuries = {});
        treasuries.forEach((treasury: any) => {
          if (!treasury?.id || !treasury.deleted) return;
          const recordTimestamp = new Date(treasury.updated_at || treasury.created_at || 0).getTime();
          const deletedAt = Number.isFinite(recordTimestamp) && recordTimestamp > 0
            ? recordTimestamp
            : Date.now();
          const treasuryId = String(treasury.id);
          treasuryTombstones[treasuryId] = Math.max(Number(treasuryTombstones[treasuryId] || 0), deletedAt);
        });
        const deletedTreasuryIds = new Set<string>(
          Object.keys(treasuryTombstones),
        );
        const deletedAccountCodes = new Set<string>(
          Object.keys(parsedDeletedEntities.accounts || {}),
        );

        // Keep rows that are already soft-deleted for audit/reference history.
        // A tombstone removes an active record, but must not erase an archived row
        // that the snapshot explicitly retains with deleted: true.
        treasuries = treasuries.filter(
          (t) => t && t.id && (!deletedTreasuryIds.has(String(t.id)) || Boolean(t.deleted)),
        );

        const mainCashier = treasuries.find(
          (t) =>
            t.id === "tr-1" ||
            t.linked_to_restaurant ||
            (t.name_ar && t.name_ar.includes("الكاشير")),
        );
        if (!mainCashier && !deletedTreasuryIds.has("tr-1")) {
          treasuries.push({
            id: "tr-1",
            branch_id: "branch-1",
            name_ar: "خزينة الكاشير",
            type: "cash",
            currency: "MULTI",
            linked_to_restaurant: true,
            balance: 0,
            is_open: true,
            account_code: "13010130",
            opening_balance: 0,
            available_balance: 0,
            responsible_employee: "محمود هندام",
            status: "active",
            deleted: false,
            containers: defaultSalesContainers,
          });
        } else if (mainCashier) {
          // Retain the stored treasury ID, balances, and every existing currency container.
          const existingContainers = Array.isArray(mainCashier.containers)
            ? [...mainCashier.containers]
            : [];
          defaultSalesContainers.forEach((container) => {
            if (!existingContainers.some((item) => item.id === container.id)) {
              existingContainers.push({ ...container });
            }
          });
          mainCashier.containers = existingContainers;
        }
        const loadedAccounts =
          parsed.accounts !== void 0 && Array.isArray(parsed.accounts)
            ? parsed.accounts
                .filter((a) => a && !deletedAccountCodes.has(String(a.code)))
                .map((a) => ({
                  ...a,
                  level: a.level ?? 2,
                  status: a.status ?? "active",
                }))
            : DEFAULT_ACCOUNTS.filter((a) => !deletedAccountCodes.has(String(a.code)));
        ORACLE_MIGRATION_ACCOUNTS.forEach((oracleAcc) => {
          if (
            !deletedAccountCodes.has(String(oracleAcc.code)) &&
            !loadedAccounts.some((a) => a.code === oracleAcc.code)
          )
            loadedAccounts.push({
              ...oracleAcc,
              balance: 0,
              initial_balance: 0,
              status: "active",
              system_binding: "none",
            });
        });
        const loadedSuppliers =
          parsed.suppliers?.map((s) => ({
            ...s,
            deleted: !!s.deleted,
          })) || DEFAULT_SUPPLIERS;
        // Do not re-seed default treasury records into an existing saved snapshot.
        // A missing row may be an intentional historical deletion; preserve exactly what
        // the snapshot contains. DEFAULT_TREASURIES is used only for a brand-new state.
        const loadedTreasuries = treasuries;
        loadedTreasuries.forEach((t) => {
          if (!t.account_code) {
            const dt = DEFAULT_TREASURIES.find((d) => d.id === t.id);
            if (dt?.account_code) {
              t.account_code = dt.account_code;
            }
          }
        });

        // Archived treasury GL accounts stay in the ledger for history, but must
        // never appear active in the current account tree.
        const archivedTreasuryAccountCodes = new Set(
          loadedTreasuries
            .filter(
              (treasury: any) =>
                treasury?.deleted &&
                treasury?.account_code &&
                !loadedTreasuries.some(
                  (candidate: any) =>
                    candidate?.account_code === treasury.account_code && !candidate?.deleted,
                ),
            )
            .map((treasury: any) => String(treasury.account_code)),
        );
        for (const account of loadedAccounts) {
          if (archivedTreasuryAccountCodes.has(String(account.code))) {
            account.status = "inactive";
          }
        }
        // A present ERP snapshot is an existing production dataset. Missing legacy
        // reset markers must never trigger balance zeroing or transaction-array clearing.
        const isGoLiveClean = true;
        const isFreshFinancialStart = true;
        parsed.production_golive_reset_2026_12_06 = true;
        parsed.financial_transactions_zero_reset_2026_10_26 = true;
        parsed.park_sales_hard_zero_reset_v4_2026_09_03 = true;
        // No automatic balance reset, transaction clearing, or POS cache deletion occurs
        // while loading an existing production snapshot.
        const previousEmployeeIds = Array.isArray(parsed.employees)
          ? parsed.employees
              .map((e: any) => String(e?.id || "").trim())
              .filter((id: string) => id && id !== MAHMOUD_HENDAM_EMPLOYEE_ID)
          : [];
        const resolvedDeletedEmployeeIds = Array.from(
          new Set([
            ...LEGACY_DEFAULT_EMPLOYEE_IDS,
            ...(Array.isArray(parsed.deletedEmployeeIds) ? parsed.deletedEmployeeIds : []),
            ...(!isGoLiveClean ? previousEmployeeIds : []),
          ]),
        );
        const resolvedEmployees = isGoLiveClean
          ? ensureEmployeesWithUniqueCodes(parsed.employees || DEFAULT_EMPLOYEES)
          : [buildLinkedMahmoudEmployee(parsed.users)];
        const loadedJournalEntries = isFreshFinancialStart && Array.isArray(parsed.journalEntries)
          ? parsed.journalEntries
          : [];
        const loadedTreasuryTransactions = isFreshFinancialStart && Array.isArray(parsed.treasuryTransactions)
          ? parsed.treasuryTransactions
          : [];
        const loadedVouchers = isFreshFinancialStart && Array.isArray(parsed.vouchers) ? parsed.vouchers : [];
        const loadedReconciliations = isFreshFinancialStart && Array.isArray(parsed.reconciliations)
          ? parsed.reconciliations
          : [];

        return {
          branches: DEFAULT_BRANCHES,
          currentBranchId: "branch-1",
          treasuries: loadedTreasuries,
          suppliers: loadedSuppliers,
          purchaseOrders: isFreshFinancialStart
            ? (parsed.purchaseOrders || []).map((po) => ({
                ...po,
                branch_id: "branch-1",
              }))
            : [],
          treasuryTransactions: isFreshFinancialStart
            ? loadedTreasuryTransactions.map((tx) => ({
                ...tx,
                branch_id: "branch-1",
              }))
            : [],
          vouchers: isFreshFinancialStart
            ? loadedVouchers.map((v) => ({
                ...v,
                branch_id: "branch-1",
                deleted: !!v.deleted,
              }))
            : [],
          employeeCustodies: isFreshFinancialStart && Array.isArray(parsed.employeeCustodies)
            ? parsed.employeeCustodies
            : [],
          reservations: isFreshFinancialStart && Array.isArray(parsed.reservations)
            ? parsed.reservations
            : [],
          accounts: loadedAccounts,
          journalEntries: loadedJournalEntries,
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          inventoryExpiry:
            parsed.inventoryExpiry && parsed.inventoryExpiry.length > 0
              ? parsed.inventoryExpiry
              : DEFAULT_EXPIRY_SEED,
          menuQualitySpecs: parsed.menuQualitySpecs || {},
          costCenters: parsed.costCenters || DEFAULT_COST_CENTERS,
          isAccountingPeriodLocked: !!parsed.isAccountingPeriodLocked,
          extendedInventoryItems: parsed.extendedInventoryItems || {},
          inventoryDocuments: isFreshFinancialStart
            ? (parsed.inventoryDocuments || []).map((doc) => ({
                ...doc,
                branch_id: "branch-1",
              }))
            : [],
          reconciliations: loadedReconciliations,
          userPermissions: parsed.userPermissions || DEFAULT_PERMISSIONS,
          permissionTiers: mergePermissionTiers(
            parsed.permissionTiers,
            null,
            parsed.deletedPermissionTierIds,
          ),
          deletedPermissionTierIds: Array.isArray(parsed.deletedPermissionTierIds)
            ? parsed.deletedPermissionTierIds
            : [],
          currentUser: parsed.currentUser || "",
          users: ensureCurrentManagedUsers(parsed.users, resolvedEmployees),
          fiscalYearStatus: parsed.fiscalYearStatus || "open",
          inventorySettings: parsed.inventorySettings || {
            allowNegativeStock: true,
            defaultUnit: "كيلو",
          },
          totalDisposedExpiryValue: isFreshFinancialStart
            ? Number(parsed.totalDisposedExpiryValue || 0)
            : 0,
          hard_reset_2026_08_18_final: true,
          mock_data_cleared_v6: true,
          wipe_journal_entries_2026_08_18_v3: true,
          employees: resolvedEmployees,
          deletedEmployeeIds: resolvedDeletedEmployeeIds,
          deletedEntities: parsedDeletedEntities,
          attendance: isFreshFinancialStart ? parsed.attendance || [] : [],
          loans: isFreshFinancialStart ? parsed.loans || [] : [],
          payrolls: isFreshFinancialStart ? parsed.payrolls || [] : [],
          mallShops:
            Array.isArray(parsed.mallShops) &&
            (parsed.mallShops.length > 0 ||
              Object.keys(parsedDeletedEntities.mallShops || {}).length > 0)
              ? parsed.mallShops
              : DEFAULT_MALL_SHOPS,
          mallCustomFieldDefinitions:
            Array.isArray(parsed.mallCustomFieldDefinitions) &&
            parsed.mallCustomFieldDefinitions.length > 0
              ? parsed.mallCustomFieldDefinitions
              : DEFAULT_MALL_CUSTOM_FIELDS,
          lastMallSyncReport: parsed.lastMallSyncReport || undefined,
          mallPayments: isFreshFinancialStart && Array.isArray(parsed.mallPayments) ? parsed.mallPayments : [],
          mallGardenRevenues: isFreshFinancialStart && Array.isArray(parsed.mallGardenRevenues) ? parsed.mallGardenRevenues : [],
          mallGardenExpenses: isFreshFinancialStart && Array.isArray(parsed.mallGardenExpenses) ? parsed.mallGardenExpenses : [],
          mallTerminatedContractsArchive: isFreshFinancialStart ? parsed.mallTerminatedContractsArchive || [] : [],
          parkTicketItems:
            Array.isArray(parsed.parkTicketItems) &&
            (parsed.parkTicketItems.length > 0 ||
              Object.keys(parsedDeletedEntities.parkTicketItems || {}).length > 0)
              ? parsed.parkTicketItems
              : DEFAULT_PARK_TICKET_ITEMS,
          parkCustomers:
            parsed.parkCustomers && parsed.parkCustomers.length > 0
              ? parsed.parkCustomers
              : DEFAULT_PARK_CUSTOMERS,
          parkOperationalTreasuries: this.ensureParkOperationalTreasuriesList(
            parsed.parkOperationalTreasuries,
            parsed.treasuries,
          ),
          restaurantOperationalTreasuries: this.ensureRestaurantOperationalTreasuriesList(
            parsed.restaurantOperationalTreasuries,
          ),
          parkTicketTransactions: parsed.parkTicketTransactions || [],
          parkShifts: (parsed.parkShifts || []).filter((s: any) => {
                const id = String(s?.id || "").trim();
                const num = String(s?.shift_number || s?.auto_shift_number || "").trim().toUpperCase();
                const cashier = String(s?.cashier_name || "").trim().toLowerCase();
                return Boolean(
                  s &&
                    s.id &&
                    (s.shift_number || s.auto_shift_number) &&
                    id !== "GLOBAL_USERS_DIRECTORY_SYNC_V1" &&
                    id !== "all-park-reset" &&
                    num !== "USERS_DIRECTORY_SYNC" &&
                    num !== "GLOBAL_USERS_DIRECTORY_SYNC_V1" &&
                    cashier !== "usersdirectorysync",
                );
              }),
          parkActiveShift: parsed.parkActiveShift &&
              String(parsed.parkActiveShift.id || "").trim() !== "GLOBAL_USERS_DIRECTORY_SYNC_V1" &&
              String(parsed.parkActiveShift.shift_number || "").trim().toUpperCase() !== "USERS_DIRECTORY_SYNC"
              ? parsed.parkActiveShift
              : null,
          park_sales_hard_zero_reset_v4_2026_09_03: true,
          park_shifts_v2_hard_reset_2026_09_03: true,
          park_shifts_cleared_2026_09_03_clean: true,
          restaurantShifts: isFreshFinancialStart
            ? (parsed.restaurantShifts || []).filter((s: any) => {
                const id = String(s?.id || "").trim();
                const num = String(s?.shift_number || "").trim().toUpperCase();
                const cashier = String(s?.cashier_name || "").trim().toLowerCase();
                return (
                  id !== "GLOBAL_USERS_DIRECTORY_SYNC_V1" &&
                  id !== "all-park-reset" &&
                  num !== "USERS_DIRECTORY_SYNC" &&
                  num !== "GLOBAL_USERS_DIRECTORY_SYNC_V1" &&
                  cashier !== "usersdirectorysync"
                );
              })
            : [],
          restaurantActiveShift: isFreshFinancialStart
            ? parsed.restaurantActiveShift &&
              String(parsed.restaurantActiveShift.id || "").trim() !== "GLOBAL_USERS_DIRECTORY_SYNC_V1" &&
              String(parsed.restaurantActiveShift.shift_number || "").trim().toUpperCase() !== "USERS_DIRECTORY_SYNC"
              ? parsed.restaurantActiveShift
              : null
            : null,
          restaurantRefundRecords: isFreshFinancialStart ? parsed.restaurantRefundRecords || [] : [],
          customVoucherCategories: Array.isArray(parsed.customVoucherCategories)
            ? (() => {
                const seen = new Set<string>();
                const result: any[] = [];
                for (const raw of parsed.customVoucherCategories) {
                  if (!raw || typeof raw !== "object") continue;
                  const type = raw.type === "receipt" ? "receipt" : "payment";
                  const dept = String(raw.department || "all").trim().toLowerCase() || "all";
                  const name = String(raw.name || "").trim();
                  if (!name) continue;
                  const dedupeKey = `${type}::${dept}::${name.toLowerCase()}`;
                  if (seen.has(dedupeKey)) continue;
                  seen.add(dedupeKey);
                  result.push({
                    id: String(raw.id || `vcat-${type}-${dept}-${name.toLowerCase()}`),
                    type,
                    department: dept,
                    name,
                    account_code: String(
                      raw.account_code || (type === "payment" ? "31010160" : "41020100"),
                    ),
                    created_at: String(raw.created_at || new Date().toISOString()),
                  });
                }
                return result;
              })()
            : [],
          orders: isFreshFinancialStart ? parsed.orders || [] : [],
          sales_invoices: isFreshFinancialStart ? parsed.sales_invoices || [] : [],
          financial_transactions_zero_reset_2026_10_26: true,
          production_golive_reset_2026_12_06: true,
          productionResetEpoch: Math.max(
            Number(parsed.productionResetEpoch || 0),
            PRODUCTION_GOLIVE_RESET_EPOCH,
          ),
        };
      } catch (e) {
        console.error("Error parsing ERP state:", e);
      }
    return this.getDefaultState();
  }

  wipeAllFinancialTransactionsToZero(save: boolean = true) {
    // Destructive full wipes are test-fixture-only. Production, preview and development
    // app builds must never clear live financial history through this legacy entry point.
    if (import.meta.env.MODE !== "test") {
      console.error("[ERPStore] Full financial reset is disabled outside isolated tests.");
      return false;
    }
    if (this.state.production_golive_reset_2026_12_06 === true) {
      console.error("[ERPStore] Refused a repeated financial reset after production Go-Live.");
      return false;
    }
    // 1. First-run only: General ledger & accounting
    this.state.journalEntries = [];
    (this.state as any).deletedJournalEntries = [];
    this.state.vouchers = [];
    this.state.employeeCustodies = [];

    // 2. Treasuries & Cash
    this.state.treasuryTransactions = [];
    if (Array.isArray(this.state.treasuries)) {
      this.state.treasuries.forEach((t) => {
        t.balance = 0;
        t.opening_balance = 0;
        t.available_balance = 0;
        if (Array.isArray(t.containers)) {
          t.containers.forEach((c) => {
            c.balance = 0;
          });
        }
      });
    }

    // 3. Park operational treasuries, tickets and shifts
    this.state.parkTicketTransactions = [];
    this.state.parkShifts = [];
    this.state.parkActiveShift = null;
    this.state.parkOperationalTreasuries = this.ensureParkOperationalTreasuriesList(
      this.state.parkOperationalTreasuries,
    ).map((t) => ({ ...t, balance: 0 }));

    // 4. Restaurant & POS sales, orders, and shifts
    (this.state as any).sales_invoices = [];
    this.state.orders = [];
    this.state.restaurantShifts = [];
    this.state.restaurantActiveShift = null;
    this.state.restaurantRefundRecords = [];
    this.state.restaurantOperationalTreasuries = this.ensureRestaurantOperationalTreasuriesList(
      this.state.restaurantOperationalTreasuries,
    ).map((t) => ({ ...t, balance: 0 }));

    // 5. Mall & Garden revenues, expenses, and rental payments
    this.state.mallGardenRevenues = [];
    this.state.mallGardenExpenses = [];
    this.state.mallPayments = [];
    this.state.mallTerminatedContractsArchive = [];

    // 6. Procurement, inventory docs & HR financial records
    this.state.purchaseOrders = [];
    this.state.inventoryDocuments = [];
    this.state.reconciliations = [];
    this.state.loans = [];
    this.state.payrolls = [];

    // 7. Reset all chart of accounts initial & current balances to zero
    if (Array.isArray(this.state.accounts)) {
      this.state.accounts.forEach((a) => {
        a.balance = 0;
        a.opening_balance = 0;
        (a as any).initial_balance = 0;
        (a as any).current_balance = 0;
      });
    }

    // 8. Wipe browser storage cache for cached pos orders / cart
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.removeItem("pos_local_orders");
        localStorage.removeItem("pos_held_orders");
        localStorage.removeItem("pending_cashier_order");
        localStorage.removeItem("pos_cart_items");
      } catch {}
    }

    this.state.financial_transactions_zero_reset_2026_10_26 = true;
    this.recalculateAccountBalances();

    this.logAction(
      "ADMIN",
      "تصفير كامل الحركات المالية",
      "تم تصفير ومحو كافة الحركات المالية والإيرادات والمصروفات والورديات وسندات القبض والصرف وقيود اليومية للبدء من الصفر بنجاح",
      "DELETE",
    );

    if (save) {
      this.saveState();
      this.saveToIDB(this.state);
      this.notify();
    }
  }

  clearAllJournalEntries() {
    console.error("[ERPStore] Bulk journal clearing is disabled. Use a reversal or void transaction instead.");
    return false;
  }

  applyProductionGoLiveReset(options?: {
    save?: boolean;
    linkedUser?: Partial<SystemUser> | null;
    resetEpoch?: number;
  }) {
    // The one-time 2026 production Go-Live reset is retired permanently.
    // New deployments start from a clean default state; existing production data is preserved.
    if (import.meta.env.MODE !== "test") {
      return {
        employee: (this.state.employees || []).find(
          (employee: any) => employee?.id === MAHMOUD_HENDAM_EMPLOYEE_ID,
        ) || null,
        productionResetEpoch: Number(this.state.productionResetEpoch || PRODUCTION_GOLIVE_RESET_EPOCH),
        skipped: true,
      };
    }
    if (this.state.production_golive_reset_2026_12_06 === true) {
      return {
        employee: (this.state.employees || []).find(
          (employee: any) => employee?.id === MAHMOUD_HENDAM_EMPLOYEE_ID,
        ) || null,
        productionResetEpoch: Number(this.state.productionResetEpoch || PRODUCTION_GOLIVE_RESET_EPOCH),
        skipped: true,
      };
    }
    const save = options?.save !== false;

    // 1. One-time first-run reset only. An already-live database is never reset again.
    // Wipe all financial transactions, open shifts, orders, vouchers, journals, and balances
    this.wipeAllFinancialTransactionsToZero(false);

    // 2. Wipe HR operational history & audit logs
    this.state.attendance = [];
    this.state.auditLogs = [];
    this.state.totalDisposedExpiryValue = 0;

    // 3. Zero supplier balances while keeping supplier definitions intact
    if (Array.isArray(this.state.suppliers)) {
      this.state.suppliers.forEach((s) => {
        s.balance = 0;
        s.opening_balance = 0;
      });
    }

    // 4. Delete all current employees and keep ONLY Mahmoud Hendam (25,000 EGP) linked to current user
    const oldEmployeeIds = Array.isArray(this.state.employees)
      ? this.state.employees
          .map((e: any) => String(e?.id || "").trim())
          .filter((id: string) => id && id !== MAHMOUD_HENDAM_EMPLOYEE_ID)
      : [];
    const existingDeleted = Array.isArray((this.state as any).deletedEmployeeIds)
      ? (this.state as any).deletedEmployeeIds
      : [];
    (this.state as any).deletedEmployeeIds = Array.from(
      new Set([...LEGACY_DEFAULT_EMPLOYEE_IDS, ...existingDeleted, ...oldEmployeeIds]),
    );

    const linkedMahmoud = buildLinkedMahmoudEmployee(
      this.state.users,
      options?.linkedUser || null,
      null,
    );
    this.state.employees = [linkedMahmoud];

    // Ensure linked user shares the exact same employee_code
    if (Array.isArray(this.state.users) && this.state.users.length > 0) {
      this.state.users = this.state.users.map((u: any) => {
        const matchesUser =
          (linkedMahmoud.linked_user_id && String(u.id) === linkedMahmoud.linked_user_id) ||
          (linkedMahmoud.linked_username &&
            String(u.username || "").trim().toLowerCase() ===
              linkedMahmoud.linked_username.toLowerCase()) ||
          (linkedMahmoud.email &&
            String(u.email || "").trim().toLowerCase() === linkedMahmoud.email.toLowerCase()) ||
          this.state.users.length === 1;
        if (!matchesUser) return u;
        return {
          ...u,
          employee_code: linkedMahmoud.employee_code,
        };
      });
    }

    // 5. Clear browser order / shift caches completely
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.removeItem("pos_local_orders");
        localStorage.removeItem("pos_held_orders");
        localStorage.removeItem("pending_cashier_order");
        localStorage.removeItem("pos_cart_items");
        localStorage.removeItem("restocash_table_orders_v1");
        localStorage.removeItem("restocash_table_payment_notifications_v1");
        localStorage.removeItem("restocash_shift_audit_logs_v1");
        localStorage.removeItem("customer_self_orders_history_v1");
        localStorage.setItem("restocash_orders_cleared_before_ts_v1", String(Date.now()));
      } catch {}
    }

    // 6. Stamp canonical Go-Live reset epoch so sync never resurrects pre-reset records
    const nextEpoch = Math.max(
      Number(options?.resetEpoch || 0),
      Date.now(),
      PRODUCTION_GOLIVE_RESET_EPOCH,
    );
    this.state.production_golive_reset_2026_12_06 = true;
    this.state.productionResetEpoch = nextEpoch;
    this.recalculateAccountBalances();

    if (save) {
      this.saveState();
      this.saveToIDB(this.state);
      this.notify();
    }

    return {
      employee: linkedMahmoud,
      productionResetEpoch: nextEpoch,
    };
  }

  /**
   * Automatic date-based deletion of business and financial history is retired.
   * Preserve vouchers, journals, employee custodies, treasury movements, payroll,
   * orders, inventory documents, mall revenues/payments, refunds, and audit history.
   * Space cleanup must never delete transactional records.
   */
  purgeOperationsBeforeDate(
    cutoffDateStr: string = "2026-12-04",
    _options?: { save?: boolean },
  ) {
    const normalizedCutoff = /^\d{4}-\d{2}-\d{2}$/.test(String(cutoffDateStr || "").trim())
      ? String(cutoffDateStr).trim()
      : "2026-12-04";
    // Legacy date-based cleanup is retired. Record only the compatibility marker;
    // do not save, rewrite, or delete any local/financial/business data.
    if (normalizedCutoff >= "2026-12-04") {
      this.state.pre_dec4_cleanup_2026_12_04 = true;
    }
    return {
      cutoffDate: normalizedCutoff,
      removedCounts: {} as Record<string, number>,
      totalRemoved: 0,
    };
  }

  linkPrimaryEmployeeToUser(user: Partial<SystemUser> | null | undefined, save: boolean = true) {
    if (!user) return null;
    const employees = Array.isArray(this.state.employees) ? [...this.state.employees] : [];
    const idx = employees.findIndex(
      (e: any) =>
        e?.id === MAHMOUD_HENDAM_EMPLOYEE_ID ||
        String(e?.name || "").trim() === "محمود هندام",
    );
    const existing = idx >= 0 ? employees[idx] : null;
    const linked = buildLinkedMahmoudEmployee(this.state.users, user, existing);

    if (idx >= 0) {
      employees[idx] = linked;
    } else if (employees.length === 0) {
      employees.push(linked);
    } else {
      return existing;
    }

    this.state.employees = employees;

    // Keep matching user's employee_code aligned
    if (Array.isArray(this.state.users)) {
      this.state.users = this.state.users.map((u: any) => {
        const sameId = user.id && String(u.id) === String(user.id);
        const sameUsername =
          user.username &&
          String(u.username || "").trim().toLowerCase() ===
            String(user.username).trim().toLowerCase();
        const sameEmail =
          user.email &&
          String(u.email || "").trim().toLowerCase() === String(user.email).trim().toLowerCase();
        if (!sameId && !sameUsername && !sameEmail) return u;
        return {
          ...u,
          employee_code: linked.employee_code,
        };
      });
    }

    if (save) {
      this.saveState();
    }
    return linked;
  }

  deleteAllSystemData() {
    console.error("[ERPStore] Full system deletion is disabled to preserve production data.");
    return false;
  }
  getDefaultState() {
    const defaultMahmoud = buildLinkedMahmoudEmployee([ROOT_DEFAULT_ADMIN]);
    return {
      branches: DEFAULT_BRANCHES,
      currentBranchId: "branch-1",
      treasuries: DEFAULT_TREASURIES.map((t) => ({
        ...t,
        containers: Array.isArray((t as any).containers)
          ? (t as any).containers.map((c: any) => ({ ...c }))
          : (t as any).containers,
      })),
      suppliers: DEFAULT_SUPPLIERS.map((s) => ({ ...s })),
      purchaseOrders: [],
      treasuryTransactions: [],
      vouchers: [],
      customVoucherCategories: [],
      employeeCustodies: [],
      reservations: [],
      accounts: DEFAULT_ACCOUNTS.map((a) => ({ ...a })),
      journalEntries: [],
      auditLogs: [],
      inventoryExpiry: DEFAULT_EXPIRY_SEED,
      menuQualitySpecs: {},
      costCenters: DEFAULT_COST_CENTERS,
      isAccountingPeriodLocked: false,
      extendedInventoryItems: {},
      inventoryDocuments: [],
      reconciliations: [],
      userPermissions: DEFAULT_PERMISSIONS,
      permissionTiers: buildDefaultPermissionTiers(),
      deletedPermissionTierIds: [],
      currentUser: "",
      users: [ROOT_DEFAULT_ADMIN],
      fiscalYearStatus: "open",
      inventorySettings: {
        allowNegativeStock: true,
        defaultUnit: "كيلو",
      },
      totalDisposedExpiryValue: 0,
      employees: [defaultMahmoud],
      deletedEmployeeIds: [...LEGACY_DEFAULT_EMPLOYEE_IDS],
      attendance: [],
      loans: [],
      payrolls: [],
      mallShops: DEFAULT_MALL_SHOPS,
      mallCustomFieldDefinitions: DEFAULT_MALL_CUSTOM_FIELDS,
      mallPayments: DEFAULT_MALL_PAYMENTS,
      mallGardenRevenues: DEFAULT_GARDEN_REVENUES,
      mallGardenExpenses: DEFAULT_GARDEN_EXPENSES,
      mallTerminatedContractsArchive: [],
      parkTicketItems: DEFAULT_PARK_TICKET_ITEMS,
      parkCustomers: DEFAULT_PARK_CUSTOMERS,
      parkOperationalTreasuries: DEFAULT_PARK_OPERATIONAL_TREASURIES.map((w) => ({ ...w })),
      parkTicketTransactions: [],
      parkShifts: [],
      parkActiveShift: null,
      park_shifts_cleared_2026_09_03_clean: true,
      restaurantShifts: [],
      restaurantActiveShift: null,
      restaurantRefundRecords: [],
      restaurantOperationalTreasuries: DEFAULT_RESTAURANT_OPERATIONAL_TREASURIES.map((w) => ({
        ...w,
      })),
      orders: [],
      sales_invoices: [],
      financial_transactions_zero_reset_2026_10_26: true,
      production_golive_reset_2026_12_06: true,
      productionResetEpoch: PRODUCTION_GOLIVE_RESET_EPOCH,
      deletedEntities: {},
    };
  }
  recordEntityDeletion(collection: string, id: string | undefined | null, ts: number = Date.now()) {
    const cleanId = String(id || "").trim();
    if (!collection || !cleanId) return;
    if (!this.state.deletedEntities || typeof this.state.deletedEntities !== "object") {
      this.state.deletedEntities = {};
    }
    if (
      !this.state.deletedEntities[collection] ||
      typeof this.state.deletedEntities[collection] !== "object"
    ) {
      this.state.deletedEntities[collection] = {};
    }
    const prev = Number(this.state.deletedEntities[collection][cleanId] || 0);
    this.state.deletedEntities[collection][cleanId] = Math.max(prev, ts);
  }
  clearEntityDeletion(collection: string, id: string | undefined | null) {
    const cleanId = String(id || "").trim();
    if (!collection || !cleanId || !this.state.deletedEntities?.[collection]) return;
    delete this.state.deletedEntities[collection][cleanId];
  }
  getDeletedEntityIds(collection: string): Record<string, number> {
    return (this.state.deletedEntities && this.state.deletedEntities[collection]) || {};
  }
  saveState() {
    if (this.state.journalEntries) this.state.journalEntries = [...this.state.journalEntries];
    if (this.state.accounts) this.state.accounts = [...this.state.accounts];
    if (this.state.treasuryTransactions)
      this.state.treasuryTransactions = [...this.state.treasuryTransactions];
    if (this.state.treasuries) this.state.treasuries = [...this.state.treasuries];

    this.state._updatedAt = Date.now();

    this.saveToIDB(this.state);

    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("erp_store_state", JSON.stringify(this.state));
      } catch (err) {
        // Do not prune or delete history to fit the browser's localStorage quota.
        // The complete state was already queued to IndexedDB above; retain in-memory data
        // and the desktop external vault as the authoritative local recovery copies.
        console.warn("[ERPStore] localStorage quota prevented a full snapshot write; retained complete IndexedDB state.", err);
      }
      try {
        window.dispatchEvent(
          new CustomEvent("erp-store-saved", { detail: { updatedAt: this.state._updatedAt } }),
        );
      } catch {
        // ignore event dispatch errors in headless/test environments
      }
    }
    this.notify();
  }
  subscribe(listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }
  notify() {
    this.state = { ...this.state };
    this.listeners.forEach((l) => l(this.getState()));
  }
  resetRestaurantSales() {
    this.state.sales_invoices = [];
    this.state.treasuryTransactions = this.state.treasuryTransactions.filter(
      (t) => t.type !== "sale" && t.type !== "income",
    );
    this.state.journalEntries = this.state.journalEntries.filter(
      (j) => !j.description?.includes("فاتورة مبيعات"),
    );
    const linkedTreasury = this.state.treasuries.find((t) => t.linked_to_restaurant);
    if (linkedTreasury) linkedTreasury.balance = 0;
    this.state.restaurantOperationalTreasuries = this.ensureRestaurantOperationalTreasuriesList(
      this.state.restaurantOperationalTreasuries,
    ).map((t) => ({ ...t, balance: 0 }));
    this.saveState();
  }
  getState() {
    return this.state;
  }
  getTreasuries() {
    const deletedTreasuryIds = (this.state as any).deletedEntities?.treasuries || {};
    return (this.state.treasuries || []).filter(
      (t: any) =>
        t &&
        !t.deleted &&
        t.status !== "inactive" &&
        t.status !== "closed" &&
        t.status !== "archived" &&
        !deletedTreasuryIds[String(t.id || "")],
    );
  }
  getCurrentBranch() {
    return (
      this.state.branches.find((b) => b.id === this.state.currentBranchId) || this.state.branches[0]
    );
  }
  setCurrentBranch(branchId) {
    this.state.currentBranchId = branchId;
    this.saveState();
    this.logAction(
      "SYSTEM",
      "تغيير الفرع الحالي",
      `تم الانتقال إلى الفرع ذو المعرف ${branchId}`,
      "SYSTEM",
    );
  }
  logAction(
    user: string,
    action: string,
    details: string,
    actionType = "SYSTEM",
    arg5?: any,
    arg6?: any,
    arg7?: any,
  ) {
    const hasTargetId = arg7 !== undefined;
    const targetId = hasTargetId
      ? String(arg5 || "")
      : arg5 && typeof arg5 === "object"
        ? String(arg5.id || arg5.order_id || arg5.tx_number || arg5.order_number || "") || undefined
        : undefined;
    const beforeValue = hasTargetId ? arg6 : arg5;
    const afterValue = hasTargetId ? arg7 : arg6;
    const nowIso = new Date().toISOString();

    const log: any = {
      id: "log-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      user_email: user,
      userEmail: user,
      action,
      details,
      created_at: nowIso,
      timestamp: nowIso,
      action_type: actionType,
      actionType,
      target_id: targetId,
      targetId,
      before_value: beforeValue,
      beforeValue,
      after_value: afterValue,
      afterValue,
      ip_address: "127.0.0.1",
    };
    if (!Array.isArray(this.state.auditLogs)) this.state.auditLogs = [];
    this.state.auditLogs.unshift(log);
    if (this.state.auditLogs.length > 300) {
      this.state.auditLogs = this.state.auditLogs.slice(0, 300);
    }
    this.saveState();
  }
  getUsers() {
    this.state.employees = ensureEmployeesWithUniqueCodes(this.state.employees || DEFAULT_EMPLOYEES);
    let extraLocalUsers: any[] = [];
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const rawLocalUsers = localStorage.getItem("local_system_users");
        if (rawLocalUsers) {
          const parsed = JSON.parse(rawLocalUsers);
          if (Array.isArray(parsed)) extraLocalUsers = parsed;
        }
      } catch {
        // ignore parse error
      }
    }
    const mergedRaw = [...(this.state.users || [])];
    for (const lu of extraLocalUsers) {
      if (
        lu &&
        lu.username &&
        !mergedRaw.some(
          (u) =>
            u.id === lu.id ||
            String(u.username || "").trim().toLowerCase() ===
              String(lu.username || "").trim().toLowerCase(),
        )
      ) {
        mergedRaw.push(lu);
      }
    }
    return ensureCurrentManagedUsers(mergedRaw, this.state.employees);
  }
  replaceManagedUsers(
    users: SystemUser[],
    options?: { authoritative?: boolean; deletedUsernames?: string[] },
  ) {
    this.state.employees = ensureEmployeesWithUniqueCodes(this.state.employees || DEFAULT_EMPLOYEES);
    const deletedSet = new Set(
      (options?.deletedUsernames || []).map((u) => String(u || "").trim().toLowerCase()),
    );
    // Reconcile authoritative Supabase directory with local-first users that may still be pending cloud sync.
    const existingLocalUsers = ensureCurrentManagedUsers(
      this.state.users || [],
      this.state.employees,
    ).filter((u) => !deletedSet.has(String(u.username || "").trim().toLowerCase()));

    // A remote username rename can leave the previous local alias and the
    // new Auth-profile row in the same reconciliation batch. Collapse only
    // stable UUID duplicates before username/email normalization so one
    // Supabase account never becomes two local Users records.
    const cloudUsers = mergeDirectoryUsersByStableId(
      (Array.isArray(users) ? users : []).filter(
        (user) =>
          Boolean(user?.id && user?.username) &&
          !deletedSet.has(String(user.username || "").trim().toLowerCase()),
      ),
    ).map((user) => {
        const normalizedUsername = String(user.username).trim().toLowerCase();
        const normalizedEmail = String(user.email || `${normalizedUsername}@restocash.com`)
          .trim()
          .toLowerCase();
        const matchedLocal = existingLocalUsers.find(
          (local) =>
            local.id === user.id ||
            String(local.username || "").trim().toLowerCase() === normalizedUsername ||
            (normalizedEmail &&
              String(local.email || "").trim().toLowerCase() === normalizedEmail),
        );
        const mergedPermissions = {
          ...(matchedLocal?.permissions || {}),
          ...(this.state.userPermissions?.[normalizedUsername] || {}),
          ...(user.permissions || {}),
        };
        return {
          ...matchedLocal,
          ...user,
          permission_tier_id: user.permission_tier_id ?? matchedLocal?.permission_tier_id,
          employee_code: user.employee_code || matchedLocal?.employee_code,
          username: normalizedUsername,
          email: normalizedEmail,
          permissions: mergedPermissions,
          password: user.password || matchedLocal?.password,
        };
      });

    const cloudUsernames = new Set(cloudUsers.map((u) => u.username));
    const cloudEmails = new Set(cloudUsers.map((u) => String(u.email || "").toLowerCase()));
    const cloudHasDefaultAdmin = cloudUsers.some((u) => isFirstAdminAliasUser(u));

    // Keep any local-only users that have not yet been synced to Supabase,
    // excluding deleted users and duplicate seed/alias first-admin records when cloud already has one.
    const unsyncedLocalUsers = options?.authoritative
      ? []
      : existingLocalUsers.filter((local) => {
          const uname = String(local.username || "").trim().toLowerCase();
          const uemail = String(local.email || "").trim().toLowerCase();
          if (deletedSet.has(uname)) return false;
          if (cloudHasDefaultAdmin && isFirstAdminAliasUser(local)) return false;
          return !cloudUsernames.has(uname) && (!uemail || !cloudEmails.has(uemail));
        });

    const preMergedConsolidated = consolidateFirstAdminUsers([
      ...cloudUsers,
      ...unsyncedLocalUsers,
    ]);
    const combinedUsers = ensureCurrentManagedUsers(
      preMergedConsolidated.users,
      this.state.employees,
    ).filter((u) => !deletedSet.has(String(u.username || "").trim().toLowerCase()));
    this.state.users = combinedUsers;

    if (
      preMergedConsolidated.removedAdmins.length > 0 &&
      preMergedConsolidated.keptAdmin
    ) {
      this.migrateReferencesAfterAdminConsolidation(
        preMergedConsolidated.keptAdmin,
        preMergedConsolidated.removedAdmins,
      );
    }

    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("local_system_users", JSON.stringify(this.state.users));
      } catch {
        // ignore storage quota errors
      }
    }

    const permissionsByIdentity: Record<string, UserPermission> = {
      ...(this.state.userPermissions || {}),
    };
    for (const user of combinedUsers) {
      const permissions = {
        ...(permissionsByIdentity[user.username] || {}),
        ...(user.permissions || {}),
      };
      user.permissions = permissions;
      permissionsByIdentity[user.username] = permissions;
      if (user.email) {
        permissionsByIdentity[String(user.email).trim().toLowerCase()] = { ...permissions };
      }
    }
    this.state.userPermissions = permissionsByIdentity;
    this.saveState();
  }
  private migrateReferencesAfterAdminConsolidation(
    keptAdmin: SystemUser,
    removedAdmins: SystemUser[],
  ) {
    if (!keptAdmin || removedAdmins.length === 0) return;
    const keptUsername = String(keptAdmin.username || "").trim().toLowerCase();
    const keptEmail = String(keptAdmin.email || "").trim().toLowerCase();
    const removedIds = new Set(removedAdmins.map((u) => String(u.id || "").trim()));
    const removedUsernames = new Set(
      removedAdmins
        .map((u) => String(u.username || "").trim().toLowerCase())
        .filter((u) => Boolean(u) && u !== keptUsername),
    );
    const removedEmails = new Set(
      removedAdmins
        .map((u) => String(u.email || "").trim().toLowerCase())
        .filter((e) => Boolean(e) && e !== keptEmail),
    );

    // Reassign linked HR employees away from removed duplicate admin IDs/usernames
    if (Array.isArray(this.state.employees)) {
      this.state.employees = this.state.employees.map((emp: any) => {
        if (!emp) return emp;
        const empUserId = String(emp.linked_user_id || "").trim();
        const empUsername = String(emp.linked_username || "").trim().toLowerCase();
        if (removedIds.has(empUserId) || removedUsernames.has(empUsername)) {
          return {
            ...emp,
            linked_user_id: keptAdmin.id,
            linked_username: keptAdmin.username,
            email: keptAdmin.email || emp.email,
          };
        }
        return emp;
      });
    }

    const currentUserNorm = String(this.state.currentUser || "").trim().toLowerCase();
    if (removedUsernames.has(currentUserNorm) || removedEmails.has(currentUserNorm)) {
      this.state.currentUser = keptUsername;
    }

    if (typeof window !== "undefined") {
      try {
        // Tombstone removed duplicate usernames (never the kept username) so sync never resurrects them
        const deletedRaw = window.localStorage.getItem("restocash_deleted_usernames_v1");
        const parsed = deletedRaw ? JSON.parse(deletedRaw) : [];
        const deletedSet = new Set<string>(
          Array.isArray(parsed)
            ? parsed.map((u: any) => String(u || "").trim().toLowerCase()).filter(Boolean)
            : [],
        );
        for (const dupUname of removedUsernames) {
          deletedSet.add(dupUname);
        }
        deletedSet.delete(keptUsername);
        if (keptEmail) deletedSet.delete(keptEmail);
        window.localStorage.setItem(
          "restocash_deleted_usernames_v1",
          JSON.stringify(Array.from(deletedSet)),
        );

        // Migrate active browser session key if it pointed to a removed duplicate alias
        const migrateStorageKey = (storage: Storage) => {
          const authVal = String(storage.getItem("restocash_auth_user") || "")
            .trim()
            .toLowerCase();
          if (!authVal) return;
          const authBase = authVal.includes("@") ? authVal.split("@")[0] : authVal;
          if (
            removedUsernames.has(authVal) ||
            removedUsernames.has(authBase) ||
            removedEmails.has(authVal)
          ) {
            storage.setItem("restocash_auth_user", keptEmail || keptUsername);
            storage.setItem("restocash_user_role", String(keptAdmin.role || "super_admin"));
          }
        };
        migrateStorageKey(window.localStorage);
        migrateStorageKey(window.sessionStorage);

        const savedUname = String(window.localStorage.getItem("restocash_saved_username") || "")
          .trim()
          .toLowerCase();
        if (
          removedUsernames.has(savedUname) ||
          removedEmails.has(savedUname)
        ) {
          window.localStorage.setItem("restocash_saved_username", keptUsername);
        }
      } catch {
        // ignore storage errors
      }
    }
  }
  consolidateFirstAdminAccount(preferredUserId?: string): {
    keptAdmin: SystemUser | null;
    removedAdmins: SystemUser[];
  } {
    const result = consolidateFirstAdminUsers(this.state.users || [], {
      preferredUserId,
    });
    if (result.removedAdmins.length > 0 && result.keptAdmin) {
      this.state.users = result.users;
      this.migrateReferencesAfterAdminConsolidation(
        result.keptAdmin,
        result.removedAdmins,
      );
      if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
        try {
          localStorage.setItem("local_system_users", JSON.stringify(this.state.users));
        } catch {
          // ignore
        }
      }
      this.saveState();
    }
    return { keptAdmin: result.keptAdmin, removedAdmins: result.removedAdmins };
  }
  upsertUser(user: SystemUser) {
    if (!this.state.users) this.state.users = [];
    this.state.employees = ensureEmployeesWithUniqueCodes(this.state.employees || DEFAULT_EMPLOYEES);
    const normalizedUsername = String(user.username || "").trim().toLowerCase();
    const normalizedEmail = String(
      user.email || `${normalizedUsername || "user"}@restocash.com`,
    )
      .trim()
      .toLowerCase();

    const idx = this.state.users.findIndex(
      (u) =>
        u.id === user.id ||
        String(u.username || "").trim().toLowerCase() === normalizedUsername ||
        (normalizedEmail &&
          String(u.email || "").trim().toLowerCase() === normalizedEmail) ||
        (isFirstAdminAliasUser(user) && isFirstAdminAliasUser(u)),
    );

    const existingUser = idx >= 0 ? this.state.users[idx] : undefined;
    const mergedPermissions = {
      ...(existingUser?.permissions || {}),
      ...(this.state.userPermissions?.[normalizedUsername] || {}),
      ...(user.permissions || {}),
    };

    // Match or generate unique employee_code
    const matchedHrEmp = (this.state.employees || []).find(
      (e) =>
        (user.employee_code && e.employee_code === String(user.employee_code).trim()) ||
        (user.full_name && e.name.trim() === user.full_name.trim()),
    );
    const requestedCode = String(
      user.employee_code ||
        existingUser?.employee_code ||
        matchedHrEmp?.employee_code ||
        "",
    ).trim();
    const resolvedEmployeeCode =
      requestedCode ||
      generateNextUniqueEmployeeCode(this.state.employees || [], this.state.users || []);

    const nextUser: SystemUser = {
      ...existingUser,
      ...user,
      permission_tier_id: user.permission_tier_id ?? existingUser?.permission_tier_id,
      employee_code: resolvedEmployeeCode,
      username: normalizedUsername,
      email: normalizedEmail,
      password:
        user.password !== undefined && String(user.password).length > 0
          ? user.password
          : existingUser?.password,
      permissions: mergedPermissions,
      updated_at: user.updated_at || new Date().toISOString(),
    };

    if (idx >= 0) {
      this.state.users[idx] = nextUser;
    } else {
      this.state.users.push(nextUser);
    }

    const consolidatedAfterUpsert = consolidateFirstAdminUsers(this.state.users, {
      preferredUserId: isFirstAdminAliasUser(nextUser) ? nextUser.id : undefined,
    });
    this.state.users = consolidatedAfterUpsert.users;
    if (
      consolidatedAfterUpsert.removedAdmins.length > 0 &&
      consolidatedAfterUpsert.keptAdmin
    ) {
      this.migrateReferencesAfterAdminConsolidation(
        consolidatedAfterUpsert.keptAdmin,
        consolidatedAfterUpsert.removedAdmins,
      );
    }

    // Remove saved username from deleted tombstone list so offline login works immediately
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const deletedRaw = localStorage.getItem("restocash_deleted_usernames_v1");
        if (deletedRaw) {
          const parsed = JSON.parse(deletedRaw);
          if (Array.isArray(parsed)) {
            const nextDeleted = parsed.filter(
              (u: any) =>
                String(u || "").trim().toLowerCase() !== normalizedUsername &&
                String(u || "").trim().toLowerCase() !== normalizedEmail,
            );
            if (nextDeleted.length !== parsed.length) {
              localStorage.setItem(
                "restocash_deleted_usernames_v1",
                JSON.stringify(nextDeleted),
              );
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // If matched to an HR employee, keep their employee_code, phone, and email in sync
    if (matchedHrEmp && resolvedEmployeeCode) {
      matchedHrEmp.employee_code = resolvedEmployeeCode;
      if (nextUser.phone && !matchedHrEmp.phone) {
        matchedHrEmp.phone = nextUser.phone;
      }
      if (nextUser.email) {
        matchedHrEmp.email = nextUser.email;
      }
    }

    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("local_system_users", JSON.stringify(this.state.users));
      } catch {
        // ignore
      }
    }

    if (!this.state.userPermissions) this.state.userPermissions = {};
    this.state.userPermissions[normalizedUsername] = { ...mergedPermissions };
    if (normalizedEmail) {
      this.state.userPermissions[normalizedEmail] = { ...mergedPermissions };
    }
    this.saveState();
  }
  getPermissionTiers(): PermissionTier[] {
    const merged = mergePermissionTiers(
      this.state.permissionTiers,
      null,
      this.state.deletedPermissionTierIds,
    );
    if (!Array.isArray(this.state.permissionTiers) || this.state.permissionTiers.length === 0) {
      this.state.permissionTiers = merged;
    }
    return merged;
  }
  getPermissionTierById(id: string): PermissionTier | undefined {
    const target = String(id || "").trim();
    if (!target) return undefined;
    return this.getPermissionTiers().find((t) => t.id === target);
  }
  upsertPermissionTier(
    tier: PermissionTier,
    options?: { syncLinkedUsers?: boolean },
  ): { savedTier: PermissionTier; updatedUsers: SystemUser[] } {
    const tiers = this.getPermissionTiers();
    const id = String(tier.id || `tier_${Date.now()}`).trim();
    const isProtectedSuper = id === "super_admin";
    const baseRole = isProtectedSuper ? "super_admin" : sanitizeTierBaseRole(tier.baseRole);
    const normalizedPerms = normalizeTierPermissions(tier.permissions, baseRole, id);
    const savedTier: PermissionTier = {
      id,
      nameAr: String(tier.nameAr || id).trim(),
      nameEn: tier.nameEn ? String(tier.nameEn).trim() : undefined,
      descriptionAr: tier.descriptionAr ? String(tier.descriptionAr).trim() : undefined,
      baseRole,
      permissions: normalizedPerms,
      isSystem: Boolean(tier.isSystem || isProtectedSuper),
      updated_at: new Date().toISOString(),
    };

    const nextTiers = tiers.some((t) => t.id === id)
      ? tiers.map((t) => (t.id === id ? savedTier : t))
      : [...tiers, savedTier];

    this.state.permissionTiers = nextTiers;
    if (Array.isArray(this.state.deletedPermissionTierIds)) {
      this.state.deletedPermissionTierIds = this.state.deletedPermissionTierIds.filter(
        (deletedId) => deletedId !== id,
      );
    }

    const updatedUsers: SystemUser[] = [];
    if (options?.syncLinkedUsers !== false && Array.isArray(this.state.users)) {
      if (!this.state.userPermissions) this.state.userPermissions = {};
      for (let i = 0; i < this.state.users.length; i++) {
        const u = this.state.users[i];
        if (!u || u.permission_tier_id !== id) continue;
        const uname = String(u.username || "").trim().toLowerCase();
        const uemail = String(u.email || "").trim().toLowerCase();
        const nextUserPerms = { ...normalizedPerms } as UserPermission;
        if (uname === "admin" || isProtectedSuper) {
          nextUserPerms.super_admin_full_access = true;
          nextUserPerms.users_roles = true;
          nextUserPerms.system_manage_users = true;
          nextUserPerms.page_hr = true;
          nextUserPerms.page_hr_permissions = true;
        }
        // Strictly preserve id, username, email, password, must_change_password, employee_code
        const nextUser: SystemUser = {
          ...u,
          role: uname === "admin" ? "super_admin" : baseRole,
          permission_tier_id: id,
          permissions: nextUserPerms,
        };
        this.state.users[i] = nextUser;
        if (uname) this.state.userPermissions[uname] = { ...nextUserPerms };
        if (uemail) this.state.userPermissions[uemail] = { ...nextUserPerms };
        updatedUsers.push(nextUser);
      }

      if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
        try {
          localStorage.setItem("local_system_users", JSON.stringify(this.state.users));
        } catch {
          // ignore
        }
      }
    }

    this.saveState();
    return { savedTier, updatedUsers };
  }
  deletePermissionTier(tierId: string): boolean {
    const id = String(tierId || "").trim();
    if (!id || id === "super_admin") {
      return false;
    }
    const tiers = this.getPermissionTiers();
    const nextTiers = tiers.filter((t) => t.id !== id);
    this.state.permissionTiers = nextTiers;
    const deletedSet = new Set(this.state.deletedPermissionTierIds || []);
    deletedSet.add(id);
    this.state.deletedPermissionTierIds = Array.from(deletedSet);

    // Detach tier ID from users safely without touching their existing role, permissions, email, or password
    if (Array.isArray(this.state.users)) {
      this.state.users = this.state.users.map((u) =>
        u.permission_tier_id === id ? { ...u, permission_tier_id: undefined } : u,
      );
      if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
        try {
          localStorage.setItem("local_system_users", JSON.stringify(this.state.users));
        } catch {
          // ignore
        }
      }
    }

    this.saveState();
    return true;
  }
  deleteUser(id: string) {
    if (!this.state.users) return;
    const target = this.state.users.find((user) => user.id === id);
    this.state.users = this.state.users.filter((user) => user.id !== id);
    const username = String(target?.username || "")
      .trim()
      .toLowerCase();
    const email = String(target?.email || "")
      .trim()
      .toLowerCase();
    const reservedRoleNames = new Set([
      "admin",
      "super_admin",
      "manager",
      "cashier",
      "captain",
      "kitchen",
    ]);
    if (username && !reservedRoleNames.has(username)) delete this.state.userPermissions?.[username];
    if (email && !reservedRoleNames.has(email)) delete this.state.userPermissions?.[email];
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("local_system_users", JSON.stringify(this.state.users));
      } catch {
        // ignore
      }
    }
    this.saveState();
  }
  resolveCurrentActorIdentity(): {
    userId: string;
    username: string;
    email: string;
    fullName: string;
    role: string;
    isCashier: boolean;
    canCloseShifts: boolean;
    canManageAllShifts: boolean;
  } {
    let rawUsername = String(this.state?.currentUser || "").trim();
    let sessionUserId = "";
    let sessionEmail = "";
    let sessionRole = "";
    let sessionFullName = "";

    if (typeof window !== "undefined") {
      try {
        const storedAuth =
          localStorage.getItem("restocash_auth_user") ||
          sessionStorage.getItem("restocash_auth_user") ||
          "";
        if (!rawUsername && storedAuth) {
          rawUsername = storedAuth.trim();
        }
        const storedRole =
          localStorage.getItem("restocash_user_role") ||
          sessionStorage.getItem("restocash_user_role") ||
          "";
        if (storedRole) {
          sessionRole = storedRole.trim().toLowerCase();
        }
        const rawSession =
          localStorage.getItem("user_session") || sessionStorage.getItem("user_session");
        if (rawSession) {
          const parsed = JSON.parse(rawSession);
          if (!rawUsername && parsed.username) rawUsername = String(parsed.username).trim();
          if (parsed.id) sessionUserId = String(parsed.id).trim();
          if (parsed.email) sessionEmail = String(parsed.email).trim().toLowerCase();
          if (!sessionRole && parsed.role) sessionRole = String(parsed.role).trim().toLowerCase();
          if (parsed.fullName || parsed.full_name) {
            sessionFullName = String(parsed.fullName || parsed.full_name).trim();
          }
        }
      } catch {
        // ignore storage parse errors
      }
    }

    const normalizedUsername = rawUsername.toLowerCase();
    const localPart = normalizedUsername.includes("@")
      ? normalizedUsername.split("@")[0]
      : normalizedUsername;

    const users = this.getUsers() || [];
    const matchedUser = users.find((u) => {
      const uId = String(u.id || "").trim();
      const uName = String(u.username || "")
        .trim()
        .toLowerCase();
      const uEmail = String(u.email || "")
        .trim()
        .toLowerCase();
      const uLocal = uEmail.includes("@") ? uEmail.split("@")[0] : uName;
      return (
        (sessionUserId && uId === sessionUserId) ||
        (normalizedUsername &&
          (uName === normalizedUsername ||
            uEmail === normalizedUsername ||
            uId.toLowerCase() === normalizedUsername)) ||
        (localPart && (uName === localPart || uLocal === localPart))
      );
    });

    let resolvedRole = String(matchedUser?.role || sessionRole || "")
      .trim()
      .toLowerCase();

    if (!resolvedRole) {
      if (
        normalizedUsername === "admin" ||
        normalizedUsername === "super_admin" ||
        localPart === "admin" ||
        localPart === "mahmoud.hindam9"
      ) {
        resolvedRole = "super_admin";
      } else if (normalizedUsername === "manager") {
        resolvedRole = "manager";
      } else if (normalizedUsername === "cashier") {
        resolvedRole = "cashier";
      } else if (normalizedUsername) {
        resolvedRole = "cashier";
      } else {
        resolvedRole = "super_admin";
      }
    }

    const resolvedUserId = String(matchedUser?.id || sessionUserId || localPart || normalizedUsername).trim();
    const resolvedUsername = String(matchedUser?.username || localPart || normalizedUsername).trim();
    const resolvedEmail = String(matchedUser?.email || sessionEmail || "").trim().toLowerCase();
    const resolvedFullName = String(
      matchedUser?.full_name || sessionFullName || resolvedUsername || "مستخدم",
    ).trim();

    const isCashier = resolvedRole === "cashier";
    const isManagerOrAdmin =
      !isCashier &&
      (resolvedRole === "admin" ||
        resolvedRole === "super_admin" ||
        resolvedRole === "manager");
    const hasClosePerm =
      !isCashier &&
      (isManagerOrAdmin || Boolean(matchedUser?.permissions?.treasury_open_close));

    return {
      userId: resolvedUserId,
      username: resolvedUsername,
      email: resolvedEmail,
      fullName: resolvedFullName,
      role: resolvedRole,
      isCashier,
      canCloseShifts: hasClosePerm,
      canManageAllShifts: isManagerOrAdmin,
    };
  }

  doesShiftBelongToUser(
    shift: {
      cashier_id?: string;
      cashier_username?: string;
      cashier_name?: string;
    } | null | undefined,
    identity?: {
      userId: string;
      username: string;
      email: string;
      fullName: string;
    },
  ): boolean {
    if (!shift) return false;
    const actor = identity || this.resolveCurrentActorIdentity();
    const actorId = String(actor.userId || "").trim().toLowerCase();
    const actorUsername = String(actor.username || "").trim().toLowerCase();
    const actorEmail = String(actor.email || "").trim().toLowerCase();
    const actorFullName = String(actor.fullName || "").trim().toLowerCase();

    const shiftCashierId = String(shift.cashier_id || "").trim().toLowerCase();
    const shiftCashierUsername = String(shift.cashier_username || "").trim().toLowerCase();
    const shiftCashierName = String(shift.cashier_name || "").trim().toLowerCase();

    if (shiftCashierId) {
      if (
        (actorId && shiftCashierId === actorId) ||
        (actorUsername && shiftCashierId === actorUsername) ||
        (actorEmail && shiftCashierId === actorEmail)
      ) {
        return true;
      }
    }

    if (shiftCashierUsername) {
      if (
        (actorUsername && shiftCashierUsername === actorUsername) ||
        (actorId && shiftCashierUsername === actorId) ||
        (actorEmail && shiftCashierUsername === actorEmail)
      ) {
        return true;
      }
    }

    // If shift has a specific cashier_id or cashier_username that didn't match above, it belongs to someone else
    if (shiftCashierId || shiftCashierUsername) {
      return false;
    }

    // Fallback for legacy shifts without cashier_id/cashier_username: match by cashier_name
    if (shiftCashierName) {
      if (
        (actorFullName && shiftCashierName === actorFullName) ||
        (actorUsername && shiftCashierName === actorUsername)
      ) {
        return true;
      }
    }

    return false;
  }

  getCashierOpenRestaurantShift(targetUserIdOrUsername?: string): RestaurantShift | null {
    const openShifts = (this.state.restaurantShifts || []).filter((s) => s.status === "open");
    if (openShifts.length === 0) return null;

    if (targetUserIdOrUsername) {
      const target = String(targetUserIdOrUsername).trim().toLowerCase();
      return (
        openShifts.find(
          (s) =>
            String(s.cashier_id || "").trim().toLowerCase() === target ||
            String(s.cashier_username || "").trim().toLowerCase() === target ||
            (!s.cashier_id &&
              !s.cashier_username &&
              String(s.cashier_name || "").trim().toLowerCase() === target),
        ) || null
      );
    }

    const identity = this.resolveCurrentActorIdentity();
    return openShifts.find((s) => this.doesShiftBelongToUser(s, identity)) || null;
  }

  getCashierOpenParkShift(targetUserIdOrUsername?: string): ParkShift | null {
    const openShifts = (this.state.parkShifts || []).filter((s) => s.status === "open");
    if (openShifts.length === 0) return null;

    if (targetUserIdOrUsername) {
      const target = String(targetUserIdOrUsername).trim().toLowerCase();
      return (
        openShifts.find(
          (s) =>
            String(s.cashier_id || "").trim().toLowerCase() === target ||
            String(s.cashier_username || "").trim().toLowerCase() === target ||
            (!s.cashier_id &&
              !s.cashier_username &&
              String(s.cashier_name || "").trim().toLowerCase() === target),
        ) || null
      );
    }

    const identity = this.resolveCurrentActorIdentity();
    return openShifts.find((s) => this.doesShiftBelongToUser(s, identity)) || null;
  }

  setCurrentUser(email: string) {
    const prevUser = this.state.currentUser;
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const rawMap = localStorage.getItem("restocash_online_sessions_v1");
        const onlineMap: Record<string, number> = rawMap ? JSON.parse(rawMap) : {};
        if (!email && prevUser) {
          const prevKey = String(prevUser).trim().toLowerCase();
          delete onlineMap[prevKey];
          delete onlineMap[prevKey.split("@")[0]];
        } else if (email) {
          const normKey = String(email).trim().toLowerCase();
          onlineMap[normKey] = Date.now();
          onlineMap[normKey.split("@")[0]] = Date.now();
        }
        localStorage.setItem("restocash_online_sessions_v1", JSON.stringify(onlineMap));
      } catch {
        // ignore
      }
    }
    this.state.currentUser = email;

    if (!email) {
      // On logout, detach active session pointers while keeping open shifts in restaurantShifts / parkShifts
      this.state.restaurantActiveShift = null;
      this.state.parkActiveShift = null;
    } else {
      const identity = this.resolveCurrentActorIdentity();
      if (identity.isCashier) {
        this.state.restaurantActiveShift = this.getCashierOpenRestaurantShift();
        this.state.parkActiveShift = this.getCashierOpenParkShift();
      }
    }

    this.saveState();
  }
  updateUserPermission(identity: string, permissions: Partial<UserPermission>) {
    const normalizedIdentity = String(identity || "").trim().toLowerCase();
    if (!this.state.userPermissions) this.state.userPermissions = {};
    const existing = this.state.userPermissions[normalizedIdentity] ||
      this.state.userPermissions[identity] || {
        treasury: false,
        accounting: false,
        journal_approval: false,
        expense_approval: false,
        revenue_approval: false,
        reports: false,
        cost_centers: false,
        branch_mgmt: false,
        audit_logs: false,
      };
    const nextPermissions = {
      ...existing,
      ...permissions,
    };

    const allKeys = new Set([...Object.keys(existing), ...Object.keys(nextPermissions)]);
    let changed = false;
    for (const k of allKeys) {
      if (Boolean((existing as any)[k]) !== Boolean((nextPermissions as any)[k])) {
        changed = true;
        break;
      }
    }

    this.state.userPermissions[normalizedIdentity] = nextPermissions;
    this.state.userPermissions[identity] = nextPermissions;

    // Also update the matching user inside this.state.users so the Users directory stays the single source of truth
    if (Array.isArray(this.state.users)) {
      const targetUser = this.state.users.find(
        (u) =>
          String(u.username || "").trim().toLowerCase() === normalizedIdentity ||
          String(u.email || "").trim().toLowerCase() === normalizedIdentity ||
          String(u.id || "") === identity,
      );
      if (targetUser) {
        const mergedTarget = {
          ...(targetUser.permissions || {}),
          ...nextPermissions,
        };
        const targetKeys = new Set([
          ...Object.keys(targetUser.permissions || {}),
          ...Object.keys(mergedTarget),
        ]);
        for (const k of targetKeys) {
          if (Boolean((targetUser.permissions as any)?.[k]) !== Boolean((mergedTarget as any)[k])) {
            changed = true;
            break;
          }
        }
        targetUser.permissions = mergedTarget;
        if (changed) {
          targetUser.updated_at = new Date().toISOString();
        }
        const uname = String(targetUser.username || "").trim().toLowerCase();
        const uemail = String(targetUser.email || "").trim().toLowerCase();
        if (uname) this.state.userPermissions[uname] = { ...targetUser.permissions };
        if (uemail) this.state.userPermissions[uemail] = { ...targetUser.permissions };
      }
    }

    if (changed) {
      this.saveState();
    }
  }
  addBranch(name, name_ar, code) {
    const branch = {
      id: "branch-" + Date.now(),
      name,
      name_ar,
      code,
    };
    this.state.branches.push(branch);
    this.saveState();
    this.logAction("ADMIN", "إضافة فرع جديد", `تم إنشاء فرع جديد: ${name_ar} (${code})`, "CREATE");
    return branch;
  }
  clearAllAccountsAndTransactions() {
    this.state.accounts = [];
    this.state.treasuryTransactions = [];
    this.state.journalEntries = [];
    this.state.vouchers = [];
    this.state.purchaseOrders = [];
    this.state.inventoryDocuments = [];
    if (typeof window !== "undefined" && typeof localStorage !== "undefined")
      localStorage.removeItem("pos_local_orders");
    this.saveState();
    this.logAction(
      "ADMIN",
      "مسح كامل الحسابات والحركات",
      "تم تفريغ جميع الحسابات والحركات المالية لإعادة البدء بدليل نظيف",
      "DELETE",
    );
  }
  ensureSupplierParentHierarchy(currency: string = "USD") {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [];
    }
    if (!this.state.accounts.some((a) => a.code === "2")) {
      this.state.accounts.push({
        code: "2",
        name_ar: "المطاليب وحقوق الملكية والالتزامات",
        name_en: "Liabilities & Equity",
        type: "liability",
        level: 1,
        balance: 0,
        initial_balance: 0,
        status: "active",
        currency,
        system_binding: "none",
      });
    }
    if (!this.state.accounts.some((a) => a.code === "240")) {
      this.state.accounts.push({
        code: "240",
        name_ar: "أرصدة دائنة أخرى والتزامات متداولة",
        name_en: "Current Liabilities & Payables",
        type: "liability",
        level: 2,
        parent_code: "2",
        balance: 0,
        initial_balance: 0,
        status: "active",
        currency,
        system_binding: "none",
      });
    }
    if (!this.state.accounts.some((a) => a.code === "24010")) {
      this.state.accounts.push({
        code: "24010",
        name_ar: "الموردون وأرصدة دائنة تجارية",
        name_en: "Trade Suppliers & Payables",
        type: "liability",
        level: 3,
        parent_code: "240",
        balance: 0,
        initial_balance: 0,
        status: "active",
        currency,
        system_binding: "suppliers_payable",
      });
    }
  }

  getNextSupplierAccountCode(): string {
    const allCodes = new Set<string>([
      ...(this.state.accounts || []).map((a) => String(a.code || "").trim()),
      ...(ORACLE_MIGRATION_ACCOUNTS || []).map((a: any) => String(a.code || "").trim()),
    ]);

    let maxSuffix = 390;
    allCodes.forEach((code) => {
      if (code.startsWith("24010") && code.length === 8) {
        const suffix = parseInt(code.substring(5), 10);
        if (!isNaN(suffix) && suffix > maxSuffix) {
          maxSuffix = suffix;
        }
      }
    });

    let nextSuffix = maxSuffix + 1;
    let candidate = `24010${String(nextSuffix).padStart(3, "0")}`;
    while (allCodes.has(candidate)) {
      nextSuffix++;
      candidate = `24010${String(nextSuffix).padStart(3, "0")}`;
    }
    return candidate;
  }

  normalizeSupplierCategory(category?: string): "restaurant" | "park" | "maintenance" | "other" {
    const raw = String(category || "")
      .trim()
      .toLowerCase();
    if (raw === "restaurant" || raw === "المطعم") return "restaurant";
    if (raw === "park" || raw === "الحديقة" || raw === "garden") return "park";
    if (raw === "maintenance" || raw === "الصيانة") return "maintenance";
    return "other";
  }

  canDeleteSupplier(id: string): {
    allowed: boolean;
    reason?: string;
    transactionCount: number;
  } {
    const sup = (this.state.suppliers || []).find((s) => s.id === id);
    if (!sup) {
      return { allowed: false, reason: "المورد غير موجود", transactionCount: 0 };
    }
    const accCode = String(sup.account_code || "").trim();
    const linkedVouchers = (this.state.vouchers || []).filter(
      (v) =>
        !v.deleted &&
        (v.supplier_id === id || (accCode && v.supplier_account_code === accCode)),
    ).length;
    const linkedPOs = (this.state.purchaseOrders || []).filter(
      (po) => po.supplier_id === id && po.status !== "cancelled",
    ).length;
    const linkedInvDocs = (this.state.inventoryDocuments || []).filter(
      (doc) => doc.supplier_id === id && doc.status !== "cancelled",
    ).length;
    const linkedJournals = accCode
      ? (this.state.journalEntries || []).filter((je) =>
          (je.lines || []).some((l) => l.account_code === accCode),
        ).length
      : 0;
    const txCount = linkedVouchers + linkedPOs + linkedInvDocs + linkedJournals;
    const hasBalance = Math.abs(Number(sup.balance || 0)) > 0.001;

    if (txCount > 0 || hasBalance) {
      const reasons: string[] = [];
      if (linkedVouchers > 0) reasons.push(`${linkedVouchers} سند مالي`);
      if (linkedPOs > 0) reasons.push(`${linkedPOs} أمر شراء`);
      if (linkedInvDocs > 0) reasons.push(`${linkedInvDocs} مستند مخزني`);
      if (linkedJournals > 0) reasons.push(`${linkedJournals} قيد يومية`);
      if (hasBalance) reasons.push(`رصيد قائم (${Number(sup.balance).toLocaleString()})`);
      return {
        allowed: false,
        transactionCount: txCount,
        reason: `لا يمكن حذف المورد "${sup.name_ar}" حفاظاً على سلامة الحركات التاريخية لوجود: ${reasons.join("، ")}.`,
      };
    }
    return { allowed: true, transactionCount: 0 };
  }

  addSupplier(
    name_ar: string,
    phone?: string,
    openingBalance: number = 0,
    account_code?: string,
    currency: string = "USD",
    category?: "restaurant" | "park" | "maintenance" | "other",
    extra?: { email?: string; address?: string; notes?: string },
  ) {
    const cleanName = String(name_ar || "").trim();
    if (!cleanName) throw new Error("يرجى إدخال اسم المورد");

    this.ensureSupplierParentHierarchy(currency || "USD");

    let targetAccountCode = account_code ? String(account_code).trim() : "";
    let isNewAccount = false;

    // If no account code is provided, auto-create a dedicated supplier account in Chart of Accounts under 24010
    if (!targetAccountCode) {
      targetAccountCode = this.getNextSupplierAccountCode();
      isNewAccount = true;

      if (!this.state.accounts.some((a) => a.code === targetAccountCode)) {
        const newAcc: Account = {
          code: targetAccountCode,
          name_ar: `مورد - ${cleanName}`,
          name_en: `Supplier - ${cleanName}`,
          type: "liability",
          level: 4,
          parent_code: "24010",
          balance: openingBalance,
          initial_balance: openingBalance,
          status: "active",
          currency: currency || "USD",
          system_binding: "suppliers_payable",
        };
        this.state.accounts.push(newAcc);
      }
    } else {
      const existing = this.state.accounts.find((a) => a.code === targetAccountCode);
      if (!existing) {
        const inferredParent =
          targetAccountCode.startsWith("24010") && targetAccountCode !== "24010"
            ? "24010"
            : targetAccountCode.length >= 5
              ? targetAccountCode.slice(0, 5)
              : "24010";
        this.state.accounts.push({
          code: targetAccountCode,
          name_ar: `مورد - ${cleanName}`,
          name_en: `Supplier - ${cleanName}`,
          type: "liability",
          level: 4,
          parent_code: inferredParent,
          balance: openingBalance,
          initial_balance: openingBalance,
          status: "active",
          currency: currency || "USD",
          system_binding: "suppliers_payable",
        });
        isNewAccount = true;
      }
    }

    const resolvedCategory = this.normalizeSupplierCategory(category);
    const supplier: Supplier = {
      id: "sup-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      name_ar: cleanName,
      phone: phone || "",
      email: extra?.email || "",
      address: extra?.address || "",
      notes: extra?.notes || "",
      category: resolvedCategory,
      balance: Number(openingBalance) || 0,
      opening_balance: Number(openingBalance) || 0,
      account_code: targetAccountCode,
      currency: currency || "USD",
      deleted: false,
    };

    this.state.suppliers.push(supplier);
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة مورد جديد",
      `تم تسجيل المورد: ${cleanName} (${resolvedCategory}) وإنشاء/ربط حسابه الشجري رقم (${targetAccountCode}) تحت بند الموردين (24010)`,
      "CREATE",
    );
    this.notify();
    return { supplier, account_code: targetAccountCode, isNewAccount };
  }

  deleteSupplier(id: string, options?: { throwOnHistory?: boolean }) {
    const sup = this.state.suppliers.find((s) => s.id === id);
    if (!sup) {
      if (options?.throwOnHistory) throw new Error("المورد غير موجود");
      return { success: false, blocked: true, reason: "المورد غير موجود" };
    }
    const check = this.canDeleteSupplier(id);
    if (!check.allowed) {
      if (options?.throwOnHistory) {
        throw new Error(check.reason || "لا يمكن حذف المورد لارتباطه بحركات تاريخية");
      }
      return { success: false, blocked: true, reason: check.reason };
    }
    sup.deleted = true;
    (sup as any).updated_at = new Date().toISOString();
    this.recordEntityDeletion("suppliers", id);
    this.saveState();
    this.logAction("ADMIN", "حذف مورد", `تم حذف المورد: ${sup.name_ar} (#${id})`, "DELETE");
    this.notify();
    return { success: true, blocked: false };
  }

  updateSupplier(id: string, payload: Partial<Supplier>) {
    const sup = this.state.suppliers.find((s) => s.id === id);
    if (sup) {
      const nextPayload: Partial<Supplier> = { ...payload };
      if (payload.category !== undefined) {
        nextPayload.category = this.normalizeSupplierCategory(payload.category);
      }
      Object.assign(sup, nextPayload, { updated_at: new Date().toISOString() });
      const targetCode = payload.account_code || sup.account_code;
      if (targetCode) {
        const acc = this.state.accounts.find((a) => a.code === targetCode);
        if (acc && payload.name_ar) {
          acc.name_ar = `مورد - ${payload.name_ar.trim()}`;
        }
        if (acc && payload.currency) {
          acc.currency = payload.currency;
        }
      }
      this.saveState();
      this.logAction("ADMIN", "تعديل بيانات مورد", `تم تعديل المورد: ${sup.name_ar}`, "UPDATE");
      this.notify();
    }
    return sup;
  }
  updateSupplierBalance(id: string, amount: number) {
    const sup = this.state.suppliers.find((s) => s.id === id);
    if (sup) {
      sup.balance += amount;
      (sup as any).updated_at = new Date().toISOString();
      this.saveState();
      this.notify();
    }
  }
  recordSupplierTransaction(params: {
    supplier_id: string;
    type: "payment" | "invoice" | "adjustment";
    amount: number;
    currency?: "USD" | "SSP" | string;
    exchange_rate?: number;
    treasury_id?: string;
    note?: string;
    date?: string;
  }) {
    const supplier = this.state.suppliers.find((s) => s.id === params.supplier_id);
    if (!supplier) throw new Error("المورد غير موجود");

    const supAccCode = supplier.account_code || "201000";
    const curr = params.currency || "USD";
    const rate = Number(params.exchange_rate) || 1;
    const rawAmount = Number(params.amount) || 0;
    const baseUsd = curr === "USD" ? rawAmount : rate > 1 ? rawAmount / rate : rawAmount * rate;
    const targetDate = params.date || new Date().toISOString().split("T")[0];

    const refSeq = Math.floor(Math.random() * 8999) + 1000;
    let ref = `SUP-TX-${refSeq}`;
    const lines: JournalLine[] = [];

    if (params.type === "payment") {
      // Payment to Supplier: Debit Supplier, Credit Treasury
      const treasury =
        this.state.treasuries.find((t) => t.id === params.treasury_id) || this.state.treasuries[0];
      const treasuryAccCode =
        treasury?.account_code ||
        (treasury ? this.resolveTreasuryAccountCode(treasury, curr) : "13010100");
      ref = `SUP-PAY-${refSeq}`;

      lines.push({
        account_code: supAccCode,
        debit: rawAmount,
        credit: 0,
        currency: curr,
        rate: rate,
        description: params.note || `سداد دفعة نقدية للمورد ${supplier.name_ar}`,
      });

      lines.push({
        account_code: treasuryAccCode,
        debit: 0,
        credit: rawAmount,
        currency: curr,
        rate: rate,
        description: params.note || `سداد دفعة نقدية للمورد ${supplier.name_ar}`,
      });

      if (treasury) {
        // skipJournal=true because the authoritative journal entry is posted below with lines[]
        this.addTreasuryTransaction(
          treasury.id,
          "purchase",
          rawAmount,
          curr,
          `سداد للمورد: ${supplier.name_ar} - ${params.note || ""}`,
          ref,
          treasury.type === "bank" ? "bank_transfer" : "cash",
          undefined,
          true,
        );
      }

      supplier.balance -= rawAmount;
    } else if (params.type === "invoice") {
      // Additional Invoice/Claim: Debit Inventory/Expense, Credit Supplier
      ref = `SUP-INV-${refSeq}`;
      lines.push({
        account_code: "103000",
        debit: rawAmount,
        credit: 0,
        currency: curr,
        rate: rate,
        description: params.note || `فاتورة استحقاق بضاعة للمورد ${supplier.name_ar}`,
      });

      lines.push({
        account_code: supAccCode,
        debit: 0,
        credit: rawAmount,
        currency: curr,
        rate: rate,
        description: params.note || `فاتورة استحقاق بضاعة للمورد ${supplier.name_ar}`,
      });

      supplier.balance += rawAmount;
    } else {
      // Adjustment:
      ref = `SUP-ADJ-${refSeq}`;
      lines.push({
        account_code: supAccCode,
        debit: rawAmount > 0 ? rawAmount : 0,
        credit: rawAmount < 0 ? Math.abs(rawAmount) : 0,
        currency: curr,
        rate: rate,
        description: params.note || `تسوية رصيد حساب المورد ${supplier.name_ar}`,
      });

      lines.push({
        account_code: "17010100",
        debit: rawAmount < 0 ? Math.abs(rawAmount) : 0,
        credit: rawAmount > 0 ? rawAmount : 0,
        currency: curr,
        rate: rate,
        description: params.note || `تسوية رصيد حساب المورد ${supplier.name_ar}`,
      });

      supplier.balance -= rawAmount;
    }

    this.addJournalEntry(
      `حركة مورد (${supplier.name_ar}) - ${params.note || ref}`,
      lines,
      ref,
      curr,
      targetDate,
    );

    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "تسجيل حركة مورد",
      `تم تسجيل حركة ${params.type} بمبلغ ${rawAmount.toLocaleString()} ${curr} للمورد ${supplier.name_ar} (حساب #${supAccCode}) برقم مرجعي ${ref}`,
      "TRANSACTION",
    );
    this.notify();

    return {
      success: true,
      reference: ref,
      account_code: supAccCode,
      supplier_name: supplier.name_ar,
      amount: rawAmount,
      currency: curr,
      base_usd_amount: baseUsd,
    };
  }
  ensureTreasuryParentHierarchy(type: "cash" | "bank" = "cash", currency: string = "EGP") {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [];
    }
    const cleanCurr = currency === "MULTI" ? "USD" : currency || "EGP";
    if (!this.state.accounts.some((a) => a.code === "1")) {
      this.state.accounts.push({
        code: "1",
        name_ar: "الموجودات والأصول (Assets)",
        name_en: "Assets",
        type: "asset",
        level: 1,
        balance: 0,
        initial_balance: 0,
        status: "active",
        currency: cleanCurr,
        system_binding: "none",
      });
    }
    if (!this.state.accounts.some((a) => a.code === "130")) {
      this.state.accounts.push({
        code: "130",
        name_ar: "النقدية بالصناديق والبنوك وما في حكمها",
        name_en: "Cash & Banks",
        type: "asset",
        level: 2,
        parent_code: "1",
        balance: 0,
        initial_balance: 0,
        status: "active",
        currency: cleanCurr,
        system_binding: "none",
      });
    }
    if (type === "bank") {
      if (!this.state.accounts.some((a) => a.code === "13020")) {
        this.state.accounts.push({
          code: "13020",
          name_ar: "الحسابات الجارية بالبنوك والمصارف",
          name_en: "Bank Current Accounts",
          type: "asset",
          level: 3,
          parent_code: "130",
          balance: 0,
          initial_balance: 0,
          status: "active",
          currency: cleanCurr,
          system_binding: "bank_account",
        });
      }
    } else {
      if (!this.state.accounts.some((a) => a.code === "13010")) {
        this.state.accounts.push({
          code: "13010",
          name_ar: "النقدية بالصناديق والخزائن",
          name_en: "Cash Treasuries & Desks",
          type: "asset",
          level: 3,
          parent_code: "130",
          balance: 0,
          initial_balance: 0,
          status: "active",
          currency: cleanCurr,
          system_binding: "cash_treasury",
        });
      }
    }
  }

  getNextTreasuryAccountCode(type: "cash" | "bank" = "cash"): string {
    const parentPrefix = type === "bank" ? "13020" : "13010";
    const allCodes = new Set<string>([
      ...(this.state.accounts || []).map((a) => String(a.code || "").trim()),
      ...(this.state.treasuries || []).map((t) => String(t.account_code || "").trim()),
      ...(ORACLE_MIGRATION_ACCOUNTS || []).map((a: any) => String(a.code || "").trim()),
    ]);

    let maxSuffix = type === "bank" ? 160 : 130;
    allCodes.forEach((code) => {
      if (code.startsWith(parentPrefix) && code.length === 8) {
        const suffix = parseInt(code.substring(5), 10);
        if (!isNaN(suffix) && suffix > maxSuffix) {
          maxSuffix = suffix;
        }
      }
    });

    let nextSuffix = maxSuffix + 10;
    if (nextSuffix > 999) nextSuffix = maxSuffix + 1;
    let candidate = `${parentPrefix}${String(nextSuffix).padStart(3, "0")}`;
    while (allCodes.has(candidate)) {
      nextSuffix++;
      candidate = `${parentPrefix}${String(nextSuffix).padStart(3, "0")}`;
    }
    return candidate;
  }

  addTreasury(
    nameOrObj: any,
    type: "cash" | "bank" = "cash",
    currency: string = "EGP",
    openingBalance = 0,
    employee = "غير محدد",
    containers: any[] = [],
    linked_to_restaurant = false,
    account_code?: string,
    autoCreateAccount: boolean = true,
  ) {
    let resolvedName = "";
    let resolvedType: "cash" | "bank" = type || "cash";
    let resolvedCurrency = currency || "EGP";
    let resolvedOpeningBalance = Number(openingBalance) || 0;
    let resolvedEmployee = employee || "غير محدد";
    let resolvedContainers: any[] = Array.isArray(containers) ? containers : [];
    let resolvedLinked = Boolean(linked_to_restaurant);
    let requestedAccountCode = account_code ? String(account_code).trim() : "";
    let shouldAutoCreate = autoCreateAccount !== false;
    let resolvedDenomsByCurrency: Record<string, DenominationCounts> = {};
    let customId = "";
    let customBranchId = "";

    if (nameOrObj && typeof nameOrObj === "object") {
      resolvedName = String(nameOrObj.name_ar || "").trim();
      resolvedType = nameOrObj.type === "bank" ? "bank" : "cash";
      resolvedCurrency = String(nameOrObj.currency || "EGP");
      resolvedOpeningBalance = Number(nameOrObj.opening_balance ?? nameOrObj.balance ?? 0) || 0;
      resolvedEmployee = String(nameOrObj.responsible_employee || "غير محدد");
      resolvedContainers = Array.isArray(nameOrObj.containers) ? nameOrObj.containers : [];
      resolvedLinked = Boolean(nameOrObj.linked_to_restaurant);
      requestedAccountCode = nameOrObj.account_code ? String(nameOrObj.account_code).trim() : "";
      if (nameOrObj.denominations_by_currency && typeof nameOrObj.denominations_by_currency === "object") {
        for (const [currKey, rawMap] of Object.entries(nameOrObj.denominations_by_currency)) {
          if (hasAnyDenominations(rawMap as any)) {
            resolvedDenomsByCurrency[String(currKey).toUpperCase()] = normalizeDenominationCounts(rawMap as any);
          }
        }
      }
      if (typeof nameOrObj.auto_create_account === "boolean") {
        shouldAutoCreate = nameOrObj.auto_create_account;
      }
      customId = nameOrObj.id ? String(nameOrObj.id) : "";
      customBranchId = nameOrObj.branch_id ? String(nameOrObj.branch_id) : "";
    } else {
      resolvedName = String(nameOrObj || "").trim();
    }

    this.ensureTreasuryParentHierarchy(resolvedType, resolvedCurrency);

    const parentCode = resolvedType === "bank" ? "13020" : "13010";
    const cleanAccountCurr = resolvedCurrency === "MULTI" ? "USD" : resolvedCurrency;
    let finalAccountCode = requestedAccountCode;

    if (!finalAccountCode && shouldAutoCreate) {
      finalAccountCode = this.getNextTreasuryAccountCode(resolvedType);
    }

    const priorAccountDeletionAt = finalAccountCode
      ? Number((this.state as any).deletedEntities?.accounts?.[finalAccountCode] || 0)
      : 0;
    if (finalAccountCode) {
      const existingAcc = this.state.accounts.find((a) => String(a.code) === finalAccountCode);
      if (!existingAcc) {
        const inferredParent =
          finalAccountCode.length > 5 ? finalAccountCode.slice(0, 5) : parentCode;
        const newAcc: Account = {
          code: finalAccountCode,
          name_ar: resolvedName,
          name_en: resolvedType === "bank" ? `Bank - ${resolvedName}` : `Treasury - ${resolvedName}`,
          type: "asset",
          level: 4,
          parent_code: inferredParent,
          balance: resolvedOpeningBalance,
          initial_balance: resolvedOpeningBalance,
          initial_balance_currency: cleanAccountCurr,
          ...(priorAccountDeletionAt > 0 ? { _syncRestoreAt: Date.now() } : {}),
          status: "active",
          currency: cleanAccountCurr,
          system_binding: resolvedType === "bank" ? "bank_account" : "cash_treasury",
        };
        this.state.accounts.push(newAcc);
      }
    }

    const nowIso = new Date().toISOString();
    const treasury = {
      id: customId || "tr-" + Date.now(),
      branch_id: customBranchId || this.state.currentBranchId,
      name_ar: resolvedName,
      type: resolvedType,
      currency: resolvedCurrency,
      balance: resolvedOpeningBalance,
      is_open: true,
      account_code: finalAccountCode || undefined,
      opening_balance: resolvedOpeningBalance,
      available_balance: resolvedOpeningBalance,
      responsible_employee: resolvedEmployee,
      status: "active" as const,
      deleted: false,
      containers: resolvedContainers,
      linked_to_restaurant: resolvedLinked,
      ...(Object.keys(resolvedDenomsByCurrency).length > 0
        ? { denominations_by_currency: resolvedDenomsByCurrency }
        : {}),
      created_at: nowIso,
      updated_at: nowIso,
    };
    const priorTreasuryDeletionAt = Number((this.state as any).deletedEntities?.treasuries?.[treasury.id] || 0);
    if (priorTreasuryDeletionAt > 0) (treasury as any)._syncRestoreAt = Date.now();
    if (finalAccountCode && priorAccountDeletionAt > 0) {
      const linkedAccount = this.state.accounts.find((a) => String(a.code) === finalAccountCode);
      if (linkedAccount) (linkedAccount as any)._syncRestoreAt = Date.now();
    }
    this.clearEntityDeletion("treasuries", treasury.id);
    if (finalAccountCode) {
      this.clearEntityDeletion("accounts", finalAccountCode);
    }
    this.state.treasuries.push(treasury);
    this.recalculateAccountBalances();
    this.syncAllCashierOperationalWalletsWithActiveSafes({ autoMatch: true, save: false });
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة حساب خزينة/بنك",
      `تم إنشاء حساب ${resolvedName} (${finalAccountCode || "بدون كود"}) برصيد افتتاحي ${resolvedOpeningBalance} ${resolvedCurrency}`,
      "CREATE",
    );
    this.notify();
    return treasury;
  }
  updateTreasury(id, payload) {
    const tr = this.state.treasuries.find((t) => t.id === id);
    if (tr) {
      Object.assign(tr, payload, { updated_at: new Date().toISOString() });
      if (tr.account_code && Object.prototype.hasOwnProperty.call(payload || {}, "deleted")) {
        const linkedAccount = this.state.accounts.find((account) => account.code === tr.account_code);
        if (linkedAccount) {
          linkedAccount.status = this.isArchivedTreasuryAccountCode(tr.account_code)
            ? "inactive"
            : "active";
        }
      }
      if (tr.account_code && payload?.name_ar) {
        const linkedAcc = this.state.accounts.find((a) => a.code === tr.account_code);
        if (linkedAcc) {
          linkedAcc.name_ar = payload.name_ar;
          (linkedAcc as any).updated_at = new Date().toISOString();
        }
      }
      this.saveState();
      this.logAction("ADMIN", "تعديل حساب خزينة/بنك", `تم تعديل حساب: ${tr.name_ar}`, "UPDATE");
      this.notify();
    }
  }
  getTreasuryDenominationsByCurrency(treasuryId: string): Record<string, DenominationCounts> {
    const tr = (this.state.treasuries || []).find((t) => t.id === treasuryId);
    const result: Record<string, DenominationCounts> = {};
    if (!tr || !tr.denominations_by_currency || typeof tr.denominations_by_currency !== "object") {
      return result;
    }
    for (const [curr, counts] of Object.entries(tr.denominations_by_currency)) {
      result[String(curr).toUpperCase()] = normalizeDenominationCounts(counts);
    }
    return result;
  }

  getTreasuryDenominations(treasuryId: string, currency?: string): DenominationCounts {
    const tr = (this.state.treasuries || []).find((t) => t.id === treasuryId);
    const targetCurr = String(
      currency || (tr?.currency && tr.currency !== "MULTI" ? tr.currency : "SSP"),
    ).toUpperCase();
    const map = tr?.denominations_by_currency?.[targetCurr];
    return normalizeDenominationCounts(map);
  }

  applyTreasuryDenominationDelta(
    treasuryId: string,
    currency: string,
    deltaCounts?: Record<string, any> | null,
    mode: "add" | "subtract" = "add",
  ) {
    if (!hasAnyDenominations(deltaCounts)) return;
    const tr = (this.state.treasuries || []).find((t) => t.id === treasuryId);
    if (!tr) return;
    const currUpper = String(
      currency || (tr.currency && tr.currency !== "MULTI" ? tr.currency : "SSP"),
    ).toUpperCase();
    if (!tr.denominations_by_currency || typeof tr.denominations_by_currency !== "object") {
      tr.denominations_by_currency = {};
    }
    const existing = normalizeDenominationCounts(tr.denominations_by_currency[currUpper]);
    tr.denominations_by_currency[currUpper] =
      mode === "add"
        ? addDenominationCounts(existing, deltaCounts)
        : subtractDenominationCounts(existing, deltaCounts);
    (tr as any).updated_at = new Date().toISOString();
  }

  setTreasuryDenominations(
    treasuryId: string,
    currency: string,
    counts: Record<string, any>,
    options?: { syncBalance?: boolean; note?: string },
  ) {
    const tr = (this.state.treasuries || []).find((t) => t.id === treasuryId);
    if (!tr) throw new Error("الخزينة غير موجودة");
    const currUpper = String(
      currency || (tr.currency && tr.currency !== "MULTI" ? tr.currency : "SSP"),
    ).toUpperCase();
    if (!tr.denominations_by_currency || typeof tr.denominations_by_currency !== "object") {
      tr.denominations_by_currency = {};
    }
    const normalized = normalizeDenominationCounts(counts);
    tr.denominations_by_currency[currUpper] = normalized;
    (tr as any).updated_at = new Date().toISOString();

    const denomTotal = sumDenominations(normalized);
    if (options?.syncBalance) {
      if (tr.currency === "MULTI" && Array.isArray(tr.containers)) {
        const container = tr.containers.find(
          (c) => String(c.currency || "").toUpperCase() === currUpper,
        );
        if (container) {
          container.balance = denomTotal;
        }
        const totalContainerUsd = Number(
          tr.containers
            .reduce(
              (sum, c) =>
                sum +
                this.convertAmountBetweenCurrencies(
                  Number(c.balance || 0),
                  c.currency || "USD",
                  "USD",
                ),
              0,
            )
            .toFixed(2),
        );
        tr.balance = totalContainerUsd;
        tr.available_balance = totalContainerUsd;
      } else if (Math.abs(denomTotal - Number(tr.balance || 0)) > 0.001) {
        this.reconcileTreasury(
          tr.id,
          denomTotal,
          options.note || `تسوية وتحديث رصيد الخزينة وفق جرد الفئات (${formatDenominationsSummaryAr(normalized) || "0"})`,
        );
        return normalized;
      }
    }

    this.saveState();
    this.logAction(
      "ADMIN",
      "تحديد فئات النقدية بالخزينة",
      `تم تحديث فئات النقدية (${currUpper}) لخزينة ${tr.name_ar} بإجمالي ${denomTotal.toLocaleString()} ${currUpper}${hasAnyDenominations(normalized) ? ` [${formatDenominationsSummaryAr(normalized)}]` : ""}`,
      "UPDATE",
    );
    this.notify();
    return normalized;
  }

  depositToTreasury(
    treasuryId: string,
    amount: number,
    currency: string = "EGP",
    note: string = "إيداع نقدي مباشر",
    createdBy?: string,
    contraAccountCode?: string,
    cashDenominations?: Record<string, any>,
  ) {
    this.addTreasuryTransaction(
      treasuryId,
      "deposit",
      Number(amount) || 0,
      currency,
      note,
      undefined,
      "cash",
      undefined,
      false,
      contraAccountCode,
      cashDenominations,
    );
    if (createdBy && this.state.treasuryTransactions[0]) {
      (this.state.treasuryTransactions[0] as any).created_by = createdBy;
      this.saveState();
    }
  }
  withdrawFromTreasury(
    treasuryId: string,
    amount: number,
    currency: string = "EGP",
    note: string = "سحب نقدي مباشر",
    createdBy?: string,
    contraAccountCode?: string,
    cashDenominations?: Record<string, any>,
  ) {
    this.addTreasuryTransaction(
      treasuryId,
      "withdrawal",
      Number(amount) || 0,
      currency,
      note,
      undefined,
      "cash",
      undefined,
      false,
      contraAccountCode,
      cashDenominations,
    );
    if (createdBy && this.state.treasuryTransactions[0]) {
      (this.state.treasuryTransactions[0] as any).created_by = createdBy;
      this.saveState();
    }
  }
  transferBetweenTreasuries(
    sourceTreasuryId: string,
    targetTreasuryId: string,
    amount: number,
    currency: string = "EGP",
    note?: string,
    createdBy?: string,
    cashDenominations?: Record<string, any>,
  ) {
    const src = this.state.treasuries.find((t) => t.id === sourceTreasuryId);
    const dst = this.state.treasuries.find((t) => t.id === targetTreasuryId);
    const amt = Number(amount) || 0;
    if (!src || !dst || amt <= 0) return;

    const ref = `TRF-${Date.now().toString().slice(-6)}`;
    const outNote = note || `تحويل مالي صادر إلى ${dst.name_ar}`;
    const inNote = note || `تحويل مالي وارد من ${src.name_ar}`;

    this.addTreasuryTransaction(
      sourceTreasuryId,
      "transfer_out",
      amt,
      currency,
      outNote,
      ref,
      "cash",
      undefined,
      true,
      undefined,
      cashDenominations,
    );
    if (createdBy && this.state.treasuryTransactions[0]) {
      (this.state.treasuryTransactions[0] as any).created_by = createdBy;
    }

    this.addTreasuryTransaction(
      targetTreasuryId,
      "transfer_in",
      amt,
      currency,
      inNote,
      ref,
      "cash",
      undefined,
      true,
      undefined,
      cashDenominations,
    );
    if (createdBy && this.state.treasuryTransactions[0]) {
      (this.state.treasuryTransactions[0] as any).created_by = createdBy;
    }

    const srcCode = this.resolveTreasuryAccountCode(src, currency);
    const dstCode = this.resolveTreasuryAccountCode(dst, currency);
    const rate = this.getExchangeRate(currency);

    const prevSrcBal = src.balance;
    const prevDstBal = dst.balance;
    const prevTxCount = this.state.treasuryTransactions.length;

    try {
      this.addJournalEntry(
        `مناقلة نقدية بين الخزائن: من ${src.name_ar} إلى ${dst.name_ar}`,
        [
          {
            account_code: dstCode,
            debit: amt,
            credit: 0,
            currency,
            rate,
            description: inNote,
          },
          {
            account_code: srcCode,
            debit: 0,
            credit: amt,
            currency,
            rate,
            description: outNote,
          },
        ],
        ref,
        currency,
      );
    } catch (err) {
      // Roll back treasury mutations if double-entry posting fails
      src.balance = prevSrcBal;
      src.available_balance = prevSrcBal;
      dst.balance = prevDstBal;
      dst.available_balance = prevDstBal;
      if (this.state.treasuryTransactions.length > prevTxCount) {
        this.state.treasuryTransactions.splice(0, this.state.treasuryTransactions.length - prevTxCount);
      }
      this.saveState();
      throw err;
    }
    this.saveState();
    this.notify();
  }
  transferBetweenTreasuriesWithExchange(
    sourceTreasuryId: string,
    targetTreasuryId: string,
    sourceAmount: number,
    sourceCurrency: string,
    targetCurrency: string,
    targetPerSourceRate: number,
    note?: string,
    createdBy?: string,
  ) {
    const source = this.state.treasuries.find((t) => t.id === sourceTreasuryId && !t.deleted);
    const target = this.state.treasuries.find((t) => t.id === targetTreasuryId && !t.deleted);
    if (!source || !target) throw new Error("اختر خزينة مصدر وخزينة مستلمة فعالتين.");
    if (source.id === target.id) throw new Error("لا يمكن التحويل إلى الخزينة نفسها.");

    const fromCurrency = String(sourceCurrency || "").trim().toUpperCase();
    const toCurrency = String(targetCurrency || "").trim().toUpperCase();
    const amount = Number(Number(sourceAmount).toFixed(2));
    const rate = Number(targetPerSourceRate);
    if (!fromCurrency || !toCurrency || !Number.isFinite(amount) || amount <= 0) {
      throw new Error("أدخل مبلغاً وعملتين صحيحتين للتحويل.");
    }
    if (!Number.isFinite(rate) || rate <= 0) throw new Error("سعر الصرف يجب أن يكون أكبر من الصفر.");
    if (fromCurrency === toCurrency && Math.abs(rate - 1) > 0.0000001) {
      throw new Error("عند التحويل بالعملة نفسها يجب أن يكون سعر الصرف 1.");
    }

    const sourceContainer =
      source.currency === "MULTI"
        ? (source.containers || []).find((container) => String(container.currency).toUpperCase() === fromCurrency)
        : undefined;
    const targetContainer =
      target.currency === "MULTI"
        ? (target.containers || []).find((container) => String(container.currency).toUpperCase() === toCurrency)
        : undefined;
    if (source.currency === "MULTI" ? !sourceContainer : String(source.currency).toUpperCase() !== fromCurrency) {
      throw new Error(`الخزينة المصدر لا تحتفظ بعملة ${fromCurrency}.`);
    }
    if (target.currency === "MULTI" ? !targetContainer : String(target.currency).toUpperCase() !== toCurrency) {
      throw new Error(`الخزينة المستلمة لا تحتفظ بعملة ${toCurrency}.`);
    }

    const availableSourceBalance = Number(
      source.currency === "MULTI" ? sourceContainer?.balance || 0 : source.balance || 0,
    );
    if (availableSourceBalance + 0.000001 < amount) {
      throw new Error(`رصيد ${source.name_ar} غير كافٍ. المتاح ${availableSourceBalance.toLocaleString()} ${fromCurrency}.`);
    }

    const targetAmount = Number((amount * rate).toFixed(2));
    if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
      throw new Error("المبلغ الناتج بعد التحويل غير صالح.");
    }
    const sourceUnitsPerUsd = fromCurrency === "USD" ? 1 : Number(this.getExchangeRate(fromCurrency) || 0);
    if (!Number.isFinite(sourceUnitsPerUsd) || sourceUnitsPerUsd <= 0) {
      throw new Error(`سعر ${fromCurrency} إلى الدولار غير مضبوط في إعدادات العملات.`);
    }
    // Derive the target rate from the rounded target amount to keep both journal sides balanced.
    const targetUnitsPerUsd = Number(((targetAmount * sourceUnitsPerUsd) / amount).toFixed(8));
    if (!Number.isFinite(targetUnitsPerUsd) || targetUnitsPerUsd <= 0) {
      throw new Error("تعذر احتساب سعر الصرف المحاسبي للتحويل.");
    }

    const reference = `FX-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const transferNote = String(note || "").trim() || `تحويل سريع من ${source.name_ar} إلى ${target.name_ar}`;
    const sourceNote = `${transferNote} — صادر: ${amount.toLocaleString()} ${fromCurrency}`;
    const targetNote = `${transferNote} — وارد: ${targetAmount.toLocaleString()} ${toCurrency}`;

    this.addTreasuryTransaction(source.id, "transfer_out", amount, fromCurrency, sourceNote, reference, "cash", sourceContainer?.id, true);
    this.addTreasuryTransaction(target.id, "transfer_in", targetAmount, toCurrency, targetNote, reference, "cash", targetContainer?.id, true);
    if (createdBy) {
      for (const tx of this.state.treasuryTransactions.filter((item) => item.related_entity_id === reference)) {
        (tx as any).created_by = createdBy;
      }
    }

    const sourceAccountCode = this.resolveTreasuryAccountCode(source, fromCurrency);
    const targetAccountCode = this.resolveTreasuryAccountCode(target, toCurrency);
    const prevSourceBal = source.balance;
    const prevTargetBal = target.balance;
    const prevTxCount = this.state.treasuryTransactions.length;
    try {
      this.addJournalEntry(
        `تحويل عملة بين الخزائن: ${source.name_ar} إلى ${target.name_ar} (${fromCurrency} / ${toCurrency})`,
        [
          { account_code: targetAccountCode, debit: targetAmount, credit: 0, currency: toCurrency, rate: targetUnitsPerUsd, description: targetNote },
          { account_code: sourceAccountCode, debit: 0, credit: amount, currency: fromCurrency, rate: sourceUnitsPerUsd, description: sourceNote },
        ],
        reference,
        fromCurrency,
      );
    } catch (err) {
      source.balance = prevSourceBal;
      source.available_balance = prevSourceBal;
      target.balance = prevTargetBal;
      target.available_balance = prevTargetBal;
      if (this.state.treasuryTransactions.length > prevTxCount) {
        this.state.treasuryTransactions.splice(0, this.state.treasuryTransactions.length - prevTxCount);
      }
      this.saveState();
      throw err;
    }
    this.recalculateAccountBalances();
    this.saveState();
    this.notify();
    return { reference, sourceAmount: amount, targetAmount, sourceCurrency: fromCurrency, targetCurrency: toCurrency };
  }

  transferCurrencyBetweenTreasuries(params: {
    sourceTreasuryId: string;
    targetTreasuryId: string;
    sourceAmount: number;
    exchangeRate?: number;
    targetAmount?: number;
    note?: string;
    createdBy?: string;
  }) {
    const source = this.state.treasuries.find((t) => t.id === params.sourceTreasuryId && !t.deleted);
    const target = this.state.treasuries.find((t) => t.id === params.targetTreasuryId && !t.deleted);
    if (!source || !target) throw new Error("اختر خزينة مصدر وخزينة مستلمة فعالتين.");
    if (source.id === target.id) throw new Error("لا يمكن التحويل إلى الخزينة نفسها.");

    const fromCurrency =
      String(source.currency || "USD").toUpperCase() === "MULTI"
        ? "USD"
        : String(source.currency || "USD").toUpperCase();
    const toCurrency =
      String(target.currency || "SSP").toUpperCase() === "MULTI"
        ? "SSP"
        : String(target.currency || "SSP").toUpperCase();

    const sourceAmount = Number(Number(params.sourceAmount || 0).toFixed(2));
    if (!Number.isFinite(sourceAmount) || sourceAmount <= 0) {
      throw new Error("أدخل مبلغ تحويل أكبر من الصفر.");
    }

    let targetPerSourceRate = 1;
    if (fromCurrency === toCurrency) {
      targetPerSourceRate = 1;
    } else if (params.targetAmount && Number(params.targetAmount) > 0) {
      targetPerSourceRate = Number(params.targetAmount) / sourceAmount;
    } else {
      const rateNum = Number(params.exchangeRate || 0);
      if (!Number.isFinite(rateNum) || rateNum <= 0) {
        throw new Error("سعر الصرف / المعامل يجب أن يكون أكبر من الصفر.");
      }
      if (fromCurrency === "USD") {
        targetPerSourceRate = rateNum;
      } else if (toCurrency === "USD") {
        targetPerSourceRate = 1 / rateNum;
      } else {
        targetPerSourceRate = rateNum;
      }
    }

    const res = this.transferBetweenTreasuriesWithExchange(
      source.id,
      target.id,
      sourceAmount,
      fromCurrency,
      toCurrency,
      targetPerSourceRate,
      params.note,
      params.createdBy || this.state.currentUser || "admin",
    );
    return {
      ...res,
      sourceTreasury: source,
      targetTreasury: target,
    };
  }

  setTreasuryOpenStatus(treasuryId, isOpen) {
    const tr = this.state.treasuries.find((t) => t.id === treasuryId);
    if (tr) {
      const oldState = tr.is_open;
      tr.is_open = isOpen;
      tr.status = isOpen ? "active" : "closed";
      (tr as any).updated_at = new Date().toISOString();
      this.saveState();
      this.logAction(
        "ADMIN",
        isOpen ? "فتح الخزينة اليومي" : "إغلاق الخزينة اليومي",
        `تم تغيير حالة خزينة ${tr.name_ar} إلى ${isOpen ? "مفتوحة" : "مغلقة"}`,
        "UPDATE",
        `isOpen: ${oldState}`,
        `isOpen: ${isOpen}`,
      );
      this.notify();
    }
  }
  deleteTreasury(id) {
    const trIndex = this.state.treasuries.findIndex((t) => t.id === id);
    const tr = this.state.treasuries[trIndex];
    if (tr) {
      if (Math.abs(tr.balance) > 0.001)
        throw new Error(
          `لا يمكن حذف الخزينة وهي تحتوي على رصيد مالي نشط (${tr.balance.toLocaleString()} ${tr.currency}).`,
        );
      tr.deleted = true;
      tr.is_open = false;
      this.state.treasuries.splice(trIndex, 1);
      this.recordEntityDeletion("treasuries", id);
      if (Array.isArray(this.state.parkOperationalTreasuries)) {
        this.state.parkOperationalTreasuries = this.state.parkOperationalTreasuries.map((w: any) =>
          w.linked_real_treasury_id === id
            ? { ...w, linked_real_treasury_id: "", updated_at: new Date().toISOString() }
            : w,
        );
      }
      if (Array.isArray(this.state.restaurantOperationalTreasuries)) {
        this.state.restaurantOperationalTreasuries = this.state.restaurantOperationalTreasuries.map((w: any) =>
          w.linked_real_treasury_id === id
            ? { ...w, linked_real_treasury_id: "", updated_at: new Date().toISOString() }
            : w,
        );
      }
      this.saveState();
      this.logAction("ADMIN", "حذف خزينة", `تم حذف الخزينة ${tr.name_ar}`, "DELETE");
      this.notify();
    }
  }
  reconcileTreasury(treasuryId, actualCount, notes) {
    const tr = this.state.treasuries.find((t) => t.id === treasuryId);
    if (!tr) throw new Error("الخزينة غير موجودة");
    const ledgerBalance = tr.balance;
    const difference = actualCount - ledgerBalance;
    const recon = {
      id: "rec-" + Date.now(),
      treasury_id: treasuryId,
      date: /* @__PURE__ */ new Date().toISOString(),
      ledger_balance: ledgerBalance,
      actual_balance: actualCount,
      difference,
      reconciled_by: this.state.currentUser,
      notes,
    };
    if (!this.state.reconciliations) this.state.reconciliations = [];
    this.state.reconciliations.unshift(recon);
    tr.balance = actualCount;
    tr.available_balance = actualCount;
    (tr as any).updated_at = new Date().toISOString();
    this.postReconciliationJournal(recon, tr);
    this.saveState();
    this.logAction(
      "ADMIN",
      "تسوية ومطابقة خزينة",
      `تم تسوية خزينة ${tr.name_ar} بفارق ${difference.toFixed(2)} ج.م (جرد فعلي: ${actualCount})`,
      "TRANSACTION",
    );
    this.notify();
  }
  resolveTreasuryAccountCode(tr: any, currency?: string): string {
    if (tr?.account_code && String(tr.account_code).trim()) {
      return String(tr.account_code).trim();
    }
    const curr = String(currency || tr?.currency || "USD").toUpperCase().trim();
    if (tr?.type === "bank") {
      return this.state.accounts?.some((a) => a.code === "13040100") ? "13040100" : "13020140";
    }
    if (curr === "SSP" && this.state.accounts?.some((a) => a.code === "13010110")) {
      return "13010110";
    }
    if (this.state.accounts?.some((a) => a.code === "13010100")) {
      return "13010100";
    }
    return tr?.branch_id === "branch-2" ? "101001" : "101000";
  }
  postReconciliationJournal(recon, tr) {
    const treasuryAccountCode = this.resolveTreasuryAccountCode(tr);
    const diff = recon.difference;
    const curr = tr.currency === "MULTI" ? "USD" : tr.currency || "USD";
    const rate = this.getExchangeRate(curr);
    const lines = [];
    if (diff > 0) {
      lines.push({
        account_code: treasuryAccountCode,
        debit: diff,
        credit: 0,
        currency: curr,
        rate: rate,
      });
      lines.push({
        account_code: "401000",
        debit: 0,
        credit: diff,
        currency: curr,
        rate: rate,
      });
    } else if (diff < 0) {
      lines.push({
        account_code: "506000",
        debit: Math.abs(diff),
        credit: 0,
        currency: curr,
        rate: rate,
      });
      lines.push({
        account_code: treasuryAccountCode,
        debit: 0,
        credit: Math.abs(diff),
        currency: curr,
        rate: rate,
      });
    }
    if (lines.length > 0)
      this.addJournalEntry(
        `تسوية جرد مالي لخزينة ${tr.name_ar}`,
        lines,
        `REC-${recon.id.substring(4, 9).toUpperCase()}`,
        curr,
      );
  }
  addTreasuryTransaction(
    treasuryId,
    type,
    amount,
    currency,
    note,
    relatedId,
    paymentMethod,
    containerId,
    skipJournal = false,
    contraAccountCode?: string,
    cashDenominations?: Record<string, any>,
  ) {
    const tr = this.state.treasuries.find((t) => t.id === treasuryId);
    if (!tr) return;
    if (
      relatedId &&
      (String(relatedId).startsWith("INV-") || String(relatedId).startsWith("SRT-"))
    ) {
      const existingTx = (this.state.treasuryTransactions || []).find(
        (existing) =>
          existing.treasury_id === treasuryId &&
          existing.type === type &&
          (existing.related_entity_id === relatedId ||
            (note && existing.note === note)),
      );
      if (existingTx) {
        if (existingTx.related_entity_id !== relatedId) {
          (existingTx as any).journal_reference = existingTx.related_entity_id;
          existingTx.related_entity_id = relatedId;
          this.saveState();
        }
        return;
      }
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error("قيمة الحركة المالية يجب أن تكون رقماً صحيحاً أكبر من الصفر.");
    }
    const beforeBal = Number(tr.balance || 0);
    const beforeAvailable = Number(tr.available_balance ?? beforeBal);
    const trCurr = String(tr.currency || "USD").toUpperCase().trim() || "USD";
    const txCurr = String(currency || (trCurr === "MULTI" ? "USD" : trCurr) || "USD")
      .toUpperCase()
      .trim() || "USD";
    const deltaInTrCurr =
      trCurr === "MULTI"
        ? txCurr === "USD"
          ? numericAmount
          : this.convertAmountBetweenCurrencies(numericAmount, txCurr, "USD")
        : txCurr === trCurr
          ? numericAmount
          : Number(this.convertAmountBetweenCurrencies(numericAmount, txCurr, trCurr).toFixed(2));
    const isInflow = type === "deposit" || type === "sales" || type === "transfer_in";
    const isOutflow =
      type === "withdrawal" ||
      type === "purchase" ||
      type === "expense" ||
      type === "transfer_out" ||
      type === "refund";
    if (!isInflow && !isOutflow) {
      throw new Error(`نوع حركة الخزينة غير معروف: ${String(type)}`);
    }
    const matchedContainer = containerId && tr.containers
      ? tr.containers.find((c) => c.id === containerId)
      : undefined;
    const beforeContainerBal = matchedContainer ? Number(matchedContainer.balance || 0) : 0;
    if (isInflow) {
      tr.balance = Number((beforeBal + deltaInTrCurr).toFixed(2));
      tr.available_balance = tr.balance;
      if (matchedContainer) matchedContainer.balance = Number((beforeContainerBal + numericAmount).toFixed(2));
    } else {
      tr.balance = Number((beforeBal - deltaInTrCurr).toFixed(2));
      tr.available_balance = tr.balance;
      if (matchedContainer) matchedContainer.balance = Number((beforeContainerBal - numericAmount).toFixed(2));
    }
    const normalizedDenoms = hasAnyDenominations(cashDenominations)
      ? normalizeDenominationCounts(cashDenominations)
      : undefined;
    const prevDenomsSnapshot =
      normalizedDenoms && (tr as any).denominations
        ? JSON.parse(JSON.stringify((tr as any).denominations))
        : undefined;
    if (normalizedDenoms) {
      this.applyTreasuryDenominationDelta(
        treasuryId,
        txCurr,
        normalizedDenoms,
        isInflow ? "add" : "subtract",
      );
    }
    const txNowIso = /* @__PURE__ */ new Date().toISOString();
    const prevUpdatedAt = (tr as any).updated_at;
    (tr as any).updated_at = txNowIso;
    const cleanContraCode = contraAccountCode ? String(contraAccountCode).trim() : "";
    const tx: any = {
      id: "tx-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      branch_id: this.state.currentBranchId,
      treasury_id: treasuryId,
      type,
      amount: numericAmount,
      currency: txCurr,
      payment_method: paymentMethod || "cash",
      note,
      related_entity_id: relatedId,
      ...(normalizedDenoms ? { cash_denominations: normalizedDenoms } : {}),
      ...(cleanContraCode ? { contra_account_code: cleanContraCode } : {}),
      created_at: txNowIso,
    };
    this.state.treasuryTransactions.unshift(tx);
    if (!skipJournal) {
      try {
        this.postTreasuryJournal(tx, tr);
      } catch (err) {
        // Atomic rollback: if double-entry GL posting fails, never leave treasury mutated
        tr.balance = beforeBal;
        tr.available_balance = beforeAvailable;
        (tr as any).updated_at = prevUpdatedAt;
        if (matchedContainer) matchedContainer.balance = beforeContainerBal;
        if (prevDenomsSnapshot) (tr as any).denominations = prevDenomsSnapshot;
        const idx = this.state.treasuryTransactions.indexOf(tx);
        if (idx >= 0) this.state.treasuryTransactions.splice(idx, 1);
        this.saveState();
        throw err;
      }
    }
    this.saveState();
    this.logAction(
      this.state.currentUser,
      "حركة مالية على الخزينة",
      `تم إجراء حركة ${type} بقيمة ${numericAmount} ${tx.currency} على خزينة ${tr.name_ar}${cleanContraCode ? ` (حساب مقابل: ${cleanContraCode})` : ""}${normalizedDenoms ? ` [فئات: ${formatDenominationsSummaryAr(normalizedDenoms)}]` : ""}`,
      "TRANSACTION",
      `balance: ${beforeBal}`,
      `balance: ${tr.balance}`,
    );
    this.notify();
  }
  postTreasuryJournal(tx, tr) {
    const curr = tx.currency || (tr.currency === "MULTI" ? "USD" : tr.currency) || "USD";
    const debitAccount = this.resolveTreasuryAccountCode(tr, curr);
    const chosenContra = String((tx as any).contra_account_code || "").trim();
    let creditAccount = chosenContra || "301000";
    if (!chosenContra) {
      if (tx.type === "sales") creditAccount = "401000";
      else if (tx.type === "expense" || tx.type === "withdrawal") creditAccount = "504000";
      else if (tx.type === "purchase") creditAccount = "103000";
      else if (tx.type === "transfer_in" || tx.type === "transfer_out") creditAccount = "110199";
    }
    const rate = this.getExchangeRate(curr);
    const lines = [];
    if (tx.type === "deposit" || tx.type === "sales" || tx.type === "transfer_in") {
      lines.push({
        account_code: debitAccount,
        debit: tx.amount,
        credit: 0,
        currency: curr,
        rate: rate,
      });
      lines.push({
        account_code: creditAccount,
        debit: 0,
        credit: tx.amount,
        currency: curr,
        rate: rate,
      });
    } else if (
      tx.type === "withdrawal" ||
      tx.type === "purchase" ||
      tx.type === "expense" ||
      tx.type === "transfer_out"
    ) {
      lines.push({
        account_code: creditAccount,
        debit: tx.amount,
        credit: 0,
        currency: curr,
        rate: rate,
      });
      lines.push({
        account_code: debitAccount,
        debit: 0,
        credit: tx.amount,
        currency: curr,
        rate: rate,
      });
    }
    if (lines.length > 0) {
      const entry = this.addJournalEntry(
        tx.note,
        lines,
        tx.related_entity_id,
        curr,
        tx.created_at ? tx.created_at.split("T")[0] : undefined,
      );
      if (entry && entry.reference) {
        (tx as any).journal_reference = entry.reference;
        if (!tx.related_entity_id) {
          tx.related_entity_id = entry.reference;
        }
      }
    }
  }
  getSuggestedNextAccountCode(
    parentCode?: string,
    level: number = 4,
    type: Account["type"] = "asset",
  ): string {
    const allCodes = new Set<string>([
      ...(this.state.accounts || []).map((a) => String(a.code || "").trim()),
      ...(ORACLE_MIGRATION_ACCOUNTS || []).map((a: any) => String(a.code || "").trim()),
    ]);

    const cleanParent = String(parentCode || "").trim();

    if (level === 1 || !cleanParent) {
      const typePrefixMap: Record<string, number> = {
        asset: 1,
        liability: 2,
        equity: 3,
        revenue: 4,
        expense: 5,
      };
      let candidate = typePrefixMap[type] || 1;
      while (allCodes.has(String(candidate))) {
        candidate++;
      }
      return String(candidate);
    }

    if (cleanParent === "24010") {
      return this.getNextSupplierAccountCode();
    }

    // Find existing direct children of cleanParent
    const childCodes = Array.from(allCodes).filter(
      (c) => c.startsWith(cleanParent) && c !== cleanParent,
    );

    if (level === 2) {
      // Usually 3 digits e.g. 110, 120, 130 under "1"
      let maxNum = parseInt(`${cleanParent}00`, 10);
      childCodes
        .filter((c) => c.length === 3)
        .forEach((c) => {
          const n = parseInt(c, 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        });
      let next = maxNum + 10;
      while (allCodes.has(String(next))) next += 1;
      return String(next);
    }

    if (level === 3) {
      // Usually 5 digits e.g. 13010, 13020 under "130"
      const targetLen = cleanParent.length + 2;
      let maxSuffix = 0;
      childCodes
        .filter((c) => c.length === targetLen)
        .forEach((c) => {
          const suffix = parseInt(c.slice(cleanParent.length), 10);
          if (!isNaN(suffix) && suffix > maxSuffix) maxSuffix = suffix;
        });
      let nextSuffix = maxSuffix > 0 ? maxSuffix + 10 : 10;
      if (nextSuffix > 99) nextSuffix = maxSuffix + 1;
      let candidate = `${cleanParent}${String(nextSuffix).padStart(2, "0")}`;
      while (allCodes.has(candidate)) {
        nextSuffix++;
        candidate = `${cleanParent}${String(nextSuffix).padStart(2, "0")}`;
      }
      return candidate;
    }

    // Level 4 (Analytical Leaf) - usually 8 digits e.g. 13010100 or 24010391 under 5-digit parent
    const suffixLen = cleanParent.length <= 5 ? 3 : 2;
    let maxSuffix = 100;
    childCodes
      .filter((c) => c.length === cleanParent.length + suffixLen)
      .forEach((c) => {
        const suffix = parseInt(c.slice(cleanParent.length), 10);
        if (!isNaN(suffix) && suffix > maxSuffix) maxSuffix = suffix;
      });
    let nextSuffix = maxSuffix + 1;
    let candidate = `${cleanParent}${String(nextSuffix).padStart(suffixLen, "0")}`;
    while (allCodes.has(candidate)) {
      nextSuffix++;
      candidate = `${cleanParent}${String(nextSuffix).padStart(suffixLen, "0")}`;
    }
    return candidate;
  }

  addAccount(
    code: string,
    name_ar: string,
    type: Account["type"],
    parentCode?: string,
    level = 2,
    initial_balance = 0,
    system_binding = "none",
    currency = "EGP",
    name_en?: string,
  ) {
    const cleanCode = String(code || "").trim();
    if (!cleanCode) throw new Error("يرجى إدخال كود الحساب");
    if (this.state.accounts.some((a) => a.code === cleanCode))
      throw new Error("كود الحساب موجود بالفعل في الدليل المحاسبي");
    const account: Account = {
      code: cleanCode,
      name_ar: String(name_ar || "").trim(),
      ...(name_en ? { name_en: String(name_en).trim() } : {}),
      type,
      balance: Number(initial_balance) || 0,
      parent_code: parentCode ? String(parentCode).trim() : undefined,
      level: Number(level) || 2,
      status: "active",
      initial_balance: Number(initial_balance) || 0,
      system_binding,
      currency,
      sync_status: system_binding && system_binding !== "none" ? "pending" : "synced",
      updated_at: new Date().toISOString(),
    } as Account;
    this.clearEntityDeletion("accounts", cleanCode);
    this.state.accounts.push(account);
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة حساب محاسبي",
      `تم تسجيل الحساب الجديد في الدليل: ${name_ar} (${cleanCode}) - المستوى ${account.level}`,
      "CREATE",
    );
    this.notify();
    return account;
  }
  private isArchivedTreasuryAccountCode(code: string): boolean {
    const linked = (this.state.treasuries || []).filter(
      (treasury) => String(treasury.account_code || "") === String(code),
    );
    return linked.length > 0 && linked.every((treasury) => Boolean(treasury.deleted));
  }

  updateAccountStatus(code: string, status: "active" | "inactive") {
    // Account status cannot reactivate the ledger of a fully archived treasury.
    const safeStatus = this.isArchivedTreasuryAccountCode(code) ? "inactive" : status;
    let acc = this.state.accounts.find((a) => a.code === code);
    if (!acc) {
      const oracleMatch = (ORACLE_MIGRATION_ACCOUNTS || []).find((a: any) => a.code === code);
      if (oracleMatch) {
        acc = {
          ...oracleMatch,
          balance: oracleMatch.initial_balance || 0,
          status: safeStatus,
        } as Account;
        this.state.accounts.push(acc);
      }
    }
    if (acc) {
      acc.status = safeStatus;
      (acc as any).updated_at = new Date().toISOString();
      this.saveState();
      this.logAction(
        "ADMIN",
        "تحديث حالة حساب",
        `تم تغيير حالة حساب ${acc.name_ar} إلى ${status}`,
        "UPDATE",
      );
      this.notify();
    }
  }
  updateAccount(code: string, payload: Partial<Account>) {
    const archivedTreasuryAccount = this.isArchivedTreasuryAccountCode(code);
    if (archivedTreasuryAccount && payload.code && payload.code.trim() !== code) {
      throw new Error("لا يمكن تغيير كود حساب خزينة مؤرشفة؛ احتفظ بالكود للرجوع إلى الحركات التاريخية.");
    }
    let acc = this.state.accounts.find((a) => a.code === code);
    if (!acc) {
      // If editing an account that only existed in static ORACLE_MIGRATION_ACCOUNTS, materialize it into state.accounts
      const oracleMatch = (ORACLE_MIGRATION_ACCOUNTS || []).find((a: any) => a.code === code);
      if (oracleMatch) {
        acc = {
          code: oracleMatch.code,
          name_ar: oracleMatch.name_ar,
          name_en: (oracleMatch as any).name_en,
          type: oracleMatch.type as Account["type"],
          level: oracleMatch.level,
          parent_code: oracleMatch.parent_code,
          balance: Number(oracleMatch.initial_balance || 0),
          initial_balance: Number(oracleMatch.initial_balance || 0),
          status: (oracleMatch.status as "active" | "inactive") || "active",
          currency: oracleMatch.currency || "USD",
          system_binding: "none",
        };
        this.state.accounts.push(acc);
      } else {
        throw new Error("الحساب غير موجود");
      }
    }
    if (payload.code && payload.code.trim() !== code) {
      const nextCode = payload.code.trim();
      if (!nextCode) throw new Error("كود الحساب الجديد غير صالح");
      if (this.state.accounts.some((a) => a.code === nextCode))
        throw new Error("كود الحساب الجديد مستخدم بالفعل لحساب آخر");
      payload = { ...payload, code: nextCode };
      this.state.accounts.forEach((a) => {
        if (a.parent_code === code) a.parent_code = nextCode;
      });
      (this.state.journalEntries || []).forEach((je) => {
        je.lines?.forEach((l) => {
          if (l.account_code === code) l.account_code = nextCode;
        });
      });
      (this.state.vouchers || []).forEach((v) => {
        if (v.account_code === code) v.account_code = nextCode;
        if (v.supplier_account_code === code) v.supplier_account_code = nextCode;
        if (v.customer_account_code === code) v.customer_account_code = nextCode;
      });
      (this.state.treasuries || []).forEach((t) => {
        if (t.account_code === code) t.account_code = nextCode;
      });
      (this.state.suppliers || []).forEach((s) => {
        if (s.account_code === code) s.account_code = nextCode;
      });
      (this.state.parkCustomers || []).forEach((c) => {
        if (c.account_code === code) c.account_code = nextCode;
      });
    }
    const oldBinding = acc.system_binding;
    Object.assign(acc, payload);
    if (archivedTreasuryAccount) {
      acc.status = "inactive";
    }
    (acc as any).updated_at = new Date().toISOString();
    if (payload.code && payload.code.trim() !== code) {
      this.recordEntityDeletion("accounts", code);
      this.clearEntityDeletion("accounts", acc.code);
    }
    if (payload.system_binding !== void 0 && payload.system_binding !== oldBinding)
      acc.sync_status = payload.system_binding !== "none" ? "pending" : "synced";
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "تعديل حساب محاسبي",
      `تم تعديل بيانات الحساب المحاسبي: ${acc.name_ar} (${acc.code}) - المستوى ${acc.level}`,
      "UPDATE",
    );
    this.notify();
    return acc;
  }
  activateAccountSync(code: string) {
    const acc = this.state.accounts.find((a) => a.code === code);
    if (acc) {
      acc.sync_status = "synced";
      this.recalculateAccountBalances();
      this.saveState();
      this.logAction(
        "ADMIN",
        "تنشيط مزامنة رصيد الحساب",
        `تم تنشيط مزامنة الرصيد وتحديثه للحساب: ${acc.name_ar} (${acc.code})`,
        "UPDATE",
      );
      this.notify();
    }
  }
  canDeleteAccount(code: string): {
    allowed: boolean;
    hasHistory: boolean;
    hasChildren: boolean;
    hasEntityLinks: boolean;
    reason?: string;
    counts: {
      children: number;
      journals: number;
      vouchers: number;
      treasuries: number;
      suppliers: number;
      customers: number;
    };
  } {
    const acc = (this.state.accounts || []).find((a) => a.code === code);
    if (!acc) {
      return {
        allowed: false,
        hasHistory: false,
        hasChildren: false,
        hasEntityLinks: false,
        reason: "الحساب غير موجود في دليل الحسابات",
        counts: { children: 0, journals: 0, vouchers: 0, treasuries: 0, suppliers: 0, customers: 0 },
      };
    }
    const children = (this.state.accounts || []).filter((a) => a.parent_code === code).length;
    const journals = (this.state.journalEntries || []).filter((je) =>
      (je.lines || []).some((l) => l.account_code === code),
    ).length;
    const vouchers = (this.state.vouchers || []).filter(
      (v) =>
        !v.deleted &&
        (v.account_code === code ||
          v.supplier_account_code === code ||
          v.customer_account_code === code),
    ).length;
    const treasuries = (this.state.treasuries || []).filter(
      (t) => !t.deleted && t.account_code === code,
    ).length;
    const suppliers = (this.state.suppliers || []).filter(
      (s) => !s.deleted && s.account_code === code,
    ).length;
    const customers = (this.state.parkCustomers || []).filter(
      (c) => c.account_code === code,
    ).length;
    const hasBalance =
      Math.abs(Number(acc.balance || 0)) > 0.001 ||
      Math.abs(Number(acc.initial_balance || 0)) > 0.001;

    const hasChildren = children > 0;
    const hasHistory = journals > 0 || vouchers > 0 || hasBalance;
    const hasEntityLinks = treasuries > 0 || suppliers > 0 || customers > 0;

    if (hasChildren || hasHistory || hasEntityLinks) {
      const parts: string[] = [];
      if (children > 0) parts.push(`${children} حساب فرعي`);
      if (journals > 0) parts.push(`${journals} قيد يومية`);
      if (vouchers > 0) parts.push(`${vouchers} سند مالي`);
      if (treasuries > 0) parts.push(`${treasuries} خزينة/بنك`);
      if (suppliers > 0) parts.push(`${suppliers} مورد`);
      if (customers > 0) parts.push(`${customers} عميل`);
      if (hasBalance) parts.push(`رصيد غير صفري`);
      return {
        allowed: false,
        hasHistory,
        hasChildren,
        hasEntityLinks,
        reason: `لا يمكن حذف الحساب (${acc.code} - ${acc.name_ar}) حفاظاً على سلامة البيانات التاريخية لوجود: ${parts.join("، ")}.`,
        counts: { children, journals, vouchers, treasuries, suppliers, customers },
      };
    }

    return {
      allowed: true,
      hasHistory: false,
      hasChildren: false,
      hasEntityLinks: false,
      counts: { children: 0, journals: 0, vouchers: 0, treasuries: 0, suppliers: 0, customers: 0 },
    };
  }
  deleteAccount(code: string, _forceDelete: boolean = false) {
    const index = this.state.accounts.findIndex((a) => a.code === code);
    if (index === -1) throw new Error("الحساب غير موجود في الدليل القابل للحذف");
    const acc = this.state.accounts[index];
    const check = this.canDeleteAccount(code);

    if (check.hasChildren) {
      throw new Error(
        check.reason ||
          "لا يمكن حذف حساب رئيسي يمتلك حسابات فرعية تحته. قم بحذف أو نقل الحسابات الفرعية أولاً.",
      );
    }

    if (check.hasHistory || check.hasEntityLinks) {
      throw new Error(
        check.reason ||
          "لا يمكن حذف حساب مرتبط بحركات أو قيود محاسبية تاريخية. يمكنك تعطيل الحساب فقط لحفظ النزاهة المالية.",
      );
    }

    this.state.accounts.splice(index, 1);
    this.recordEntityDeletion("accounts", code);
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "حذف حساب محاسبي",
      `تم حذف الحساب المحاسبي من الدليل: ${acc.name_ar} (${code})`,
      "DELETE",
    );
    this.notify();
    return {
      softDeleted: false,
      message: "تم حذف الحساب نهائياً من شجرة الحسابات بنجاح!",
    };
  }
  recalculateAccountBalances() {
    this.enrichJournalEntriesWithDetails();
    const allJournalLines: any[] = [];
    (this.state.journalEntries || []).forEach((entry) =>
      (entry.lines || []).forEach((line) => allJournalLines.push(line)),
    );
    this.ensureJournalAccounts(allJournalLines, "EGP");

    const accountMap = new Map<string, any>();
    const balanceMap: Record<string, number> = {};
    const currencyBalanceMap: Record<string, Record<string, number>> = {};
    const usdBalanceMap: Record<string, number> = {};

    (this.state.accounts || []).forEach((acc) => {
      accountMap.set(acc.code, acc);
      const initBal = Number(acc.initial_balance || 0);
      const linkedTreasury =
        (this.state.treasuries || []).find(
          (treasury: any) =>
            String(treasury?.account_code || "") === String(acc.code) && !treasury?.deleted,
        ) ||
        (this.state.treasuries || []).find(
          (treasury: any) => String(treasury?.account_code || "") === String(acc.code),
        );
      const linkedTreasuryCurrency = String(linkedTreasury?.currency || "").trim().toUpperCase();
      const savedInitialCurrency = String((acc as any).initial_balance_currency || "")
        .trim()
        .toUpperCase();
      // Preserve an explicitly recorded opening currency. Only legacy accounts with no
      // opening-currency metadata inherit the currency from their linked active treasury.
      const configuredInitialCurrency =
        savedInitialCurrency && savedInitialCurrency !== "MULTI"
          ? savedInitialCurrency
          : linkedTreasuryCurrency && linkedTreasuryCurrency !== "MULTI"
            ? linkedTreasuryCurrency
            : String(acc.currency || "USD").trim().toUpperCase();
      if (
        (!savedInitialCurrency || savedInitialCurrency === "MULTI") &&
        linkedTreasuryCurrency &&
        linkedTreasuryCurrency !== "MULTI"
      ) {
        // Persist once so every other EXE receives the repair as an account-level delta.
        (acc as any).initial_balance_currency = linkedTreasuryCurrency;
      }
      const initCurr = configuredInitialCurrency === "MULTI" || !configuredInitialCurrency
        ? "USD"
        : configuredInitialCurrency;
      // Opening USD value uses the preserved opening currency; journal movements below use their own historical rates.
      balanceMap[acc.code] = initBal;
      currencyBalanceMap[acc.code] = {};
      if (initBal !== 0) {
        currencyBalanceMap[acc.code][initCurr] = initBal;
      }
      const initRate = initCurr === "USD" ? 1 : this.getExchangeRate(initCurr);
      usdBalanceMap[acc.code] = initCurr === "USD" ? initBal : initBal / (initRate || 1);
    });

    (this.state.journalEntries || []).forEach((entry) => {
      if (!entry.lines) return;
      entry.lines.forEach((line) => {
        const acc = accountMap.get(line.account_code);
        if (acc) {
          const debit = Number(line.debit || 0);
          const credit = Number(line.credit || 0);
          const lineCurr = String(line.currency || entry.currency || "USD")
            .toUpperCase()
            .trim() || "USD";
          const lineRate =
            line.rate && Number(line.rate) > 0 && !(Number(line.rate) === 1 && lineCurr !== "USD")
              ? Number(line.rate)
              : this.getExchangeRate(lineCurr);
          const signedAmount =
            acc.type === "asset" || acc.type === "expense" ? debit - credit : credit - debit;
          const signedUsd =
            lineCurr === "USD" ? signedAmount : signedAmount / (lineRate > 0 ? lineRate : 1);

          balanceMap[acc.code] += signedAmount;
          if (!currencyBalanceMap[acc.code]) currencyBalanceMap[acc.code] = {};
          currencyBalanceMap[acc.code][lineCurr] =
            Number(currencyBalanceMap[acc.code][lineCurr] || 0) + signedAmount;
          usdBalanceMap[acc.code] = Number(usdBalanceMap[acc.code] || 0) + signedUsd;
        }
      });
    });

    // General Ledger is the accounting source of truth for all chart of accounts.
    // All accounts are normalized to multi-currency ("MULTI") while retaining exact per-currency totals and USD base equivalent.
    (this.state.accounts || []).forEach((acc) => {
      acc.currency = "MULTI";
      const rawMap = currencyBalanceMap[acc.code] || {};
      const cleanedMap: Record<string, number> = {};
      Object.entries(rawMap).forEach(([currKey, val]) => {
        const numVal = Number(Number(val || 0).toFixed(2));
        if (Math.abs(numVal) > 0.0001) {
          cleanedMap[currKey] = numVal;
        }
      });
      acc.currency_balances = cleanedMap;
      acc.balance_usd = Number(Number(usdBalanceMap[acc.code] || 0).toFixed(2));
      // Never add native amounts from different currencies together. For a
      // multi-currency account, the summary balance is its USD equivalent;
      // exact native amounts remain available in currency_balances.
      const balanceCurrencies = Object.keys(cleanedMap);
      acc.balance =
        balanceCurrencies.length > 1
          ? acc.balance_usd
          : (balanceMap[acc.code] ?? acc.initial_balance ?? 0);
      if (acc.system_binding && acc.system_binding !== "none" && acc.sync_status !== "pending") {
        acc.sync_status = "synced";
      }
    });

    // Rollup parent account balances (Level 3, Level 2, Level 1) from child account balances
    const parentCodes = new Set(
      (this.state.accounts || []).map((a) => a.parent_code).filter(Boolean),
    );

    const sortedAccountsByLevelDesc = [...(this.state.accounts || [])].sort(
      (a, b) => (Number(b.level) || 4) - (Number(a.level) || 4),
    );

    sortedAccountsByLevelDesc.forEach((acc) => {
      if (parentCodes.has(acc.code)) {
        const directChildren = (this.state.accounts || []).filter(
          (c) => c.parent_code === acc.code,
        );
        if (directChildren.length > 0) {
          const rolledCurrencies: Record<string, number> = {};
          let rolledUsd = 0;
          directChildren.forEach((child) => {
            rolledUsd += Number(child.balance_usd || 0);
            Object.entries(child.currency_balances || {}).forEach(([cKey, cVal]) => {
              rolledCurrencies[cKey] =
                Number(rolledCurrencies[cKey] || 0) + Number(cVal || 0);
            });
          });
          Object.keys(rolledCurrencies).forEach((cKey) => {
            rolledCurrencies[cKey] = Number(rolledCurrencies[cKey].toFixed(2));
          });
          acc.currency_balances = rolledCurrencies;
          acc.balance_usd = Number(rolledUsd.toFixed(2));
          acc.balance = acc.balance_usd;
        }
      }
    });

    if (this.state.treasuries && this.state.treasuries.length > 0) {
      const explicitTreasuryCodes = new Map<string, string>();
      this.state.treasuries.forEach((candidate) => {
        if (!candidate.deleted && candidate.account_code) {
          explicitTreasuryCodes.set(String(candidate.account_code).trim(), candidate.id);
        }
      });

      this.state.treasuries.forEach((tr) => {
        const opening = Number(tr.opening_balance || 0);
        const matchedCode = String(tr.account_code || "").trim();
        const trCurr = String(tr.currency || "USD").toUpperCase().trim() || "USD";
        const trRate = trCurr === "USD" || trCurr === "MULTI" ? 1 : this.getExchangeRate(trCurr);

        // Real-time calculation of treasury balance directly from General Ledger Journal Entries.
        // Always track exact per-currency balances AND convert foreign-currency entries using their
        // recorded exchange rate so deposits/receipts in any currency never disappear or get overstated.
        const nativeByCurr: Record<string, number> = {};
        const linkedTreasuryAccount = matchedCode ? accountMap.get(matchedCode) : undefined;
        const savedOpeningCurrency = String(linkedTreasuryAccount?.initial_balance_currency || "")
          .trim()
          .toUpperCase();
        const openingCurrency =
          savedOpeningCurrency && savedOpeningCurrency !== "MULTI"
            ? savedOpeningCurrency
            : trCurr !== "MULTI"
              ? trCurr
              : "USD";
        const openingRate = openingCurrency === "USD" ? 1 : this.getExchangeRate(openingCurrency);
        const openingUsd = openingCurrency === "USD" ? opening : opening / (openingRate > 0 ? openingRate : 1);
        if (Math.abs(opening) > 0.0001) nativeByCurr[openingCurrency] = opening;
        const openingInTrCurr =
          trCurr === "MULTI" || trCurr === "USD"
            ? openingUsd
            : openingUsd * (trRate > 0 ? trRate : 1);
        let totalNetInUsd = 0;
        let totalNetInTrCurr = 0;

        (this.state.journalEntries || []).forEach((je) => {
          (je.lines || []).forEach((line) => {
            const lineAccCode = String(line.account_code || "").trim();
            let isMatch = false;

            if (matchedCode && lineAccCode === matchedCode) {
              isMatch = true;
            } else if (!explicitTreasuryCodes.has(lineAccCode)) {
              const resolved = this.resolveTreasuryForAccount(
                lineAccCode,
                line.currency || je.currency,
                line.description || je.description,
              );
              if (resolved && resolved.id === tr.id) {
                isMatch = true;
              }
            }

            if (!isMatch) return;

            const lineCurr = String(line.currency || je.currency || "USD")
              .toUpperCase()
              .trim() || "USD";
            const lineRate =
              line.rate && Number(line.rate) > 0 && !(Number(line.rate) === 1 && lineCurr !== "USD")
                ? Number(line.rate)
                : this.getExchangeRate(lineCurr);
            const delta = Number(line.debit || 0) - Number(line.credit || 0);
            if (Math.abs(delta) < 0.000001) return;

            nativeByCurr[lineCurr] = Number(nativeByCurr[lineCurr] || 0) + delta;
            const deltaUsd = lineCurr === "USD" ? delta : delta / (lineRate > 0 ? lineRate : 1);
            totalNetInUsd += deltaUsd;

            if (trCurr !== "MULTI") {
              if (lineCurr === trCurr) {
                totalNetInTrCurr += delta;
              } else {
                totalNetInTrCurr += trCurr === "USD" ? deltaUsd : deltaUsd * (trRate > 0 ? trRate : 1);
              }
            }
          });
        });

        const cleanedNative: Record<string, number> = {};
        Object.entries(nativeByCurr).forEach(([currKey, val]) => {
          const rounded = Number(Number(val || 0).toFixed(2));
          if (Math.abs(rounded) > 0.0001) {
            cleanedNative[currKey] = rounded;
          }
        });
        (tr as any).currency_balances = cleanedNative;
        (tr as any).balance_usd = Number((openingUsd + totalNetInUsd).toFixed(2));

        // Preserve opening_balance always and keep treasury balance strictly aligned with GL double-entry
        const finalBalance =
          trCurr === "MULTI"
            ? Number((openingUsd + totalNetInUsd).toFixed(2))
            : Number((openingInTrCurr + totalNetInTrCurr).toFixed(2));

        tr.balance = finalBalance;
        tr.available_balance = finalBalance;

        // Update multi-currency sub-containers if any
        if (tr.containers && tr.containers.length > 0) {
          // 1. Group containers by currency
          const containersByCurr: Record<string, typeof tr.containers> = {};
          tr.containers.forEach((cnt) => {
            const curr = (cnt.currency || "EGP").toUpperCase();
            if (!containersByCurr[curr]) containersByCurr[curr] = [];
            containersByCurr[curr].push(cnt);
          });

          // 2. For each currency, calculate GL total and individual container transaction totals
          Object.entries(containersByCurr).forEach(([curr, cntList]) => {
            let glDebit = 0;
            let glCredit = 0;

            (this.state.journalEntries || []).forEach((je) => {
              (je.lines || []).forEach((line) => {
                const lineAccCode = String(line.account_code || "").trim();
                const lineCurr = (line.currency || je.currency || "").toUpperCase();

                if (lineCurr === curr) {
                  let isMatch = false;

                  if (matchedCode && lineAccCode === matchedCode) {
                    isMatch = true;
                  } else if (!explicitTreasuryCodes.has(lineAccCode)) {
                    const resolved = this.resolveTreasuryForAccount(
                      lineAccCode,
                      line.currency || je.currency,
                      line.description || je.description,
                    );
                    if (resolved && resolved.id === tr.id) {
                      isMatch = true;
                    }
                  }

                  if (isMatch) {
                    glDebit += Number(line.debit || 0);
                    glCredit += Number(line.credit || 0);
                  }
                }
              });
            });

            const glCurrBal = glDebit - glCredit;

            let totalCntBal = 0;
            cntList.forEach((cnt) => {
              const opening = Number((cnt as any).opening_balance || 0);
              let cntTxNet = 0;

              (this.state.treasuryTransactions || []).forEach((tx) => {
                if (tx.treasury_id === tr.id) {
                  let matches = false;
                  if (tx.container_id) {
                    matches = tx.container_id === cnt.id;
                  } else {
                    const txCurr = (tx.currency || "").toUpperCase();
                    if (txCurr === curr) {
                      const method = (tx.payment_method || "cash").toLowerCase();
                      const cntId = cnt.id.toLowerCase();
                      const cntName = cnt.name.toLowerCase();
                      if (cntId.includes("cash") || cntName.includes("كاش")) {
                        matches = method === "cash";
                      } else if (
                        cntId.includes("card") ||
                        cntName.includes("فيزا") ||
                        cntName.includes("شبكة")
                      ) {
                        matches = method === "card" || method === "visa";
                      } else if (cntId.includes("wallet") || cntName.includes("محفظة")) {
                        matches = method === "wallet" || method === "bank_transfer";
                      } else {
                        matches = true;
                      }
                    }
                  }

                  if (matches) {
                    const amt = Number(tx.amount || 0);
                    if (["deposit", "sales", "transfer_in"].includes(tx.type)) {
                      cntTxNet += amt;
                    } else if (
                      ["withdrawal", "expense", "transfer_out", "purchase", "refund"].includes(
                        tx.type,
                      )
                    ) {
                      cntTxNet -= amt;
                    }
                  }
                }
              });

              cnt.balance = Number((opening + cntTxNet).toFixed(2));
              totalCntBal += cnt.balance;
            });

            const diff = Number((glCurrBal - totalCntBal).toFixed(2));
            if (Math.abs(diff) > 0.005 && cntList.length > 0) {
              const primaryCnt =
                cntList.find((c) => c.id.includes("cash") || c.name.includes("كاش")) || cntList[0];
              primaryCnt.balance = Number((primaryCnt.balance + diff).toFixed(2));
            }
          });

          // For multi-currency treasuries (e.g. tr-1), if container balances exist, reflect primary container balance
          const egpCnt = tr.containers.find((c) => c.currency === "EGP");
          if (tr.currency === "MULTI" && egpCnt && egpCnt.balance !== 0 && tr.balance === 0) {
            tr.balance = egpCnt.balance;
            tr.available_balance = egpCnt.balance;
          }
        }
      });
    }
    this.saveState();
  }
  resolveTreasuryForAccount(accountCode, currency, movementNote) {
    if (!this.state.treasuries || this.state.treasuries.length === 0) return void 0;
    const code = String(accountCode || "").trim();
    if (!code) return void 0;

    const directMatch = this.state.treasuries.find(
      (t) => !t.deleted && t.account_code && String(t.account_code).trim() === code,
    );
    if (directMatch) return directMatch;

    // Never route historical entries belonging to archived/deleted treasuries into active cashboxes.
    if (this.isArchivedTreasuryAccountCode(code)) {
      return void 0;
    }

    // Never resolve employee advance/custody accounts (1501*, 1502*) or customer AR accounts (1302*, 1303*)
    // to cash/bank treasuries unless explicitly assigned as a treasury's account_code (handled by directMatch above).
    if (
      code.startsWith("1501") ||
      code.startsWith("1502") ||
      code.startsWith("1302") ||
      code.startsWith("1303")
    ) {
      return void 0;
    }

    const curr = (currency || "").toUpperCase();
    const note = (movementNote || "").toLowerCase();

    const acc = this.state.accounts?.find((a) => a.code === code);
    // CRITICAL: Never route liability, equity, revenue, or expense accounts to a cashbox/treasury
    // even if the journal line description mentions words like "خزينة" or "بنك".
    if (acc && acc.type !== "asset") {
      return void 0;
    }

    // Only allow generic legacy control codes (101000, 101001, 102000) to resolve heuristically.
    // Specific analytical codes (e.g. 130101xx / purged legacy sub-accounts) must match an active
    // treasury explicitly via directMatch above so unrelated entries never corrupt USD or SSP balances.
    if (code === "101000" || code === "1010") {
      if (curr === "USD") {
        const usdTr = this.state.treasuries.find(
          (t) => !t.deleted && t.type === "cash" && t.currency === "USD",
        );
        if (usdTr) return usdTr;
      } else if (curr === "SSP") {
        const sspTr = this.state.treasuries.find(
          (t) => !t.deleted && t.type === "cash" && t.currency === "SSP",
        );
        if (sspTr) return sspTr;
      }
      const cashierTr = this.state.treasuries.find(
        (t) => !t.deleted && (t.id === "tr-1" || t.linked_to_restaurant),
      );
      if (cashierTr) return cashierTr;
      return void 0;
    }
    if (code === "101001") {
      const jubaTr = this.state.treasuries.find(
        (t) =>
          !t.deleted &&
          (t.id === "tr-juba" || t.branch_id === "branch-2" || t.name_ar.includes("جوبا")),
      );
      if (jubaTr) return jubaTr;
      return void 0;
    }
    if (code === "102000" || code === "1020") {
      const bankTr = this.state.treasuries.find(
        (t) =>
          !t.deleted &&
          (t.type === "bank" || t.id === "tr-2" || t.id === "tr-cib") &&
          (!curr || t.currency === "MULTI" || t.currency === curr),
      );
      if (bankTr) return bankTr;
      return this.state.treasuries.find(
        (t) => !t.deleted && (t.type === "bank" || t.id === "tr-2" || t.id === "tr-cib"),
      );
    }

    // Do not blindly dump unmapped 1301*/1304* or free-text entries into the first treasury.
    void note;
    return void 0;
  }
  inferMovementTypeFromLine(line, mainDesc = "", otherLines = []) {
    const isDebit = Number(line.debit || 0) > 0;
    const isCredit = Number(line.credit || 0) > 0;
    const desc = (line.description || " " + mainDesc).toLowerCase();
    const hasRevenueAccount = otherLines.some((l) => l.account_code.startsWith("4"));
    const hasExpenseAccount = otherLines.some(
      (l) =>
        l.account_code.startsWith("5") ||
        l.account_code.startsWith("6") ||
        l.account_code.startsWith("3"),
    );
    const hasTreasuryAccount = otherLines.some(
      (l) =>
        l.account_code.startsWith("1501") ||
        l.account_code.startsWith("1010") ||
        l.account_code.startsWith("1020"),
    );
    const hasSupplierOrInv = otherLines.some(
      (l) =>
        l.account_code.startsWith("103") ||
        l.account_code.startsWith("202") ||
        l.account_code.startsWith("140"),
    );
    if (isDebit) {
      if (desc.includes("تحويل") || desc.includes("تمويل") || hasTreasuryAccount)
        return "transfer_in";
      if (
        desc.includes("مبيعات") ||
        desc.includes("ايراد") ||
        desc.includes("إيراد") ||
        hasRevenueAccount
      )
        return "sales";
      if (desc.includes("تسوية") || desc.includes("فارق")) return "reconciliation";
      return "deposit";
    }
    if (isCredit) {
      if (desc.includes("تحويل") || desc.includes("تمويل") || hasTreasuryAccount)
        return "transfer_out";
      if (
        desc.includes("شراء") ||
        desc.includes("مشتريات") ||
        desc.includes("خامات") ||
        hasSupplierOrInv
      )
        return "purchase";
      if (
        desc.includes("مصروف") ||
        desc.includes("مرتب") ||
        desc.includes("اجور") ||
        desc.includes("أجور") ||
        desc.includes("بنزين") ||
        desc.includes("صيانة") ||
        desc.includes("بوفيه") ||
        desc.includes("ايجار") ||
        desc.includes("إيجار") ||
        desc.includes("سلف") ||
        hasExpenseAccount
      )
        return "expense";
      if (desc.includes("تسوية") || desc.includes("عجز")) return "reconciliation";
      return "withdrawal";
    }
    return "deposit";
  }
  importJournalEntriesAndSyncTreasuries(entries, options = {}) {
    let insertedEntries = 0;
    let newAccountsCreated = 0;
    let linkedTreasuryTransactions = 0;

    const existingEntryIds = new Set(this.state.journalEntries.map((je) => je.id));
    const existingEntryRefs = new Set(
      this.state.journalEntries.map(
        (je) => `${je.reference || ""}_${je.date || ""}_${je.description || ""}`,
      ),
    );
    const existingAccountCodes = new Set(this.state.accounts.map((a) => a.code));
    const existingTxIds = new Set(this.state.treasuryTransactions.map((tx) => tx.id));
    const existingTxRefs = new Set(
      this.state.treasuryTransactions.map(
        (tx) => `${tx.related_entity_id || ""}_${tx.treasury_id}_${tx.amount}_${tx.type}`,
      ),
    );
    (entries || []).forEach((entry) => {
      const entryKey = `${entry.reference || ""}_${entry.date || ""}_${entry.description || ""}`;
      let entryToProcess = entry;
      if (!existingEntryIds.has(entry.id) && !existingEntryRefs.has(entryKey)) {
        this.state.journalEntries.unshift(entry);
        existingEntryIds.add(entry.id);
        existingEntryRefs.add(entryKey);
        insertedEntries++;
      } else {
        const found = this.state.journalEntries.find(
          (j) =>
            j.id === entry.id ||
            `${j.reference || ""}_${j.date || ""}_${j.description || ""}` === entryKey,
        );
        if (found) entryToProcess = found;
      }
      (entryToProcess.lines || []).forEach((line, lineIndex) => {
        const code = String(line.account_code || "").trim();
        if (!code) return;
        if (!existingAccountCodes.has(code)) {
          let type = "asset";
          if (code.startsWith("1")) type = "asset";
          else if (code.startsWith("2")) type = "liability";
          else if (code.startsWith("3")) type = "equity";
          else if (code.startsWith("4")) type = "revenue";
          else if (code.startsWith("5") || code.startsWith("6")) type = "expense";
          let level = 3;
          if (code.length <= 1) level = 1;
          else if (code.length <= 3) level = 2;
          else if (code.length <= 5) level = 3;
          else level = 4;
          const accDisplayName =
            (line.account_name && line.account_name.trim()) ||
            (line.description && !line.description.startsWith("قيد")
              ? line.description
              : `حساب محاسبي (${code})`);
          const newAcc = {
            code,
            name_ar: accDisplayName,
            type,
            level,
            balance: 0,
            initial_balance: 0,
            status: "active",
            currency: line.currency || entryToProcess.currency || "EGP",
            system_binding: "none",
          };
          this.state.accounts.push(newAcc);
          existingAccountCodes.add(code);
          newAccountsCreated++;
        }
        const isTreasuryAccount =
          code.startsWith("1301") ||
          code.startsWith("1304") ||
          code.startsWith("1010") ||
          code.startsWith("1020") ||
          this.state.treasuries.some((t) => !t.deleted && t.account_code === code);
        const debit = Number(line.debit || 0);
        const credit = Number(line.credit || 0);
        const amount = debit > 0 ? debit : credit;
        if (isTreasuryAccount && amount > 0) {
          const matchedTreasury = this.resolveTreasuryForAccount(
            code,
            line.currency || entryToProcess.currency,
            line.description || entryToProcess.description,
          );
          if (matchedTreasury) {
            const otherLines = (entryToProcess.lines || []).filter((_, idx) => idx !== lineIndex);
            const movementType = this.inferMovementTypeFromLine(
              line,
              entryToProcess.description,
              otherLines,
            );
            const txCurrency =
              line.currency || entryToProcess.currency || matchedTreasury.currency || "EGP";
            const txNote =
              line.description ||
              entryToProcess.description ||
              `قيد رقم ${entryToProcess.reference || entryToProcess.id}`;
            const txKey = `${entryToProcess.id}_${matchedTreasury.id}_${amount}_${movementType}`;
            if (!existingTxRefs.has(txKey)) {
              const txId = `tx-import-${Date.now().toString(36)}-${Math.random().toString(36).substr(2, 4)}`;
              const txDate = entryToProcess.date
                ? new Date(entryToProcess.date).toISOString()
                : /* @__PURE__ */ new Date().toISOString();
              const newTx = {
                id: txId,
                branch_id: matchedTreasury.branch_id || "branch-1",
                treasury_id: matchedTreasury.id,
                type: movementType,
                amount,
                currency: txCurrency,
                payment_method: matchedTreasury.type === "bank" ? "bank_transfer" : "cash",
                note: txNote,
                related_entity_id: entryToProcess.id,
                created_at: txDate,
              };
              this.state.treasuryTransactions.unshift(newTx);
              existingTxIds.add(txId);
              existingTxRefs.add(txKey);
              linkedTreasuryTransactions++;
            }
          }
        }
      });
    });
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "استيراد ومعالجة قيود Excel",
      `تم استيراد ومعالجة ${insertedEntries} قيد، وإنشاء ${newAccountsCreated} حساب جديد، وربط ${linkedTreasuryTransactions} حركة بالخزائن المقابلة.`,
      "IMPORT",
    );
    return {
      insertedEntries,
      newAccountsCreated,
      linkedTreasuryTransactions,
    };
  }
  mergeAndSyncAllData() {
    const existingAccountCodes = new Set(this.state.accounts.map((a) => a.code));
    let newAccountsCreated = 0;
    this.state.journalEntries.forEach((entry) => {
      (entry.lines || []).forEach((line) => {
        const code = String(line.account_code || "").trim();
        if (code && !existingAccountCodes.has(code)) {
          let type = "asset";
          if (code.startsWith("1")) type = "asset";
          else if (code.startsWith("2")) type = "liability";
          else if (code.startsWith("3")) type = "equity";
          else if (code.startsWith("4")) type = "revenue";
          else if (code.startsWith("5") || code.startsWith("6")) type = "expense";
          let level = 3;
          if (code.length <= 1) level = 1;
          else if (code.length <= 3) level = 2;
          else if (code.length <= 5) level = 3;
          else level = 4;
          this.state.accounts.push({
            code,
            name_ar: line.description
              ? `حساب (${code}) - ${line.description}`
              : `حساب محاسبي (${code})`,
            type,
            level,
            balance: 0,
            initial_balance: 0,
            status: "active",
            currency: line.currency || entry.currency || "EGP",
            system_binding: "none",
          });
          existingAccountCodes.add(code);
          newAccountsCreated++;
        }
      });
    });
    const existingTxRefs = new Set(
      (this.state.treasuryTransactions || []).map(
        (tx) => `${tx.related_entity_id || ""}_${tx.treasury_id}_${tx.amount}_${tx.type}`,
      ),
    );
    this.state.journalEntries.forEach((entry) => {
      (entry.lines || []).forEach((line, idx) => {
        const code = String(line.account_code || "").trim();
        const isTreasuryAccount =
          code.startsWith("1301") ||
          code.startsWith("1304") ||
          code.startsWith("1010") ||
          code.startsWith("1020") ||
          this.state.treasuries.some((t) => !t.deleted && t.account_code === code);
        const debit = Number(line.debit || 0);
        const credit = Number(line.credit || 0);
        const amount = debit > 0 ? debit : credit;
        if (isTreasuryAccount && amount > 0) {
          const matchedTreasury = this.resolveTreasuryForAccount(
            code,
            line.currency || entry.currency,
            line.description || entry.description,
          );
          if (matchedTreasury) {
            const otherLines = (entry.lines || []).filter((_, i) => i !== idx);
            const movementType = this.inferMovementTypeFromLine(
              line,
              entry.description,
              otherLines,
            );
            const txKey = `${entry.id}_${matchedTreasury.id}_${amount}_${movementType}`;
            if (!existingTxRefs.has(txKey)) {
              const newTx = {
                id: `tx-sync-${Date.now().toString(36)}-${Math.random().toString(36).substr(2, 4)}`,
                branch_id: matchedTreasury.branch_id || "branch-1",
                treasury_id: matchedTreasury.id,
                type: movementType,
                amount,
                currency: line.currency || entry.currency || matchedTreasury.currency || "EGP",
                payment_method: matchedTreasury.type === "bank" ? "bank_transfer" : "cash",
                note:
                  line.description || entry.description || `قيد رقم ${entry.reference || entry.id}`,
                related_entity_id: entry.id,
                created_at: entry.date
                  ? new Date(entry.date).toISOString()
                  : /* @__PURE__ */ new Date().toISOString(),
              };
              this.state.treasuryTransactions.unshift(newTx);
              existingTxRefs.add(txKey);
            }
          }
        }
      });
    });
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "دمج وتحديث البيانات المالية",
      `تم فحص ومطابقة شجرة الحسابات (${this.state.accounts.length} حساب) والقيود (${this.state.journalEntries.length} قيد) وتحديث كافة الخزائن والأرصدة.`,
      "UPDATE",
    );
    return {
      accountsCount: this.state.accounts.length,
      entriesCount: this.state.journalEntries.length,
      treasuriesUpdated: this.state.treasuries.length,
      transactionsCount: this.state.treasuryTransactions.length,
    };
  }

  persistAllJournalsToDatabase() {
    const existingAccountCodes = new Set(this.state.accounts.map((a) => a.code));
    const newlyCreatedAccounts: Account[] = [];
    let newAccountsCreated = 0;

    // 1. Ensure all accounts in all journal lines exist
    this.state.journalEntries.forEach((entry) => {
      (entry.lines || []).forEach((line) => {
        const code = String(line.account_code || "").trim();
        if (code && !existingAccountCodes.has(code)) {
          let type = "asset";
          if (code.startsWith("1")) type = "asset";
          else if (code.startsWith("2")) type = "liability";
          else if (code.startsWith("3")) type = "equity";
          else if (code.startsWith("4")) type = "revenue";
          else if (code.startsWith("5") || code.startsWith("6")) type = "expense";

          let level = 3;
          if (code.length <= 1) level = 1;
          else if (code.length <= 3) level = 2;
          else if (code.length <= 5) level = 3;
          else level = 4;

          const newAcc: Account = {
            code,
            name_ar:
              (line.account_name && line.account_name.trim()) ||
              (line.description && !line.description.startsWith("قيد")
                ? line.description
                : `حساب محاسبي (${code})`),
            type,
            level,
            balance: 0,
            initial_balance: 0,
            status: "active",
            currency: line.currency || entry.currency || "USD",
            system_binding: "none",
          };
          this.state.accounts.push(newAcc);
          newlyCreatedAccounts.push(newAcc);
          existingAccountCodes.add(code);
          newAccountsCreated++;
        }
      });
    });

    // 2. Link & Sync Treasury movements
    const existingTxRefs = new Set(
      (this.state.treasuryTransactions || []).map(
        (tx) => `${tx.related_entity_id || ""}_${tx.treasury_id}_${tx.amount}_${tx.type}`,
      ),
    );
    let linkedTreasuryTransactions = 0;
    // Voucher creation already posts its treasury transaction together with its linked journal.
    // Do not derive a second treasury movement when the journal register is saved later.
    const voucherJournalEntryIds = new Set(
      (this.state.vouchers || []).map((voucher) => String(voucher.journal_entry_id || "")).filter(Boolean),
    );
    const voucherJournalReferences = new Set(
      (this.state.vouchers || []).map((voucher) => String(voucher.journal_reference || "")).filter(Boolean),
    );

    this.state.journalEntries.forEach((entry) => {
      if (
        voucherJournalEntryIds.has(String(entry.id || "")) ||
        voucherJournalReferences.has(String(entry.reference || ""))
      ) {
        return;
      }
      (entry.lines || []).forEach((line, idx) => {
        const code = String(line.account_code || "").trim();
        const isTreasuryAccount =
          code.startsWith("1301") ||
          code.startsWith("1304") ||
          code.startsWith("1010") ||
          code.startsWith("1020") ||
          this.state.treasuries.some((t) => !t.deleted && t.account_code === code);
        const debit = Number(line.debit || 0);
        const credit = Number(line.credit || 0);
        const amount = debit > 0 ? debit : credit;

        if (isTreasuryAccount && amount > 0) {
          const matchedTreasury = this.resolveTreasuryForAccount(
            code,
            line.currency || entry.currency,
            line.description || entry.description,
          );
          if (matchedTreasury) {
            const otherLines = (entry.lines || []).filter((_, i) => i !== idx);
            const movementType = this.inferMovementTypeFromLine(
              line,
              entry.description,
              otherLines,
            );
            const txKey = `${entry.id}_${matchedTreasury.id}_${amount}_${movementType}`;
            if (!existingTxRefs.has(txKey)) {
              const newTx = {
                id: `tx-sync-${Date.now().toString(36)}-${Math.random().toString(36).substr(2, 4)}`,
                branch_id: matchedTreasury.branch_id || "branch-1",
                treasury_id: matchedTreasury.id,
                type: movementType,
                amount,
                currency: line.currency || entry.currency || matchedTreasury.currency || "USD",
                payment_method: matchedTreasury.type === "bank" ? "bank_transfer" : "cash",
                note:
                  line.description || entry.description || `قيد رقم ${entry.reference || entry.id}`,
                related_entity_id: entry.id,
                created_at: entry.date
                  ? new Date(entry.date).toISOString()
                  : /* @__PURE__ */ new Date().toISOString(),
              };
              this.state.treasuryTransactions.unshift(newTx);
              existingTxRefs.add(txKey);
              linkedTreasuryTransactions++;
            }
          }
        }
      });
    });

    // 3. Recalculate balances
    this.recalculateAccountBalances();

    // 4. Calculate stats for report
    let totalBaseUSD = 0;
    let balancedEntriesCount = 0;
    let unbalancedEntriesCount = 0;

    this.state.journalEntries.forEach((je) => {
      const entryCurrencies = Array.from(
        new Set(je.lines.map((l) => l.currency || je.currency || "USD")),
      );
      const isSingleCurr = entryCurrencies.length <= 1;

      const tDebit = je.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const tCredit = je.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);

      const baseDebit = je.lines.reduce((s, l) => {
        const r = Number(l.rate) || 1;
        const v = Number(l.debit) || 0;
        if (l.currency === "USD") return s + v;
        return s + v * r;
      }, 0);

      const baseCredit = je.lines.reduce((s, l) => {
        const r = Number(l.rate) || 1;
        const v = Number(l.credit) || 0;
        if (l.currency === "USD") return s + v;
        return s + v * r;
      }, 0);

      totalBaseUSD += baseDebit;

      const isBalanced = isSingleCurr
        ? Math.abs(tDebit - tCredit) < 0.01
        : Math.abs(baseDebit - baseCredit) < 0.05;
      if (isBalanced) balancedEntriesCount++;
      else unbalancedEntriesCount++;
    });

    // 5. Commit to durable storage
    this.saveState();
    this.logAction(
      "ADMIN",
      "حفظ وتثبيت القيود في قاعدة البيانات",
      `تم حفظ وتثبيت ${this.state.journalEntries.length} قيد محاسبي (${balancedEntriesCount} متزن، ${unbalancedEntriesCount} غير متزن)، وإنشاء ${newAccountsCreated} حساب جديد، وربط ${linkedTreasuryTransactions} حركة خزينة.`,
      "UPDATE",
    );

    return {
      success: true,
      savedEntriesCount: this.state.journalEntries.length,
      savedEntries: [...this.state.journalEntries],
      newAccountsCreated,
      newlyCreatedAccounts,
      totalAccountsCount: this.state.accounts.length,
      linkedTreasuryTransactions,
      totalBaseUSD,
      balancedEntriesCount,
      unbalancedEntriesCount,
      savedAt: new Date().toLocaleTimeString("ar-EG", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
    };
  }

  checkCanModifyJournalEntry(entryDateOrEntry: any): { allowed: boolean; reason?: string } {
    const dateStr =
      typeof entryDateOrEntry === "string" ? entryDateOrEntry : entryDateOrEntry?.date;
    const currentYear = new Date().getFullYear(); // 2026
    let entryYear = currentYear;
    if (dateStr) {
      const parsedYear = new Date(dateStr).getFullYear();
      if (!isNaN(parsedYear) && parsedYear > 1970) {
        entryYear = parsedYear;
      }
    }

    // Previous years restriction check (e.g. 2025, 2024, etc.)
    if (entryYear < currentYear) {
      if (this.state.isAccountingPeriodLocked) {
        return {
          allowed: false,
          reason:
            "You cannot edit restrictions in a closed year. (لا يمكنك تعديل أو حذف القيود في سنة أو فترة مالية مغلقة)",
        };
      }
    } else if (entryYear === currentYear) {
      // Current fiscal year check (e.g. 2026)
      if (this.state.fiscalYearStatus === "closed") {
        return {
          allowed: false,
          reason:
            "السنة المالية 2026 مغلقة ومقفلة حالياً، لا يمكن تعديل أو حذف القيود إلا بعد إعادة فتح السنة المالية.",
        };
      }
    }

    return { allowed: true };
  }

  isSameTransactionDay(dateOrIso?: string): boolean {
    if (!dateOrIso) return true;
    const raw = String(dateOrIso).trim();
    if (!raw) return true;
    const now = new Date();
    const todayUtc = now.toISOString().split("T")[0];
    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const candidateDay = raw.includes("T") ? raw.split("T")[0] : raw.slice(0, 10);
    if (candidateDay === todayUtc || candidateDay === todayLocal) return true;
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      const parsedLocal = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
      const parsedUtc = parsed.toISOString().split("T")[0];
      return (
        parsedLocal === todayLocal ||
        parsedLocal === todayUtc ||
        parsedUtc === todayUtc ||
        parsedUtc === todayLocal
      );
    }
    return false;
  }

  canVoidJournalEntry(entryOrId: string | any): { allowed: boolean; reason?: string } {
    const targetEntry =
      typeof entryOrId === "string"
        ? (this.state.journalEntries || []).find((je) => je.id === entryOrId)
        : entryOrId;
    if (!targetEntry) {
      return { allowed: false, reason: "القيد غير موجود" };
    }
    const check = this.checkCanModifyJournalEntry(targetEntry.date);
    if (!check.allowed) {
      return check;
    }
    const entryDate =
      targetEntry.date || (targetEntry as any).entry_date || (targetEntry as any).created_at;
    if (!this.isSameTransactionDay(entryDate)) {
      return {
        allowed: false,
        reason:
          "لا يمكن حذف القيد المحاسبي (Void) إلا في نفس يوم الحركة فقط. للقيود السابقة يرجى إنشاء قيد عكسي.",
      };
    }
    return { allowed: true };
  }

  deleteSingleJournalEntry(
    entryId: string,
    reason?: string,
  ): { success: boolean; error?: string } {
    const targetEntry = this.state.journalEntries.find((je) => je.id === entryId);
    if (!targetEntry) return { success: false, error: "القيد غير موجود" };

    const check = this.canVoidJournalEntry(targetEntry);
    if (!check.allowed) {
      return { success: false, error: check.reason };
    }

    const beforeSnapshot = JSON.parse(JSON.stringify(targetEntry));
    const voidReason = (reason && reason.trim()) || "حذف قيد محاسبي (Void) في نفس يوم الحركة";
    const actor = this.state.currentUser || "ADMIN";

    if (!Array.isArray(this.state.deletedJournalEntries)) {
      this.state.deletedJournalEntries = [];
    }
    this.state.deletedJournalEntries.unshift({
      ...beforeSnapshot,
      deleted_at: new Date().toISOString(),
      deleted_by: actor,
      deleted_reason: voidReason,
    });

    this.state.journalEntries = this.state.journalEntries.filter((je) => je.id !== entryId);
    if (Array.isArray(this.state.treasuryTransactions)) {
      this.state.treasuryTransactions = this.state.treasuryTransactions.filter(
        (tx) => tx.related_entity_id !== entryId && tx.related_entity_id !== targetEntry.reference,
      );
    }
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      actor,
      "حذف قيد محاسبي (Void)",
      `تم حذف القيد المحاسبي (Void) رقم ${targetEntry.reference || targetEntry.id} (${targetEntry.description}) في نفس يوم الحركة وإعادة احتساب الأرصدة. السبب: ${voidReason}`,
      "VOID",
      beforeSnapshot,
      { voided: true, reason: voidReason, deleted_at: new Date().toISOString() },
    );
    this.notify();
    return { success: true };
  }

  updateExistingJournalEntry(
    entryId: string,
    updated: {
      description?: string;
      date?: string;
      reference?: string;
      currency?: string;
      lines?: any[];
    },
  ): { success: boolean; error?: string } {
    const targetEntry = this.state.journalEntries.find((je) => je.id === entryId);
    if (!targetEntry) return { success: false, error: "القيد غير موجود" };

    const check = this.checkCanModifyJournalEntry(targetEntry.date);
    if (!check.allowed) {
      return { success: false, error: check.reason };
    }

    if (updated.date && updated.date !== targetEntry.date) {
      const newDateCheck = this.checkCanModifyJournalEntry(updated.date);
      if (!newDateCheck.allowed) {
        return { success: false, error: newDateCheck.reason };
      }
    }

    if (updated.description !== undefined) targetEntry.description = updated.description;
    if (updated.date !== undefined) targetEntry.date = updated.date;
    if (updated.reference !== undefined) targetEntry.reference = updated.reference;
    if (updated.currency !== undefined) targetEntry.currency = updated.currency;
    if (updated.lines !== undefined) targetEntry.lines = updated.lines;

    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "تعديل قيد محاسبي",
      `تم تعديل القيد المحاسبي رقم ${targetEntry.reference || targetEntry.id} (${targetEntry.description}) بنجاح.`,
      "UPDATE",
    );
    this.notify();
    return { success: true };
  }

  getAccountName(accountCode: string): string {
    const acc = (this.state.accounts || []).find((a) => a.code === accountCode);
    return acc ? acc.name_ar : accountCode;
  }

  getLevel4Accounts(): Account[] {
    return (this.state.accounts || []).filter(isLevel4Account);
  }

  updateJournalEntryAttachments(entryId: string, attachments: any[]) {
    const entry = (this.state.journalEntries || []).find(
      (e) => e.id === entryId || e.reference === entryId,
    );
    if (entry) {
      entry.attachments = [...(entry.attachments || []), ...attachments];
      this.saveState();
      this.notify();
    }
  }

  setJournalEntryAttachments(entryId: string, attachments: string[]) {
    const entry = (this.state.journalEntries || []).find(
      (e) => e.id === entryId || e.reference === entryId,
    );
    if (entry) {
      entry.attachments = [...attachments];
      this.saveState();
      this.notify();
    }
  }

  async syncWithCloud(): Promise<boolean> {
    this.saveState();
    this.notify();
    return true;
  }

  getAccountLedgerEntries(accountCode) {
    const entries = [];
    const acc = this.state.accounts.find((a) => a.code === accountCode);
    if (!acc)
      return {
        account: null,
        entries: [],
      };
    let currentBalance = acc.initial_balance || 0;
    let runningUsd = this.getLineBaseValue(
      acc.initial_balance || 0,
      this.getExchangeRate("USD"),
      "USD",
    );
    const sortedEntries = [...this.state.journalEntries].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    for (const je of sortedEntries)
      for (const line of je.lines || [])
        if (line.account_code === accountCode) {
          const debit = Number(line.debit || 0);
          const credit = Number(line.credit || 0);
          const lineCurr = String(line.currency || je.currency || "USD").toUpperCase();
          const lineRate =
            line.rate && Number(line.rate) > 0 && !(Number(line.rate) === 1 && lineCurr !== "USD")
              ? Number(line.rate)
              : this.getExchangeRate(lineCurr);
          const signedNative =
            acc.type === "asset" || acc.type === "expense" ? debit - credit : credit - debit;
          const signedUsd =
            lineCurr === "USD" ? signedNative : signedNative / (lineRate > 0 ? lineRate : 1);
          currentBalance += signedNative;
          runningUsd += signedUsd;
          entries.push({
            id: je.id,
            date: je.date,
            description: line.description || je.description,
            reference: je.reference,
            currency: lineCurr,
            rate: lineRate,
            debit,
            credit,
            runningBalance: Number(runningUsd.toFixed(2)),
            runningNativeBalance: Number(currentBalance.toFixed(2)),
            created_by: je.created_by,
          });
        }
    return {
      account: acc,
      entries,
    };
  }
  getLineBaseValue(amount, rate, currency = "USD") {
    const val = Number(amount) || 0;
    const r = Number(rate) || 1;
    const curr = currency || "USD";
    if (curr === "USD" || r <= 0) return val;
    return val / r;
  }

  setExchangeRates(rates: Record<string, number>) {
    const current = (this.state as any).exchangeRates || {};
    const next: Record<string, number> = { USD: 1 };
    Object.entries({ ...current, ...(rates || {}) }).forEach(([rawCurrency, rawRate]) => {
      const currency = String(rawCurrency || "").toUpperCase().trim();
      const rate = Number(rawRate);
      if (!currency) return;
      if (currency === "USD") {
        next.USD = 1;
        return;
      }
      if (Number.isFinite(rate) && rate > 0) next[currency] = rate;
    });
    const keys = new Set([...Object.keys(current), ...Object.keys(next)]);
    const changed = [...keys].some(
      (key) => Number(current[key] || 0) !== Number(next[key] || 0),
    );
    if (!changed) return false;
    (this.state as any).exchangeRates = next;
    // Recompute opening-balance USD equivalents and all derived treasury totals
    // immediately after the shared exchange rate changes.
    this.recalculateAccountBalances();
    return true;
  }

  getExchangeRate(currency?: string): number {
    const curr = String(currency || "USD")
      .toUpperCase()
      .trim();
    if (curr === "USD" || !curr) return 1;
    const sharedRate = Number((this.state as any).exchangeRates?.[curr] || 0);
    if (Number.isFinite(sharedRate) && sharedRate > 0) return sharedRate;
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const stored = localStorage.getItem("app_exchange_rates");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed[curr] === "number" && parsed[curr] > 0) {
            return Number(parsed[curr]);
          }
        }
      } catch {
        // Ignore fallback error
      }
    }
    if (
      this.state.exchangeRates &&
      typeof this.state.exchangeRates[curr] === "number" &&
      this.state.exchangeRates[curr] > 0
    ) {
      return Number(this.state.exchangeRates[curr]);
    }
    if (curr === "EGP") return 50;
    if (curr === "SSP") return 100;
    return 1;
  }

  convertAmountBetweenCurrencies(
    amount: number,
    fromCurrency?: string,
    toCurrency?: string,
    customFromRate?: number,
    customToRate?: number,
  ): number {
    const val = Number(amount || 0);
    if (!Number.isFinite(val) || val === 0) return 0;
    const fromCurr = String(fromCurrency || "USD").toUpperCase().trim() || "USD";
    const toCurr = String(toCurrency || "USD").toUpperCase().trim() || "USD";
    if (fromCurr === toCurr) return val;
    const fromRate =
      fromCurr === "USD"
        ? 1
        : customFromRate && customFromRate > 0
          ? Number(customFromRate)
          : this.getExchangeRate(fromCurr);
    const toRate =
      toCurr === "USD"
        ? 1
        : customToRate && customToRate > 0
          ? Number(customToRate)
          : this.getExchangeRate(toCurr);
    const usdAmount = fromCurr === "USD" ? val : val / (fromRate || 1);
    return toCurr === "USD" ? usdAmount : usdAmount * (toRate || 1);
  }

  generateJournalReference(
    dateStr?: string,
    providedRef?: string,
    pendingEntries: any[] = [],
    periodVal?: any,
    journalNumVal?: any,
  ) {
    // 1. Determine target Year and Month
    let targetYear = new Date().getFullYear();
    let targetMonth = new Date().getMonth() + 1;

    if (dateStr) {
      const d = new Date(dateStr);
      if (!isNaN(d.getTime())) {
        targetYear = d.getFullYear();
        targetMonth = d.getMonth() + 1;
      }
    }

    if (periodVal !== undefined && periodVal !== null && String(periodVal).trim() !== "") {
      const pNum = parseInt(String(periodVal).trim(), 10);
      if (!isNaN(pNum) && pNum >= 1 && pNum <= 12) {
        targetMonth = pNum;
      }
    }

    const formattedMonth = String(targetMonth).padStart(2, "0");

    // Helper: Parse MM/NN or M/N or JV-MM/NN reference into period and sequence
    const parseRefSeq = (refStr: string): { p: number; seq: number } | null => {
      if (!refStr) return null;
      const str = String(refStr).trim();
      const match = str.match(/^(?:JV-)?(\d{1,2})\/(\d{1,})$/i);
      if (match) {
        const p = parseInt(match[1], 10);
        const seq = parseInt(match[2], 10);
        if (!isNaN(p) && p >= 1 && p <= 12 && !isNaN(seq) && seq > 0) {
          return { p, seq };
        }
      }
      return null;
    };

    // Helper: Extract entry year and month
    const getEntryYearAndMonth = (je: any): { year: number; month: number } => {
      const dStr = je.date || je.created_at;
      if (dStr) {
        const d = new Date(dStr);
        if (!isNaN(d.getTime())) {
          return { year: d.getFullYear(), month: d.getMonth() + 1 };
        }
      }
      return { year: targetYear, month: targetMonth };
    };

    // Helper: Check if entry is in target year & month
    const isSamePeriod = (je: any) => {
      if (!je) return false;
      const { year, month } = getEntryYearAndMonth(je);
      return year === targetYear && month === targetMonth;
    };

    // Gather existing reference sequences for the same month and year
    const usedSeqs = new Set<number>();
    let maxSeq = 0;

    const scanEntry = (je: any) => {
      if (!je || !je.reference) return;
      if (!isSamePeriod(je)) return;

      const parsed = parseRefSeq(je.reference);
      if (parsed && parsed.p === targetMonth) {
        usedSeqs.add(parsed.seq);
        if (parsed.seq > maxSeq) {
          maxSeq = parsed.seq;
        }
      }
    };

    if (Array.isArray(this.state.journalEntries)) {
      this.state.journalEntries.forEach(scanEntry);
    }
    if (Array.isArray(pendingEntries)) {
      pendingEntries.forEach(scanEntry);
    }

    // 2. If providedRef is explicitly passed in MM/NN format, check if it's usable without duplication
    if (providedRef && String(providedRef).trim()) {
      const parsedProvided = parseRefSeq(providedRef);
      if (parsedProvided && parsedProvided.p === targetMonth) {
        if (!usedSeqs.has(parsedProvided.seq)) {
          const formattedSeq = String(parsedProvided.seq).padStart(2, "0");
          return `${formattedMonth}/${formattedSeq}`;
        }
      }
    }

    // 3. Handle explicit journalNumVal if provided
    if (
      journalNumVal !== undefined &&
      journalNumVal !== null &&
      String(journalNumVal).trim() !== "" &&
      String(journalNumVal).trim() !== "0"
    ) {
      const parsedVal = parseRefSeq(String(journalNumVal));
      if (parsedVal && parsedVal.p === targetMonth) {
        if (!usedSeqs.has(parsedVal.seq)) {
          const formattedSeq = String(parsedVal.seq).padStart(2, "0");
          return `${formattedMonth}/${formattedSeq}`;
        }
      } else {
        const jNum = parseInt(String(journalNumVal).trim(), 10);
        if (!isNaN(jNum) && jNum > 0 && !usedSeqs.has(jNum)) {
          const formattedSeq = String(jNum).padStart(2, "0");
          return `${formattedMonth}/${formattedSeq}`;
        }
      }
    }

    // 4. Determine next sequence (maxSeq + 1, skipping any used numbers)
    let nextSeq = maxSeq + 1;
    while (usedSeqs.has(nextSeq)) {
      nextSeq++;
    }

    const formattedSeq = String(nextSeq).padStart(2, "0");
    return `${formattedMonth}/${formattedSeq}`;
  }

  getCanonicalAccountDefinition(code: string, preferredName?: string) {
    const normalized = String(code || "").trim();
    const current = (this.state.accounts || []).find(
      (account) =>
        String(account.code) === normalized &&
        account.name_ar &&
        !String(account.name_ar).includes("حساب محاسبي"),
    );
    if (current)
      return {
        code: normalized,
        name_ar: current.name_ar,
        type: current.type,
        level: current.level || 4,
        currency: current.currency || "EGP",
      };
    const oracle = ORACLE_MIGRATION_ACCOUNTS.find(
      (account: any) => String(account.code) === normalized,
    );
    if (oracle)
      return {
        code: normalized,
        name_ar: oracle.name_ar,
        type: oracle.type,
        level: oracle.level || 4,
        currency: oracle.currency || "EGP",
      };
    const known: Record<string, { name_ar: string; type: Account["type"] }> = {
      "101000": { name_ar: "الخزائن والنقدية الرئيسية", type: "asset" },
      "101001": { name_ar: "خزائن ونقدية الفرع الثاني", type: "asset" },
      "102000": { name_ar: "البنوك والحسابات المصرفية", type: "asset" },
      "103000": { name_ar: "المخزون", type: "asset" },
      "110199": { name_ar: "عهدة وتحويلات محافظ الكاشير التشغيلية", type: "asset" },
      "201000": { name_ar: "حسابات الموردين", type: "liability" },
      "201100": { name_ar: "تأمينات مستأجري المحلات", type: "liability" },
      "201200": { name_ar: "دفعات مقدمة من المستأجرين", type: "liability" },
      "202000": { name_ar: "ضرائب مستحقة", type: "liability" },
      "301000": { name_ar: "حساب التمويل ورأس المال", type: "equity" },
      "401000": { name_ar: "إيرادات المبيعات", type: "revenue" },
      "502000": { name_ar: "رواتب وأجور الموظفين", type: "expense" },
      "503000": { name_ar: "إيجارات الفروع", type: "expense" },
      "504000": { name_ar: "الكهرباء والمياه والطاقة", type: "expense" },
      "505000": { name_ar: "التسويق والإعلانات", type: "expense" },
      "506000": { name_ar: "الهدر والمفقودات", type: "expense" },
      "600000": { name_ar: "مصروفات تشغيلية متنوعة", type: "expense" },
    };
    const fallback = known[normalized] || {
      name_ar: preferredName || `حساب ${normalized}`,
      type: normalized.startsWith("4")
        ? "revenue"
        : normalized.startsWith("5") || normalized.startsWith("6")
          ? "expense"
          : normalized.startsWith("2")
            ? "liability"
            : normalized.startsWith("3")
              ? "equity"
              : "asset",
    };
    return {
      code: normalized,
      name_ar: fallback.name_ar,
      type: fallback.type,
      level: normalized.length >= 7 ? 4 : 3,
      currency: "EGP",
    };
  }

  ensureJournalAccounts(lines: any[], defaultCurrency = "EGP") {
    if (!Array.isArray(this.state.accounts)) this.state.accounts = [];
    (lines || []).forEach((line: any) => {
      const code = String(line?.account_code || "").trim();
      if (!code) return;
      const canonical = this.getCanonicalAccountDefinition(
        code,
        line?.account_name || line?.description,
      );
      let account = this.state.accounts.find((item: any) => String(item.code) === code);
      if (!account) {
        account = {
          code: canonical.code,
          name_ar: canonical.name_ar,
          type: canonical.type,
          level: canonical.level,
          balance: 0,
          initial_balance: 0,
          status: "active",
          currency: canonical.currency || defaultCurrency,
          system_binding: "none",
        };
        this.state.accounts.push(account);
      } else if (!account.name_ar || String(account.name_ar).includes("حساب محاسبي")) {
        account.name_ar = canonical.name_ar;
      }
      account.type = account.type || canonical.type;
      account.level = account.level || canonical.level;
      account.currency = account.currency || canonical.currency || defaultCurrency;
      line.account_code = canonical.code;
      line.account_name = account.name_ar;
    });
  }

  addJournalEntry(
    description: any,
    lines: any,
    reference?: any,
    currency = "USD",
    date?: any,
    customId?: any,
    attachments?: any,
    allowUnbalanced = false,
  ) {
    const targetDate = date || /* @__PURE__ */ new Date().toISOString().split("T")[0];
    const check = this.checkCanModifyJournalEntry(targetDate);
    if (!check.allowed && !customId?.startsWith("ORACLE")) {
      console.warn("Accounting period / year is locked:", check.reason);
      throw new Error(check.reason || "You cannot edit restrictions in a closed year.");
    }
    if (!Array.isArray(lines) || lines.length < 2) {
      throw new Error("A journal entry requires at least two lines");
    }

    const defaultEntryCurrency = (currency || lines[0]?.currency || "USD").toUpperCase();

    // Auto-synchronize currency and conversion rate (معامل التحويل) on every line
    lines.forEach((line) => {
      const lineCurr = (line.currency || defaultEntryCurrency || "USD").toUpperCase();
      line.currency = lineCurr;
      if (
        line.rate === undefined ||
        line.rate === null ||
        Number(line.rate) <= 0 ||
        (Number(line.rate) === 1 && lineCurr !== "USD")
      ) {
        line.rate = this.getExchangeRate(lineCurr);
      } else {
        line.rate = Number(line.rate);
      }
    });

    this.ensureJournalAccounts(lines, defaultEntryCurrency);
    for (const line of lines) {
      const debit = Number(line?.debit ?? 0);
      const credit = Number(line?.credit ?? 0);
      if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
        throw new Error("Journal debit/credit values must be finite and non-negative");
      }
      if (debit > 0 && credit > 0) {
        throw new Error("A journal line cannot contain both debit and credit");
      }
      if (debit === 0 && credit === 0) {
        throw new Error("A journal line must contain a positive debit or credit");
      }
    }
    const totalDebit = lines.reduce(
      (sum, l) => sum + this.getLineBaseValue(l.debit, l.rate || 1, l.currency || "USD"),
      0,
    );
    const totalCredit = lines.reduce(
      (sum, l) => sum + this.getLineBaseValue(l.credit, l.rate || 1, l.currency || "USD"),
      0,
    );
    if (!allowUnbalanced && Math.abs(totalDebit - totalCredit) > 0.05) {
      console.error(
        `Double-entry balance mismatch error: Debit (Base): ${totalDebit}, Credit (Base): ${totalCredit}`,
      );
      throw new Error(`Unbalanced journal entry: debit=${totalDebit}, credit=${totalCredit}`);
    }
    const entry = {
      id:
        customId && customId.trim()
          ? customId.trim()
          : "je-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      branch_id: this.state.currentBranchId,
      date: targetDate,
      description,
      lines,
      ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
      created_at: /* @__PURE__ */ new Date().toISOString(),
      reference: this.generateJournalReference(targetDate, reference),
      currency: defaultEntryCurrency,
      created_by: this.state.currentUser,
      is_approved: true,
    };
    this.state.journalEntries.unshift(entry);
    this.recalculateAccountBalances();
    this.saveState();
    this.notify();
    return entry;
  }
  deduplicateSalesTreasuryTransactions(persist = true) {
    if (!this.state) return false;
    let changed = false;

    if (Array.isArray(this.state.treasuryTransactions)) {
      for (const tx of this.state.treasuryTransactions) {
        if (!tx || typeof tx.note !== "string") continue;
        const salesMatch = tx.note.match(/إيرادات مبيعات المطعم\s*-\s*طلب رقم #(\S+)/);
        if (salesMatch && salesMatch[1]) {
          const expectedRef = `INV-${salesMatch[1]}`;
          if (tx.related_entity_id !== expectedRef) {
            if (tx.related_entity_id && !String(tx.related_entity_id).startsWith("INV-")) {
              (tx as any).journal_reference = tx.related_entity_id;
            }
            tx.related_entity_id = expectedRef;
            changed = true;
          }
        }
        const returnMatch = tx.note.match(/مرتجع مبيعات المطعم\s*-\s*طلب رقم #(\S+)/);
        if (returnMatch && returnMatch[1]) {
          const expectedRef = `SRT-${returnMatch[1]}`;
          if (tx.related_entity_id !== expectedRef) {
            if (tx.related_entity_id && !String(tx.related_entity_id).startsWith("SRT-")) {
              (tx as any).journal_reference = tx.related_entity_id;
            }
            tx.related_entity_id = expectedRef;
            changed = true;
          }
        }
      }

      const seenTxKeys = new Set<string>();
      const deduplicatedReversed: any[] = [];
      for (let i = this.state.treasuryTransactions.length - 1; i >= 0; i--) {
        const tx = this.state.treasuryTransactions[i];
        if (!tx) continue;
        const relId = String(tx.related_entity_id || "");
        if (relId.startsWith("INV-") || relId.startsWith("SRT-")) {
          const key = `${tx.treasury_id || "tr-1"}:${tx.type}:${relId}`;
          if (seenTxKeys.has(key)) {
            changed = true;
            continue;
          }
          seenTxKeys.add(key);
        }
        deduplicatedReversed.push(tx);
      }
      if (changed) {
        this.state.treasuryTransactions = deduplicatedReversed.reverse();
      }
    }

    if (Array.isArray(this.state.journalEntries)) {
      const filteredJes = this.state.journalEntries.filter((je) => {
        if (!je) return false;
        const desc = String(je.description || "");
        const ref = String(je.reference || "");
        // Filter out per-order / per-ticket individual sales & refund entries so only consolidated shift entries appear in General Ledger
        if (
          ref.startsWith("INV-") ||
          ref.startsWith("SRT-") ||
          ref.startsWith("CON-") ||
          desc.includes("فاتورة مبيعات POS - طلب رقم") ||
          desc.includes("مرتجع مبيعات POS - طلب رقم") ||
          desc.includes("قيد مردودات ومسترجعات مبيعات المطعم - طلب") ||
          desc.includes("قيد استهلاك بوم المطبخ") ||
          desc.includes("قيد مبيعات تذاكر الحديقة - فاتورة/إيصال") ||
          desc.includes("قيد إرجاع/استرداد تذاكر الحديقة - للمعاملة الأصلية") ||
          desc.includes("ترحيل إغلاق وردية تذاكر الحديقة")
        ) {
          return false;
        }
        return true;
      });
      if (filteredJes.length !== this.state.journalEntries.length) {
        this.state.journalEntries = filteredJes;
        changed = true;
      }
    }

    if (Array.isArray(this.state.treasuries)) {
      const cashierTr = this.state.treasuries.find(
        (t) => t && (t.id === "tr-1" || t.linked_to_restaurant) && !t.deleted,
      );
      if (cashierTr) {
        const opBal = Number(cashierTr.opening_balance ?? 0);
        let computedBal = opBal;
        const containerTotals = new Map<string, number>();

        const trTxs = (this.state.treasuryTransactions || []).filter(
          (tx) => tx && tx.treasury_id === cashierTr.id,
        );
        for (const tx of trTxs) {
          const isIncoming =
            tx.type === "deposit" || tx.type === "sales" || tx.type === "transfer_in";
          const amt = Number(tx.amount || 0);
          computedBal += isIncoming ? amt : -amt;

          if (Array.isArray(cashierTr.containers)) {
            const pm = tx.payment_method || "cash";
            const curr = tx.currency || "EGP";
            const matchedCnt =
              cashierTr.containers.find(
                (c: any) =>
                  c.currency === curr &&
                  ((pm === "cash" && c.id.includes("cash")) ||
                    (pm === "card" && c.id.includes("card")) ||
                    (pm === "wallet" && c.id.includes("wallet"))),
              ) || cashierTr.containers.find((c: any) => c.currency === curr);
            if (matchedCnt) {
              const prev = containerTotals.get(matchedCnt.id) || 0;
              containerTotals.set(matchedCnt.id, prev + (isIncoming ? amt : -amt));
            }
          }
        }

        if (Math.abs(Number(cashierTr.balance || 0) - computedBal) > 0.001) {
          cashierTr.balance = computedBal;
          cashierTr.available_balance = computedBal;
          changed = true;
        }
        if (Array.isArray(cashierTr.containers)) {
          for (const cnt of cashierTr.containers) {
            const expectedCntBal = containerTotals.get(cnt.id) || 0;
            if (Math.abs(Number(cnt.balance || 0) - expectedCntBal) > 0.001) {
              cnt.balance = expectedCntBal;
              changed = true;
            }
          }
        }
      }
    }

    if (changed && persist) {
      this.recalculateAccountBalances();
      this.saveState();
    }
    return changed;
  }

  postSalesInvoiceJournal(
    orderNumber,
    total,
    _subtotal,
    tax,
    paymentMethod = "cash",
    _branchId,
    currency = "USD",
    treasuryId = "tr-1",
    containerId,
    cashSettlement?: PosCashSettlementResult,
  ) {
    const orderRef = `INV-${orderNumber}`;
    const activeShift = this.getActiveRestaurantShift();
    const alreadyExistsInTreasury = (this.state.treasuryTransactions || []).some(
      (tx) =>
        tx.treasury_id === treasuryId &&
        tx.type === "sales" &&
        (tx.related_entity_id === orderRef ||
          (typeof tx.note === "string" && tx.note.includes(`طلب رقم #${orderNumber}`))),
    );
    const alreadyExistsInShift = Boolean(
      activeShift?.generated_journal_refs?.includes(orderRef),
    );
    if (alreadyExistsInTreasury || alreadyExistsInShift) {
      return;
    }

    const numericTotal = Number(total || 0);
    const numericTax = Math.max(0, Number(tax || 0));
    const currUpper = String(currency || "USD").toUpperCase();

    // When an open Restaurant shift is active, sales accumulate strictly inside
    // Restaurant operational currency wallets (USD & SSP) and are transferred
    // automatically to linked real safes + posted to GL when the shift closes.
    if (activeShift && activeShift.status === "open") {
      if (!activeShift.generated_journal_refs) activeShift.generated_journal_refs = [];
      activeShift.generated_journal_refs.push(orderRef);
      activeShift.orders_count = (activeShift.orders_count || 0) + 1;
      activeShift.total_sales = (activeShift.total_sales || 0) + numericTotal;
      activeShift.total_tax = (activeShift.total_tax || 0) + numericTax;
      activeShift.net_total = Math.max(
        0,
        (activeShift.total_sales || 0) - (activeShift.total_refunds || 0),
      );
      if (!activeShift.payment_breakdown) {
        activeShift.payment_breakdown = { cash: 0, card: 0, wallet: 0 };
      }
      if (paymentMethod === "card") {
        activeShift.payment_breakdown.card =
          (activeShift.payment_breakdown.card || 0) + numericTotal;
      } else if (paymentMethod === "wallet") {
        activeShift.payment_breakdown.wallet =
          (activeShift.payment_breakdown.wallet || 0) + numericTotal;
      } else {
        activeShift.payment_breakdown.cash =
          (activeShift.payment_breakdown.cash || 0) + numericTotal;
      }

      const opWallets = this.getRestaurantOperationalTreasuries();
      const usdWallet = opWallets.find((w) => w.currency === "USD");
      const sspWallet = opWallets.find((w) => w.currency === "SSP");
      let usdDelta = 0;
      let sspDelta = 0;
      if (cashSettlement && paymentMethod === "cash") {
        usdDelta = Number((cashSettlement.netUsd || 0).toFixed(2));
        sspDelta = Math.round(cashSettlement.netSsp || 0);
      } else if (currUpper === "SSP") {
        sspDelta = Math.round(numericTotal);
      } else {
        usdDelta = Number(numericTotal.toFixed(2));
      }

      const nowIso = new Date().toISOString();
      if (usdWallet && usdDelta !== 0) {
        usdWallet.balance = Number(((usdWallet.balance || 0) + usdDelta).toFixed(2));
        usdWallet.updated_at = nowIso;
      }
      if (sspWallet && sspDelta !== 0) {
        sspWallet.balance = Math.round((sspWallet.balance || 0) + sspDelta);
        sspWallet.updated_at = nowIso;
      }
      if (!activeShift.wallet_movements) activeShift.wallet_movements = {};
      activeShift.wallet_movements[orderRef] = {
        usd: usdDelta,
        ssp: sspDelta,
        currency: currUpper,
        amount: numericTotal,
      };

      this.saveState();
      this.notify();
      return;
    }

    // Legacy / direct fallback when called outside an open shift
    try {
      const noteBase = `إيرادات مبيعات المطعم - طلب رقم #${orderNumber}`;
      const fullNote = cashSettlement?.summaryNoteAr
        ? `${noteBase} | ${cashSettlement.summaryNoteAr}`
        : noteBase;

      const isMultiDrawerCash =
        Boolean(cashSettlement) &&
        paymentMethod === "cash" &&
        (cashSettlement!.isSplit || cashSettlement!.hasCrossCurrencyChange);

      if (isMultiDrawerCash && cashSettlement) {
        this.addTreasuryTransaction(
          treasuryId,
          "sales",
          cashSettlement.totalUsd,
          "USD",
          fullNote,
          orderRef,
          "cash",
          undefined,
          true,
        );
        const tr = this.state.treasuries.find((t) => t.id === treasuryId);
        if (tr && Array.isArray(tr.containers)) {
          const usdCnt = tr.containers.find((c) => c.id === "cnt-cash-usd");
          const sspCnt = tr.containers.find((c) => c.id === "cnt-cash-ssp");
          if (usdCnt) usdCnt.balance = Number(((usdCnt.balance || 0) + cashSettlement.netUsd).toFixed(2));
          if (sspCnt) sspCnt.balance = Math.round((sspCnt.balance || 0) + cashSettlement.netSsp);
        }
        const latestTx = (this.state.treasuryTransactions || []).find(
          (tx) => tx.related_entity_id === orderRef && tx.treasury_id === treasuryId,
        );
        if (latestTx) {
          (latestTx as any).cash_settlement = cashSettlement;
        }
        this.saveState();
        this.notify();
      } else {
        this.addTreasuryTransaction(
          treasuryId,
          "sales",
          numericTotal,
          currency,
          fullNote,
          orderRef,
          paymentMethod,
          containerId,
          true,
        );
        if (cashSettlement) {
          const latestTx = (this.state.treasuryTransactions || []).find(
            (tx) => tx.related_entity_id === orderRef && tx.treasury_id === treasuryId,
          );
          if (latestTx) {
            (latestTx as any).cash_settlement = cashSettlement;
            this.saveState();
          }
        }
      }
    } catch (err) {
      console.error("Error adding treasury transaction for order:", err);
    }
  }
  syncOperationalSalesWithTreasury(orders, targetTreasuryId) {
    this.deduplicateSalesTreasuryTransactions(true);
    let syncedCount = 0;
    let totalAmountSynced = 0;
    let alreadySyncedCount = 0;
    const trId =
      targetTreasuryId ||
      this.state.treasuries.find((t) => t.linked_to_restaurant && !t.deleted)?.id ||
      "tr-1";
    const targetTreasury = this.state.treasuries.find((t) => t.id === trId);
    if (!targetTreasury) {
      console.warn("Target cashier treasury not found for sync");
      return {
        syncedCount: 0,
        totalAmountSynced: 0,
        alreadySyncedCount: 0,
      };
    }
    const validOrders = (orders || []).filter(
      (o) =>
        o &&
        o.order_number &&
        (o.status === "completed" || o.payment_status === "paid") &&
        o.status !== "cancelled" &&
        o.status !== "refunded" &&
        o.status !== "pending" &&
        Number(o.total || 0) > 0,
    );
    for (const order of validOrders) {
      const orderRef = `INV-${order.order_number}`;
      const existingTx = this.state.treasuryTransactions.find(
        (tx) =>
          tx.related_entity_id === orderRef ||
          (typeof tx.note === "string" && tx.note.includes(`طلب رقم #${order.order_number}`)),
      );
      if (existingTx) {
        if (existingTx.related_entity_id !== orderRef && existingTx.type === "sales") {
          (existingTx as any).journal_reference = existingTx.related_entity_id;
          existingTx.related_entity_id = orderRef;
        }
        alreadySyncedCount++;
        continue;
      }
      let orderCurrency = "";
      if ((order as any).payment_currency) {
        orderCurrency = String((order as any).payment_currency).trim().toUpperCase();
      } else if (order.currency) {
        orderCurrency = String(order.currency).trim().toUpperCase();
      } else if (order.notes) {
        const match = String(order.notes).match(/العملة:\s*([A-Za-z]+)/);
        if (match && match[1]) orderCurrency = match[1].trim().toUpperCase();
      }
      if (!orderCurrency) {
        orderCurrency = (order as any).pricing_currency
          ? String((order as any).pricing_currency).trim().toUpperCase()
          : "USD";
      }
      const rawRate = Number((order as any).payment_exchange_rate || 0);
      const txRate = orderCurrency === "USD" ? 1 : rawRate > 0 ? rawRate : 1;
      const rawPaymentAmt = Number((order as any).payment_amount || 0);
      const totalAmt =
        rawPaymentAmt > 0
          ? rawPaymentAmt
          : Number((Number(order.total || 0) * txRate).toFixed(2));
      const subtotalAmt = Number(
        (Number(order.subtotal || order.total || 0) * txRate).toFixed(2),
      );
      const taxAmt = Number((Number(order.tax || 0) * txRate).toFixed(2));
      const paymentMethod = order.payment_method || "cash";
      let containerId = "";
      if (targetTreasury.containers && targetTreasury.containers.length > 0) {
        const matchedCnt =
          targetTreasury.containers.find(
            (c) =>
              c.currency === orderCurrency &&
              ((paymentMethod === "cash" && c.id.includes("cash")) ||
                (paymentMethod === "card" && c.id.includes("card")) ||
                (paymentMethod === "wallet" && c.id.includes("wallet"))),
          ) || targetTreasury.containers.find((c) => c.currency === orderCurrency);
        if (matchedCnt) containerId = matchedCnt.id;
      }
      try {
        this.postSalesInvoiceJournal(
          order.order_number,
          totalAmt,
          subtotalAmt,
          taxAmt,
          paymentMethod,
          this.state.currentBranchId || "BR-001",
          orderCurrency,
          trId,
          containerId,
        );
        syncedCount++;
        totalAmountSynced += totalAmt;
      } catch (err) {
        console.error(`Error syncing order #${order.order_number}:`, err);
      }
    }
    if (syncedCount > 0) {
      this.recalculateAccountBalances();
      this.saveState();
      this.logAction(
        "CASHIER",
        "مزامنة مبيعات اليوم التشغيلية",
        `تمت مزامنة ${syncedCount} طلب مبيعات بقيمة إجمالية ${totalAmountSynced.toLocaleString()} مع خزينة الكاشير (${targetTreasury.name_ar})`,
        "TRANSACTION",
      );
    }
    return {
      syncedCount,
      totalAmountSynced,
      alreadySyncedCount,
    };
  }
  postSalesReturnJournal(
    orderNumber,
    total,
    paymentMethod = "cash",
    _branchId,
    currency = "EGP",
    treasuryId = "tr-1",
    containerId,
  ) {
    const numericTotal = Number(total || 0);
    try {
      this.addTreasuryTransaction(
        treasuryId,
        "withdrawal",
        numericTotal,
        currency,
        `مرتجع مبيعات المطعم - طلب رقم #${orderNumber}`,
        `SRT-${orderNumber}`,
        paymentMethod,
        containerId,
        true,
      );
    } catch (err) {
      console.error("Error adding treasury transaction for refund:", err);
    }
  }
  postPurchaseInvoiceJournal(
    poId: string,
    supplierId: string,
    total: number,
    branchId: string,
    currency: string = "USD",
    rate: number = 1,
    supplierAccountCode?: string,
  ) {
    const supplier = this.state.suppliers.find((s) => s.id === supplierId);
    const targetSupAcc = supplierAccountCode || supplier?.account_code || "201000";
    const resolvedRate =
      rate && rate > 0 && !(rate === 1 && currency !== "USD")
        ? rate
        : this.getExchangeRate(currency);

    const lines = [
      {
        account_code: "103000",
        debit: total,
        credit: 0,
        currency: currency || "USD",
        rate: resolvedRate,
        description: `استلام مخزون بضاعة - أمر شراء #${poId.substring(3, 8)}`,
      },
      {
        account_code: targetSupAcc,
        debit: 0,
        credit: total,
        currency: currency || "USD",
        rate: resolvedRate,
        description: `استحقاق المورد (${supplier?.name_ar || "مورد"}) - أمر شراء #${poId.substring(3, 8)}`,
      },
    ];
    this.addJournalEntry(
      `فاتورة مشتريات للمورد ${supplier?.name_ar || ""} - أمر شراء #${poId.substring(3, 8)}`,
      lines,
      `PO-${poId.substring(3, 8).toUpperCase()}`,
      currency,
    );
  }
  postPurchaseReturnJournal(
    poId: string,
    amount: number,
    branchId: string,
    currency: string = "USD",
    rate: number = 1,
    supplierAccountCode?: string,
  ) {
    const supplier = this.state.suppliers.find(
      (s) => s.id === this.state.purchaseOrders.find((p) => p.id === poId)?.supplier_id,
    );
    const targetSupAcc = supplierAccountCode || supplier?.account_code || "201000";
    const resolvedRate =
      rate && rate > 0 && !(rate === 1 && currency !== "USD")
        ? rate
        : this.getExchangeRate(currency);

    const lines = [
      {
        account_code: targetSupAcc,
        debit: amount,
        credit: 0,
        currency: currency || "USD",
        rate: resolvedRate,
        description: `مرتجع بضائع للمورد (${supplier?.name_ar || "مورد"}) - أمر شراء #${poId.substring(3, 8)}`,
      },
      {
        account_code: "103000",
        debit: 0,
        credit: amount,
        currency: currency || "USD",
        rate: resolvedRate,
        description: `تخفيض مخزون بضاعة مرتجعة - أمر شراء #${poId.substring(3, 8)}`,
      },
    ];
    this.addJournalEntry(
      `مرتجع بضائع مشتريات للمورد - أمر شراء #${poId.substring(3, 8)}`,
      lines,
      `PRT-${poId.substring(3, 8).toUpperCase()}`,
      currency,
    );
  }
  postExpenseJournal(
    voucherId,
    amount,
    accountCode,
    costCenter,
    branchId,
    currency = "USD",
    exchangeRate?: number,
    treasuryAccountCode?: string,
  ) {
    const rate =
      exchangeRate && Number(exchangeRate) > 0
        ? Number(exchangeRate)
        : this.getExchangeRate(currency);
    const resolvedTreasuryAcc =
      treasuryAccountCode ||
      (String(currency || "").toUpperCase() === "SSP" ? "13010110" : "13010100");
    const lines = [
      {
        account_code: accountCode,
        debit: amount,
        credit: 0,
        cost_center: costCenter,
        currency: currency,
        rate: rate,
      },
      {
        account_code: resolvedTreasuryAcc,
        debit: 0,
        credit: amount,
        currency: currency,
        rate: rate,
      },
    ];
    return this.addJournalEntry(
      `سند صرف مصروفات - رقم #${voucherId.substring(4, 9)}`,
      lines,
      `EXP-${voucherId.substring(4, 9).toUpperCase()}`,
      currency,
    );
  }
  postRevenueJournal(
    voucherId,
    amount,
    accountCode,
    costCenter,
    branchId,
    currency = "USD",
    exchangeRate?: number,
    treasuryAccountCode?: string,
  ) {
    const rate =
      exchangeRate && Number(exchangeRate) > 0
        ? Number(exchangeRate)
        : this.getExchangeRate(currency);
    const resolvedTreasuryAcc =
      treasuryAccountCode ||
      (String(currency || "").toUpperCase() === "SSP" ? "13010110" : "13010100");
    const lines = [
      {
        account_code: resolvedTreasuryAcc,
        debit: amount,
        credit: 0,
        currency: currency,
        rate: rate,
      },
      {
        account_code: accountCode,
        debit: 0,
        credit: amount,
        cost_center: costCenter,
        currency: currency,
        rate: rate,
      },
    ];
    return this.addJournalEntry(
      `سند قبض إيرادات - رقم #${voucherId.substring(4, 9)}`,
      lines,
      `REV-${voucherId.substring(4, 9).toUpperCase()}`,
      currency,
    );
  }
  postTreasuryTransferJournal(fromTreasuryId, toTreasuryId, amount, branchId, currency?: string) {
    const fromT = this.state.treasuries.find((t) => t.id === fromTreasuryId);
    const toT = this.state.treasuries.find((t) => t.id === toTreasuryId);
    if (!fromT || !toT) return;
    const curr = currency || fromT.currency || "USD";
    const rate = this.getExchangeRate(curr);
    const fromAcc = this.resolveTreasuryAccountCode(fromT, curr);
    const toAcc = this.resolveTreasuryAccountCode(toT, curr);
    const lines = [
      {
        account_code: toAcc,
        debit: amount,
        credit: 0,
        currency: curr,
        rate: rate,
      },
      {
        account_code: fromAcc,
        debit: 0,
        credit: amount,
        currency: curr,
        rate: rate,
      },
    ];
    this.addJournalEntry(
      `حركة تحويل مالي بين الخزائن - من ${fromT.name_ar} إلى ${toT.name_ar}`,
      lines,
      `TRF-${Math.floor(Math.random() * 8999) + 1e3}`,
      curr,
    );
  }
  postCashDepositJournal(treasuryId, amount, branchId, currency?: string) {
    const tr = this.state.treasuries.find((t) => t.id === treasuryId);
    const curr = currency || tr?.currency || "USD";
    const rate = this.getExchangeRate(curr);
    const trAcc = tr ? this.resolveTreasuryAccountCode(tr, curr) : (branchId === "branch-2" ? "101001" : "101000");
    const lines = [
      {
        account_code: trAcc,
        debit: amount,
        credit: 0,
        currency: curr,
        rate: rate,
      },
      {
        account_code: "301000",
        debit: 0,
        credit: amount,
        currency: curr,
        rate: rate,
      },
    ];
    this.addJournalEntry(
      `إيداع تمويل مالي مباشر بالخزينة`,
      lines,
      `DEP-${Math.floor(Math.random() * 8999) + 1e3}`,
      curr,
    );
  }
  postCashWithdrawalJournal(treasuryId, amount, branchId, currency?: string) {
    const tr = this.state.treasuries.find((t) => t.id === treasuryId);
    const curr = currency || tr?.currency || "USD";
    const rate = this.getExchangeRate(curr);
    const trAcc = tr
      ? this.resolveTreasuryAccountCode(tr, curr)
      : branchId === "branch-2"
        ? "101001"
        : "101000";
    const lines = [
      {
        account_code: "301000",
        debit: amount,
        credit: 0,
        currency: curr,
        rate: rate,
      },
      {
        account_code: trAcc,
        debit: 0,
        credit: amount,
        currency: curr,
        rate: rate,
      },
    ];
    this.addJournalEntry(
      `سحب نقدي مباشر تمويلي من الخزينة`,
      lines,
      `WDL-${Math.floor(Math.random() * 8999) + 1e3}`,
      curr,
    );
  }
  postInventoryAdjustmentJournal(docNumber, amount, branchId, currency = "USD") {
    const rate = this.getExchangeRate(currency);
    const lines = [
      {
        account_code: "506000",
        debit: Math.abs(amount),
        credit: 0,
        currency: currency,
        rate: rate,
      },
      {
        account_code: "103000",
        debit: 0,
        credit: Math.abs(amount),
        currency: currency,
        rate: rate,
      },
    ];
    this.addJournalEntry(
      `تسوية جرد مخزني - هدر وخسائر - مستند #${docNumber}`,
      lines,
      `ADJ-${docNumber.substring(4)}`,
      currency,
    );
  }
  postInventoryConsumptionJournal(_orderNumber, _totalCost, _branchId, _currency = "USD") {
    // Individual order recipe consumption is tracked in inventory movements; do not create per-sale journal entries in General Ledger.
  }
  createPurchaseOrder(
    supplierId: string,
    items: any[],
    notes?: string,
    currency: "USD" | "SSP" | string = "USD",
    exchange_rate: number = 1,
  ) {
    let subtotal = 0;
    items.forEach((i) => {
      subtotal += i.quantity * i.unit_cost;
    });
    const tax = subtotal * 0.14;
    const total = subtotal + tax;
    const rate = Number(exchange_rate) || 1;
    const total_base_usd = currency === "USD" ? total : rate > 1 ? total / rate : total * rate;

    const po: PurchaseOrder = {
      id: "po-" + Date.now(),
      branch_id: this.state.currentBranchId,
      supplier_id: supplierId,
      order_date: /* @__PURE__ */ new Date().toISOString().split("T")[0],
      status: "draft",
      items,
      subtotal,
      tax,
      total,
      currency: currency || "USD",
      exchange_rate: rate,
      total_base_usd,
      notes,
    };
    this.state.purchaseOrders.unshift(po);
    this.saveState();
    this.logAction(
      "ADMIN",
      "إنشاء أمر شراء",
      `تم عمل مسودة أمر شراء بمجموع ${total.toLocaleString()} ${po.currency} للمورد`,
      "CREATE",
    );
    this.notify();
    return po;
  }
  receivePurchaseOrder(poId: string, treasuryId?: string) {
    const po = this.state.purchaseOrders.find((p) => p.id === poId);
    if (!po || po.status === "received") return;
    po.status = "received";
    po.received_date = new Date().toISOString().split("T")[0];

    const supplier = this.state.suppliers.find((s) => s.id === po.supplier_id);
    const supAccCode = supplier?.account_code || "201000";
    const currency = po.currency || "USD";
    const rate = Number(po.exchange_rate) || 1;

    const treasury =
      this.state.treasuries.find((t) => t.id === treasuryId) || this.state.treasuries[0];
    if (treasury) {
      this.addTreasuryTransaction(
        treasury.id,
        "purchase",
        po.total,
        currency,
        `شراء بضاعة - أمر شراء #${po.id.substring(3, 8)} (${supplier?.name_ar || ""})`,
        po.id,
        treasury.type === "bank" ? "bank_transfer" : "cash",
        undefined,
        false,
        supAccCode,
      );
    }
    this.updateSupplierBalance(po.supplier_id, po.total);
    this.postPurchaseInvoiceJournal(
      po.id,
      po.supplier_id,
      po.total,
      this.state.currentBranchId,
      currency,
      rate,
      supAccCode,
    );
    this.logAction(
      "ADMIN",
      "استلام أمر شراء ودفع القيمة",
      `تم تسليم الطلبية #${poId.substring(3, 8)} وإجراء القيد المحاسبي على حساب المورد (${supAccCode}) بمبلغ ${po.total.toLocaleString()} ${currency}`,
      "TRANSACTION",
    );
    this.saveState();
    this.notify();
  }
  receivePurchaseOrderPartial(poId, receivedItems, treasuryId) {
    const po = this.state.purchaseOrders.find((p) => p.id === poId);
    if (!po) throw new Error("أمر الشراء غير موجود");
    let newlyReceivedTotal = 0;
    let isFullyReceived = true;
    po.items = po.items.map((item) => {
      const match = receivedItems.find((r) => r.inventory_id === item.inventory_id);
      const currentReceived = item.received_quantity || 0;
      const newlyReceived = match ? match.received_quantity : 0;
      const updatedReceived = currentReceived + newlyReceived;
      if (updatedReceived < item.quantity) isFullyReceived = false;
      newlyReceivedTotal += newlyReceived * item.unit_cost;
      return {
        ...item,
        received_quantity: updatedReceived,
      };
    });
    const newlyReceivedTax = newlyReceivedTotal * 0.14;
    const grandReceivedTotal = newlyReceivedTotal + newlyReceivedTax;
    if (isFullyReceived) po.status = "received";
    const treasury = this.state.treasuries.find((t) => t.id === treasuryId);
    if (treasury && grandReceivedTotal > 0)
      this.addTreasuryTransaction(
        treasuryId,
        "purchase",
        grandReceivedTotal,
        treasury.currency,
        `استلام جزئي/كامل بضائع - أمر شراء #${po.id.substring(3, 8)}`,
        po.id,
      );
    this.updateSupplierBalance(po.supplier_id, grandReceivedTotal);
    if (grandReceivedTotal > 0)
      this.postPurchaseInvoiceJournal(
        po.id,
        po.supplier_id,
        grandReceivedTotal,
        this.state.currentBranchId,
      );
    this.logAction(
      "ADMIN",
      "استلام بضائع أمر شراء",
      `تم استلام بضائع من الأمر #${po.id.substring(3, 8)} بقيمة ${grandReceivedTotal.toFixed(2)} ج.م (مكتمل: ${isFullyReceived ? "نعم" : "لا"})`,
      "TRANSACTION",
    );
    this.saveState();
    return {
      receivedTotal: grandReceivedTotal,
      isFullyReceived,
    };
  }
  returnPurchaseOrderItems(poId, returnedItems) {
    const po = this.state.purchaseOrders.find((p) => p.id === poId);
    if (!po) throw new Error("أمر الشراء غير موجود");
    let returnedTotal = 0;
    po.items = po.items.map((item) => {
      const match = returnedItems.find((r) => r.inventory_id === item.inventory_id);
      const currentReturned = item.returned_quantity || 0;
      const newlyReturned = match ? match.returned_quantity : 0;
      const updatedReturned = currentReturned + newlyReturned;
      returnedTotal += newlyReturned * item.unit_cost;
      return {
        ...item,
        returned_quantity: updatedReturned,
      };
    });
    const returnedTax = returnedTotal * 0.14;
    const grandReturnedTotal = returnedTotal + returnedTax;
    po.status = "returned";
    this.updateSupplierBalance(po.supplier_id, -grandReturnedTotal);
    this.postPurchaseReturnJournal(po.id, grandReturnedTotal, this.state.currentBranchId);
    this.logAction(
      "ADMIN",
      "إرجاع بضائع للمورد",
      `تم إرجاع مرتجعات من الأمر #${po.id.substring(3, 8)} بقيمة ${grandReturnedTotal.toFixed(2)} ج.م خصماً من حساب المورد`,
      "TRANSACTION",
    );
    this.saveState();
    return grandReturnedTotal;
  }
  cancelPurchaseOrder(poId) {
    const po = this.state.purchaseOrders.find((p) => p.id === poId);
    if (!po || po.status === "cancelled") return false;
    const oldStatus = po.status;
    po.status = "cancelled";
    if (oldStatus === "received") {
      const tx = this.state.treasuryTransactions.find(
        (t) => t.related_entity_id === poId && t.type === "purchase",
      );
      if (tx) {
        const treasury = this.state.treasuries.find((t) => t.id === tx.treasury_id);
        if (treasury) {
          const txCurr = String(tx.currency || treasury.currency || "USD").toUpperCase();
          const trCurr = String(treasury.currency || "USD").toUpperCase();
          const restoreDelta =
            trCurr === "MULTI"
              ? this.convertAmountBetweenCurrencies(Number(tx.amount || 0), txCurr, "USD")
              : txCurr === trCurr
                ? Number(tx.amount || 0)
                : this.convertAmountBetweenCurrencies(Number(tx.amount || 0), txCurr, trCurr);
          treasury.balance = Number((Number(treasury.balance || 0) + restoreDelta).toFixed(2));
          treasury.available_balance = treasury.balance;
          this.logAction(
            "SYSTEM",
            "عكس حركة الخزينة",
            `استرجاع مبلغ ${tx.amount} ${txCurr} إلى خزينة ${treasury.name_ar}`,
            "TRANSACTION",
          );
        }
      }
      this.updateSupplierBalance(po.supplier_id, -po.total);
      const lines = [
        {
          account_code: "103000",
          debit: 0,
          credit: po.total,
        },
        {
          account_code: "201000",
          debit: po.total,
          credit: 0,
        },
      ];
      this.addJournalEntry(
        `إلغاء وعكس قيد أمر شراء #${poId.substring(3, 8)}`,
        lines,
        `REV-${poId.substring(3, 8).toUpperCase()}`,
      );
    }
    this.saveState();
    this.logAction(
      "ADMIN",
      "إلغاء أمر الشراء",
      `تم إلغاء أمر الشراء #${poId.substring(3, 8)} بالكامل وتصفية القيود المرتبطة`,
      "TRANSACTION",
    );
    return true;
  }
  getCustomVoucherCategories(
    type?: "receipt" | "payment",
    department?: "mall" | "park" | "restaurant" | "admin" | "all",
  ) {
    if (!Array.isArray(this.state.customVoucherCategories)) {
      this.state.customVoucherCategories = [];
    }
    return this.state.customVoucherCategories.filter((cat: any) => {
      if (type && cat.type !== type) return false;
      if (
        department &&
        department !== "all" &&
        cat.department !== "all" &&
        cat.department !== department
      ) {
        return false;
      }
      return true;
    });
  }

  addCustomVoucherCategory(payload: {
    type: "receipt" | "payment";
    department?: "mall" | "park" | "restaurant" | "admin" | "all";
    name: string;
    account_code: string;
  }) {
    if (!Array.isArray(this.state.customVoucherCategories)) {
      this.state.customVoucherCategories = [];
    }
    const cleanName = String(payload.name || "").trim().replace(/\s+/g, " ");
    if (!cleanName) {
      throw new Error("يرجى إدخال اسم بند التصنيف المالي.");
    }
    const dept = String(payload.department || "all").trim().toLowerCase() || "all";
    const normName = cleanName.toLowerCase();
    const existing = this.state.customVoucherCategories.find(
      (c: any) =>
        c.type === payload.type &&
        String(c.department || "all").trim().toLowerCase() === dept &&
        String(c.name || "").trim().replace(/\s+/g, " ").toLowerCase() === normName,
    );
    if (existing) {
      existing.name = cleanName;
      existing.account_code = payload.account_code || existing.account_code;
      if (!existing.id) {
        existing.id = `vcat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      }
      if (!existing.created_at) {
        existing.created_at = new Date().toISOString();
      }
      this.state._updatedAt = Math.max(Date.now(), Number(this.state._updatedAt || 0) + 1);
      this.saveState();
      this.notify();
      return existing;
    }
    const created = {
      id: "vcat-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      type: payload.type,
      department: dept as "mall" | "park" | "restaurant" | "admin" | "all",
      name: cleanName,
      account_code:
        payload.account_code || (payload.type === "payment" ? "31010160" : "41020100"),
      created_at: new Date().toISOString(),
    };
    this.state.customVoucherCategories.push(created);
    this.state._updatedAt = Math.max(Date.now(), Number(this.state._updatedAt || 0) + 1);
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة بند تصنيف مالي جديد",
      `تمت إضافة بند (${cleanName}) لنوع (${payload.type === "receipt" ? "سند قبض" : "سند صرف"}) وربطه بالحساب #${created.account_code}`,
      "CREATE",
    );
    this.notify();
    return created;
  }

  private resolveVoucherDefaultAccountCode(
    type: "receipt" | "payment" | "transfer",
    category: string,
    accountCodeOverride?: string,
  ): string {
    if (accountCodeOverride && String(accountCodeOverride).trim()) {
      return String(accountCodeOverride).trim();
    }
    const customMatch = (this.state.customVoucherCategories || []).find(
      (c: any) => c.name === category && (!type || c.type === type),
    );
    if (customMatch?.account_code) {
      return customMatch.account_code;
    }
    const map: Record<string, string> = {
      "رواتب الموظفين": "31010110",
      "رواتب وأجور الموظفين": "31010110",
      "إيجار الفروع": "31010140",
      "إيجار العقارات والفروع": "31010140",
      "الكهرباء والمياه": "31010145",
      "الكهرباء والمياه والطاقة": "31010145",
      "كهرباء ومياه وطاقة": "31010145",
      "التسويق والإعلانات": "31020310",
      "الدعاية والتسويق": "31020310",
      "دعاية، إعلانات وتسويق": "31020310",
      "الهدر والمفقودات": "31010160",
      "شراء مستلزمات هدر": "31010160",
      "صيانة وتشغيل": "31010170",
      "صيانة وتشغيل ومعدات": "31010170",
      "مصروفات نثرية وإدارية": "31010160",
      "ضيافة ونظافة": "31010160",
      "شراء خامات ومواد": "31010100",
      "شراء بضاعة": "31010100",
      "شراء بضاعة / خامات ومواد": "31010100",
      "إيراد إيجارات المول": "43010100",
      "إيرادات تأجير محلات المول": "41020100",
      "إيرادات محلات السنترال بوب": "43020100",
      "إيراد تذاكر وألعاب الحديقة": "43020100",
      "إيراد مبيعات المطعم": "43010000",
      "حجز إيفنت / حفلة": "43020400",
      "حجز إيفنت": "43020400",
      "إيرادات الإيفنتات والحفلات": "43020400",
      "إيراد إيفنتات وحفلات": "43020400",
      "إيراد تشغيل حفلات": "43020300",
      "إيرادات تشغيل بوفيهات وحفلات خارجية": "43020300",
      "إيرادات تشغيل بوفيهات خارجية": "43020300",
      "رأسمال إضافي": "41020100",
      "حقوق ملكية ورأسمال مضاف": "41020100",
      "بيع مخلفات المطبخ": "43020200",
      "مبيعات فرعية وتدوير مخلفات": "43020200",
      "إيرادات تدوير ومبيعات فرعية": "43020200",
      "تسوية عهد وأمانات": "41010110",
      "صرف عهدة موظف": "15010900",
      "صرف عهدة": "15010900",
      "إيرادات استثمارية وتمويلية": "41010100",
    };
    const resolved = map[category] || (type === "payment" ? "31010110" : "41020100");
    if (resolved === "43020400") {
      this.ensureEventsRevenueAccount();
    }
    if (resolved === "43010100" || resolved === "41020100" || resolved === "43020100") {
      this.ensureMallRentRevenueAccount();
    }
    return resolved;
  }

  private syncVoucherPurchaseItemsStock(
    voucherRef: string,
    items: any[] | undefined,
    direction: "in" | "out",
    supplierName?: string,
  ) {
    if (!Array.isArray(items) || items.length === 0) return;
    const currentInventory = localWarehouseStore.getInventory();
    for (const rawItem of items) {
      const invId = String(rawItem?.inventory_id || "").trim();
      const qty = Number(rawItem?.quantity || 0);
      const unitPrice = Number(rawItem?.unit_price || 0);
      if (!invId || qty <= 0) continue;

      const existing = currentInventory.find((i) => i.id === invId);
      const warehouseId = existing?.warehouse_id || "wh-main-default";
      const notePrefix =
        direction === "in"
          ? `توريد مشتريات مطعم (سند #${voucherRef})${supplierName ? ` - المورد: ${supplierName}` : ""}`
          : `عكس توريد مشتريات مطعم (سند #${voucherRef})${supplierName ? ` - المورد: ${supplierName}` : ""}`;

      if (direction === "in" && unitPrice > 0 && existing) {
        localWarehouseStore.upsertInventoryItem(
          {
            name_ar: existing.name_ar,
            unit: existing.unit,
            quantity: existing.quantity,
            min_quantity: existing.min_quantity,
            cost: unitPrice,
          },
          existing.id,
          warehouseId,
        );
      }

      localWarehouseStore.addTransaction({
        inventory_id: invId,
        warehouse_id: warehouseId,
        type: direction,
        quantity: qty,
        note: `${notePrefix} - السعر: ${unitPrice}`,
      });
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("inventory_updated"));
    }
  }

  createVoucher(
    type: "receipt" | "payment" | "transfer",
    category: string,
    amount: number,
    treasuryId: string,
    description: string,
    costCenter = "الإدارة (Administration)",
    attachment?: string,
    currency?: string,
    exchangeRate?: number,
    accountCodeOverride?: string,
    options?: {
      department?: "mall" | "park" | "restaurant" | "admin";
      beneficiary?: string;
      beneficiary_phone?: string;
      employee_id?: string;
      employee_name?: string;
      notes?: string;
      supplier_id?: string;
      supplier_name?: string;
      supplier_account_code?: string;
      customer_id?: string;
      customer_name?: string;
      customer_account_code?: string;
      invoice_total?: number;
      paid_amount?: number;
      remaining_credit?: number;
      purchase_items?: Array<{
        inventory_id: string;
        name_ar: string;
        unit: string;
        quantity: number;
        unit_price: number;
        total?: number;
      }>;
      reference_number?: string;
      is_custody?: boolean;
      custody_id?: string;
      is_event_reservation?: boolean;
      linked_reservation_id?: string;
      linked_reservation_number?: string;
      event_start_datetime?: string;
      event_end_datetime?: string;
      issued_lang?: "ar" | "en";
      mall_shop_id?: string;
      mall_shop_number?: string;
      mall_shop_account_code?: string;
      mall_rent_year?: number;
      mall_rent_month?: number;
      cash_denominations?: Record<string, number>;
      split_lines?: VoucherSplitLine[];
      expense_batch_id?: string;
      expense_batch_reference?: string;
      expense_batch_line_number?: number;
      expense_batch_line_count?: number;
    },
  ) {
    const treasury = this.state.treasuries.find((t) => t.id === treasuryId);
    const chosenCurrency = (currency || treasury?.currency || "USD").toUpperCase();
    const rate =
      exchangeRate && Number(exchangeRate) > 0
        ? Number(exchangeRate)
        : this.getExchangeRate(chosenCurrency);

    const normalizedPurchaseItems = Array.isArray(options?.purchase_items)
      ? options!.purchase_items
          .filter((it) => it && String(it.inventory_id || "").trim() && Number(it.quantity) > 0)
          .map((it) => {
            const qty = Number(it.quantity) || 0;
            const unitPrice = Number(it.unit_price) || 0;
            return {
              inventory_id: String(it.inventory_id).trim(),
              name_ar: String(it.name_ar || "صنف مخزني").trim(),
              unit: String(it.unit || "وحدة").trim(),
              quantity: qty,
              unit_price: unitPrice,
              total: Number((qty * unitPrice).toFixed(2)),
            };
          })
      : [];

    const purchaseItemsTotal = normalizedPurchaseItems.reduce(
      (sum, it) => sum + Number(it.total || 0),
      0,
    );

    const hasExplicitCreditOption =
      options?.invoice_total !== undefined ||
      options?.paid_amount !== undefined ||
      options?.remaining_credit !== undefined;

    const invoiceTotal = Number(
      (
        options?.invoice_total !== undefined && Number(options.invoice_total) > 0
          ? Number(options.invoice_total)
          : normalizedPurchaseItems.length > 0 && purchaseItemsTotal > 0
            ? purchaseItemsTotal
            : Number(amount) || 0
      ).toFixed(2),
    );

    const paidAmount = Number(
      (
        options?.paid_amount !== undefined
          ? Math.max(0, Number(options.paid_amount) || 0)
          : hasExplicitCreditOption && options?.remaining_credit !== undefined
            ? Math.max(0, invoiceTotal - (Number(options.remaining_credit) || 0))
            : normalizedPurchaseItems.length > 0 && purchaseItemsTotal > 0
              ? Number(amount) >= 0 && Number(amount) <= purchaseItemsTotal && hasExplicitCreditOption
                ? Number(amount)
                : purchaseItemsTotal
              : Number(amount) || 0
      ).toFixed(2),
    );

    const remainingCredit = Math.max(0, Number((invoiceTotal - paidAmount).toFixed(2)));
    const resolvedAmount = invoiceTotal > 0 ? invoiceTotal : paidAmount;

    if (resolvedAmount <= 0 && paidAmount <= 0) {
      throw new Error("قيمة السند المالي يجب أن تكون أكبر من الصفر.");
    }

    const rawSplitLines = Array.isArray(options?.split_lines) ? options!.split_lines : [];
    const normalizedSplitLines: VoucherSplitLine[] = rawSplitLines
      .filter((line) => line && Number(line.amount) > 0)
      .map((line, index) => {
        const lineAmount = Number(Number(line.amount || 0).toFixed(2));
        const resolvedLineAccCode = this.resolveVoucherDefaultAccountCode(
          type,
          String(line.category || category || "").trim(),
          String(line.account_code || "").trim() || accountCodeOverride,
        );
        const accObj = (this.state.accounts || []).find((a) => a.code === resolvedLineAccCode);
        return {
          id: String(line.id || `vsplit-${Date.now()}-${index + 1}`),
          category: String(line.category || category || "").trim() || category,
          account_code: resolvedLineAccCode,
          account_name: String(line.account_name || accObj?.name_ar || "").trim() || undefined,
          description: String(line.description || "").trim() || undefined,
          amount: lineAmount,
        };
      });

    if (rawSplitLines.length > 0 && normalizedSplitLines.length === 0) {
      throw new Error("أدخل مبلغاً أكبر من الصفر لبند واحد على الأقل.");
    }
    if (normalizedSplitLines.length > 0) {
      const splitTarget = invoiceTotal > 0 ? invoiceTotal : paidAmount;
      const splitSum = Number(
        normalizedSplitLines.reduce((sum, line) => sum + Number(line.amount || 0), 0).toFixed(2),
      );
      if (Math.round(splitSum * 100) !== Math.round(splitTarget * 100)) {
        throw new Error(
          `مجموع مبالغ البنود (${splitSum}) لا يساوي إجمالي قيمة السند (${splitTarget}).`,
        );
      }
    }

    const baseAmount = chosenCurrency === "USD" ? resolvedAmount : resolvedAmount / rate;

    const inferredDepartment: "mall" | "park" | "restaurant" | "admin" =
      options?.department ||
      (costCenter.includes("المول")
        ? "mall"
        : costCenter.includes("الحديقة") || costCenter.includes("الملاهي")
          ? "park"
          : costCenter.includes("المطعم")
            ? "restaurant"
            : "admin");

    const supplierObj = options?.supplier_id
      ? (this.state.suppliers || []).find((s) => s.id === options.supplier_id)
      : undefined;
    const resolvedSupplierName = options?.supplier_name || supplierObj?.name_ar || undefined;
    const resolvedSupplierAccCode =
      options?.supplier_account_code || supplierObj?.account_code || undefined;

    const customerObj = options?.customer_id
      ? (this.state.parkCustomers || []).find((c) => c.id === options.customer_id)
      : undefined;
    const resolvedCustomerName = options?.customer_name || customerObj?.name_ar || undefined;
    const resolvedCustomerAccCode =
      options?.customer_account_code || customerObj?.account_code || undefined;

    // Use one shared yearly serial for receipts and payments. Count every row,
    // including archived/deleted rows, so offline merges never reuse an old number.
    const yearStr = String(new Date().getFullYear());
    const existingReferences = new Set(
      (this.state.vouchers || [])
        .map((item) => String(item?.reference_number || "").trim().toLowerCase())
        .filter(Boolean),
    );
    const highestExistingSequence = (this.state.vouchers || []).reduce((highest, item) => {
      const match = String(item?.reference_number || "")
        .trim()
        .toUpperCase()
        .match(/^(?:PV|RV)-(\d{4})-(\d+)$/);
      if (!match || match[1] !== yearStr) return highest;
      const serial = Number(match[2]);
      return Number.isSafeInteger(serial) && serial > highest ? serial : highest;
    }, 0);
    const prefix = type === "receipt" ? "RV" : "PV";
    let nextSequence = highestExistingSequence + 1;
    let generatedReference = `${prefix}-${yearStr}-${String(nextSequence).padStart(4, "0")}`;
    while (existingReferences.has(generatedReference.toLowerCase())) {
      nextSequence += 1;
      generatedReference = `${prefix}-${yearStr}-${String(nextSequence).padStart(4, "0")}`;
    }
    const requestedReference = String(options?.reference_number || "").trim();
    // A paper reference is a display number, not a database identity. Two offline
    // installations may legitimately issue the same next serial before they merge.
    const referenceNumber = requestedReference || generatedReference;

    const nowIso = new Date().toISOString();
    const currentUser = this.state.currentUser || "admin";
    const originDeviceId = getOrCreateSyncDeviceId();
    const deviceSignature = String(originDeviceId || "device")
      .replace(/[^a-zA-Z0-9]/g, "")
      .slice(-24) || "device";
    const voucherUuid =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "")
        : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
    const internalVoucherCode = `VCH-${deviceSignature}-${voucherUuid}`;

    const voucher: Voucher = {
      id: `vch-${deviceSignature}-${voucherUuid}`,
      origin_device_id: originDeviceId,
      internal_code: internalVoucherCode,
      reference_number: referenceNumber,
      ...(options?.expense_batch_id ? { expense_batch_id: options.expense_batch_id } : {}),
      ...(options?.expense_batch_reference ? { expense_batch_reference: options.expense_batch_reference } : {}),
      ...(options?.expense_batch_line_number !== undefined
        ? { expense_batch_line_number: Number(options.expense_batch_line_number) }
        : {}),
      ...(options?.expense_batch_line_count !== undefined
        ? { expense_batch_line_count: Number(options.expense_batch_line_count) }
        : {}),
      branch_id: this.state.currentBranchId,
      type,
      department: inferredDepartment,
      category,
      amount: paidAmount > 0 && remainingCredit === 0 ? paidAmount : resolvedAmount,
      invoice_total: invoiceTotal,
      paid_amount: paidAmount,
      remaining_credit: remainingCredit,
      currency: chosenCurrency,
      exchange_rate: rate,
      base_amount: baseAmount,
      payment_method: treasury?.type || "cash",
      treasury_id: treasuryId,
      description,
      beneficiary:
        options?.beneficiary || resolvedSupplierName || resolvedCustomerName,
      ...(options?.beneficiary_phone ? { beneficiary_phone: options.beneficiary_phone } : {}),
      ...(options?.employee_id ? { employee_id: options.employee_id } : {}),
      ...(options?.employee_name ? { employee_name: options.employee_name } : {}),
      notes: options?.notes,
      status: "approved",
      created_at: nowIso,
      cost_center: costCenter,
      attachment,
      deleted: false,
      ...(options?.supplier_id ? { supplier_id: options.supplier_id } : {}),
      ...(resolvedSupplierName ? { supplier_name: resolvedSupplierName } : {}),
      ...(resolvedSupplierAccCode ? { supplier_account_code: resolvedSupplierAccCode } : {}),
      ...(options?.customer_id ? { customer_id: options.customer_id } : {}),
      ...(resolvedCustomerName ? { customer_name: resolvedCustomerName } : {}),
      ...(resolvedCustomerAccCode ? { customer_account_code: resolvedCustomerAccCode } : {}),
      ...(normalizedPurchaseItems.length > 0 ? { purchase_items: normalizedPurchaseItems } : {}),
      ...(normalizedSplitLines.length > 0 ? { split_lines: normalizedSplitLines } : {}),
      ...(options?.is_custody ? { is_custody: true } : {}),
      ...(options?.custody_id ? { custody_id: options.custody_id } : {}),
      ...(options?.is_event_reservation ? { is_event_reservation: true } : {}),
      ...(options?.linked_reservation_id
        ? { linked_reservation_id: options.linked_reservation_id }
        : {}),
      ...(options?.linked_reservation_number
        ? { linked_reservation_number: options.linked_reservation_number }
        : {}),
      ...(options?.event_start_datetime
        ? { event_start_datetime: options.event_start_datetime }
        : {}),
      ...(options?.event_end_datetime ? { event_end_datetime: options.event_end_datetime } : {}),
      ...(options?.issued_lang ? { issued_lang: options.issued_lang } : {}),
      ...(options?.mall_shop_id ? { mall_shop_id: options.mall_shop_id } : {}),
      ...(options?.mall_shop_number ? { mall_shop_number: options.mall_shop_number } : {}),
      ...(options?.mall_shop_account_code
        ? { mall_shop_account_code: options.mall_shop_account_code }
        : {}),
      ...(options?.mall_rent_year ? { mall_rent_year: Number(options.mall_rent_year) } : {}),
      ...(options?.mall_rent_month ? { mall_rent_month: Number(options.mall_rent_month) } : {}),
      ...(hasAnyDenominations(options?.cash_denominations)
        ? { cash_denominations: normalizeDenominationCounts(options?.cash_denominations) }
        : {}),
      audit_history: [
        {
          id: "aud-" + Date.now(),
          action: "created",
          timestamp: nowIso,
          user: currentUser,
          summary:
            remainingCredit > 0
              ? `إنشاء واعتماد ${type === "receipt" ? "سند قبض / بيع آجل" : "سند صرف / شراء آجل"} رقم ${referenceNumber} (إجمالي الفاتورة: ${invoiceTotal} ${chosenCurrency} | المدفوع: ${paidAmount} ${chosenCurrency} | الآجل المتبقي: ${remainingCredit} ${chosenCurrency})`
              : `إنشاء واعتماد ${type === "receipt" ? "سند قبض" : "سند صرف"} رقم ${referenceNumber} بقيمة ${resolvedAmount} ${chosenCurrency} (${category})`,
        },
      ],
    };

    let generatedJournalEntry: any = null;

    if (treasury) {
      const txType = type === "receipt" ? "deposit" : "withdrawal";
      // Only move actual cash/bank amount (paidAmount) in treasury
      if (paidAmount > 0) {
        this.addTreasuryTransaction(
          treasuryId,
          txType,
          paidAmount,
          chosenCurrency,
          `${type === "receipt" ? "سند قبض" : "سند صرف"} #${referenceNumber} (${category})${remainingCredit > 0 ? ` [دفعة نقدية من إجمالي ${invoiceTotal}]` : ""} - ${description}`,
          voucher.id,
          treasury.type || "cash",
          undefined,
          true,
          undefined,
          voucher.cash_denominations,
        );
      }

      const finalAccountCode = this.resolveVoucherDefaultAccountCode(
        type,
        category,
        accountCodeOverride,
      );
      if (finalAccountCode === "43020400" || options?.is_event_reservation) {
        this.ensureEventsRevenueAccount();
      }
      voucher.account_code = finalAccountCode;

      const matchedMallShop = this.resolveMallShopForVoucher(voucher);
      if (matchedMallShop) {
        voucher.mall_shop_id = matchedMallShop.id;
        voucher.mall_shop_number = matchedMallShop.shop_number;
        voucher.mall_shop_account_code = matchedMallShop.account_number;
        const vDate = new Date(voucher.created_at);
        if (!voucher.mall_rent_year) voucher.mall_rent_year = vDate.getFullYear();
        if (!voucher.mall_rent_month) voucher.mall_rent_month = vDate.getMonth() + 1;
      }

      const treasuryAccCode = this.resolveTreasuryAccountCode(treasury, chosenCurrency);

      const counterpartyAccCode =
        resolvedSupplierAccCode ||
        resolvedCustomerAccCode ||
        (type === "payment" ? "24010391" : "13020101");

      try {
        if (remainingCredit > 0) {
          // Compound Journal Entry for Partial Payment / Credit Purchase or Credit Sale
          const compoundLines: any[] = [];
          if (type === "payment") {
            if (normalizedSplitLines.length > 0) {
              normalizedSplitLines.forEach((sLine) => {
                compoundLines.push({
                  account_code: sLine.account_code || finalAccountCode,
                  debit: sLine.amount,
                  credit: 0,
                  cost_center: costCenter,
                  currency: chosenCurrency,
                  rate,
                  description: sLine.description || `${sLine.category || category} - فاتورة #${referenceNumber}`,
                });
              });
            } else {
              compoundLines.push({
                account_code: finalAccountCode,
                debit: invoiceTotal,
                credit: 0,
                cost_center: costCenter,
                currency: chosenCurrency,
                rate,
                description: `إجمالي فاتورة ${category} #${referenceNumber}`,
              });
            }
            if (paidAmount > 0) {
              compoundLines.push({
                account_code: treasuryAccCode,
                debit: 0,
                credit: paidAmount,
                currency: chosenCurrency,
                rate,
                description: `المدفوع نقداً من خزينة ${treasury.name_ar}`,
              });
            }
            compoundLines.push({
              account_code: counterpartyAccCode,
              debit: 0,
              credit: remainingCredit,
              cost_center: costCenter,
              currency: chosenCurrency,
              rate,
              description: `المتبقي آجل لحساب ${resolvedSupplierName || resolvedCustomerName || "المورد/العميل"}`,
            });
          } else {
            if (paidAmount > 0) {
              compoundLines.push({
                account_code: treasuryAccCode,
                debit: paidAmount,
                credit: 0,
                currency: chosenCurrency,
                rate,
                description: `المقبوض نقداً في خزينة ${treasury.name_ar}`,
              });
            }
            compoundLines.push({
              account_code: counterpartyAccCode,
              debit: remainingCredit,
              credit: 0,
              cost_center: costCenter,
              currency: chosenCurrency,
              rate,
              description: `المتبقي آجل على حساب ${resolvedCustomerName || resolvedSupplierName || "العميل"}`,
            });
            if (normalizedSplitLines.length > 0) {
              normalizedSplitLines.forEach((sLine) => {
                compoundLines.push({
                  account_code: sLine.account_code || finalAccountCode,
                  debit: 0,
                  credit: sLine.amount,
                  cost_center: costCenter,
                  currency: chosenCurrency,
                  rate,
                  description: sLine.description || `${sLine.category || category} - إيراد #${referenceNumber}`,
                });
              });
            } else {
              compoundLines.push({
                account_code: finalAccountCode,
                debit: 0,
                credit: invoiceTotal,
                cost_center: costCenter,
                currency: chosenCurrency,
                rate,
                description: `إجمالي إيراد / مبيعات ${category} #${referenceNumber}`,
              });
            }
          }

          generatedJournalEntry = this.addJournalEntry(
            `${type === "payment" ? "سند صرف وشراء آجل" : "سند قبض وبيع آجل"} #${referenceNumber} - ${description}`,
            compoundLines,
            `${type === "payment" ? "EXP" : "REV"}-${voucher.id.substring(4, 9).toUpperCase()}`,
            chosenCurrency,
          );

          if (supplierObj) {
            supplierObj.balance =
              Number(supplierObj.balance || 0) +
              (type === "payment" ? remainingCredit : -remainingCredit);
          }
        } else if (normalizedSplitLines.length > 0) {
          const splitCompoundLines: any[] = [];
          if (type === "payment") {
            normalizedSplitLines.forEach((sLine) => {
              splitCompoundLines.push({
                account_code: sLine.account_code || finalAccountCode,
                debit: sLine.amount,
                credit: 0,
                cost_center: costCenter,
                currency: chosenCurrency,
                rate,
                description:
                  sLine.description ||
                  `${sLine.category || category} - سند صرف #${referenceNumber}`,
              });
            });
            splitCompoundLines.push({
              account_code: treasuryAccCode,
              debit: 0,
              credit: resolvedAmount,
              currency: chosenCurrency,
              rate,
              description: `صرف نقدي من خزينة ${treasury.name_ar} #${referenceNumber}`,
            });
          } else {
            splitCompoundLines.push({
              account_code: treasuryAccCode,
              debit: resolvedAmount,
              credit: 0,
              currency: chosenCurrency,
              rate,
              description: `تحصيل نقدي في خزينة ${treasury.name_ar} #${referenceNumber}`,
            });
            normalizedSplitLines.forEach((sLine) => {
              splitCompoundLines.push({
                account_code: sLine.account_code || finalAccountCode,
                debit: 0,
                credit: sLine.amount,
                cost_center: costCenter,
                currency: chosenCurrency,
                rate,
                description:
                  sLine.description ||
                  `${sLine.category || category} - سند قبض #${referenceNumber}`,
              });
            });
          }
          this.ensureJournalAccounts(splitCompoundLines, chosenCurrency);
          generatedJournalEntry = this.addJournalEntry(
            `${type === "payment" ? "سند صرف متعدد البنود" : "سند قبض متعدد البنود"} #${referenceNumber} (${normalizedSplitLines.length} بنود) - ${description}`,
            splitCompoundLines,
            `${type === "payment" ? "EXP" : "REV"}-${voucher.id.substring(4, 9).toUpperCase()}`,
            chosenCurrency,
          );
        } else {
          if (type === "payment") {
            generatedJournalEntry = this.postExpenseJournal(
              voucher.id,
              resolvedAmount,
              finalAccountCode,
              costCenter,
              this.state.currentBranchId,
              chosenCurrency,
              rate,
              treasuryAccCode,
            );
          } else {
            generatedJournalEntry = this.postRevenueJournal(
              voucher.id,
              resolvedAmount,
              finalAccountCode,
              costCenter,
              this.state.currentBranchId,
              chosenCurrency,
              rate,
              treasuryAccCode,
            );
          }
        }

        if (generatedJournalEntry) {
          if (
            resolvedSupplierName ||
            resolvedCustomerName ||
            normalizedPurchaseItems.length > 0
          ) {
            const itemsSummary =
              normalizedPurchaseItems.length > 0
                ? ` [أصناف: ${normalizedPurchaseItems.map((i) => `${i.name_ar} (${i.quantity} ${i.unit})`).join("، ")}]`
                : "";
            const supSummary = resolvedSupplierName
              ? ` - المورد: ${resolvedSupplierName}${resolvedSupplierAccCode ? ` (#${resolvedSupplierAccCode})` : ""}`
              : resolvedCustomerName
                ? ` - العميل: ${resolvedCustomerName}${resolvedCustomerAccCode ? ` (#${resolvedCustomerAccCode})` : ""}`
                : "";
            generatedJournalEntry.description = `${generatedJournalEntry.description}${supSummary}${itemsSummary} - ${description}`;
          }
          voucher.journal_entry_id = generatedJournalEntry.id;
          voucher.journal_reference = generatedJournalEntry.reference;
        }
      } catch (err) {
        console.error("Journal entry posting notice for voucher:", err);
      }
    }

    if (normalizedPurchaseItems.length > 0) {
      this.syncVoucherPurchaseItemsStock(
        referenceNumber,
        normalizedPurchaseItems,
        "in",
        resolvedSupplierName,
      );
    }

    this.state.vouchers.unshift(voucher);
    this.syncVoucherWithMallPayments(voucher);
    this.recalculateAccountBalances();
    this.saveState();

    this.logAction(
      "ADMIN",
      "إنشاء سند مالي",
      `تم تسجيل وترحيل ${type === "receipt" ? "سند قبض" : "سند صرف"} رقم ${referenceNumber} فئة (${category}) بمبلغ ${resolvedAmount} ${chosenCurrency}${remainingCredit > 0 ? ` (مدفوع: ${paidAmount} | آجل: ${remainingCredit})` : ""} (مركز: ${costCenter}) - قيد رقم #${voucher.journal_reference || voucher.id}`,
      "CREATE",
    );

    this.notify();
    return { ...voucher, journal_entry: generatedJournalEntry };
  }

  createDailyExpenseBatch(
    inputLines: Array<{
      description: string;
      amount: number;
      currency: string;
      treasury_id: string;
      account_code: string;
      exchange_rate?: number;
    }>,
    options?: {
      department?: "mall" | "park" | "restaurant" | "admin";
      cost_center?: string;
      category?: string;
    },
  ) {
    if (!Array.isArray(inputLines) || inputLines.length === 0) {
      throw new Error("أضف سطر مصروف واحداً على الأقل قبل الحفظ.");
    }
    if (inputLines.length > 50) {
      throw new Error("الحد الأقصى للمصروفات في المجموعة الواحدة هو 50 سطراً.");
    }

    const normalizedLines = inputLines.map((line, index) => {
      const description = String(line?.description || "").trim();
      const amount = Number(line?.amount);
      const currency = String(line?.currency || "").trim().toUpperCase();
      const exchangeRate = Number(line?.exchange_rate || this.getExchangeRate(currency) || 0);
      const accountCode = String(line?.account_code || "").trim();
      const treasury = this.state.treasuries.find(
        (item) =>
          item.id === line?.treasury_id &&
          !item.deleted &&
          item.status !== "inactive" &&
          item.status !== "closed",
      );
      const account = (this.state.accounts || []).find(
        (item) => item.code === accountCode,
      );
      const accountIsLevel4 =
        Number(account?.level) === 4 ||
        (!account?.level && String(account?.code || "").length >= 6);

      if (!description) {
        throw new Error(`اكتب بيان المصروف في السطر رقم ${index + 1}.`);
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error(`قيمة المصروف في السطر رقم ${index + 1} يجب أن تكون أكبر من صفر.`);
      }
      if (!["USD", "EGP", "SSP"].includes(currency)) {
        throw new Error(`العملة غير مدعومة في السطر رقم ${index + 1}.`);
      }
      if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
        throw new Error(`معامل الصرف غير صحيح في السطر رقم ${index + 1}.`);
      }
      if (!treasury) {
        throw new Error(`اختر خزينة نشطة وصحيحة للسطر رقم ${index + 1}.`);
      }
      const treasuryCurrency = String(treasury.currency || "").toUpperCase();
      // createVoucher writes a treasury transaction against the treasury's main balance.
      // Do not accept MULTI drawers here because this posting path does not target a specific currency container.
      if (treasuryCurrency !== currency) {
        throw new Error(
          `عملة السطر رقم ${index + 1} (${currency}) لا تطابق عملة الخزينة المختارة (${treasuryCurrency || "غير محددة"}).`,
        );
      }
      if (
        !account ||
        account.type !== "expense" ||
        account.status !== "active" ||
        !accountIsLevel4
      ) {
        throw new Error(
          `اختر حساب مصروفات نشطاً من المستوى الرابع للسطر رقم ${index + 1}.`,
        );
      }

      return {
        description,
        amount: Number(amount.toFixed(2)),
        currency,
        exchange_rate: exchangeRate,
        treasury_id: treasury.id,
        account_code: account.code,
      };
    });

    const postingDate = new Date().toISOString().slice(0, 10);
    const periodCheck = this.checkCanModifyJournalEntry(postingDate);
    if (!periodCheck.allowed) {
      throw new Error(periodCheck.reason || "الفترة المحاسبية الحالية مغلقة ولا تسمح بالترحيل.");
    }

    const batchId = `exp-batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const batchReference = `DPE-${postingDate.replaceAll("-", "")}-${String(Date.now()).slice(-6)}`;
    const stateBeforeBatch = JSON.stringify(this.state);
    const category = String(options?.category || "مصروفات يومية متكررة").trim();
    const costCenter = options?.cost_center || "الإدارة (Administration)";

    try {
      const createdVouchers = normalizedLines.map((line, index) => {
        const created = this.createVoucher(
          "payment",
          category,
          line.amount,
          line.treasury_id,
          line.description,
          costCenter,
          undefined,
          line.currency,
          line.exchange_rate,
          line.account_code,
          {
            department: options?.department || "admin",
            expense_batch_id: batchId,
            expense_batch_reference: batchReference,
            expense_batch_line_number: index + 1,
            expense_batch_line_count: normalizedLines.length,
          },
        );

        if (!created?.journal_entry_id || !created?.journal_reference) {
          throw new Error(
            `لم يتم تأكيد إنشاء القيد المحاسبي للسطر رقم ${index + 1}. تم إلغاء المجموعة بالكامل.`,
          );
        }
        return created;
      });

      this.logAction(
        this.state.currentUser || "admin",
        "تسجيل مجموعة مصروفات يومية",
        `تم ترحيل المجموعة ${batchReference} بعدد ${createdVouchers.length} سندات مستقلة، مع حساب وعملة وخزينة وبيان لكل سطر.`,
        "CREATE",
        null,
        createdVouchers,
      );
      this.saveState();
      this.notify();

      return {
        batch_id: batchId,
        batch_reference: batchReference,
        vouchers: createdVouchers,
      };
    } catch (error) {
      this.state = JSON.parse(stateBeforeBatch);
      this.saveState();
      this.notify();
      throw error instanceof Error
        ? error
        : new Error("تعذر ترحيل مجموعة المصروفات؛ تم استرجاع الحالة السابقة.");
    }
  }

  getSuppliers(): Supplier[] {
    return (this.state.suppliers || []).filter((s) => !s.deleted);
  }

  updateVoucher(
    voucherId: string,
    updates: {
      type?: "receipt" | "payment";
      department?: "mall" | "park" | "restaurant" | "admin";
      category?: string;
      amount?: number;
      invoice_total?: number;
      paid_amount?: number;
      remaining_credit?: number;
      currency?: string;
      exchange_rate?: number;
      treasury_id?: string;
      account_code?: string;
      description?: string;
      cost_center?: string;
      beneficiary?: string;
      beneficiary_phone?: string;
      employee_id?: string;
      employee_name?: string;
      notes?: string;
      attachment?: string;
      supplier_id?: string;
      supplier_name?: string;
      supplier_account_code?: string;
      customer_id?: string;
      customer_name?: string;
      customer_account_code?: string;
      purchase_items?: Array<{
        inventory_id: string;
        name_ar: string;
        unit: string;
        quantity: number;
        unit_price: number;
        total?: number;
      }>;
      is_custody?: boolean;
      issued_lang?: "ar" | "en";
      mall_shop_id?: string;
      mall_shop_number?: string;
      mall_shop_account_code?: string;
      mall_rent_year?: number;
      mall_rent_month?: number;
      cash_denominations?: Record<string, number> | null;
      split_lines?: VoucherSplitLine[] | null;
    },
  ) {
    const voucher = this.state.vouchers.find((v) => v.id === voucherId);
    if (!voucher) {
      throw new Error("السند المالي غير موجود.");
    }
    if (voucher.deleted) {
      throw new Error("لا يمكن تعديل سند محذوف.");
    }
    if (voucher.reverted) {
      throw new Error("لا يمكن تعديل سند تم عكسه مسبقاً.");
    }

    const previousValues: Record<string, any> = {
      type: voucher.type,
      department: voucher.department,
      category: voucher.category,
      amount: voucher.amount,
      currency: voucher.currency,
      exchange_rate: voucher.exchange_rate,
      treasury_id: voucher.treasury_id,
      account_code: voucher.account_code,
      description: voucher.description,
      cost_center: voucher.cost_center,
      beneficiary: voucher.beneficiary,
      notes: voucher.notes,
      supplier_id: voucher.supplier_id,
      supplier_name: voucher.supplier_name,
      supplier_account_code: voucher.supplier_account_code,
      cash_denominations: voucher.cash_denominations
        ? { ...voucher.cash_denominations }
        : undefined,
      purchase_items: voucher.purchase_items
        ? JSON.parse(JSON.stringify(voucher.purchase_items))
        : undefined,
      split_lines: voucher.split_lines
        ? JSON.parse(JSON.stringify(voucher.split_lines))
        : undefined,
    };

    // 1. Reverse previous inventory stock if old voucher had purchase_items
    if (Array.isArray(voucher.purchase_items) && voucher.purchase_items.length > 0) {
      this.syncVoucherPurchaseItemsStock(
        voucher.reference_number || voucher.id,
        voucher.purchase_items,
        "out",
        voucher.supplier_name,
      );
    }

    // 2. Reverse old treasury balance (only actual cash/bank paid_amount) and denomination effect
    const oldTreasury = this.state.treasuries.find((t) => t.id === voucher.treasury_id);
    const oldCashAmount =
      voucher.paid_amount !== undefined && Number(voucher.remaining_credit || 0) > 0
        ? Number(voucher.paid_amount || 0)
        : Number(voucher.amount || 0);
    let oldDelta = 0;
    if (oldTreasury) {
      const oldTrCurr = String(oldTreasury.currency || "USD").toUpperCase();
      const oldVchCurr = String(voucher.currency || oldTrCurr).toUpperCase();
      oldDelta =
        oldTrCurr === "MULTI"
          ? this.convertAmountBetweenCurrencies(oldCashAmount, oldVchCurr, "USD", voucher.exchange_rate)
          : oldVchCurr === oldTrCurr
            ? oldCashAmount
            : this.convertAmountBetweenCurrencies(oldCashAmount, oldVchCurr, oldTrCurr, voucher.exchange_rate);
      if (voucher.type === "receipt") {
        oldTreasury.balance = Number((Number(oldTreasury.balance || 0) - oldDelta).toFixed(2));
      } else {
        oldTreasury.balance = Number((Number(oldTreasury.balance || 0) + oldDelta).toFixed(2));
      }
      oldTreasury.available_balance = oldTreasury.balance;
      if (hasAnyDenominations(voucher.cash_denominations)) {
        this.applyTreasuryDenominationDelta(
          oldTreasury.id,
          voucher.currency || oldTreasury.currency,
          voucher.cash_denominations,
          voucher.type === "receipt" ? "subtract" : "add",
        );
      }
    }

    // 3. Resolve new values
    const nextType = updates.type || voucher.type;
    const nextCategory = updates.category ?? voucher.category;
    const nextTreasuryId = updates.treasury_id || voucher.treasury_id;
    const nextTreasury =
      this.state.treasuries.find((t) => t.id === nextTreasuryId) || oldTreasury;
    const nextCurrency = (
      updates.currency ||
      voucher.currency ||
      nextTreasury?.currency ||
      "USD"
    ).toUpperCase();
    const nextRate =
      updates.exchange_rate && Number(updates.exchange_rate) > 0
        ? Number(updates.exchange_rate)
        : nextCurrency === voucher.currency && voucher.exchange_rate
          ? Number(voucher.exchange_rate)
          : this.getExchangeRate(nextCurrency);

    const nextPurchaseItems =
      updates.purchase_items !== undefined
        ? (updates.purchase_items || [])
            .filter((it) => it && String(it.inventory_id || "").trim() && Number(it.quantity) > 0)
            .map((it) => {
              const qty = Number(it.quantity) || 0;
              const unitPrice = Number(it.unit_price) || 0;
              return {
                inventory_id: String(it.inventory_id).trim(),
                name_ar: String(it.name_ar || "صنف مخزني").trim(),
                unit: String(it.unit || "وحدة").trim(),
                quantity: qty,
                unit_price: unitPrice,
                total: Number((qty * unitPrice).toFixed(2)),
              };
            })
        : voucher.purchase_items || [];

    const purchaseTotal = nextPurchaseItems.reduce((sum, it) => sum + Number(it.total || 0), 0);
    const nextAmount =
      nextPurchaseItems.length > 0 && purchaseTotal > 0
        ? Number(purchaseTotal.toFixed(2))
        : updates.amount !== undefined
          ? Number(updates.amount)
          : Number(voucher.amount);

    if (nextAmount <= 0) {
      // Restore old treasury balance and denominations before throwing
      if (oldTreasury) {
        if (voucher.type === "receipt") oldTreasury.balance = Number((oldTreasury.balance + oldDelta).toFixed(2));
        else oldTreasury.balance = Number((oldTreasury.balance - oldDelta).toFixed(2));
        oldTreasury.available_balance = oldTreasury.balance;
        if (hasAnyDenominations(voucher.cash_denominations)) {
          this.applyTreasuryDenominationDelta(
            oldTreasury.id,
            voucher.currency || oldTreasury.currency,
            voucher.cash_denominations,
            voucher.type === "receipt" ? "add" : "subtract",
          );
        }
      }
      if (Array.isArray(voucher.purchase_items) && voucher.purchase_items.length > 0) {
        this.syncVoucherPurchaseItemsStock(
          voucher.reference_number || voucher.id,
          voucher.purchase_items,
          "in",
          voucher.supplier_name,
        );
      }
      throw new Error("قيمة السند بعد التعديل يجب أن تكون أكبر من الصفر.");
    }

    const rawNextSplitLines =
      updates.split_lines !== undefined
        ? updates.split_lines || []
        : voucher.split_lines || [];
    const normalizedNextSplitLines: VoucherSplitLine[] = rawNextSplitLines
      .filter((line) => line && Number(line.amount) > 0)
      .map((line, index) => {
        const resolvedLineAcc = this.resolveVoucherDefaultAccountCode(
          nextType,
          String(line.category || nextCategory || "").trim(),
          String(line.account_code || "").trim() || updates.account_code || voucher.account_code,
        );
        const accObj = (this.state.accounts || []).find((a) => a.code === resolvedLineAcc);
        return {
          id: String(line.id || `vsplit-${Date.now()}-${index + 1}`),
          category: String(line.category || nextCategory || "").trim() || nextCategory,
          account_code: resolvedLineAcc,
          account_name: String(line.account_name || accObj?.name_ar || "").trim() || undefined,
          description: String(line.description || "").trim() || undefined,
          amount: Number(Number(line.amount || 0).toFixed(2)),
        };
      });

    if (normalizedNextSplitLines.length > 0) {
      const nextSplitTarget =
        updates.invoice_total !== undefined && Number(updates.invoice_total) > 0
          ? Number(updates.invoice_total)
          : nextAmount;
      const nextSplitSum = Number(
        normalizedNextSplitLines
          .reduce((sum, line) => sum + Number(line.amount || 0), 0)
          .toFixed(2),
      );
      if (Math.round(nextSplitSum * 100) !== Math.round(nextSplitTarget * 100)) {
        if (oldTreasury) {
          if (voucher.type === "receipt") oldTreasury.balance = Number((oldTreasury.balance + oldDelta).toFixed(2));
          else oldTreasury.balance = Number((oldTreasury.balance - oldDelta).toFixed(2));
          oldTreasury.available_balance = oldTreasury.balance;
          if (hasAnyDenominations(voucher.cash_denominations)) {
            this.applyTreasuryDenominationDelta(
              oldTreasury.id,
              voucher.currency || oldTreasury.currency,
              voucher.cash_denominations,
              voucher.type === "receipt" ? "add" : "subtract",
            );
          }
        }
        if (Array.isArray(voucher.purchase_items) && voucher.purchase_items.length > 0) {
          this.syncVoucherPurchaseItemsStock(
            voucher.reference_number || voucher.id,
            voucher.purchase_items,
            "in",
            voucher.supplier_name,
          );
        }
        throw new Error(
          `مجموع مبالغ البنود (${nextSplitSum}) لا يساوي إجمالي قيمة السند (${nextSplitTarget}).`,
        );
      }
    }

    const nextCashDenoms =
      updates.cash_denominations !== undefined
        ? hasAnyDenominations(updates.cash_denominations)
          ? normalizeDenominationCounts(updates.cash_denominations)
          : undefined
        : voucher.cash_denominations;

    const nextCostCenter = updates.cost_center ?? voucher.cost_center ?? "الإدارة (Administration)";
    const nextDepartment =
      updates.department ||
      voucher.department ||
      (nextCostCenter.includes("المول")
        ? "mall"
        : nextCostCenter.includes("الحديقة")
          ? "park"
          : nextCostCenter.includes("المطعم")
            ? "restaurant"
            : "admin");

    const nextAccountCode = this.resolveVoucherDefaultAccountCode(
      nextType,
      nextCategory,
      updates.account_code || voucher.account_code,
    );

    const supplierObj =
      updates.supplier_id !== undefined
        ? (this.state.suppliers || []).find((s) => s.id === updates.supplier_id)
        : voucher.supplier_id
          ? (this.state.suppliers || []).find((s) => s.id === voucher.supplier_id)
          : undefined;

    const nextSupplierId =
      updates.supplier_id !== undefined ? updates.supplier_id : voucher.supplier_id;
    const nextSupplierName =
      updates.supplier_name !== undefined
        ? updates.supplier_name
        : supplierObj?.name_ar || voucher.supplier_name;
    const nextSupplierAccCode =
      updates.supplier_account_code !== undefined
        ? updates.supplier_account_code
        : supplierObj?.account_code || voucher.supplier_account_code;

    const nextDescription = updates.description ?? voucher.description;
    const nowIso = new Date().toISOString();
    const currentUser = this.state.currentUser || "admin";

    // 4. Apply new treasury balance, denominations & update linked TreasuryTransaction
    if (nextTreasury) {
      const nextTrCurr = String(nextTreasury.currency || "USD").toUpperCase();
      const nextDelta =
        nextTrCurr === "MULTI"
          ? this.convertAmountBetweenCurrencies(nextAmount, nextCurrency, "USD", nextRate)
          : nextCurrency === nextTrCurr
            ? nextAmount
            : this.convertAmountBetweenCurrencies(nextAmount, nextCurrency, nextTrCurr, nextRate);
      if (nextType === "receipt") {
        nextTreasury.balance = Number((Number(nextTreasury.balance || 0) + nextDelta).toFixed(2));
      } else {
        nextTreasury.balance = Number((Number(nextTreasury.balance || 0) - nextDelta).toFixed(2));
      }
      nextTreasury.available_balance = nextTreasury.balance;
      if (hasAnyDenominations(nextCashDenoms)) {
        this.applyTreasuryDenominationDelta(
          nextTreasury.id,
          nextCurrency,
          nextCashDenoms,
          nextType === "receipt" ? "add" : "subtract",
        );
      }
      (nextTreasury as any).updated_at = nowIso;
      if (oldTreasury && oldTreasury.id !== nextTreasury.id) {
        (oldTreasury as any).updated_at = nowIso;
      }

      const linkedTx = (this.state.treasuryTransactions || []).find(
        (tx) => tx.related_entity_id === voucher.id,
      );
      const txNote = `${nextType === "receipt" ? "سند قبض" : "سند صرف"} #${voucher.reference_number || voucher.id.substring(4, 9)} (${nextCategory}) - ${nextDescription}`;
      if (linkedTx) {
        linkedTx.treasury_id = nextTreasury.id;
        linkedTx.type = nextType === "receipt" ? "deposit" : "withdrawal";
        linkedTx.amount = nextAmount;
        linkedTx.currency = nextCurrency;
        linkedTx.payment_method = nextTreasury.type || "cash";
        linkedTx.note = txNote;
        linkedTx.cash_denominations = nextCashDenoms;
      } else {
        this.state.treasuryTransactions.unshift({
          id: "tx-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          branch_id: this.state.currentBranchId,
          treasury_id: nextTreasury.id,
          type: nextType === "receipt" ? "deposit" : "withdrawal",
          amount: nextAmount,
          currency: nextCurrency,
          payment_method: nextTreasury.type || "cash",
          note: txNote,
          related_entity_id: voucher.id,
          ...(nextCashDenoms ? { cash_denominations: nextCashDenoms } : {}),
          created_at: nowIso,
        });
      }
    }

    // 5. Update voucher fields
    voucher.type = nextType;
    voucher.department = nextDepartment;
    voucher.category = nextCategory;
    voucher.amount = nextAmount;
    if (updates.paid_amount !== undefined) {
      voucher.paid_amount = Number(updates.paid_amount);
    } else if (updates.amount !== undefined) {
      voucher.paid_amount = nextAmount;
    }
    if (updates.invoice_total !== undefined) {
      voucher.invoice_total = Number(updates.invoice_total);
    } else if (updates.amount !== undefined && !Number(voucher.remaining_credit)) {
      voucher.invoice_total = nextAmount;
    }
    if (updates.remaining_credit !== undefined) {
      voucher.remaining_credit = Number(updates.remaining_credit);
    }
    voucher.currency = nextCurrency;
    voucher.exchange_rate = nextRate;
    voucher.base_amount = nextCurrency === "USD" ? nextAmount : nextAmount / nextRate;
    voucher.treasury_id = nextTreasuryId;
    voucher.payment_method = nextTreasury?.type || voucher.payment_method || "cash";
    voucher.account_code = nextAccountCode;
    voucher.description = nextDescription;
    voucher.cost_center = nextCostCenter;
    voucher.beneficiary =
      updates.beneficiary !== undefined ? updates.beneficiary : voucher.beneficiary;
    if (updates.beneficiary_phone !== undefined) {
      voucher.beneficiary_phone = updates.beneficiary_phone || undefined;
    }
    if (updates.employee_id !== undefined) {
      voucher.employee_id = updates.employee_id || undefined;
    }
    if (updates.employee_name !== undefined) {
      voucher.employee_name = updates.employee_name || undefined;
    }
    if (updates.is_custody !== undefined) {
      voucher.is_custody = Boolean(updates.is_custody);
    }
    if (updates.issued_lang !== undefined) {
      voucher.issued_lang = updates.issued_lang;
    }
    voucher.notes = updates.notes !== undefined ? updates.notes : voucher.notes;
    if (updates.attachment !== undefined) voucher.attachment = updates.attachment;
    voucher.supplier_id = nextSupplierId || undefined;
    voucher.supplier_name = nextSupplierName || undefined;
    voucher.supplier_account_code = nextSupplierAccCode || undefined;
    if (updates.mall_shop_id !== undefined) {
      voucher.mall_shop_id = updates.mall_shop_id || undefined;
    }
    if (updates.mall_shop_number !== undefined) {
      voucher.mall_shop_number = updates.mall_shop_number || undefined;
    }
    if (updates.mall_shop_account_code !== undefined) {
      voucher.mall_shop_account_code = updates.mall_shop_account_code || undefined;
    }
    if (updates.mall_rent_year !== undefined) {
      voucher.mall_rent_year = updates.mall_rent_year ? Number(updates.mall_rent_year) : undefined;
    }
    if (updates.mall_rent_month !== undefined) {
      voucher.mall_rent_month = updates.mall_rent_month ? Number(updates.mall_rent_month) : undefined;
    }
    const resolvedUpdatedShop = this.resolveMallShopForVoucher(voucher);
    if (resolvedUpdatedShop && updates.mall_shop_id !== "") {
      voucher.mall_shop_id = resolvedUpdatedShop.id;
      voucher.mall_shop_number = resolvedUpdatedShop.shop_number;
      voucher.mall_shop_account_code = resolvedUpdatedShop.account_number;
      const vDate = new Date(voucher.created_at || nowIso);
      if (!voucher.mall_rent_year) voucher.mall_rent_year = vDate.getFullYear();
      if (!voucher.mall_rent_month) voucher.mall_rent_month = vDate.getMonth() + 1;
    }
    voucher.purchase_items = nextPurchaseItems.length > 0 ? nextPurchaseItems : undefined;
    voucher.split_lines = normalizedNextSplitLines.length > 0 ? normalizedNextSplitLines : undefined;
    voucher.cash_denominations = nextCashDenoms;
    voucher.updated_at = nowIso;
    voucher.updated_by = currentUser;

    // 6. Apply new inventory stock if updated voucher has purchase_items
    if (nextPurchaseItems.length > 0) {
      this.syncVoucherPurchaseItemsStock(
        voucher.reference_number || voucher.id,
        nextPurchaseItems,
        "in",
        nextSupplierName,
      );
    }

    // 7. Update linked JournalEntry in-place and recalculate balances
    const treasuryAccCode = nextTreasury
      ? this.resolveTreasuryAccountCode(nextTreasury, nextCurrency)
      : nextCurrency === "SSP"
        ? "13010110"
        : "13010100";

    const updatedLines =
      normalizedNextSplitLines.length > 0
        ? nextType === "payment"
          ? [
              ...normalizedNextSplitLines.map((sLine) => ({
                account_code: sLine.account_code || nextAccountCode,
                debit: sLine.amount,
                credit: 0,
                cost_center: nextCostCenter,
                currency: nextCurrency,
                rate: nextRate,
                description: sLine.description || sLine.category || nextCategory,
              })),
              {
                account_code: treasuryAccCode,
                debit: 0,
                credit: nextAmount,
                currency: nextCurrency,
                rate: nextRate,
              },
            ]
          : [
              {
                account_code: treasuryAccCode,
                debit: nextAmount,
                credit: 0,
                currency: nextCurrency,
                rate: nextRate,
              },
              ...normalizedNextSplitLines.map((sLine) => ({
                account_code: sLine.account_code || nextAccountCode,
                debit: 0,
                credit: sLine.amount,
                cost_center: nextCostCenter,
                currency: nextCurrency,
                rate: nextRate,
                description: sLine.description || sLine.category || nextCategory,
              })),
            ]
        : nextType === "payment"
          ? [
              {
                account_code: nextAccountCode,
                debit: nextAmount,
                credit: 0,
                cost_center: nextCostCenter,
                currency: nextCurrency,
                rate: nextRate,
              },
              {
                account_code: treasuryAccCode,
                debit: 0,
                credit: nextAmount,
                currency: nextCurrency,
                rate: nextRate,
              },
            ]
          : [
              {
                account_code: treasuryAccCode,
                debit: nextAmount,
                credit: 0,
                currency: nextCurrency,
                rate: nextRate,
              },
              {
                account_code: nextAccountCode,
                debit: 0,
                credit: nextAmount,
                cost_center: nextCostCenter,
                currency: nextCurrency,
                rate: nextRate,
              },
            ];

    this.ensureJournalAccounts(updatedLines, nextCurrency);

    const existingJournal = this.state.journalEntries.find(
      (je) =>
        je.id === voucher.journal_entry_id ||
        (voucher.journal_reference && je.reference === voucher.journal_reference),
    );

    const itemsSummary =
      nextPurchaseItems.length > 0
        ? ` [أصناف: ${nextPurchaseItems.map((i) => `${i.name_ar} (${i.quantity} ${i.unit})`).join("، ")}]`
        : "";
    const supSummary = nextSupplierName
      ? ` - المورد: ${nextSupplierName}${nextSupplierAccCode ? ` (#${nextSupplierAccCode})` : ""}`
      : "";
    const journalDesc = `${nextType === "payment" ? "سند صرف مصروفات" : "سند قبض إيرادات"} - رقم #${voucher.reference_number || voucher.id.substring(4, 9)}${supSummary}${itemsSummary} - ${nextDescription}`;

    if (existingJournal) {
      existingJournal.description = journalDesc;
      existingJournal.currency = nextCurrency;
      existingJournal.lines = updatedLines;
      this.recalculateAccountBalances();
    } else {
      try {
        const createdJe = this.addJournalEntry(
          journalDesc,
          updatedLines,
          `${nextType === "payment" ? "EXP" : "REV"}-${voucher.id.substring(4, 9).toUpperCase()}`,
          nextCurrency,
        );
        if (createdJe) {
          voucher.journal_entry_id = createdJe.id;
          voucher.journal_reference = createdJe.reference;
        }
        this.recalculateAccountBalances();
      } catch (err) {
        console.warn("Update voucher journal entry notice:", err);
      }
    }

    // 8. Append audit history entry
    if (!Array.isArray(voucher.audit_history)) {
      voucher.audit_history = [];
    }
    voucher.audit_history.push({
      id: "aud-" + Date.now(),
      action: "updated",
      timestamp: nowIso,
      user: currentUser,
      summary: `تعديل السند #${voucher.reference_number || voucher.id.substring(4, 9)}: القيمة (${previousValues.amount} ${previousValues.currency} ← ${nextAmount} ${nextCurrency})، البند (${previousValues.category} ← ${nextCategory})`,
      previous_values: previousValues,
    });

    this.syncVoucherWithMallPayments(voucher);
    this.saveState();
    this.logAction(
      "ADMIN",
      "تعديل سند مالي",
      `تم تعديل السند #${voucher.reference_number || voucher.id} وتحديث القيد المحاسبي المرتبط #${voucher.journal_reference || voucher.journal_entry_id || ""}`,
      "UPDATE",
      JSON.stringify({ amount: previousValues.amount, category: previousValues.category }),
      JSON.stringify({ amount: voucher.amount, category: voucher.category }),
    );
    this.notify();
    return voucher;
  }

  revertVoucher(voucherId: string, reason: string) {
    const voucher = this.state.vouchers.find((v) => v.id === voucherId);
    if (!voucher || voucher.deleted || voucher.reverted) {
      throw new Error("السند غير موجود أو تم إرجاعه مسبقاً.");
    }
    const nowIso = new Date().toISOString();
    const currentUser = this.state.currentUser || "admin";

    voucher.reverted = true;
    voucher.reverted_at = nowIso;
    voucher.reverted_reason = reason;
    voucher.status = "rejected";

    // Reverse treasury movement & cash denominations with skipJournal = true
    // Only reverse the actual cash/bank paid_amount (never reverse unpaid credit portion out of the treasury!)
    let reversalTx: any = null;
    const cashAmountToReverse =
      voucher.paid_amount !== undefined && Number(voucher.remaining_credit || 0) > 0
        ? Number(voucher.paid_amount || 0)
        : Number(voucher.amount || 0);
    if (voucher.treasury_id && cashAmountToReverse > 0) {
      const reverseTxType = voucher.type === "receipt" ? "withdrawal" : "deposit";
      this.addTreasuryTransaction(
        voucher.treasury_id,
        reverseTxType,
        cashAmountToReverse,
        voucher.currency,
        `عكس سند مالي #${voucher.reference_number || voucher.id.substring(4, 9)}: ${reason}`,
        voucher.id,
        voucher.payment_method || "cash",
        undefined,
        true,
        undefined,
        voucher.cash_denominations,
      );
      reversalTx = (this.state.treasuryTransactions || []).find(
        (tx) =>
          tx.related_entity_id === voucher.id &&
          tx.type === reverseTxType &&
          String(tx.note || "").startsWith("عكس سند مالي #"),
      );
    }

    // Reverse inventory stock if voucher had purchase_items
    if (Array.isArray(voucher.purchase_items) && voucher.purchase_items.length > 0) {
      this.syncVoucherPurchaseItemsStock(
        voucher.reference_number || voucher.id,
        voucher.purchase_items,
        "out",
        voucher.supplier_name,
      );
    }

    // Reverse journal entry if present (match strictly by entry ID or exact journal reference —
    // never by the 5-digit timestamp prefix voucher.id.substring(4, 9) which collides across vouchers!)
    const originalEntry = this.state.journalEntries.find(
      (je) =>
        (voucher.journal_entry_id && je.id === voucher.journal_entry_id) ||
        (voucher.journal_reference &&
          (je.reference === voucher.journal_reference ||
            je.reference?.endsWith(`-${voucher.journal_reference}`))),
    );

    let reversalEntry: any = null;
    if (originalEntry && Array.isArray(originalEntry.lines)) {
      const reversalLines = originalEntry.lines.map((line: any) => ({
        account_code: line.account_code,
        debit: line.credit || 0,
        credit: line.debit || 0,
        cost_center: line.cost_center,
        currency: line.currency || voucher.currency,
        rate: line.rate || voucher.exchange_rate || 1,
      }));
      try {
        reversalEntry = this.addJournalEntry(
          `قيد عكسي تسوية لإلغاء سند #${voucher.reference_number || voucher.id.substring(4, 9)} - ${reason}`,
          reversalLines,
          `REV-${voucher.journal_reference || voucher.id.substring(4, 9).toUpperCase()}`,
          voucher.currency,
        );
        if (reversalEntry) {
          (voucher as any).reversal_journal_entry_id = reversalEntry.id;
          (voucher as any).reversal_journal_reference = reversalEntry.reference;
          if (reversalTx) {
            (reversalTx as any).journal_entry_id = reversalEntry.id;
            (reversalTx as any).journal_reference = reversalEntry.reference;
          }
        }
      } catch (err) {
        console.warn("Reversal journal entry notice:", err);
      }
    }

    if (!Array.isArray(voucher.audit_history)) {
      voucher.audit_history = [];
    }
    voucher.audit_history.push({
      id: "aud-" + Date.now(),
      action: "reverted",
      timestamp: nowIso,
      user: currentUser,
      summary: `عكس وإلغاء الأثر المالي للسند #${voucher.reference_number || voucher.id.substring(4, 9)} - السبب: ${reason}`,
    });

    this.logAction(
      "ADMIN",
      "عكس وإرجاع سند مالي",
      `تم إرجاع السند #${voucher.reference_number || voucher.id} (المبلغ: ${voucher.amount} ${voucher.currency}) وعكس القيد المحاسبي وحركة الخزينة. السبب: ${reason}`,
      "REVERT",
    );
    this.syncVoucherWithMallPayments(voucher);
    this.saveState();
    this.notify();
    return { voucher, reversalEntry };
  }

  canVoidVoucher(idOrVoucher: string | any): { allowed: boolean; reason?: string } {
    const vch =
      typeof idOrVoucher === "string"
        ? (this.state.vouchers || []).find((v) => v.id === idOrVoucher)
        : idOrVoucher;
    if (!vch || vch.deleted) {
      return { allowed: false, reason: "السند غير موجود أو محذوف مسبقاً." };
    }
    const txDate = vch.date || vch.created_at;
    if (!this.isSameTransactionDay(txDate)) {
      return {
        allowed: false,
        reason:
          "لا يمكن حذف السند (Void) إلا في نفس يوم الحركة فقط. للحركات في أيام سابقة يرجى استخدام إجراء المرتجع (عكس السند).",
      };
    }
    const shiftId = (vch as any).shift_id;
    if (shiftId) {
      const restShift = (this.state.restaurantShifts || []).find((s) => s.id === shiftId);
      const parkShift = (this.state.parkShifts || []).find((s) => s.id === shiftId);
      const linkedShift = restShift || parkShift;
      if (linkedShift && linkedShift.status !== "open") {
        return {
          allowed: false,
          reason:
            "لا يمكن حذف السند (Void) لأن الوردية المرتبطة به مغلقة. يرجى استخدام إجراء المرتجع (عكس السند).",
        };
      }
    }
    return { allowed: true };
  }

  deleteVoucher(id: string, reason?: string) {
    const vch = this.state.vouchers.find((v) => v.id === id);
    if (!vch || vch.deleted) return false;

    const voidCheck = this.canVoidVoucher(vch);
    if (!voidCheck.allowed) {
      throw new Error(voidCheck.reason || "لا يمكن حذف السند إلا في نفس يوم الحركة.");
    }

    const delReason = reason || "حذف السند (Void) في نفس يوم الحركة مع عكس الأثر المالي والمحاسبي";
    const nowIso = new Date().toISOString();
    const currentUser = this.state.currentUser || "admin";
    const beforeSnapshot = JSON.parse(JSON.stringify(vch));

    // Automatically reverse financial & inventory impact if not already reverted
    if (!vch.reverted) {
      try {
        this.revertVoucher(vch.id, delReason);
      } catch (err) {
        console.warn("Reversal during deleteVoucher notice:", err);
      }
    }

    vch.deleted = true;
    vch.deleted_at = nowIso;
    vch.deleted_by = currentUser;
    vch.deleted_reason = delReason;
    (vch as any).updated_at = nowIso;
    this.recordEntityDeletion("vouchers", id);

    if (!Array.isArray(vch.audit_history)) {
      vch.audit_history = [];
    }
    vch.audit_history.push({
      id: "aud-" + Date.now() + "-del",
      action: "deleted",
      timestamp: nowIso,
      user: currentUser,
      summary: `حذف السند المالي (Void) #${vch.reference_number || vch.id.substring(4, 9)} في نفس يوم الحركة مع حفظ السجل التاريخي وعكس القيود - السبب: ${delReason}`,
      previous_values: {
        amount: vch.amount,
        currency: vch.currency,
        category: vch.category,
        account_code: vch.account_code,
        treasury_id: vch.treasury_id,
      },
    });

    this.syncVoucherWithMallPayments(vch);
    this.saveState();
    this.logAction(
      currentUser,
      "حذف سند مالي (Void)",
      `تم حذف الإيصال/السند المالي (Void) #${vch.reference_number || vch.id} في نفس يوم الحركة (المبلغ: ${vch.amount} ${vch.currency} - النوع: ${vch.type === "receipt" ? "قبض" : "صرف"}) مع عكس الأثر المالي وبقاء الإجراء مسجلاً في سجل العمليات. السبب: ${vch.deleted_reason}`,
      "VOID",
      beforeSnapshot,
      { voided: true, deleted_at: nowIso, reason: delReason },
    );
    this.notify();
    return true;
  }
  addExpiryBatch(inventoryId, batchNo, qty, expiryDate, warehouseId, storageCondition) {
    this.state.inventoryExpiry.push({
      id: "exp-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      inventory_id: inventoryId,
      branch_id: this.state.currentBranchId,
      warehouse_id: warehouseId || "wh-main-default",
      storage_condition: storageCondition || "chilled_4c",
      batch_no: batchNo,
      quantity: qty,
      expiry_date: expiryDate,
      created_at: /* @__PURE__ */ new Date().toISOString(),
    });
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة دفعة تاريخ صلاحية",
      `إضافة الدفعة ${batchNo} للكمية ${qty} صالحة حتى ${expiryDate}`,
      "CREATE",
    );
  }
  async disposeExpiryBatch(batchId, reason) {
    const idx = this.state.inventoryExpiry.findIndex((b) => b.id === batchId);
    if (idx !== -1) {
      const batch = this.state.inventoryExpiry[idx];
      const item = localWarehouseStore.getInventory().find((i) => i.id === batch.inventory_id);
      const cost = item ? Number(item.cost || 0) : 0;
      const qty = Number(batch.quantity || 0);
      const batchValue = qty * cost;
      this.state.totalDisposedExpiryValue = (this.state.totalDisposedExpiryValue || 0) + batchValue;
      if (batch.inventory_id && qty > 0)
        try {
          await inventoryService.addTransaction({
            inventory_id: batch.inventory_id,
            warehouse_id: batch.warehouse_id || "wh-main-default",
            type: "out",
            quantity: qty,
            note: `إعدام وهدر دفعة رقم ${batch.batch_no} - السبب: ${reason}`,
          });
        } catch (err) {
          console.error("Failed to add inventory transaction for batch disposal:", err);
          localWarehouseStore.addTransaction({
            inventory_id: batch.inventory_id,
            warehouse_id: batch.warehouse_id || "wh-main-default",
            type: "out",
            quantity: qty,
            note: `إعدام وهدر دفعة رقم ${batch.batch_no} - السبب: ${reason}`,
          });
        }
      if (batchValue > 0)
        this.postInventoryAdjustmentJournal(
          batch.batch_no || batch.id.slice(0, 8),
          batchValue,
          this.state.currentBranchId,
        );
      this.state.inventoryExpiry.splice(idx, 1);
      this.saveState();
      this.logAction(
        "ADMIN",
        "إعدام دفعة منتهية الصلاحية",
        `تم إعدام الدفعة ${batch.batch_no} بالكمية ${batch.quantity} (بقيمة ${batchValue} ج.م) بسبب: ${reason}، وتم الخصم من المخزن وإنشاء قيد المحاسبي تلقائياً`,
        "DELETE",
      );
    }
  }
  async recordWasteOrDamage(params: {
    inventory_id: string;
    warehouse_id?: string;
    quantity: number;
    unit_cost?: number;
    reason_category: string;
    notes?: string;
  }) {
    const qty = Number(params.quantity || 0);
    if (!params.inventory_id || qty <= 0) {
      throw new Error("يرجى اختيار الصنف وإدخال كمية تالف صحيحة أكبر من صفر.");
    }
    const invItems = localWarehouseStore.getInventory();
    const item = invItems.find((i) => i.id === params.inventory_id);
    const unitCost =
      params.unit_cost !== undefined ? Number(params.unit_cost) : Number(item?.cost || 0);
    const totalLossValue = Number((qty * unitCost).toFixed(2));
    const warehouseId = params.warehouse_id || "wh-main-default";
    const docRef = `WST-${Date.now().toString().slice(-6)}`;
    const fullNote = `تالف وهالك مخزني (${docRef}) - [${params.reason_category}]${params.notes ? ` - ${params.notes}` : ""}`;

    try {
      await inventoryService.addTransaction({
        inventory_id: params.inventory_id,
        warehouse_id: warehouseId,
        type: "out",
        quantity: qty,
        note: fullNote,
      });
    } catch (err) {
      console.error("Fallback to localWarehouseStore for waste transaction:", err);
      localWarehouseStore.addTransaction({
        inventory_id: params.inventory_id,
        warehouse_id: warehouseId,
        type: "out",
        quantity: qty,
        note: fullNote,
      });
    }

    this.state.totalDisposedExpiryValue =
      (this.state.totalDisposedExpiryValue || 0) + totalLossValue;

    const formalDoc = this.recordInventoryDocTransaction({
      type: "stock_adjustment",
      date: new Date().toISOString().split("T")[0],
      branch_id: this.state.currentBranchId,
      items: [
        {
          inventory_id: params.inventory_id,
          quantity: qty,
          unit_cost: unitCost,
          difference: -qty,
        },
      ],
      notes: fullNote,
      status: "approved",
    });

    if (totalLossValue > 0) {
      this.postInventoryAdjustmentJournal(
        formalDoc?.doc_number || docRef,
        totalLossValue,
        this.state.currentBranchId,
      );
    }

    this.saveState();
    this.logAction(
      "ADMIN",
      "تسجيل تالف وهالك مخزني",
      `تم تسجيل تالف للصنف (${item?.name_ar || params.inventory_id}) بكمية ${qty} ${item?.unit || ""} بقيمة ${totalLossValue} (${params.reason_category}) وترحيل القيد المحاسبي #${formalDoc?.doc_number || docRef}`,
      "TRANSACTION",
    );
    this.notify();
    return {
      docNumber: formalDoc?.doc_number || docRef,
      totalLossValue,
      itemName: item?.name_ar || "",
      unit: item?.unit || "",
    };
  }
  getMenuItemQualitySpecs(menuItemId) {
    if (!this.state.menuQualitySpecs) this.state.menuQualitySpecs = {};
    if (!this.state.menuQualitySpecs[menuItemId])
      this.state.menuQualitySpecs[menuItemId] = {
        menu_item_id: menuItemId,
        shelf_life_hours: 24,
        storage_condition: "chilled_4c",
        storage_condition_label: "ثلاجة مبردة (4°م)",
        prep_instructions:
          "يتم التحضير والتسخين وفق معايير النظافة والطهي الآمن على درجة حرارة 75°م على الأقل.",
        allergens: ["جلوتين", "ألبان"],
        quality_checklist: [
          "فحص الرائحة والقوام قبل التقديم",
          "التأكد من سلامة التغليف وتاريخ التجهيز",
          "قياس درجة الحرارة عند الحفظ (أقل من 5°م للمبرد)",
        ],
        max_display_hours: 4,
      };
    return this.state.menuQualitySpecs[menuItemId];
  }
  saveMenuItemQualitySpecs(menuItemId, specs) {
    if (!this.state.menuQualitySpecs) this.state.menuQualitySpecs = {};
    const current = this.getMenuItemQualitySpecs(menuItemId);
    this.state.menuQualitySpecs[menuItemId] = {
      ...current,
      ...specs,
    };
    this.saveState();
    this.logAction(
      "ADMIN",
      "تحديث معايير جودة وصلاحية الوجبة",
      `تم تحديث مواصفات جودة وصلاحية الوجبة #${menuItemId}`,
      "UPDATE",
    );
  }
  setPeriodLock(isLocked: boolean) {
    this.state.isAccountingPeriodLocked = isLocked;
    this.saveState();
    this.logAction(
      "ADMIN",
      isLocked ? "إغلاق الفترة المحاسبية" : "فتح الفترة المحاسبية",
      "تم تحديث قفل الفترة المحاسبية لمنع تعديل القيود التاريخية",
      "SYSTEM",
    );
    this.notify();
  }
  setFiscalYearStatus(status: "open" | "closed") {
    this.state.fiscalYearStatus = status;
    this.saveState();
    this.logAction(
      "ADMIN",
      status === "closed" ? "إغلاق السنة المالية" : "فتح السنة المالية الجديدة",
      `تم تحديث حالة السنة المالية الحالية إلى ${status === "closed" ? "مغلقة" : "مفتوحة"}`,
      "SYSTEM",
    );
    this.notify();
  }
  getExtendedItem(itemId, defaultVals) {
    if (!this.state.extendedInventoryItems) this.state.extendedInventoryItems = {};
    if (!this.state.extendedInventoryItems[itemId]) {
      const generatedCode = "INV-" + itemId.substring(0, 5).toUpperCase();
      const generatedBarcode =
        "622" +
        Math.abs(itemId.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0))
          .toString()
          .padEnd(10, "0")
          .substring(0, 10);
      this.state.extendedInventoryItems[itemId] = {
        id: itemId,
        item_code: generatedCode,
        barcode: generatedBarcode,
        name_en: "",
        category: "خامات ومواد أولية",
        preferred_supplier_id: "sup-1",
        average_cost: 0,
        last_purchase_price: 0,
        status: "active",
        ...defaultVals,
      };
      this.saveState();
    }
    return this.state.extendedInventoryItems[itemId];
  }
  saveExtendedItem(itemId, details) {
    if (!this.state.extendedInventoryItems) this.state.extendedInventoryItems = {};
    const old = { ...this.getExtendedItem(itemId) };
    this.state.extendedInventoryItems[itemId] = {
      ...this.getExtendedItem(itemId),
      ...details,
      updated_at: new Date().toISOString(),
    };
    this.saveState();
    const changes = [];
    Object.keys(details).forEach((key) => {
      const valOld = old[key];
      const valNew = details[key];
      if (valOld !== valNew) {
        if (key === "image_url") {
          changes.push(valNew ? "[image_url]: تم تحديث صورة الصنف" : "[image_url]: تمت إزالة الصورة");
        } else {
          changes.push(`[${key}]: ${valOld} -> ${valNew}`);
        }
      }
    });
    if (changes.length > 0)
      this.logAction(
        "ADMIN",
        "تعديل تفاصيل الصنف المتقدمة",
        `تم تعديل الصنف #${itemId.substring(0, 5)}: ${changes.join(", ")}`,
        "UPDATE",
      );
    this.notify();
  }
  getExtendedItems() {
    return this.state.extendedInventoryItems || {};
  }
  addInventoryDocument(doc) {
    if (!this.state.inventoryDocuments) this.state.inventoryDocuments = [];
    const sourceCustodyId = String(doc?.source_custody_id || "").trim();
    if (sourceCustodyId) {
      const existingReceipt = this.state.inventoryDocuments.find(
        (entry) => String(entry?.source_custody_id || "").trim() === sourceCustodyId,
      );
      if (existingReceipt) return existingReceipt;
    }
    const docCount = this.state.inventoryDocuments.length + 1;
    const docNumber = `DOC-2026-${String(docCount).padStart(4, "0")}`;
    const newDoc = {
      ...doc,
      id: "doc-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      doc_number: docNumber,
      created_at: /* @__PURE__ */ new Date().toISOString(),
    };
    this.state.inventoryDocuments.unshift(newDoc);
    this.saveState();
    this.logAction(
      "ADMIN",
      `إنشاء مستند مخزني: ${doc.type}`,
      `تم تسجيل مستند ${doc.type} برقم ${docNumber} ويحتوي على ${doc.items.length} أصناف`,
      "CREATE",
    );
    if (doc.type === "stock_adjustment") {
      let adjustmentVal = 0;
      doc.items.forEach((it) => {
        const diff = (it.counted_quantity ?? 0) - it.quantity;
        adjustmentVal += diff * it.unit_cost;
      });
      if (Math.abs(adjustmentVal) > 0)
        this.postInventoryAdjustmentJournal(docNumber, adjustmentVal, doc.branch_id);
    }
    return newDoc;
  }
  recordInventoryDocTransaction(tx: {
    inventory_id: string;
    type: string;
    quantity: number;
    note?: string;
    currency?: string;
    exchange_rate?: number;
    treasury_id?: string;
    treasury_name?: string;
    supplier_id?: string;
    supplier_name?: string;
    supplier_account_code?: string;
    transaction_date?: string;
    transaction_time?: string;
    system_timestamp?: string;
    tx_number?: string;
    journal_entry_ref?: string;
  }) {
    if (!this.state.inventoryDocuments) this.state.inventoryDocuments = [];
    const docNumber = tx.tx_number || `DOC-${Date.now()}`;
    const newDoc = {
      id: "doc-tx-" + Date.now() + "-" + Math.random().toString(36).substring(2, 6),
      doc_number: docNumber,
      doc_type: (tx.type === "in"
        ? "receipt_note"
        : tx.type === "out"
          ? "issue_note"
          : "stock_adjustment") as any,
      type: (tx.type === "in"
        ? "receipt_note"
        : tx.type === "out"
          ? "issue_note"
          : "stock_adjustment") as any,
      status: "completed" as const,
      doc_date: tx.transaction_date || new Date().toISOString().split("T")[0],
      created_at: new Date().toISOString(),
      items: [
        {
          inventory_id: tx.inventory_id,
          quantity: tx.quantity,
          unit_cost: 0,
          total_cost: 0,
          notes: tx.note || "",
        },
      ],
      notes: tx.note,
    };
    this.state.inventoryDocuments.unshift(newDoc);

    try {
      inventoryService
        .addTransaction({
          inventory_id: tx.inventory_id,
          type: (tx.type === "in" ||
          tx.type === "out" ||
          tx.type === "transfer" ||
          tx.type === "waste"
            ? tx.type
            : "adjustment") as any,
          quantity: tx.quantity,
          note: tx.note,
          created_at: tx.system_timestamp || new Date().toISOString(),
        })
        .catch((err) => console.warn("inventoryService.addTransaction background notice:", err));
    } catch (e) {
      console.warn("inventoryService notice:", e);
    }

    this.saveState();
    return newDoc;
  }
  cancelInventoryDocument(docId) {
    if (!this.state.inventoryDocuments) return false;
    const doc = this.state.inventoryDocuments.find((d) => d.id === docId);
    if (!doc || doc.status === "cancelled") return false;
    doc.status = "cancelled";
    this.saveState();
    this.logAction(
      "ADMIN",
      "إلغاء مستند مخزني",
      `تم إلغاء المستند المخزني رقم ${doc.doc_number} بنجاح`,
      "UPDATE",
    );
    return true;
  }
  saveInventorySettings(settings) {
    this.state.inventorySettings = settings;
    this.saveState();
    this.logAction(
      "ADMIN",
      "تحديث إعدادات المخزن",
      `تم تحديث إعدادات المخزن: السماح بالبيع بالسالب (${settings.allowNegativeStock})`,
      "UPDATE",
    );
  }
  getEmployees(): Employee[] {
    this.state.employees = ensureEmployeesWithUniqueCodes(this.state.employees || DEFAULT_EMPLOYEES);
    return this.state.employees;
  }
  getNextEmployeeCode(): string {
    return generateNextUniqueEmployeeCode(this.state.employees || [], this.state.users || []);
  }
  addEmployee(emp) {
    if (!this.state.employees) this.state.employees = [];
    this.state.employees = ensureEmployeesWithUniqueCodes(this.state.employees);
    const requestedCode = String(emp.employee_code || "").trim();
    const isCodeTaken =
      requestedCode &&
      this.state.employees.some((e) => String(e.employee_code || "").trim() === requestedCode);
    const resolvedCode =
      requestedCode && !isCodeTaken ? requestedCode : this.getNextEmployeeCode();

    const normalizedName = String(emp.name || "").trim();
    const normalizedNameEn = String(emp.name_en || "").trim();

    const newEmp = {
      ...emp,
      name: normalizedName || emp.name,
      ...(normalizedNameEn ? { name_en: normalizedNameEn } : {}),
      employee_code: resolvedCode,
      salary: Number(emp.salary) || 0,
      id: emp.id || `emp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updated_at: new Date().toISOString(),
    };
    if (Array.isArray((this.state as any).deletedEmployeeIds)) {
      (this.state as any).deletedEmployeeIds = (this.state as any).deletedEmployeeIds.filter(
        (delId: string) => delId !== newEmp.id && delId !== newEmp.employee_code,
      );
    }
    this.state.employees.push(newEmp);
    this.saveState();
    this.logAction(
      "HR",
      "إضافة موظف جديد",
      `تم تسجيل الموظف: ${newEmp.name}${newEmp.name_en ? ` (${newEmp.name_en})` : ""} (الرقم الوظيفي: #${resolvedCode})`,
      "CREATE",
    );
    this.notify();
    return newEmp;
  }
  updateEmployee(id, payload) {
    if (!this.state.employees) this.state.employees = [];
    const emp = this.state.employees.find((e) => e.id === id);
    if (emp) {
      const prevCode = String(emp.employee_code || "").trim();
      const prevName = String(emp.name || "").trim().toLowerCase();
      const prevEmail = String(emp.email || "").trim().toLowerCase();
      const requestedCode = String(payload.employee_code || emp.employee_code || "").trim();
      const duplicateOther =
        requestedCode &&
        this.state.employees.some(
          (other) => other.id !== id && String(other.employee_code || "").trim() === requestedCode,
        );
      if (duplicateOther) {
        throw new Error(`الرقم الوظيفي (${requestedCode}) مستخدم بالفعل لموظف آخر.`);
      }
      const cleanedPayload = {
        ...payload,
        ...(payload.name !== undefined ? { name: String(payload.name || "").trim() } : {}),
        ...(payload.name_en !== undefined ? { name_en: String(payload.name_en || "").trim() } : {}),
      };
      Object.assign(emp, cleanedPayload, { updated_at: new Date().toISOString() });
      if (requestedCode) {
        emp.employee_code = requestedCode;
      } else if (!emp.employee_code) {
        emp.employee_code = this.getNextEmployeeCode();
      }
      if (payload.salary !== undefined) emp.salary = Number(payload.salary) || 0;

      // Also sync employee_code, full_name, and full_name_en to any matching user in Users directory
      if (Array.isArray(this.state.users)) {
        const linkedId = String(emp.linked_user_id || "").trim();
        const linkedUsername = String(emp.linked_username || "").trim().toLowerCase();
        const currName = String(emp.name || "").trim().toLowerCase();
        const currEmail = String(emp.email || "").trim().toLowerCase();
        this.state.users.forEach((u) => {
          const uId = String(u.id || "").trim();
          const uUsername = String(u.username || "").trim().toLowerCase();
          const uCode = String(u.employee_code || "").trim();
          const uName = String(u.full_name || "").trim().toLowerCase();
          const uEmail = String(u.email || "").trim().toLowerCase();
          const matchesUser =
            (Boolean(linkedId) && uId === linkedId) ||
            (Boolean(linkedUsername) && uUsername === linkedUsername) ||
            (Boolean(prevCode) && uCode === prevCode) ||
            (Boolean(emp.employee_code) && uCode === emp.employee_code) ||
            (Boolean(prevName) && uName === prevName) ||
            (Boolean(currName) && uName === currName) ||
            (Boolean(prevEmail) && uEmail === prevEmail) ||
            (Boolean(currEmail) && uEmail === currEmail);

          if (matchesUser) {
            u.employee_code = emp.employee_code;
            if (emp.name) u.full_name = emp.name;
            if (emp.name_en !== undefined && emp.name_en !== "") {
              u.full_name_en = emp.name_en;
            }
          }
        });
      }

      this.saveState();
      this.logAction(
        "HR",
        "تعديل بيانات موظف",
        `تم تعديل الموظف: ${emp.name}${emp.name_en ? ` (${emp.name_en})` : ""} (الرقم الوظيفي: #${emp.employee_code})`,
        "UPDATE",
      );
      this.notify();
    }
  }
  deleteEmployee(id) {
    if (!this.state.employees) this.state.employees = [];
    const index = this.state.employees.findIndex((e) => e.id === id);
    if (index !== -1) {
      const emp = this.state.employees[index];
      if (!Array.isArray((this.state as any).deletedEmployeeIds)) {
        (this.state as any).deletedEmployeeIds = [];
      }
      if (!(this.state as any).deletedEmployeeIds.includes(emp.id)) {
        (this.state as any).deletedEmployeeIds.push(emp.id);
      }
      if (
        emp.employee_code &&
        !(this.state as any).deletedEmployeeIds.includes(emp.employee_code)
      ) {
        (this.state as any).deletedEmployeeIds.push(emp.employee_code);
      }
      this.state.employees.splice(index, 1);
      this.saveState();
      this.logAction("HR", "حذف موظف", `تم حذف الموظف: ${emp.name}`, "DELETE");
      this.notify();
    }
  }
  recordAttendance(employeeId, date, status, checkIn, checkOut, notes) {
    if (!this.state.attendance) this.state.attendance = [];
    this.state.attendance = this.state.attendance.filter(
      (r) => !(r.employee_id === employeeId && r.date === date),
    );
    const record = {
      id: "att-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      employee_id: employeeId,
      date,
      status,
      check_in: checkIn,
      check_out: checkOut,
      notes,
    };
    this.state.attendance.push(record);
    this.saveState();
    this.notify();
  }
  addLoan(
    employeeId,
    amount,
    currency,
    repaymentMonths,
    notes,
    treasuryId,
    options?: {
      deduction_frequency?: "daily" | "monthly";
      deduction_start_date?: string;
      repayment_days?: number;
      exchange_rate?: number;
    },
  ) {
    if (!this.state.loans) this.state.loans = [];
    const emp = this.state.employees?.find((e) => e.id === employeeId);
    const numAmount = Number(amount) || 0;
    const loanCurr = String(currency || emp?.currency || "USD").toUpperCase();
    const empCurr = String(emp?.currency || loanCurr).toUpperCase();
    const nowIso = new Date().toISOString();
    const deductionFreq: "daily" | "monthly" =
      options?.deduction_frequency || (emp?.salary_period === "daily" ? "daily" : "monthly");
    const todayIso = nowIso.slice(0, 10);
    const startDate = String(options?.deduction_start_date || todayIso).slice(0, 10);
    const repDays =
      deductionFreq === "daily"
        ? Math.max(1, Math.round(Number(options?.repayment_days || repaymentMonths || 1)))
        : undefined;
    const repMonths =
      deductionFreq === "monthly"
        ? Math.max(1, Math.round(Number(repaymentMonths || 1)))
        : Math.max(1, Math.ceil((repDays || 1) / 30));
    const loanRate =
      options?.exchange_rate && Number(options.exchange_rate) > 0
        ? Number(options.exchange_rate)
        : this.getExchangeRate(loanCurr);
    const equivalentInSalaryCurrency = Number(
      this.convertAmountBetweenCurrencies(numAmount, loanCurr, empCurr, loanRate).toFixed(2),
    );
    const dailyDed =
      deductionFreq === "daily" && repDays
        ? Number((numAmount / repDays).toFixed(2))
        : undefined;

    const loan = {
      id: "loan-" + Date.now(),
      employee_id: employeeId,
      amount: numAmount,
      date: todayIso,
      currency: loanCurr,
      exchange_rate: loanRate,
      salary_currency: empCurr,
      equivalent_in_salary_currency: equivalentInSalaryCurrency,
      repayment_months: repMonths,
      deduction_frequency: deductionFreq,
      deduction_start_date: startDate,
      ...(repDays ? { repayment_days: repDays } : {}),
      ...(dailyDed ? { daily_deduction: dailyDed } : {}),
      paid_amount: 0,
      status: "active" as const,
      notes: notes || "",
      treasury_id: treasuryId || "",
      created_at: nowIso,
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };
    this.state.loans.push(loan);

    // If a treasuryId is supplied, record the treasury withdrawal & journal entry
    if (treasuryId) {
      const tr = this.state.treasuries?.find((t) => t.id === treasuryId);
      if (tr) {
        const ref = `LOAN-${loan.id.slice(-6).toUpperCase()}`;
        // 1. Treasury Movement (skipJournal=true because the authoritative loan journal entry is posted below)
        this.addTreasuryTransaction(
          treasuryId,
          "withdrawal",
          loan.amount,
          loan.currency,
          `صرف سلفة نقداً للموظف ${emp?.name || ""} (${notes || ""})`,
          ref,
          tr.type === "bank" ? "bank_transfer" : "cash",
          undefined,
          true,
        );

        // 2. Accounting Journal Entry
        const loanAccCode =
          (this.state.accounts || []).find(
            (a) => a.code === "15010240" || a.code === "103000" || a.name_ar.includes("سلف"),
          )?.code || "15010240";

        const treasuryAccCode = this.resolveTreasuryAccountCode(tr, loan.currency);

        const rate = this.getExchangeRate(loan.currency);

        const journalLines = [
          {
            account_code: loanAccCode,
            debit: loan.amount,
            credit: 0,
            currency: loan.currency,
            rate: rate,
            description: `إثبات سلفة نقدية للموظف ${emp?.name || ""}`,
          },
          {
            account_code: treasuryAccCode,
            debit: 0,
            credit: loan.amount,
            currency: loan.currency,
            rate: rate,
            description: `صرف سلفة من خزينة ${tr.name_ar}`,
          },
        ];

        this.addJournalEntry(
          `صرف سلفة نقدية للموظف ${emp?.name || ""}`,
          journalLines,
          ref,
          loan.currency,
          loan.date,
        );
      }
    }

    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "HR",
      "طلب وصرف سلفة موظف",
      `تم تسجيل وصرف سلفة للموظف ${emp?.name || ""} بقيمة ${loan.amount} ${loan.currency}`,
      "CREATE",
    );
    this.notify();
    return loan;
  }
  syncVoucherEmployeeLoan(
    voucherId,
    employeeId,
    amount,
    currency,
    repaymentMonths,
    notes,
    existingLoanId?: string,
    options?: {
      deduction_frequency?: "daily" | "monthly";
      deduction_start_date?: string;
      repayment_days?: number;
      exchange_rate?: number;
    },
  ) {
    if (!Array.isArray(this.state.loans)) this.state.loans = [];
    const voucher = (this.state.vouchers || []).find((item) => item.id === voucherId);
    if (!voucher || voucher.type !== "payment" || voucher.deleted || voucher.reverted) {
      throw new Error("سند صرف السلفة غير موجود أو غير صالح.");
    }
    const employee = (this.state.employees || []).find((item) => item.id === employeeId);
    if (!employee) throw new Error("الموظف المختار غير موجود في النظام.");

    const loanAmount = Number(amount);
    if (!Number.isFinite(loanAmount) || loanAmount <= 0) {
      throw new Error("مبلغ السلفة يجب أن يكون أكبر من الصفر.");
    }

    const deductionFreq: "daily" | "monthly" =
      options?.deduction_frequency || (employee.salary_period === "daily" ? "daily" : "monthly");
    const repDays =
      deductionFreq === "daily"
        ? Math.max(1, Math.round(Number(options?.repayment_days || repaymentMonths || 1)))
        : undefined;
    const months =
      deductionFreq === "monthly"
        ? Number(repaymentMonths)
        : Math.max(1, Math.ceil((repDays || 1) / 30));

    if (deductionFreq === "monthly" && (!Number.isInteger(months) || months < 1 || months > 60)) {
      throw new Error("مدة خصم السلفة يجب أن تكون من شهر إلى 60 شهرًا.");
    }
    if (deductionFreq === "daily" && (!repDays || repDays < 1 || repDays > 365)) {
      throw new Error("مدة خصم السلفة اليومية يجب أن تكون من يوم إلى 365 يومًا.");
    }

    const loanCurrency = String(currency || voucher.currency || employee.currency || "USD").toUpperCase();
    const empCurrency = String(employee.currency || loanCurrency).toUpperCase();
    const loanRate =
      options?.exchange_rate && Number(options.exchange_rate) > 0
        ? Number(options.exchange_rate)
        : Number(voucher.exchange_rate || this.getExchangeRate(loanCurrency) || 1);
    const equivalentInSalaryCurrency = Number(
      this.convertAmountBetweenCurrencies(loanAmount, loanCurrency, empCurrency, loanRate).toFixed(2),
    );
    const dailyDed =
      deductionFreq === "daily" && repDays
        ? Number((loanAmount / repDays).toFixed(2))
        : undefined;
    const loanNotes = String(notes || `صرف سلفة للموظف ${employee.name}`).trim();
    const voucherDate = String(voucher.created_at || new Date().toISOString()).slice(0, 10);
    const startDate = String(options?.deduction_start_date || voucherDate).slice(0, 10);
    const nowIso = new Date().toISOString();
    const actor = this.state.currentUser || "admin";

    let loan = this.state.loans.find(
      (item) =>
        item.linked_voucher_id === voucherId ||
        item.id === voucher.employee_loan_id ||
        (existingLoanId && item.id === existingLoanId),
    );

    if (loan) {
      const alreadyPaid = Math.max(0, Number(loan.paid_amount || 0));
      if (loan.linked_voucher_id && loan.linked_voucher_id !== voucherId) {
        throw new Error("السلفة مرتبطة بسند صرف آخر ولا يمكن ربطها بسندين.");
      }
      if (loan.employee_id !== employeeId && alreadyPaid > 0) {
        throw new Error("لا يمكن تغيير الموظف بعد سداد جزء من السلفة.");
      }
      if (loanAmount + 0.005 < alreadyPaid) {
        throw new Error("لا يمكن أن يصبح مبلغ السلفة أقل من المبلغ الذي تم سداده بالفعل.");
      }
      loan.employee_id = employeeId;
      loan.amount = loanAmount;
      loan.currency = loanCurrency;
      loan.exchange_rate = loanRate;
      loan.salary_currency = empCurrency;
      loan.equivalent_in_salary_currency = equivalentInSalaryCurrency;
      loan.date = loan.date || voucherDate;
      loan.repayment_months = months;
      loan.deduction_frequency = deductionFreq;
      loan.deduction_start_date = startDate;
      loan.repayment_days = repDays;
      loan.daily_deduction = dailyDed;
      loan.notes = loanNotes;
      loan.treasury_id = voucher.treasury_id || loan.treasury_id || "";
      loan.linked_voucher_id = voucherId;
      loan.status = alreadyPaid >= loanAmount - 0.005 ? "paid" : "active";
      loan.updated_at = nowIso;
      loan.updated_by = actor;
    } else {
      loan = {
        id: "loan-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        employee_id: employeeId,
        amount: loanAmount,
        date: voucherDate,
        currency: loanCurrency,
        exchange_rate: loanRate,
        salary_currency: empCurrency,
        equivalent_in_salary_currency: equivalentInSalaryCurrency,
        repayment_months: months,
        deduction_frequency: deductionFreq,
        deduction_start_date: startDate,
        ...(repDays ? { repayment_days: repDays } : {}),
        ...(dailyDed ? { daily_deduction: dailyDed } : {}),
        paid_amount: 0,
        status: "active",
        notes: loanNotes,
        treasury_id: voucher.treasury_id || "",
        linked_voucher_id: voucherId,
        created_at: nowIso,
        updated_at: nowIso,
        updated_by: actor,
      };
      this.state.loans.push(loan);
    }

    // The voucher posts exactly one treasury movement and one accounting entry.
    // This method only keeps the HR loan record linked to that voucher.
    voucher.employee_id = employeeId;
    voucher.employee_name = employee.name;
    voucher.beneficiary = voucher.beneficiary || employee.name;
    voucher.employee_loan_id = loan.id;
    voucher.loan_repayment_months = months;
    voucher.loan_deduction_frequency = deductionFreq;
    voucher.loan_deduction_start_date = startDate;
    if (repDays) voucher.loan_repayment_days = repDays;
    this.saveState();
    this.logAction(
      "HR",
      "ربط سلفة الموظف بسند الصرف",
      `تم ربط سلفة الموظف ${employee.name} بسند الصرف ${voucher.reference_number || voucher.id} بقيمة ${loanAmount} ${loanCurrency} (${deductionFreq === "daily" ? `${repDays} يوم` : `${months} شهر`}) بدءاً من ${startDate}.`,
      "TRANSACTION",
    );
    this.notify();
    return loan;
  }
  repayLoan(loanId, amount) {
    if (!this.state.loans) this.state.loans = [];
    const loan = this.state.loans.find((l) => l.id === loanId);
    const requestedAmount = Number(amount);
    if (!loan) return;
    if (!Number.isFinite(requestedAmount) || requestedAmount <= 0) {
      throw new Error("مبلغ سداد السلفة يجب أن يكون أكبر من الصفر.");
    }
    const totalAmount = Math.max(0, Number(loan.amount || 0));
    const alreadyPaid = Math.max(0, Number(loan.paid_amount || 0));
    loan.paid_amount = Number(Math.min(totalAmount, alreadyPaid + requestedAmount).toFixed(2));
    loan.status = loan.paid_amount >= totalAmount - 0.005 ? "paid" : "active";
    loan.updated_at = new Date().toISOString();
    loan.updated_by = this.state.currentUser || "admin";
    this.saveState();
    this.notify();
    return loan;
  }
  generatePayroll(month) {
    if (!this.state.payrolls) this.state.payrolls = [];
    if (!this.state.employees) this.state.employees = [];
    if (!this.state.loans) this.state.loans = [];
    if (!this.state.attendance) this.state.attendance = [];
    this.state.payrolls = this.state.payrolls.filter(
      (p) => p.month !== month || p.status === "paid",
    );
    this.state.employees
      .filter((e) => e.status === "active")
      .forEach((emp) => {
        if (
          this.state.payrolls?.some(
            (p) => p.employee_id === emp.id && p.month === month && p.status === "paid",
          )
        )
          return;
        const period = emp.salary_period || "monthly";
        const empAttendance =
          this.state.attendance?.filter(
            (r) => r.employee_id === emp.id && r.date && String(r.date).startsWith(month),
          ) || [];
        const absentDays = empAttendance.filter((r) => r.status === "absent").length;
        const lateDays = empAttendance.filter((r) => r.status === "late").length;
        const presentDays = empAttendance.filter(
          (r) => r.status === "present" || r.status === "late",
        ).length;
        const salaryVal = Number(emp.salary || 0);
        const dailyRate =
          period === "daily"
            ? salaryVal
            : period === "weekly"
              ? salaryVal / 7
              : period === "biweekly"
                ? salaryVal / 15
                : salaryVal / 30;
        const basicSalaryForPeriod =
          period === "daily"
            ? presentDays > 0
              ? Number((dailyRate * presentDays).toFixed(2))
              : salaryVal
            : period === "weekly"
              ? Number((dailyRate * (presentDays > 0 ? presentDays : 30)).toFixed(2))
              : period === "biweekly"
                ? Number((dailyRate * (presentDays > 0 ? presentDays : 30)).toFixed(2))
                : salaryVal;
        const deductions =
          period === "daily"
            ? Number((lateDays * dailyRate * 0.25).toFixed(2))
            : Math.round(absentDays * dailyRate + lateDays * dailyRate * 0.25);

        const monthStart = `${month}-01`;
        const monthEnd = `${month}-31`;
        const activeLoans = (this.state.loans || []).filter((l) => {
          if (l.employee_id !== emp.id || l.status !== "active") return false;
          const startDate = String(l.deduction_start_date || l.date || monthStart).slice(0, 10);
          return startDate <= monthEnd;
        });

        let loanDeduction = 0;
        const loanDeductionAllocations: Array<{
          loan_id: string;
          amount: number;
          currency: string;
        }> = [];
        activeLoans.forEach((activeLoan) => {
          const remainingLoan = Math.max(0, Number(activeLoan.amount || 0) - Number(activeLoan.paid_amount || 0));
          if (remainingLoan <= 0) return;
          let rawDeduction = 0;
          if (activeLoan.deduction_frequency === "daily") {
            const perDay =
              activeLoan.daily_deduction && activeLoan.daily_deduction > 0
                ? Number(activeLoan.daily_deduction)
                : Number(activeLoan.amount || 0) / Math.max(1, Number(activeLoan.repayment_days || 1));
            const startStr = String(activeLoan.deduction_start_date || activeLoan.date || monthStart).slice(0, 10);
            const eligibleDays = empAttendance.filter(
              (r) =>
                (r.status === "present" || r.status === "late") &&
                String(r.date || "").slice(0, 10) >= startStr,
            ).length;
            rawDeduction = Math.min(remainingLoan, eligibleDays > 0 ? perDay * eligibleDays : perDay);
          } else {
            const monthlyInstallment =
              Number(activeLoan.amount || 0) / Math.max(1, Number(activeLoan.repayment_months || 1));
            rawDeduction = Math.min(monthlyInstallment, remainingLoan);
          }

          if (rawDeduction <= 0.005) return;
          loanDeductionAllocations.push({
            loan_id: activeLoan.id,
            amount: Number(rawDeduction.toFixed(2)),
            currency: String(activeLoan.currency || emp.currency || "USD"),
          });
          if (!activeLoan.currency || activeLoan.currency === emp.currency) {
            loanDeduction += rawDeduction;
          } else {
            loanDeduction += this.convertAmountBetweenCurrencies(
              rawDeduction,
              activeLoan.currency,
              emp.currency,
              activeLoan.exchange_rate,
            );
          }
        });
        loanDeduction = Number(loanDeduction.toFixed(2));
        const netSalary = Math.max(0, Number((basicSalaryForPeriod - deductions - loanDeduction).toFixed(2)));
        const record = {
          id: "pay-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
          employee_id: emp.id,
          month,
          basic_salary: basicSalaryForPeriod,
          salary_period: period,
          currency: emp.currency,
          bonuses: 0,
          deductions,
          loan_deduction: loanDeduction,
          loan_deduction_allocations: loanDeductionAllocations,
          net_salary: netSalary,
          status: "draft",
        };
        this.state.payrolls?.push(record);
      });
    this.saveState();
  }
  applyPayrollLoanRepayments(
    employeeId: string,
    deductionInSalaryCurrency: number,
    salaryCurrency: string,
  ) {
    if (!Array.isArray(this.state.loans)) this.state.loans = [];
    let remainingSalaryDeduction = Math.max(0, Number(deductionInSalaryCurrency || 0));
    if (!Number.isFinite(remainingSalaryDeduction) || remainingSalaryDeduction <= 0) {
      return [];
    }

    const salaryCurr = String(salaryCurrency || "USD").toUpperCase();
    const nowIso = new Date().toISOString();
    const actor = this.state.currentUser || "admin";
    const activeLoans = this.state.loans
      .filter(
        (loan) =>
          loan.employee_id === employeeId &&
          loan.status === "active" &&
          Number(loan.amount || 0) - Number(loan.paid_amount || 0) > 0.005,
      )
      .sort((a, b) =>
        String(a.date || a.created_at || "").localeCompare(
          String(b.date || b.created_at || ""),
        ),
      );

    const allocations: Array<{ loanId: string; amount: number; currency: string }> = [];
    for (const loan of activeLoans) {
      if (remainingSalaryDeduction <= 0.005) break;
      const loanCurr = String(loan.currency || salaryCurr).toUpperCase();
      const loanRemaining = Math.max(
        0,
        Number(loan.amount || 0) - Number(loan.paid_amount || 0),
      );
      if (loanRemaining <= 0.005) continue;

      const remainingInSalaryCurrency = this.convertAmountBetweenCurrencies(
        loanRemaining,
        loanCurr,
        salaryCurr,
        Number(loan.exchange_rate || 0) || undefined,
      );
      if (remainingInSalaryCurrency <= 0.005) continue;

      const salaryShare = Math.min(remainingSalaryDeduction, remainingInSalaryCurrency);
      const nativeShare =
        loanCurr === salaryCurr
          ? salaryShare
          : this.convertAmountBetweenCurrencies(
              salaryShare,
              salaryCurr,
              loanCurr,
              undefined,
              Number(loan.exchange_rate || 0) || undefined,
            );
      const appliedNative = Number(
        Math.min(loanRemaining, Math.max(0, nativeShare)).toFixed(2),
      );
      if (appliedNative <= 0.005) continue;

      loan.paid_amount = Number(
        Math.min(Number(loan.amount || 0), Number(loan.paid_amount || 0) + appliedNative).toFixed(2),
      );
      loan.status = loan.paid_amount >= Number(loan.amount || 0) - 0.005 ? "paid" : "active";
      loan.updated_at = nowIso;
      loan.updated_by = actor;
      allocations.push({ loanId: loan.id, amount: appliedNative, currency: loanCurr });

      const actualSalaryShare = this.convertAmountBetweenCurrencies(
        appliedNative,
        loanCurr,
        salaryCurr,
        Number(loan.exchange_rate || 0) || undefined,
      );
      remainingSalaryDeduction = Math.max(0, remainingSalaryDeduction - actualSalaryShare);
    }

    return allocations;
  }
  paySalary(payrollId, treasuryId) {
    if (!this.state.payrolls) return;
    const record = this.state.payrolls.find((p) => p.id === payrollId);
    if (!record || record.status === "paid") return;
    const emp = this.state.employees?.find((e) => e.id === record.employee_id);
    if (!emp) return;
    this.addTreasuryTransaction(
      treasuryId,
      "withdrawal",
      record.net_salary,
      record.currency,
      `صرف راتب شهر ${record.month} للموظف ${emp.name}`,
      `PAY-${record.id.substring(4, 9).toUpperCase()}`,
    );
    if (record.loan_deduction > 0 && this.state.loans) {
      const allocations = Array.isArray(record.loan_deduction_allocations)
        ? record.loan_deduction_allocations
        : [];
      if (allocations.length > 0) {
        // New payroll records retain the scheduled installment for every original loan.
        // Apply each installment in the loan's own currency rather than exhausting
        // the oldest loan with the combined salary-currency amount.
        const nowIso = new Date().toISOString();
        const actor = this.state.currentUser || "admin";
        for (const allocation of allocations) {
          const loan = this.state.loans.find(
            (item) =>
              item.id === allocation.loan_id &&
              item.employee_id === emp.id &&
              item.status === "active",
          );
          if (!loan) continue;
          const requested = Math.max(0, Number(allocation.amount || 0));
          const remaining = Math.max(
            0,
            Number(loan.amount || 0) - Number(loan.paid_amount || 0),
          );
          const applied = Number(Math.min(remaining, requested).toFixed(2));
          if (applied <= 0.005) continue;
          loan.paid_amount = Number((Number(loan.paid_amount || 0) + applied).toFixed(2));
          loan.status =
            loan.paid_amount >= Number(loan.amount || 0) - 0.005 ? "paid" : "active";
          loan.updated_at = nowIso;
          loan.updated_by = actor;
        }
      } else {
        // Legacy payroll records did not retain their per-loan schedule. Allocate
        // their combined deduction safely across the employee's outstanding loans.
        this.applyPayrollLoanRepayments(
          emp.id,
          Number(record.loan_deduction),
          String(record.currency || emp.currency || "USD"),
        );
      }
    }
    record.status = "paid";
    record.payment_date = /* @__PURE__ */ new Date().toISOString().split("T")[0];
    record.payment_treasury_id = treasuryId;
    this.saveState();
    this.logAction(
      "HR",
      "صرف راتب موظف",
      `تم صرف راتب الموظف ${emp.name} بقيمة ${record.net_salary} ${record.currency}`,
      "TRANSACTION",
    );
  }
  disburseLoan(loanId: string, treasuryId: string) {
    if (!this.state.loans) this.state.loans = [];
    const loan = this.state.loans.find((l) => l.id === loanId);
    if (!loan) throw new Error("السلفة غير موجودة");
    const emp = this.state.employees?.find((e) => e.id === loan.employee_id);
    const tr = this.state.treasuries?.find((t) => t.id === treasuryId);
    if (!tr) throw new Error("الخزينة غير موجودة");

    loan.treasury_id = treasuryId;
    loan.updated_at = new Date().toISOString();
    loan.updated_by = this.state.currentUser || "admin";
    const ref = `LOAN-${loan.id.slice(-6).toUpperCase()}`;

    const hasTx = (this.state.treasuryTransactions || []).some(
      (t) => t.reference === ref || t.related_entity_id === loan.id,
    );

    if (!hasTx) {
      // skipJournal=true because the authoritative loan journal entry is posted below
      this.addTreasuryTransaction(
        treasuryId,
        "withdrawal",
        loan.amount,
        loan.currency,
        `صرف سلفة نقداً للموظف ${emp?.name || ""} (${loan.notes || ""})`,
        ref,
        tr.type === "bank" ? "bank_transfer" : "cash",
        undefined,
        true,
      );

      const loanAccCode =
        (this.state.accounts || []).find(
          (a) => a.code === "15010240" || a.code === "103000" || a.name_ar.includes("سلف"),
        )?.code || "15010240";

      const treasuryAccCode = this.resolveTreasuryAccountCode(tr, loan.currency);

      const rate = this.getExchangeRate(loan.currency);

      const journalLines = [
        {
          account_code: loanAccCode,
          debit: loan.amount,
          credit: 0,
          currency: loan.currency,
          rate: rate,
          description: `إثبات سلفة نقدية للموظف ${emp?.name || ""}`,
        },
        {
          account_code: treasuryAccCode,
          debit: 0,
          credit: loan.amount,
          currency: loan.currency,
          rate: rate,
          description: `صرف سلفة من خزينة ${tr.name_ar}`,
        },
      ];

      this.addJournalEntry(
        `صرف سلفة نقدية للموظف ${emp?.name || ""}`,
        journalLines,
        ref,
        loan.currency,
        loan.date || new Date().toISOString().split("T")[0],
      );
    }

    loan.status = "active";
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "HR",
      "صرف سلفة موظف",
      `تم صرف سلفة للموظف ${emp?.name || ""} بقيمة ${loan.amount} ${loan.currency} من خزينة ${tr.name_ar}`,
      "TRANSACTION",
    );
    this.notify();
  }
  postPayrollAccrualJournal(monthStr?: string) {
    const month = monthStr || new Date().toISOString().slice(0, 7);
    if (!this.state.payrolls || this.state.payrolls.filter((p) => p.month === month).length === 0) {
      this.generatePayroll(month);
    }

    const monthPayrolls = (this.state.payrolls || []).filter((p) => p.month === month);
    if (monthPayrolls.length === 0) {
      throw new Error(`لا يوجد موظفين لتوليد قيد استحقاق المرتبات لشهر ${month}`);
    }

    const payrollsByCurrency: Record<
      string,
      {
        totalBasic: number;
        totalDeductions: number;
        totalLoans: number;
        totalNet: number;
      }
    > = {};

    monthPayrolls.forEach((p) => {
      const curr = (p.currency || "USD").toUpperCase();
      if (!payrollsByCurrency[curr]) {
        payrollsByCurrency[curr] = {
          totalBasic: 0,
          totalDeductions: 0,
          totalLoans: 0,
          totalNet: 0,
        };
      }
      payrollsByCurrency[curr].totalBasic += Number(p.basic_salary || 0);
      payrollsByCurrency[curr].totalDeductions += Number(p.deductions || 0);
      payrollsByCurrency[curr].totalLoans += Number(p.loan_deduction || 0);
      payrollsByCurrency[curr].totalNet += Number(p.net_salary || 0);
    });

    const targetDate = `${month}-28`;
    const createdEntries: any[] = [];

    const expenseAcc =
      this.state.accounts.find(
        (a) =>
          a.code === "501000" ||
          a.code === "501001" ||
          a.code === "502000" ||
          a.name_ar.includes("مرتبات") ||
          a.name_ar.includes("أجور"),
      )?.code || "501000";

    const loanAcc =
      this.state.accounts.find(
        (a) => a.code === "103000" || a.code === "15010240" || a.name_ar.includes("سلف"),
      )?.code || "103000";

    const payableAcc =
      this.state.accounts.find(
        (a) => a.code === "201200" || a.code === "202000" || a.name_ar.includes("مستحق"),
      )?.code || "201200";

    for (const [curr, totals] of Object.entries(payrollsByCurrency)) {
      if (totals.totalBasic <= 0) continue;
      const rate = this.getExchangeRate(curr);

      const lines: any[] = [];
      lines.push({
        account_code: expenseAcc,
        debit: totals.totalBasic,
        credit: 0,
        currency: curr,
        rate,
        description: `إجمالي استحقاق مرتبات وأجور الموظفين لشهر ${month}`,
      });

      if (totals.totalLoans > 0) {
        lines.push({
          account_code: loanAcc,
          debit: 0,
          credit: totals.totalLoans,
          currency: curr,
          rate,
          description: `استقطاع سلف الموظفين لشهر ${month}`,
        });
      }

      if (totals.totalDeductions > 0) {
        lines.push({
          account_code: expenseAcc,
          debit: 0,
          credit: totals.totalDeductions,
          currency: curr,
          rate,
          description: `خصومات وغيابات الموظفين لشهر ${month}`,
        });
      }

      lines.push({
        account_code: payableAcc,
        debit: 0,
        credit: totals.totalNet,
        currency: curr,
        rate,
        description: `صافي المرتبات والأجور المستحقة لشهر ${month}`,
      });

      const entryDesc = `قيد استحقاق رواتب وأجور شهر ${month} (${curr})`;
      const customId = `PAYROLL-ACCRUAL-${month}-${curr}`;

      this.state.journalEntries = (this.state.journalEntries || []).filter(
        (je) => je.id !== customId,
      );

      const entry = this.addJournalEntry(entryDesc, lines, undefined, curr, targetDate, customId);
      if (entry) createdEntries.push(entry);
    }

    this.saveState();
    this.logAction(
      "HR",
      "توليد قيد استحقاق المرتبات",
      `تم توليد قيود استحقاق المرتبات لشهر ${month} لعدد ${monthPayrolls.length} موظف بنجاح`,
      "CREATE",
    );

    return createdEntries;
  }
  payAllSalariesForMonth(month: string, treasuryId: string) {
    const pending = (this.state.payrolls || []).filter(
      (p) => p.month === month && p.status !== "paid",
    );
    if (pending.length === 0) {
      throw new Error(`لا يوجد رواتب غير مدفوعة لشهر ${month}`);
    }
    let count = 0;
    pending.forEach((p) => {
      this.paySalary(p.id, treasuryId);
      count++;
    });
    return count;
  }

  buildPayrollDisbursementPreview(monthStr?: string, treasuryId?: string) {
    const month = monthStr || new Date().toISOString().slice(0, 7);
    if (!this.state.payrolls || this.state.payrolls.filter((p) => p.month === month).length === 0) {
      this.generatePayroll(month);
    }

    const monthPayrolls = (this.state.payrolls || []).filter((p) => p.month === month);
    const employees = this.state.employees || [];
    const targetTreasury =
      (this.state.treasuries || []).find((t) => t.id === treasuryId && !t.deleted) ||
      (this.state.treasuries || []).find((t) => !t.deleted);

    const treasuryAccCode =
      targetTreasury?.account_code ||
      (targetTreasury?.type === "bank"
        ? "102000"
        : targetTreasury?.branch_id === "branch-2"
          ? "101001"
          : "101000");

    const treasuryAccName =
      targetTreasury?.name_ar ||
      this.getAccountName(treasuryAccCode) ||
      "الخزينة النقدية الرئيسية";

    const expenseAccObj = (this.state.accounts || []).find(
      (a) =>
        a.code === "502000" ||
        a.code === "501000" ||
        a.code === "501001" ||
        a.name_ar.includes("رواتب") ||
        a.name_ar.includes("مرتبات") ||
        a.name_ar.includes("أجور"),
    );
    const expenseAcc = expenseAccObj?.code || "502000";
    const expenseAccName = expenseAccObj?.name_ar || "رواتب وأجور الموظفين";

    const loanAccObj = (this.state.accounts || []).find(
      (a) => a.code === "15010240" || a.code === "103000" || a.name_ar.includes("سلف"),
    );
    const loanAcc = loanAccObj?.code || "15010240";
    const loanAccName = loanAccObj?.name_ar || "سلف وقروض الموظفين";

    const payableAccObj = (this.state.accounts || []).find(
      (a) => a.code === "201200" || a.code === "202000" || a.name_ar.includes("مستحق"),
    );
    const payableAcc = payableAccObj?.code || "201200";
    const payableAccName = payableAccObj?.name_ar || "رواتب وأجور مستحقة للصرف";

    // Check if an accrual entry was already posted for this month
    const hasAccrualEntry = (this.state.journalEntries || []).some((je) =>
      String(je.id || "").startsWith(`PAYROLL-ACCRUAL-${month}`),
    );

    const byCurrency: Record<
      string,
      {
        currency: string;
        rate: number;
        totalBasic: number;
        totalBonuses: number;
        totalDeductions: number;
        totalLoans: number;
        totalNet: number;
        unpaidNet: number;
        records: Array<{
          payroll: any;
          employee: any;
        }>;
        journalLines: Array<{
          account_code: string;
          account_name: string;
          debit: number;
          credit: number;
          currency: string;
          rate: number;
          description: string;
        }>;
      }
    > = {};

    monthPayrolls.forEach((p) => {
      const curr = (p.currency || "EGP").toUpperCase();
      const emp = employees.find((e) => e.id === p.employee_id);
      if (!byCurrency[curr]) {
        byCurrency[curr] = {
          currency: curr,
          rate: this.getExchangeRate(curr),
          totalBasic: 0,
          totalBonuses: 0,
          totalDeductions: 0,
          totalLoans: 0,
          totalNet: 0,
          unpaidNet: 0,
          records: [],
          journalLines: [],
        };
      }
      const group = byCurrency[curr];
      const basic = Number(p.basic_salary || 0);
      const bonuses = Number(p.bonuses || 0);
      const deductions = Number(p.deductions || 0);
      const loans = Number(p.loan_deduction || 0);
      const net = Number(p.net_salary || 0);

      group.totalBasic += basic;
      group.totalBonuses += bonuses;
      group.totalDeductions += deductions;
      group.totalLoans += loans;
      group.totalNet += net;
      if (p.status !== "paid") {
        group.unpaidNet += net;
      }
      group.records.push({ payroll: p, employee: emp });
    });

    Object.values(byCurrency).forEach((group) => {
      const curr = group.currency;
      const rate = group.rate;
      const lines: typeof group.journalLines = [];

      if (hasAccrualEntry) {
        // If accrual was already posted, disbursement debits Salaries Payable (employee by employee) and credits Treasury
        group.records.forEach(({ payroll, employee }) => {
          const net = Number(payroll.net_salary || 0);
          if (net <= 0) return;
          lines.push({
            account_code: payableAcc,
            account_name: `${payableAccName} - ${employee?.name || "موظف"}`,
            debit: net,
            credit: 0,
            currency: curr,
            rate,
            description: `صرف صافي راتب شهر ${month} للموظف: ${employee?.name || ""} (${employee?.job_title || ""})`,
          });
        });
        if (group.totalNet > 0) {
          lines.push({
            account_code: treasuryAccCode,
            account_name: treasuryAccName,
            debit: 0,
            credit: group.totalNet,
            currency: curr,
            rate,
            description: `إجمالي المنصرف نقداً لرواتب شهر ${month} من ${treasuryAccName}`,
          });
        }
      } else {
        // Full direct disbursement journal entry (Debits Salary Expense per employee, Credits Loans, Deductions, and Treasury Net)
        group.records.forEach(({ payroll, employee }) => {
          const gross = Number(payroll.basic_salary || 0) + Number(payroll.bonuses || 0);
          if (gross <= 0) return;
          lines.push({
            account_code: expenseAcc,
            account_name: `${expenseAccName} (${employee?.name || "موظف"})`,
            debit: gross,
            credit: 0,
            currency: curr,
            rate,
            description: `راتب شهر ${month} للموظف: ${employee?.name || ""} (${employee?.job_title || ""})`,
          });
        });

        if (group.totalLoans > 0) {
          lines.push({
            account_code: loanAcc,
            account_name: loanAccName,
            debit: 0,
            credit: group.totalLoans,
            currency: curr,
            rate,
            description: `استقطاع أقساط سلف الموظفين من مسير رواتب شهر ${month}`,
          });
        }

        if (group.totalDeductions > 0) {
          lines.push({
            account_code: expenseAcc,
            account_name: `${expenseAccName} (خصومات حضور وغياب)`,
            debit: 0,
            credit: group.totalDeductions,
            currency: curr,
            rate,
            description: `خصومات الغياب والتأخير لمسير رواتب شهر ${month}`,
          });
        }

        if (group.totalNet > 0) {
          lines.push({
            account_code: treasuryAccCode,
            account_name: treasuryAccName,
            debit: 0,
            credit: group.totalNet,
            currency: curr,
            rate,
            description: `صرف صافي رواتب ومستحقات الموظفين لشهر ${month} من ${treasuryAccName}`,
          });
        }
      }

      group.journalLines = lines;
    });

    return {
      month,
      treasury: targetTreasury,
      treasuryAccCode,
      treasuryAccName,
      hasAccrualEntry,
      totalEmployees: monthPayrolls.length,
      unpaidCount: monthPayrolls.filter((p) => p.status !== "paid").length,
      paidCount: monthPayrolls.filter((p) => p.status === "paid").length,
      groupsByCurrency: byCurrency,
    };
  }

  approvePayrollDisbursementJournal(monthStr: string, treasuryId: string) {
    const preview = this.buildPayrollDisbursementPreview(monthStr, treasuryId);
    const targetTreasury =
      (this.state.treasuries || []).find((t) => t.id === treasuryId && !t.deleted) ||
      preview.treasury;

    if (!targetTreasury) {
      throw new Error("يرجى اختيار خزينة أو حساب بنكي صالح لصرف المرتبات");
    }

    const todayStr = new Date().toISOString().split("T")[0];
    const createdEntries: any[] = [];

    for (const [curr, group] of Object.entries(preview.groupsByCurrency)) {
      if (!group.journalLines || group.journalLines.length < 2) continue;

      const customId = `PAYROLL-DISBURSE-${preview.month}-${curr}`;
      // Remove previous draft/duplicate of same disbursement id if re-approving
      this.state.journalEntries = (this.state.journalEntries || []).filter(
        (je) => je.id !== customId,
      );

      const entryDesc = `قيد صرف مرتبات وأجور الموظفين لشهر ${preview.month} (${curr}) - خزينة: ${targetTreasury.name_ar}`;
      const ref = `PAY-DISB-${preview.month}`;

      const entry = this.addJournalEntry(
        entryDesc,
        group.journalLines,
        ref,
        curr,
        todayStr,
        customId,
      );
      if (entry) createdEntries.push(entry);
    }

    // Also process unpaid individual payroll records (treasury withdrawal + loan repayment + status='paid')
    const unpaidRecords = (this.state.payrolls || []).filter(
      (p) => p.month === preview.month && p.status !== "paid",
    );
    let paidNowCount = 0;
    unpaidRecords.forEach((p) => {
      this.paySalary(p.id, targetTreasury.id);
      paidNowCount++;
    });

    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "HR",
      "اعتماد وترحيل قيود صرف المرتبات",
      `تم اعتماد وترحيل قيود صرف المرتبات لشهر ${preview.month} لعدد ${preview.totalEmployees} موظف من خزينة ${targetTreasury.name_ar}`,
      "TRANSACTION",
    );
    this.notify();

    return {
      entries: createdEntries,
      paidNowCount,
      totalEmployees: preview.totalEmployees,
      treasuryName: targetTreasury.name_ar,
    };
  }
  importOracleBatchData(newAccounts, newJournalEntries) {
    this.state.accounts = newAccounts.map((acc) => ({
      ...acc,
      balance: acc.initial_balance || 0,
    }));
    if (this.state.treasuries && this.state.treasuries.length > 0)
      this.state.treasuries = this.state.treasuries.map((tr) => {
        const matchedAcc = newAccounts.find(
          (acc) =>
            acc.name_ar.includes(tr.name_ar) ||
            tr.name_ar.includes(acc.name_ar) ||
            acc.name_ar.includes("خزينة") ||
            acc.name_ar.includes("صندوق") ||
            acc.name_ar.includes("ارض المول"),
        );
        return {
          ...tr,
          account_code: matchedAcc ? matchedAcc.code : tr.account_code || "101000",
        };
      });
    if (newJournalEntries && newJournalEntries.length > 0)
      this.state.journalEntries = [...newJournalEntries, ...(this.state.journalEntries || [])];
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "استيراد بيانات أوراكل الشاملة",
      `تم استيراد ${newAccounts.length} حساب من أوراكل (عبر المستويات الأربعة) وحذف الحسابات القديمة، مع الاحتفاظ بالخزائن ومطابقة أكوادها حسب شجرة الحسابات المرسلة، واستيراد ${newJournalEntries.length} قيد وحركة مالية بنجاح.`,
      "IMPORT",
    );
  }
  generateNextMallShopSerial(existingShops = this.state?.mallShops || []): string {
    const usedSerials = new Set<string>();
    let maxNum = 0;
    for (const s of existingShops) {
      if (s?.serial_number) {
        const sn = String(s.serial_number).trim().toUpperCase();
        usedSerials.add(sn);
        const match = sn.match(/(\d+)$/);
        if (match) {
          const parsedNum = parseInt(match[1], 10);
          if (!Number.isNaN(parsedNum) && parsedNum > maxNum) {
            maxNum = parsedNum;
          }
        }
      }
    }
    let nextCandidate = Math.max(maxNum + 1, existingShops.length + 1);
    while (usedSerials.has(formatMallShopSerial(nextCandidate))) {
      nextCandidate++;
    }
    return formatMallShopSerial(nextCandidate);
  }

  addMallShop(shop) {
    const existingShops: MallShop[] = Array.isArray(this.state.mallShops)
      ? this.state.mallShops
      : [];
    const normalizedShopNumber = String(shop?.shop_number || "").trim();
    const existingDuplicate = existingShops.find(
      (s) =>
        String(s.shop_number || "")
          .trim()
          .toUpperCase() === normalizedShopNumber.toUpperCase() && normalizedShopNumber !== "",
    );
    if (existingDuplicate) {
      this.updateMallShop(existingDuplicate.id, shop);
      return existingDuplicate;
    }

    const serialNumber =
      shop?.serial_number &&
      String(shop.serial_number).trim() &&
      !existingShops.some(
        (s) =>
          String(s.serial_number || "")
            .trim()
            .toUpperCase() === String(shop.serial_number).trim().toUpperCase(),
      )
        ? String(shop.serial_number).trim()
        : this.generateNextMallShopSerial(existingShops);

    const locationOverride = Boolean(shop?.location_override);
    const locationZone =
      locationOverride && shop?.location_zone
        ? shop.location_zone
        : detectMallShopLocationFromNumber(normalizedShopNumber);

    const newShop: MallShop = {
      ...shop,
      id: shop?.id || "shop-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      shop_number: normalizedShopNumber || shop?.shop_number || "",
      serial_number: serialNumber,
      construction_status: shop?.construction_status || "finished",
      location_zone: locationZone,
      location_override: locationOverride,
      custom_fields: shop?.custom_fields ? { ...shop.custom_fields } : {},
    };
    this.state.mallShops = [...existingShops, newShop];
    this.syncMallAccountsWithChartOfAccounts();
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة محلات المول",
      `تم إضافة المحل ${newShop.name_ar} (رقم ${newShop.shop_number} - مسلسل ${newShop.serial_number}) بنجاح`,
      "CREATE",
    );
    this.notify();
    return newShop;
  }
  getShopDescriptionString(shopId: string): string {
    if (!shopId) return "";
    const shop = (this.state.mallShops || []).find(
      (s) => s.id === shopId || s.shop_number === shopId,
    );
    if (!shop) return `محل رقم (${shopId})`;
    const shopNum = shop.shop_number || shopId;
    const shopName = shop.name_ar ? ` - ${shop.name_ar}` : "";
    const tenant = shop.tenant_name ? ` (المستأجر: ${shop.tenant_name})` : "";
    return `محل رقم [${shopNum}${shopName}]${tenant}`;
  }

  enrichJournalEntriesWithDetails() {
    if (!this.state.journalEntries || this.state.journalEntries.length === 0) return;

    this.state.journalEntries.forEach((je) => {
      // 1. Mall rental payments
      const isMallPayment =
        je.description?.includes("إيجار") ||
        je.lines?.some((l) => l.account_code === "401000" && l.description?.includes("إيجار")) ||
        (je.reference && je.reference.startsWith("REC-"));

      if (isMallPayment) {
        let payment = (this.state.mallPayments || []).find(
          (p) => p.receipt_number && p.receipt_number === je.reference,
        );

        if (!payment) {
          const entryAmount = je.lines?.find((l) => (l.debit || 0) > 0 || (l.credit || 0) > 0);
          const amtVal = Math.abs(entryAmount?.debit || entryAmount?.credit || 0);
          if (amtVal > 0) {
            payment = (this.state.mallPayments || []).find(
              (p) => Math.abs(p.amount_paid) === amtVal,
            );
          }
        }

        let shopId = payment?.shop_id;

        if (!shopId && je.description) {
          const shopObj = (this.state.mallShops || []).find(
            (s) =>
              je.description.includes(s.shop_number) ||
              (s.name_ar && je.description.includes(s.name_ar)) ||
              (s.tenant_name && je.description.includes(s.tenant_name)),
          );
          if (shopObj) shopId = shopObj.id;
        }

        if (!shopId && (this.state.mallShops || []).length > 0) {
          shopId = this.state.mallShops[0].id;
        }

        if (shopId) {
          const shopStr = this.getShopDescriptionString(shopId);
          const monthYearStr =
            payment?.month && payment?.year ? ` (شهر ${payment.month}/${payment.year})` : "";
          const isRefund = je.description?.includes("رد") || (payment && payment.amount_paid < 0);

          if (
            !je.description?.includes("محل رقم") ||
            je.description === "تحصيل دفعة إيجار للمحل" ||
            je.description.includes("تحصيل دفعة إيجار للمحل")
          ) {
            je.description = isRefund
              ? `رد مقدم/دفعة إيجار - ${shopStr}${monthYearStr}`
              : `تحصيل دفعة إيجار - ${shopStr}${monthYearStr}`;
          }

          je.lines?.forEach((line) => {
            if (
              !line.description ||
              line.description === "تحصيل دفعة إيجار للمحل" ||
              !line.description.includes("محل رقم")
            ) {
              if (line.account_code === "401000") {
                line.description = isRefund
                  ? `تسوية وتخفيض إيراد إيجار - ${shopStr}`
                  : `إثبات إيراد إيجار - ${shopStr}${monthYearStr}`;
              } else {
                line.description = isRefund
                  ? `رد دفعة إيجار من الخزينة لـ ${shopStr}`
                  : `تحصيل إيجار بالخزينة من ${shopStr}`;
              }
            }
          });
        }
      }

      // 2. Contracts
      if (je.reference?.startsWith("CNTR-") || je.description?.includes("تأمين ومقدم عقد")) {
        let shopObj = (this.state.mallShops || []).find((s) =>
          je.description?.includes(s.shop_number),
        );
        if (!shopObj && (this.state.mallShops || []).length > 0) shopObj = this.state.mallShops[0];
        if (shopObj) {
          const shopStr = this.getShopDescriptionString(shopObj.id);
          je.description = `تحصيل تأمين ومقدم عقد إيجار - ${shopStr}`;
          je.lines?.forEach((line) => {
            if (line.account_code === "201100")
              line.description = `أمانة تأمين عقد إيجار - ${shopStr}`;
            else if (line.account_code === "201200")
              line.description = `مقدم عقد إيجار محصل - ${shopStr}`;
            else line.description = `تحصيل تأمين ومقدم إيجار بالخزينة من ${shopStr}`;
          });
        }
      }

      // 3. Terminations
      if (je.reference?.startsWith("TERM-") || je.description?.includes("فسخ عقد إيجار")) {
        const shopNum = je.reference?.replace("TERM-", "");
        let shopObj = (this.state.mallShops || []).find((s) => s.shop_number === shopNum);
        if (!shopObj && (this.state.mallShops || []).length > 0) shopObj = this.state.mallShops[0];
        if (shopObj) {
          const shopStr = this.getShopDescriptionString(shopObj.id);
          je.description = `فسخ عقد إيجار ${shopStr} وتسوية التأمين والمقدم`;
          je.lines?.forEach((line) => {
            if (line.account_code === "201100")
              line.description = `تسوية أمانة تأمين عقد - ${shopStr}`;
            else line.description = `تسوية وصرف مبالغ فسخ العقد - ${shopStr}`;
          });
        }
      }
    });
  }

  ensureMallAdvanceRentLiabilityAccount(): string {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    const code = "201200";
    if (!this.state.accounts.some((a) => a.code === code)) {
      this.state.accounts.push({
        id: `acc-mall-adv-${code}`,
        code,
        name_ar: "دفعات مقدمة من المستأجرين (إيجار مقدم)",
        name_en: "Tenant Advance Rent Payments (Unearned Revenue)",
        type: "liability",
        category: "current_liabilities",
        parent_code: "21000",
        level: 4,
        balance: 0,
        initial_balance: 0,
        currency: "USD",
        status: "active",
      });
    }
    return code;
  }

  ensureMallRentRevenueAccount(): string {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    const ensureNode = (def: {
      id: string;
      code: string;
      name_ar: string;
      name_en: string;
      type: "asset" | "liability" | "equity" | "revenue" | "expense";
      category: string;
      parent_code?: string;
      level: number;
    }) => {
      this.clearEntityDeletion("accounts", def.code);
      const existing = this.state.accounts.find((a) => a.code === def.code);
      if (existing) {
        existing.status = "active";
        existing.level = def.level;
        if (
          def.parent_code &&
          (!existing.parent_code || existing.parent_code === "43010000")
        ) {
          existing.parent_code = def.parent_code;
        }
        return existing;
      }
      const created = {
        id: def.id,
        code: def.code,
        name_ar: def.name_ar,
        name_en: def.name_en,
        type: def.type,
        category: def.category,
        parent_code: def.parent_code,
        level: def.level,
        balance: 0,
        initial_balance: 0,
        currency: "USD",
        status: "active",
        system_binding: "none",
      };
      this.state.accounts.push(created);
      return created;
    };

    ensureNode({
      id: "acc-rev-4",
      code: "4",
      name_ar: "الايرادات",
      name_en: "Revenues",
      type: "revenue",
      category: "revenues",
      level: 1,
    });
    ensureNode({
      id: "acc-rev-410",
      code: "410",
      name_ar: "ايرادات المول",
      name_en: "Mall Revenues",
      type: "revenue",
      category: "revenues",
      parent_code: "4",
      level: 2,
    });
    ensureNode({
      id: "acc-rev-41020",
      code: "41020",
      name_ar: "ايرادات النشاط",
      name_en: "Activity Revenues",
      type: "revenue",
      category: "revenues",
      parent_code: "410",
      level: 3,
    });
    ensureNode({
      id: "acc-rev-41020100",
      code: "41020100",
      name_ar: "ايرادات تاجير محلات المول",
      name_en: "Mall Shops Rental Revenue",
      type: "revenue",
      category: "revenues",
      parent_code: "41020",
      level: 4,
    });
    ensureNode({
      id: "acc-rev-430",
      code: "430",
      name_ar: "ايرادات سنترال بوب",
      name_en: "Central Bob Revenues",
      type: "revenue",
      category: "revenues",
      parent_code: "4",
      level: 2,
    });
    ensureNode({
      id: "acc-rev-43010",
      code: "43010",
      name_ar: "إيرادات تأجير محلات المول",
      name_en: "Mall Shop Rental Revenues",
      type: "revenue",
      category: "revenues",
      parent_code: "430",
      level: 3,
    });
    ensureNode({
      id: "acc-mall-rev-43010100",
      code: "43010100",
      name_ar: "إيراد إيجارات المول",
      name_en: "Mall Rental Revenue",
      type: "revenue",
      category: "revenues",
      parent_code: "43010",
      level: 4,
    });
    ensureNode({
      id: "acc-rev-43020",
      code: "43020",
      name_ar: "ايرادات نشاط",
      name_en: "Activity Revenues",
      type: "revenue",
      category: "revenues",
      parent_code: "430",
      level: 3,
    });
    ensureNode({
      id: "acc-rev-43020100",
      code: "43020100",
      name_ar: "ايرادات محلات السنترال بوب",
      name_en: "Central Bob Shops Revenue",
      type: "revenue",
      category: "revenues",
      parent_code: "43020",
      level: 4,
    });
    return "43010100";
  }

  syncMallAccountsWithChartOfAccounts(): { restoredCount: number; updatedCount: number } {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    let restoredCount = 0;
    let updatedCount = 0;
    let accountTypeReclassified = false;

    this.ensureMallRentRevenueAccount();

    const ensureHierarchyAccount = (def: {
      code: string;
      name_ar: string;
      name_en: string;
      type: "asset" | "liability" | "equity" | "revenue" | "expense";
      level: number;
      parent_code?: string;
    }) => {
      this.clearEntityDeletion("accounts", def.code);
      const existing = this.state.accounts.find((a) => a.code === def.code);
      if (!existing) {
        this.state.accounts.push({
          id: `acc-${def.code}`,
          code: def.code,
          name_ar: def.name_ar,
          name_en: def.name_en,
          type: def.type,
          category: def.type === "liability" ? "current_liabilities" : "current_assets",
          parent_code: def.parent_code,
          level: def.level,
          balance: 0,
          initial_balance: 0,
          currency: "USD",
          status: "active",
          system_binding: "none",
        });
        restoredCount++;
      } else {
        let changed = false;
        if (existing.status !== "active") {
          existing.status = "active";
          changed = true;
        }
        if (existing.level !== def.level) {
          existing.level = def.level;
          changed = true;
        }
        if (def.parent_code && !existing.parent_code) {
          existing.parent_code = def.parent_code;
          changed = true;
        }
        if (changed) updatedCount++;
      }
    };

    ensureHierarchyAccount({
      code: "1",
      name_ar: "الأصول",
      name_en: "Assets",
      type: "asset",
      level: 1,
    });
    ensureHierarchyAccount({
      code: "140",
      name_ar: "عملاء",
      name_en: "Customers",
      type: "asset",
      level: 2,
      parent_code: "1",
    });
    ensureHierarchyAccount({
      code: "14010",
      name_ar: "عملاء المول",
      name_en: "Mall Customers",
      type: "asset",
      level: 3,
      parent_code: "140",
    });
    ensureHierarchyAccount({
      code: "14030",
      name_ar: "عملاء محلات سنترال بوب والمول",
      name_en: "Central Bob & Mall Shop Tenants",
      type: "asset",
      level: 3,
      parent_code: "140",
    });
    ensureHierarchyAccount({
      code: "2",
      name_ar: "المطاليب وحقوق الملكية والالتزامات",
      name_en: "Liabilities & Equity",
      type: "liability",
      level: 1,
    });
    ensureHierarchyAccount({
      code: "250",
      name_ar: "ارصدة دائنة اخري",
      name_en: "Other Credit Balances",
      type: "liability",
      level: 2,
      parent_code: "2",
    });
    ensureHierarchyAccount({
      code: "25030",
      name_ar: "دائنون متنوعة",
      name_en: "Sundry Creditors",
      type: "liability",
      level: 3,
      parent_code: "250",
    });

    const shops: MallShop[] = Array.isArray(this.state.mallShops) ? this.state.mallShops : [];
    const shopsByAccount = new Map<string, MallShop[]>();
    for (const shop of shops) {
      const code = String(shop?.account_number || "").trim();
      if (!code || code === "-") continue;
      const list = shopsByAccount.get(code) || [];
      list.push(shop);
      shopsByAccount.set(code, list);
    }

    for (const [accCode, matchedShops] of shopsByAccount.entries()) {
      this.clearEntityDeletion("accounts", accCode);
      const oracleAcc = ORACLE_MIGRATION_ACCOUNTS.find((a) => a.code === accCode);
      const inferredParent =
        oracleAcc?.parent_code ||
        (accCode.startsWith("14030")
          ? "14030"
          : accCode.startsWith("14010")
            ? "14010"
            : accCode.startsWith("25030")
              ? "25030"
              : accCode.length >= 5
                ? accCode.slice(0, 5)
                : "14010");
      const isMallReceivableAccount = inferredParent === "14010" || inferredParent === "14030";
      const inferredType = isMallReceivableAccount
        ? "asset"
        : oracleAcc?.type || (accCode.startsWith("2") ? "liability" : "asset");

      if (!this.state.accounts.some((a) => a.code === inferredParent)) {
        const l2Code = inferredParent.slice(0, 3);
        ensureHierarchyAccount({
          code: inferredParent,
          name_ar: inferredParent === "14030" ? "عملاء محلات سنترال بوب والمول" : `حسابات فرعية ${inferredParent}`,
          name_en: `Sub-accounts ${inferredParent}`,
          type: inferredType,
          level: 3,
          parent_code: this.state.accounts.some((a) => a.code === l2Code) ? l2Code : "140",
        });
      }

      const primary = matchedShops[0];
      const shopNums = matchedShops
        .map((s) => String(s.shop_number || "").trim())
        .filter(Boolean)
        .join(" & ");
      const tenantPart =
        primary?.tenant_name && primary.tenant_name !== "-"
          ? primary.tenant_name
          : primary?.name_ar || "مستأجر";
      const composedName =
        oracleAcc?.name_ar ||
        `${primary?.name_ar || tenantPart}${shopNums ? ` - ${shopNums}` : ""}`;

      const existing = this.state.accounts.find((a) => a.code === accCode);
      if (!existing) {
        this.state.accounts.push({
          id: `acc-mall-${accCode}`,
          code: accCode,
          name_ar: composedName,
          name_en: oracleAcc?.name_en || composedName,
          type: inferredType,
          category: inferredType === "liability" ? "current_liabilities" : "current_assets",
          parent_code: inferredParent,
          level: 4,
          balance: 0,
          initial_balance: 0,
          currency: "USD",
          status: "active",
          system_binding: "none",
        });
        restoredCount++;
      } else {
        let changed = false;
        if (existing.status !== "active") {
          existing.status = "active";
          changed = true;
        }
        if (Number(existing.level) !== 4) {
          existing.level = 4;
          changed = true;
        }
        if (!existing.parent_code || !this.state.accounts.some((a) => a.code === existing.parent_code)) {
          existing.parent_code = inferredParent;
          changed = true;
        }
        if (isMallReceivableAccount && existing.type !== "asset") {
          existing.type = "asset";
          existing.category = "current_assets";
          accountTypeReclassified = true;
          changed = true;
        } else if (isMallReceivableAccount && existing.category !== "current_assets") {
          existing.category = "current_assets";
          changed = true;
        }
        if (changed) updatedCount++;
      }
    }

    if (accountTypeReclassified) {
      // Recalculate the historical ledger with the correct receivable debit/credit direction.
      // Journal rows and amounts are left untouched.
      this.recalculateAccountBalances();
    }

    return { restoredCount, updatedCount };
  }

  private resolveMallShopForVoucher(voucher: Partial<Voucher> | null | undefined): MallShop | undefined {
    if (!voucher) return undefined;
    const shops: MallShop[] = Array.isArray(this.state.mallShops) ? this.state.mallShops : [];
    if (shops.length === 0) return undefined;

    if (voucher.mall_shop_id) {
      const byId = shops.find((s) => s.id === voucher.mall_shop_id);
      if (byId) return byId;
    }

    const accCode = String(voucher.account_code || "").trim();
    if (!accCode) return undefined;

    const matchingByAcc = shops.filter(
      (s) => String(s.account_number || "").trim() === accCode,
    );
    if (matchingByAcc.length === 0) return undefined;
    if (matchingByAcc.length === 1) return matchingByAcc[0];

    const haystack = `${voucher.beneficiary || ""} ${voucher.description || ""}`.toLowerCase();
    const narrowed = matchingByAcc.find((s) => {
      const num = String(s.shop_number || "").trim().toLowerCase();
      return num && haystack.includes(num);
    });
    return narrowed || matchingByAcc[0];
  }

  private syncVoucherWithMallPayments(voucher: Voucher | undefined) {
    if (!voucher?.id) return;
    const currentPayments: MallRentalPayment[] = Array.isArray(this.state.mallPayments)
      ? [...this.state.mallPayments]
      : [];

    const filteredPayments = currentPayments.filter((p) => p.voucher_id !== voucher.id);

    if (voucher.deleted || voucher.reverted || voucher.type !== "receipt") {
      if (filteredPayments.length !== currentPayments.length) {
        this.state.mallPayments = filteredPayments;
      }
      return;
    }

    const shop = this.resolveMallShopForVoucher(voucher);
    if (!shop) {
      if (filteredPayments.length !== currentPayments.length) {
        this.state.mallPayments = filteredPayments;
      }
      return;
    }

    const rawPaid =
      voucher.paid_amount !== undefined
        ? Number(voucher.paid_amount)
        : Number(voucher.amount || 0);
    if (rawPaid <= 0) {
      this.state.mallPayments = filteredPayments;
      return;
    }

    const vDate = voucher.created_at ? new Date(voucher.created_at) : new Date();
    const year = Number(voucher.mall_rent_year) || vDate.getFullYear();
    const month = Number(voucher.mall_rent_month) || vDate.getMonth() + 1;
    const curr = String(voucher.currency || "USD").toUpperCase();
    const rate =
      voucher.exchange_rate && Number(voucher.exchange_rate) > 0
        ? Number(voucher.exchange_rate)
        : this.getExchangeRate(curr);
    const paidUsd = curr === "USD" ? Number(rawPaid.toFixed(2)) : Number((rawPaid / rate).toFixed(2));
    const due = Number(shop.monthly_rent || 0);

    const existingMonthPaid = filteredPayments
      .filter((p) => p.shop_id === shop.id && p.year === year && p.month === month)
      .reduce((sum, p) => sum + Number(p.amount_paid || 0), 0);
    const combinedPaid = Number((existingMonthPaid + paidUsd).toFixed(2));
    const nextStatus: "paid" | "partial" | "unpaid" =
      due > 0 ? (combinedPaid >= due ? "paid" : combinedPaid > 0 ? "partial" : "unpaid") : "paid";

    const refLabel = voucher.reference_number || voucher.id.substring(4, 9);
    const newPayment: MallRentalPayment = {
      id: `pay-vch-${voucher.id}`,
      shop_id: shop.id,
      customer_id: shop.customer_id,
      year,
      month,
      amount_due: due,
      amount_paid: paidUsd,
      status: nextStatus,
      payment_date: (voucher.created_at || new Date().toISOString()).split("T")[0],
      payment_method: voucher.payment_method || "cash",
      receipt_number: refLabel,
      voucher_id: voucher.id,
      voucher_reference: voucher.reference_number,
      currency: curr,
      amount_usd: paidUsd,
      notes: `تحصيل إيجار عبر سند قبض #${refLabel}${voucher.description ? ` - ${voucher.description}` : ""}`,
    };

    filteredPayments.push(newPayment);
    this.state.mallPayments = filteredPayments;
  }

  ensureEventsRevenueAccount(): string {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    const existing = this.state.accounts.find((a) => a.code === "43020400");
    if (existing) return existing.code;
    this.state.accounts.push({
      id: "acc-events-rev-43020400",
      code: "43020400",
      name_ar: "إيرادات الإيفنتات والحفلات",
      name_en: "Events & Parties Revenue",
      type: "revenue",
      category: "revenues",
      parent_code: "43020",
      level: 4,
      balance: 0,
      initial_balance: 0,
      currency: "USD",
      status: "active",
    });
    return "43020400";
  }

  ensureMallTenantReceivableAccount(): string {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    const existing = this.state.accounts.find((a) => a.code === "120100");
    if (existing) return existing.code;
    this.state.accounts.push({
      id: "acc-mall-rec-120100",
      code: "120100",
      name_ar: "ذمم مدينة - مستأجري المحلات",
      name_en: "Mall Tenants Receivable",
      type: "asset",
      category: "current_assets",
      parent_code: "120000",
      level: 4,
      balance: 0,
      initial_balance: 0,
      currency: "USD",
      status: "active",
    });
    return "120100";
  }

  createMallContract(shopId, updates, _treasuryId?) {
    // Preserve contract-record metadata including free fit-out grace period & advance balance tracking.
    // Does not mutate treasuries or journals unless recordMallAdvanceReceipt / syncMallAdvanceRentAccruals are invoked.
    const enrichedUpdates = { ...updates };
    if (updates?.contract) {
      const c = updates.contract;
      const graceDays = Math.max(0, Math.floor(Number(c.grace_period_days) || 0));
      const rentStartDate =
        c.rent_start_date || computeRentStartDate(c.start_date, graceDays);
      const advanceAmount = Math.max(0, Number(c.advance_payment) || 0);
      const existingShop = (this.state.mallShops || []).find((s) => s.id === shopId);
      const existingPeriods = Array.isArray(c.accrued_rent_periods)
        ? c.accrued_rent_periods
        : Array.isArray(existingShop?.contract?.accrued_rent_periods)
          ? existingShop.contract.accrued_rent_periods
          : [];
      const alreadyDeductedTotal = existingPeriods.reduce(
        (sum, p) => sum + Number(p.deducted_from_advance || 0),
        0,
      );
      const computedRemaining =
        c.advance_payment_remaining !== undefined
          ? Math.max(0, Number(c.advance_payment_remaining) || 0)
          : Math.max(0, Math.round((advanceAmount - alreadyDeductedTotal) * 100) / 100);

      enrichedUpdates.contract = {
        ...c,
        grace_period_days: graceDays,
        rent_start_date: rentStartDate,
        advance_payment: advanceAmount,
        advance_payment_remaining: computedRemaining,
        auto_deduct_advance:
          c.auto_deduct_advance !== undefined
            ? Boolean(c.auto_deduct_advance)
            : advanceAmount > 0 || graceDays > 0,
        accrued_rent_periods: existingPeriods,
      };
    }

    this.updateMallShop(shopId, enrichedUpdates);
    this.logAction(
      "ADMIN",
      "حفظ عقد إيجار محل",
      `تم حفظ/تجديد عقد المحل رقم ${shopId}`,
      "CREATE",
    );
  }

  recordMallAdvanceReceipt(
    shopId: string,
    amount: number,
    currency: string,
    treasuryId: string,
    receiptDate?: string,
  ) {
    const cleanAmount = Math.max(0, Number(amount) || 0);
    if (cleanAmount <= 0 || !treasuryId) return null;

    const shop = (this.state.mallShops || []).find((s) => s.id === shopId);
    if (!shop || !shop.contract) return null;
    if (shop.contract.advance_journal_entry_id) {
      const existingJe = (this.state.journalEntries || []).find(
        (je) => je.id === shop.contract.advance_journal_entry_id,
      );
      if (existingJe) return existingJe;
    }

    const treasury = (this.state.treasuries || []).find((t) => t.id === treasuryId);
    if (!treasury) return null;

    const curr = String(currency || shop.contract.currency || treasury.currency || "USD").toUpperCase();
    const rate = this.getExchangeRate(curr);
    const treasuryAccountCode =
      treasury.account_code ||
      (treasury.type === "bank"
        ? "102000"
        : treasury.branch_id === "branch-2"
          ? "101001"
          : "101000");
    const advanceLiabilityCode = this.ensureMallAdvanceRentLiabilityAccount();
    const shopStr = this.getShopDescriptionString(shop.id);
    const dateStr =
      receiptDate ||
      shop.contract.agreement_date ||
      shop.contract.start_date ||
      new Date().toISOString().split("T")[0];
    const ref = `MALL-ADV-RCPT-${shop.shop_number}-${dateStr.replace(/-/g, "")}`;
    const desc = `تحصيل مقدم إيجار عقد - ${shopStr} (${cleanAmount.toLocaleString()} ${curr})`;

    const lines = [
      {
        account_code: treasuryAccountCode,
        debit: cleanAmount,
        credit: 0,
        currency: curr,
        rate,
        description: `توريد مقدم إيجار لخزينة ${treasury.name_ar} - ${shopStr}`,
      },
      {
        account_code: advanceLiabilityCode,
        debit: 0,
        credit: cleanAmount,
        currency: curr,
        rate,
        description: `إثبات دفعة إيجار مقدمة للمستأجر - ${shopStr}`,
      },
    ];

    const je = this.addJournalEntry(desc, lines, ref, curr, dateStr);
    this.addTreasuryTransaction(
      treasury.id,
      "deposit",
      cleanAmount,
      curr,
      desc,
      ref,
      treasury.type === "bank" ? "bank_transfer" : "cash",
      null,
      true,
    );

    if (je) {
      this.state.mallShops = (this.state.mallShops || []).map((s) =>
        s.id === shop.id && s.contract
          ? {
              ...s,
              contract: {
                ...s.contract,
                advance_treasury_id: treasury.id,
                advance_journal_entry_id: je.id,
              },
            }
          : s,
      );
      this.saveState();
      this.notify();
    }
    return je;
  }

  /**
   * Automatically accrues monthly mall rent starting strictly AFTER the free grace period
   * (`rent_start_date = start_date + grace_period_days`), deducting each due month from
   * `advance_payment_remaining` and creating balanced General Ledger journal entries idempotently.
   */
  syncMallAdvanceRentAccruals(asOfDate?: Date | string) {
    const shops: MallShop[] = Array.isArray(this.state.mallShops) ? this.state.mallShops : [];
    const advanceLiabilityCode = this.ensureMallAdvanceRentLiabilityAccount();
    const revenueCode = this.ensureMallRentRevenueAccount();
    const receivableCode = this.ensureMallTenantReceivableAccount();

    let processedCount = 0;
    let totalDeductedFromAdvance = 0;
    let totalReceivableAccrued = 0;
    const createdJournalIds: string[] = [];
    let mutated = false;

    const updatedShops = shops.map((shop) => {
      if (shop.status !== "rented" || !shop.contract) return shop;
      const monthlyRent = Number(shop.monthly_rent || 0);
      if (monthlyRent <= 0) return shop;

      const c = shop.contract;
      const graceDays = Math.max(0, Math.floor(Number(c.grace_period_days) || 0));
      const hasAdvanceOrGrace =
        Boolean(c.auto_deduct_advance) ||
        Number(c.advance_payment || 0) > 0 ||
        graceDays > 0;
      if (!hasAdvanceOrGrace) return shop;

      const rentStartDate = c.rent_start_date || computeRentStartDate(c.start_date, graceDays);
      const duePeriods = getDueMonthlyRentPeriods(rentStartDate, c.end_date, asOfDate);
      if (duePeriods.length === 0) return shop;

      const existingPeriods = Array.isArray(c.accrued_rent_periods)
        ? [...c.accrued_rent_periods]
        : [];
      let advanceRemaining =
        c.advance_payment_remaining !== undefined
          ? Math.max(0, Number(c.advance_payment_remaining) || 0)
          : Math.max(0, Number(c.advance_payment || 0));

      const curr = String(c.currency || "USD").toUpperCase();
      const rate = this.getExchangeRate(curr);
      const shopStr = this.getShopDescriptionString(shop.id);
      let shopMutated = false;

      for (const period of duePeriods) {
        if (existingPeriods.some((p) => p.period_key === period.period_key)) {
          continue;
        }

        const deterministicRef = `MALL-ADV-RENT-${shop.shop_number}-${period.period_key}`;
        const existingJe = (this.state.journalEntries || []).find(
          (je) => je.reference === deterministicRef,
        );
        if (existingJe) {
          existingPeriods.push({
            period_key: period.period_key,
            year: period.year,
            month: period.month,
            start_date: period.start_date,
            end_date: period.end_date,
            amount: monthlyRent,
            deducted_from_advance: 0,
            remaining_due: 0,
            currency: curr,
            journal_entry_id: existingJe.id,
            journal_reference: deterministicRef,
            created_at: existingJe.created_at || new Date().toISOString(),
          });
          shopMutated = true;
          continue;
        }

        const deducted = Math.min(monthlyRent, Math.max(0, advanceRemaining));
        const roundedDeducted = Math.round(deducted * 100) / 100;
        const remainingDue = Math.max(
          0,
          Math.round((monthlyRent - roundedDeducted) * 100) / 100,
        );
        advanceRemaining = Math.max(
          0,
          Math.round((advanceRemaining - roundedDeducted) * 100) / 100,
        );

        const lines: any[] = [];
        if (roundedDeducted > 0) {
          lines.push({
            account_code: advanceLiabilityCode,
            debit: roundedDeducted,
            credit: 0,
            currency: curr,
            rate,
            description: `خصم إيجار شهر ${period.month}/${period.year} تلقائياً من الدفعة المقدمة - ${shopStr}`,
          });
        }
        if (remainingDue > 0) {
          lines.push({
            account_code: receivableCode,
            debit: remainingDue,
            credit: 0,
            currency: curr,
            rate,
            description: `استحقاق متبقي إيجار شهر ${period.month}/${period.year} - ${shopStr}`,
          });
        }
        lines.push({
          account_code: revenueCode,
          debit: 0,
          credit: monthlyRent,
          currency: curr,
          rate,
          description: `إثبات إيراد إيجار شهر ${period.month}/${period.year} (بعد فترة السماح) - ${shopStr}`,
        });

        const entryDesc =
          roundedDeducted > 0
            ? `استحقاق وخصم إيجار شهر ${period.month}/${period.year} من المقدم تلقائياً - ${shopStr}`
            : `استحقاق إيجار شهر ${period.month}/${period.year} (بعد انتهاء فترة السماح) - ${shopStr}`;

        const customId = `JE-${deterministicRef}-${curr}`;
        const je = this.addJournalEntry(
          entryDesc,
          lines,
          deterministicRef,
          curr,
          period.start_date,
          customId,
        );

        // Upsert corresponding MallRentalPayment record without double-posting another journal
        const paymentId = `pay-adv-${shop.id}-${period.year}-${period.month}`;
        const paymentNotes =
          roundedDeducted > 0
            ? `خصم تلقائي من المقدم (${roundedDeducted.toLocaleString()} ${curr}) - المتبقي من المقدم: ${advanceRemaining.toLocaleString()} ${curr} | مرجع القيد: ${deterministicRef}`
            : `استحقاق إيجار تلقائي بعد فترة السماح (${graceDays} يوم) - غير مسدد | مرجع القيد: ${deterministicRef}`;

        const paymentRecord: MallRentalPayment = {
          id: paymentId,
          shop_id: shop.id,
          year: period.year,
          month: period.month,
          amount_due: monthlyRent,
          amount_paid: roundedDeducted,
          status:
            roundedDeducted >= monthlyRent
              ? "paid"
              : roundedDeducted > 0
                ? "partial"
                : "unpaid",
          payment_date: period.start_date,
          payment_method: roundedDeducted > 0 ? "advance_deduction" : "accrual",
          receipt_number: `ADV-${shop.shop_number}-${period.period_key.replace("-", "")}`,
          notes: paymentNotes,
        };

        const paymentsList = Array.isArray(this.state.mallPayments)
          ? [...this.state.mallPayments]
          : [];
        const existingPayIdx = paymentsList.findIndex(
          (p) =>
            p.shop_id === shop.id && p.year === period.year && p.month === period.month,
        );
        if (existingPayIdx >= 0) {
          // Only update if not already manually paid in full
          if (paymentsList[existingPayIdx].status !== "paid") {
            paymentsList[existingPayIdx] = {
              ...paymentsList[existingPayIdx],
              ...paymentRecord,
              id: paymentsList[existingPayIdx].id || paymentId,
            };
          }
        } else {
          paymentsList.push(paymentRecord);
        }
        this.state.mallPayments = paymentsList;

        existingPeriods.push({
          period_key: period.period_key,
          year: period.year,
          month: period.month,
          start_date: period.start_date,
          end_date: period.end_date,
          amount: monthlyRent,
          deducted_from_advance: roundedDeducted,
          remaining_due: remainingDue,
          currency: curr,
          journal_entry_id: je?.id,
          journal_reference: deterministicRef,
          payment_id: paymentId,
          created_at: new Date().toISOString(),
        });

        processedCount++;
        totalDeductedFromAdvance += roundedDeducted;
        totalReceivableAccrued += remainingDue;
        if (je?.id) createdJournalIds.push(je.id);
        shopMutated = true;
      }

      if (!shopMutated) return shop;
      mutated = true;
      return {
        ...shop,
        contract: {
          ...c,
          grace_period_days: graceDays,
          rent_start_date: rentStartDate,
          advance_payment_remaining: advanceRemaining,
          accrued_rent_periods: existingPeriods,
        },
        updated_at: new Date().toISOString(),
      };
    });

    if (mutated) {
      this.state.mallShops = updatedShops;
      this.saveState();
      if (processedCount > 0) {
        this.logAction(
          "ADMIN",
          "استحقاق وخصم إيجارات تلقائي من المقدم",
          `تم استحقاق ${processedCount} فترة إيجارية تلقائياً بعد فترة السماح (مخصوم من المقدم: ${totalDeductedFromAdvance.toLocaleString()})`,
          "TRANSACTION",
        );
      }
      this.notify();
    }

    return {
      processedCount,
      totalDeductedFromAdvance,
      totalReceivableAccrued,
      createdJournalIds,
    };
  }
  updateMallShop(id, updates) {
    const currentShops: MallShop[] = Array.isArray(this.state.mallShops)
      ? this.state.mallShops
      : [];
    const targetShop = currentShops.find((s) => s.id === id);
    if (!targetShop) return;

    // Prevent duplicate shop_number collisions with a different shop
    let nextShopNumber =
      updates.shop_number !== undefined ? String(updates.shop_number).trim() : targetShop.shop_number;
    if (nextShopNumber) {
      const conflictingShop = currentShops.find(
        (s) =>
          s.id !== id &&
          String(s.shop_number || "")
            .trim()
            .toUpperCase() === nextShopNumber.toUpperCase(),
      );
      if (conflictingShop) {
        // Keep original shop_number to prevent duplicates
        nextShopNumber = targetShop.shop_number;
      }
    }

    // Preserve permanent serial_number (never overwrite once assigned)
    const permanentSerial =
      targetShop.serial_number && String(targetShop.serial_number).trim()
        ? targetShop.serial_number
        : this.generateNextMallShopSerial(currentShops);

    const nextLocationOverride =
      updates.location_override !== undefined
        ? Boolean(updates.location_override)
        : Boolean(targetShop.location_override);

    const nextLocationZone = nextLocationOverride
      ? updates.location_zone ||
        targetShop.location_zone ||
        detectMallShopLocationFromNumber(nextShopNumber)
      : detectMallShopLocationFromNumber(nextShopNumber);

    const nextConstructionStatus =
      updates.construction_status || targetShop.construction_status || "finished";

    const nextCustomFields =
      updates.custom_fields !== undefined
        ? { ...(targetShop.custom_fields || {}), ...(updates.custom_fields || {}) }
        : { ...(targetShop.custom_fields || {}) };

    this.state.mallShops = currentShops.map((s) =>
      s.id === id
        ? {
            ...s,
            ...updates,
            shop_number: nextShopNumber,
            serial_number: permanentSerial,
            construction_status: nextConstructionStatus,
            location_zone: nextLocationZone,
            location_override: nextLocationOverride,
            custom_fields: nextCustomFields,
            updated_at: new Date().toISOString(),
          }
        : s,
    );
    this.syncMallAccountsWithChartOfAccounts();
    this.saveState();
    this.logAction("ADMIN", "تعديل بيانات المحل", `تم تحديث بيانات المحل رقم ${id}`, "UPDATE");
    this.notify();
  }

  getMallCustomFields(includeArchived: boolean = false): MallCustomFieldDefinition[] {
    const list: MallCustomFieldDefinition[] = Array.isArray(this.state.mallCustomFieldDefinitions)
      ? this.state.mallCustomFieldDefinitions
      : DEFAULT_MALL_CUSTOM_FIELDS;
    return [...list]
      .filter((f) => (includeArchived ? true : !f.archived))
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  addMallCustomField(
    field: Partial<MallCustomFieldDefinition> & {
      name_ar: string;
      type: MallCustomFieldDefinition["type"];
    },
  ): MallCustomFieldDefinition {
    const existing: MallCustomFieldDefinition[] = Array.isArray(
      this.state.mallCustomFieldDefinitions,
    )
      ? [...this.state.mallCustomFieldDefinitions]
      : [...DEFAULT_MALL_CUSTOM_FIELDS];
    const maxOrder = existing.reduce((max, f) => Math.max(max, Number(f.order || 0)), 0);
    const id = field.id || "cf-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    const rawKey =
      field.key && String(field.key).trim()
        ? String(field.key)
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_]/g, "_")
        : `custom_${Date.now()}`;
    const uniqueKey = existing.some((f) => f.key === rawKey) ? `${rawKey}_${existing.length + 1}` : rawKey;

    const newField: MallCustomFieldDefinition = {
      id,
      key: uniqueKey,
      name_ar: String(field.name_ar || "").trim() || "حقل مخصص",
      name_en: field.name_en ? String(field.name_en).trim() : undefined,
      type: field.type || "text",
      options:
        field.type === "dropdown" || field.type === "multiple_choice"
          ? Array.isArray(field.options)
            ? field.options.map((o) => String(o).trim()).filter(Boolean)
            : []
          : undefined,
      enabled: field.enabled !== undefined ? Boolean(field.enabled) : true,
      archived: Boolean(field.archived),
      order: field.order !== undefined ? Number(field.order) : maxOrder + 1,
      required: Boolean(field.required),
    };

    this.state.mallCustomFieldDefinitions = [...existing, newField];
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة حقل مخصص للمحلات",
      `تم إضافة الحقل المخصص (${newField.name_ar}) من نوع (${newField.type})`,
      "CREATE",
    );
    this.notify();
    return newField;
  }

  updateMallCustomField(id: string, updates: Partial<MallCustomFieldDefinition>) {
    const existing: MallCustomFieldDefinition[] = Array.isArray(
      this.state.mallCustomFieldDefinitions,
    )
      ? [...this.state.mallCustomFieldDefinitions]
      : [...DEFAULT_MALL_CUSTOM_FIELDS];

    this.state.mallCustomFieldDefinitions = existing.map((f) => {
      if (f.id !== id) return f;
      const nextType = updates.type || f.type;
      const nextOptions =
        nextType === "dropdown" || nextType === "multiple_choice"
          ? updates.options !== undefined
            ? updates.options.map((o) => String(o).trim()).filter(Boolean)
            : f.options || []
          : undefined;
      return {
        ...f,
        ...updates,
        id: f.id,
        key: f.key,
        type: nextType,
        options: nextOptions,
      };
    });
    this.saveState();
    this.logAction("ADMIN", "تعديل حقل مخصص للمحلات", `تم تحديث إعدادات الحقل (${id})`, "UPDATE");
    this.notify();
  }

  reorderMallCustomFields(orderedIds: string[]) {
    const existing: MallCustomFieldDefinition[] = Array.isArray(
      this.state.mallCustomFieldDefinitions,
    )
      ? [...this.state.mallCustomFieldDefinitions]
      : [...DEFAULT_MALL_CUSTOM_FIELDS];
    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx + 1));
    let fallbackIdx = orderedIds.length + 1;
    this.state.mallCustomFieldDefinitions = existing
      .map((f) => ({
        ...f,
        order: orderMap.has(f.id) ? orderMap.get(f.id)! : fallbackIdx++,
      }))
      .sort((a, b) => a.order - b.order);
    this.saveState();
    this.notify();
  }

  moveMallCustomField(id: string, direction: "up" | "down") {
    const sorted = this.getMallCustomFields(true);
    const index = sorted.findIndex((f) => f.id === id);
    if (index < 0) return;
    const swapIndex = direction === "up" ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= sorted.length) return;
    const next = [...sorted];
    const temp = next[index];
    next[index] = next[swapIndex];
    next[swapIndex] = temp;
    this.reorderMallCustomFields(next.map((f) => f.id));
  }

  toggleMallCustomFieldEnabled(id: string, enabled?: boolean) {
    const existing = this.getMallCustomFields(true);
    const target = existing.find((f) => f.id === id);
    if (!target) return;
    const nextEnabled = enabled !== undefined ? Boolean(enabled) : !target.enabled;
    this.updateMallCustomField(id, { enabled: nextEnabled });
  }

  archiveMallCustomField(id: string, archived: boolean = true) {
    this.updateMallCustomField(id, {
      archived,
      enabled: archived ? false : true,
    });
  }
  deleteMallShop(id) {
    this.recordEntityDeletion("mallShops", id);
    (this.state.mallPayments || []).forEach((p) => {
      if (p.shop_id === id && p.id) {
        this.recordEntityDeletion("mallPayments", p.id);
      }
    });
    this.state.mallShops = (this.state.mallShops || []).filter((s) => s.id !== id);
    this.state.mallPayments = (this.state.mallPayments || []).filter((p) => p.shop_id !== id);
    this.saveState();
    this.logAction("ADMIN", "حذف محل من المول", `تم حذف المحل وسجل مدفوعاته`, "DELETE");
  }
  recordMallPayment(payment, treasuryId) {
    const linkedShop = (this.state.mallShops || []).find((shop) => shop.id === payment.shop_id);
    const linkedCustomerId = String(linkedShop?.customer_id || payment.customer_id || "").trim();
    const linkedCustomer = (this.state.parkCustomers || []).find(
      (customer) => customer.id === linkedCustomerId,
    );
    const paymentWithCustomer = {
      ...payment,
      ...(linkedCustomerId ? { customer_id: linkedCustomerId } : {}),
      ...(linkedCustomer?.account_code
        ? { customer_account_code: linkedCustomer.account_code }
        : {}),
    };
    const existingIndex = (this.state.mallPayments || []).findIndex(
      (p) =>
        !p.voucher_id &&
        p.shop_id === paymentWithCustomer.shop_id &&
        p.year === paymentWithCustomer.year &&
        p.month === paymentWithCustomer.month,
    );
    if (existingIndex >= 0)
      this.state.mallPayments[existingIndex] = {
        ...this.state.mallPayments[existingIndex],
        ...paymentWithCustomer,
      };
    else {
      const newPayment = {
        ...paymentWithCustomer,
        id: "pay-" + Date.now() + "-" + Math.random().toString(36).substr(2, 4),
      };
      this.state.mallPayments = [...(this.state.mallPayments || []), newPayment];
    }

    const shopStr = this.getShopDescriptionString(payment.shop_id);
    const monthYearStr = `شهر ${payment.month}/${payment.year}`;
    const notesStr = payment.notes ? ` - ملاحظات: ${payment.notes}` : "";

    this.saveState();
    this.logAction(
      "ADMIN",
      "تسجيل دفعة إيجار",
      `تم تسجيل دفعة إيجار لـ ${shopStr} لـ ${monthYearStr} بقيمة ${payment.amount_paid}`,
      "TRANSACTION",
    );
    if (treasuryId && payment.amount_paid !== 0) {
      const treasury = this.state.treasuries.find((t) => t.id === treasuryId);
      if (treasury) {
        const treasuryAccountCode =
          treasury.account_code ||
          (treasury.type === "bank"
            ? "102000"
            : treasury.branch_id === "branch-2"
              ? "101001"
              : "101000");
        const isRefund = payment.amount_paid < 0;
        const absAmount = Math.abs(payment.amount_paid);
        const curr = (payment.currency || treasury.currency || "USD").toUpperCase();
        const rate = this.getExchangeRate(curr);

        const entryDesc = isRefund
          ? `رد مقدم/دفعة إيجار - ${shopStr} (${monthYearStr})${notesStr}`
          : `تحصيل دفعة إيجار - ${shopStr} (${monthYearStr})${notesStr}`;

        const lines = [
          {
            account_code: treasuryAccountCode,
            debit: isRefund ? 0 : absAmount,
            credit: isRefund ? absAmount : 0,
            currency: curr,
            rate: rate,
            description: isRefund
              ? `رد دفعة إيجار من خزينة ${treasury.name_ar} لـ ${shopStr}`
              : `تحصيل إيجار بخزينة ${treasury.name_ar} من ${shopStr}`,
          },
          {
            account_code: this.ensureMallRentRevenueAccount(),
            debit: isRefund ? absAmount : 0,
            credit: isRefund ? 0 : absAmount,
            currency: curr,
            rate: rate,
            description: isRefund
              ? `تسوية وتخفيض إيراد إيجار - ${shopStr}`
              : `إثبات إيراد إيجار - ${shopStr} عن ${monthYearStr}`,
          },
        ];
        const mallPayRef = payment.receipt_number || `REC-${Date.now()}`;
        this.addJournalEntry(
          entryDesc,
          lines,
          mallPayRef,
          curr,
          payment.payment_date || /* @__PURE__ */ new Date().toISOString().split("T")[0],
        );
        // skipJournal=true because the authoritative journal entry was just posted above
        this.addTreasuryTransaction(
          treasuryId,
          isRefund ? "withdrawal" : "sales",
          absAmount,
          curr,
          entryDesc,
          mallPayRef,
          payment.payment_method === "cash" ? "cash" : "bank_transfer",
          null,
          true,
        );
      }
    }
  }
  deleteMallPayment(id) {
    this.recordEntityDeletion("mallPayments", id);
    this.state.mallPayments = (this.state.mallPayments || []).filter((p) => p.id !== id);
    this.saveState();
    this.logAction("ADMIN", "حذف دفعة إيجار", `تم حذف دفعة الإيجار رقم ${id}`, "DELETE");
  }
  addMallGardenRevenue(rev) {
    const newRev = {
      ...rev,
      id: "rev-" + Date.now(),
    };
    this.state.mallGardenRevenues = [...(this.state.mallGardenRevenues || []), newRev];
    this.saveState();
    this.logAction("ADMIN", "إضافة إيراد حديقة", `تم إضافة إيراد بقيمة ${newRev.amount}`, "CREATE");

    if (rev.treasury_id && rev.amount > 0) {
      const treasury = (this.state.treasuries || []).find((t) => t.id === rev.treasury_id);
      if (treasury) {
        const curr = (treasury.currency || "USD").toUpperCase();
        const treasuryAccountCode = this.resolveTreasuryAccountCode(treasury, curr);
        const rate = this.getExchangeRate(curr);

        let revAccountCode = "401000"; // default sales revenue
        if (rev.category === "garden_ticket")
          revAccountCode = "401000"; // Can use a more specific revenue account if available
        else if (rev.category === "parking") revAccountCode = "401000";
        else revAccountCode = "401000";

        const entryDesc = `تحصيل إيراد حديقة - ${rev.description}`;

        const lines = [
          {
            account_code: treasuryAccountCode,
            debit: rev.amount,
            credit: 0,
            currency: curr,
            rate: rate,
            description: entryDesc,
          },
          {
            account_code: revAccountCode,
            debit: 0,
            credit: rev.amount,
            currency: curr,
            rate: rate,
            description: entryDesc,
          },
        ];

        const gardenRevRef = rev.receipt_number || `REC-G-${Date.now()}`;
        this.addJournalEntry(
          entryDesc,
          lines,
          gardenRevRef,
          curr,
          rev.date || new Date().toISOString().split("T")[0],
        );

        // skipJournal=true because the authoritative journal entry was just posted above
        this.addTreasuryTransaction(
          rev.treasury_id,
          "sales",
          rev.amount,
          curr,
          entryDesc,
          gardenRevRef,
          "cash",
          null,
          true,
        );
      }
    }
  }
  deleteMallGardenRevenue(id) {
    this.recordEntityDeletion("mallGardenRevenues", id);
    this.state.mallGardenRevenues = (this.state.mallGardenRevenues || []).filter(
      (r) => r.id !== id,
    );
    this.saveState();
    this.logAction("ADMIN", "حذف إيراد حديقة", `تم حذف الإيراد رقم ${id}`, "DELETE");
  }
  addMallGardenExpense(exp) {
    const newExp = {
      ...exp,
      id: "exp-" + Date.now(),
    };
    this.state.mallGardenExpenses = [...(this.state.mallGardenExpenses || []), newExp];
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة مصروف مول/حديقة",
      `تم إضافة مصروف ${newExp.title} بقيمة ${newExp.amount}`,
      "CREATE",
    );

    if (exp.treasury_id && exp.amount > 0) {
      const treasury = (this.state.treasuries || []).find((t) => t.id === exp.treasury_id);
      if (treasury) {
        const curr = (treasury.currency || "USD").toUpperCase();
        const treasuryAccountCode = this.resolveTreasuryAccountCode(treasury, curr);
        const rate = this.getExchangeRate(curr);

        const expAccountCode = "502000"; // generic expense for salary or 503000 for maintenance. Let's use 502000 as default placeholder, since it's just generic.

        const entryDesc = `دفع مصروف حديقة/مول - ${exp.title} - ${exp.paid_to || ""}`;

        const lines = [
          {
            account_code: expAccountCode,
            debit: exp.amount,
            credit: 0,
            currency: curr,
            rate: rate,
            description: entryDesc,
          },
          {
            account_code: treasuryAccountCode,
            debit: 0,
            credit: exp.amount,
            currency: curr,
            rate: rate,
            description: entryDesc,
          },
        ];

        const gardenExpRef = `EXP-G-${Date.now()}`;
        this.addJournalEntry(
          entryDesc,
          lines,
          gardenExpRef,
          curr,
          exp.date || new Date().toISOString().split("T")[0],
        );

        // skipJournal=true because the authoritative journal entry was just posted above
        this.addTreasuryTransaction(
          exp.treasury_id,
          "expense",
          exp.amount,
          curr,
          entryDesc,
          gardenExpRef,
          "cash",
          null,
          true,
        );
      }
    }
  }
  deleteMallGardenExpense(id) {
    this.recordEntityDeletion("mallGardenExpenses", id);
    this.state.mallGardenExpenses = (this.state.mallGardenExpenses || []).filter(
      (e) => e.id !== id,
    );
    this.saveState();
    this.logAction("ADMIN", "حذف مصروف", `تم حذف المصروف رقم ${id}`, "DELETE");
  }
  syncMallShops(logAndNotify: boolean = true): MallShopsSyncReport {
    const currentShops: MallShop[] = Array.isArray(this.state?.mallShops)
      ? [...this.state.mallShops]
      : [];
    const previousCount = currentShops.length;

    // Also inspect localStorage directly in case a user session had saved additional shops
    let persistedShops: MallShop[] = [];
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem("erp_store_state");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.mallShops)) {
            persistedShops = parsed.mallShops;
          }
        }
      } catch {
        /* ignore parse error */
      }
    }

    const payments: MallRentalPayment[] = Array.isArray(this.state?.mallPayments)
      ? this.state.mallPayments
      : [];
    const archive = Array.isArray(this.state?.mallTerminatedContractsArchive)
      ? this.state.mallTerminatedContractsArchive
      : [];

    const referencedShopIds = new Set<string>();
    payments.forEach((p) => {
      if (p?.shop_id) referencedShopIds.add(p.shop_id);
    });
    archive.forEach((a) => {
      if (a?.shop_id) referencedShopIds.add(a.shop_id);
    });

    const addedShops: string[] = [];
    const recoveredFromOracle: string[] = [];
    const recoveredFromArchiveOrPayments: string[] = [];
    const updatedShops: string[] = [];
    const duplicatesResolved: string[] = [];

    // Map by normalized uppercase shop_number
    const byShopNumber = new Map<string, MallShop>();
    // Map duplicate old IDs -> surviving ID so payments/archives never lose their link
    const idRedirectMap = new Map<string, string>();

    const mergeTwoShops = (primary: MallShop, secondary: MallShop): MallShop => {
      // Decide which ID to keep: prefer the one referenced by payments/archive, else primary.id
      const keepId =
        referencedShopIds.has(secondary.id) && !referencedShopIds.has(primary.id)
          ? secondary.id
          : primary.id || secondary.id;
      const droppedId = keepId === primary.id ? secondary.id : primary.id;
      if (droppedId && droppedId !== keepId) {
        idRedirectMap.set(droppedId, keepId);
      }

      const hasContractInPrimary = Boolean(primary.contract);
      const hasContractInSecondary = Boolean(secondary.contract);
      const mergedContract = hasContractInPrimary
        ? primary.contract
        : hasContractInSecondary
          ? secondary.contract
          : undefined;

      const mergedStatus =
        primary.status === "rented" || primary.status === "maintenance"
          ? primary.status
          : secondary.status === "rented" || secondary.status === "maintenance"
            ? secondary.status
            : primary.status || secondary.status || "vacant";

      const mergedTenant =
        primary.tenant_name && primary.tenant_name !== "-"
          ? primary.tenant_name
          : secondary.tenant_name || primary.tenant_name || "-";

      const mergedPhone =
        primary.phone && primary.phone !== "-"
          ? primary.phone
          : secondary.phone || primary.phone || "-";

      const mergedRent =
        Number(primary.monthly_rent || 0) > 0
          ? Number(primary.monthly_rent)
          : Number(secondary.monthly_rent || primary.monthly_rent || 0);

      const mergedLocationOverride = Boolean(
        primary.location_override ?? secondary.location_override,
      );
      const mergedLocationZone = mergedLocationOverride
        ? primary.location_zone ||
          secondary.location_zone ||
          detectMallShopLocationFromNumber(primary.shop_number)
        : detectMallShopLocationFromNumber(primary.shop_number);

      return {
        ...secondary,
        ...primary,
        id: keepId,
        shop_number: String(primary.shop_number || secondary.shop_number).trim(),
        serial_number: primary.serial_number || secondary.serial_number,
        name_ar: primary.name_ar || secondary.name_ar,
        account_number: primary.account_number || secondary.account_number,
        customer_id: primary.customer_id || secondary.customer_id,
        tenant_name: mergedTenant,
        phone: mergedPhone,
        monthly_rent: mergedRent,
        status: mergedStatus,
        space_sqm: primary.space_sqm ?? secondary.space_sqm,
        notes: primary.notes || secondary.notes,
        contract: mergedContract,
        construction_status:
          primary.construction_status || secondary.construction_status || "finished",
        location_zone: mergedLocationZone,
        location_override: mergedLocationOverride,
        custom_fields: {
          ...(secondary.custom_fields || {}),
          ...(primary.custom_fields || {}),
        },
      };
    };

    // 1. Seed from current runtime shops (highest priority for user modifications & contracts)
    for (const shop of currentShops) {
      if (!shop || !shop.shop_number) continue;
      const key = String(shop.shop_number).trim().toUpperCase();
      if (!key) continue;
      if (byShopNumber.has(key)) {
        const existing = byShopNumber.get(key)!;
        byShopNumber.set(key, mergeTwoShops(existing, shop));
        duplicatesResolved.push(key);
      } else {
        byShopNumber.set(key, { ...shop });
      }
    }

    // 2. Reconcile any extra shops from localStorage if not already present
    for (const shop of persistedShops) {
      if (!shop || !shop.shop_number) continue;
      const key = String(shop.shop_number).trim().toUpperCase();
      if (!key) continue;
      if (byShopNumber.has(key)) {
        const existing = byShopNumber.get(key)!;
        byShopNumber.set(key, mergeTwoShops(existing, shop));
      } else {
        byShopNumber.set(key, { ...shop });
        addedShops.push(shop.shop_number);
      }
    }

    // 3. Reconcile all 51 canonical shops from DEFAULT_MALL_SHOPS (includes the 9 recovered Oracle F1-F8 & R1 shops)
    const oracleRecoveredSet = new Set(["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "R1"]);
    for (const defShop of DEFAULT_MALL_SHOPS) {
      const key = String(defShop.shop_number).trim().toUpperCase();
      if (byShopNumber.has(key)) {
        const existing = byShopNumber.get(key)!;
        const merged = mergeTwoShops(existing, defShop);
        if (
          !existing.serial_number ||
          !existing.construction_status ||
          !existing.location_zone
        ) {
          updatedShops.push(defShop.shop_number);
        }
        byShopNumber.set(key, merged);
      } else {
        byShopNumber.set(key, { ...defShop });
        addedShops.push(defShop.shop_number);
        if (oracleRecoveredSet.has(key)) {
          recoveredFromOracle.push(defShop.shop_number);
        }
      }
    }

    // 4. Recover any shop referenced in mallTerminatedContractsArchive that isn't in byShopNumber
    for (const term of archive) {
      const termShopNum = String(term?.shop_number || "").trim();
      if (!termShopNum) continue;
      const key = termShopNum.toUpperCase();
      if (!byShopNumber.has(key)) {
        const recoveredShop: MallShop = {
          id: term.shop_id || `shop-${termShopNum.toLowerCase()}`,
          shop_number: termShopNum,
          name_ar: term.shop_name || `وحدة تجارية ${termShopNum}`,
          account_number: `14010-${termShopNum}`,
          tenant_name: "-",
          phone: "-",
          monthly_rent: Number(term.monthly_rent || 0),
          status: "vacant",
          notes: "تم استرجاع بيانات الوحدة من أرشيف العقود المنتهية",
          construction_status: "finished",
          location_zone: detectMallShopLocationFromNumber(termShopNum),
          location_override: false,
          custom_fields: {},
        };
        byShopNumber.set(key, recoveredShop);
        addedShops.push(termShopNum);
        recoveredFromArchiveOrPayments.push(termShopNum);
      }
    }

    // 5. Repoint any payment or archive record whose shop_id was deduplicated
    if (idRedirectMap.size > 0) {
      if (Array.isArray(this.state.mallPayments)) {
        this.state.mallPayments = this.state.mallPayments.map((p) =>
          idRedirectMap.has(p.shop_id) ? { ...p, shop_id: idRedirectMap.get(p.shop_id)! } : p,
        );
      }
      if (Array.isArray(this.state.mallTerminatedContractsArchive)) {
        this.state.mallTerminatedContractsArchive =
          this.state.mallTerminatedContractsArchive.map((a) =>
            idRedirectMap.has(a.shop_id) ? { ...a, shop_id: idRedirectMap.get(a.shop_id)! } : a,
          );
      }
    }

    // 6. Order canonical shops cleanly (by default order first, then any custom added shops) and assign permanent unique serial numbers
    const defaultOrderIndex = new Map<string, number>();
    DEFAULT_MALL_SHOPS.forEach((s, i) =>
      defaultOrderIndex.set(String(s.shop_number).trim().toUpperCase(), i),
    );

    const unifiedList = Array.from(byShopNumber.values()).sort((a, b) => {
      const keyA = String(a.shop_number).trim().toUpperCase();
      const keyB = String(b.shop_number).trim().toUpperCase();
      const idxA = defaultOrderIndex.has(keyA) ? defaultOrderIndex.get(keyA)! : 9999;
      const idxB = defaultOrderIndex.has(keyB) ? defaultOrderIndex.get(keyB)! : 9999;
      if (idxA !== idxB) return idxA - idxB;
      return keyA.localeCompare(keyB, undefined, { numeric: true });
    });

    const usedSerials = new Set<string>();
    let serialCounter = 1;
    const finalizedShops: MallShop[] = unifiedList.map((shop, idx) => {
      const normalized = normalizeMallShopRecord(shop, idx + 1);
      let candidateSerial = normalized.serial_number || formatMallShopSerial(idx + 1);
      if (usedSerials.has(candidateSerial.toUpperCase())) {
        while (usedSerials.has(formatMallShopSerial(serialCounter).toUpperCase())) {
          serialCounter++;
        }
        candidateSerial = formatMallShopSerial(serialCounter);
        duplicatesResolved.push(`SERIAL:${shop.shop_number}`);
      }
      usedSerials.add(candidateSerial.toUpperCase());
      return {
        ...normalized,
        serial_number: candidateSerial,
      };
    });

    this.state.mallShops = finalizedShops;
    this.syncMallAccountsWithChartOfAccounts();
    if (
      !Array.isArray(this.state.mallCustomFieldDefinitions) ||
      this.state.mallCustomFieldDefinitions.length === 0
    ) {
      this.state.mallCustomFieldDefinitions = [...DEFAULT_MALL_CUSTOM_FIELDS];
    }

    const preservedContractsCount = finalizedShops.filter((s) => Boolean(s.contract)).length;
    const preservedPaymentsCount = Array.isArray(this.state.mallPayments)
      ? this.state.mallPayments.length
      : 0;

    const report: MallShopsSyncReport = {
      timestamp: new Date().toISOString(),
      previousCount,
      finalCount: finalizedShops.length,
      addedShops,
      recoveredFromOracle,
      recoveredFromArchiveOrPayments,
      updatedShops,
      duplicatesResolved,
      preservedContractsCount,
      preservedPaymentsCount,
      discrepancies: ORACLE_MALL_COMPOUND_ACCOUNTS,
    };

    this.state.lastMallSyncReport = report;

    if (logAndNotify) {
      this.saveState();
      this.logAction(
        "ADMIN",
        "مزامنة وتوحيد بيانات محلات المول",
        `تمت المزامنة الآمنة للمحلات: العدد النهائي ${report.finalCount} محل (تم استرجاع ${report.addedShops.length} محل، وحل ${report.duplicatesResolved.length} تعارض) مع الحفاظ الكامل على العقود والمدفوعات.`,
        "UPDATE",
      );
      this.notify();
    }

    return report;
  }

  resetMallData() {
    // Safe non-destructive synchronization (never wipes contracts, payments, or garden records)
    return this.syncMallShops(true);
  }
  terminateMallContract(record, _treasuryId?) {
    // Terminating a mall contract ONLY updates the contract archive and shop occupancy status.
    // It must NEVER automatically generate financial transactions, journal entries, or alter balances.
    const termRecord = {
      ...record,
      id: "term-" + Date.now(),
    };
    this.state.mallTerminatedContractsArchive = [
      termRecord,
      ...(this.state.mallTerminatedContractsArchive || []),
    ];
    const shop = (this.state.mallShops || []).find((s) => s.id === record.shop_id);
    if (shop) {
      shop.status = "vacant";
      shop.tenant_name = "";
      shop.phone = "";
      shop.contract = void 0;
    }
    this.saveState();
    this.logAction(
      "ADMIN",
      "فسخ عقد إيجار محل",
      `تم فسخ عقد المحل #${record.shop_number} وأرشفة العقد كسجل مستقل بدون قيود مالية تلقائية`,
      "UPDATE",
    );
  }

  postMallRentAccrualJournal(monthStr?: string) {
    const month = monthStr || new Date().toISOString().slice(0, 7);

    // 1. Check if accrual entry already exists for this month
    const existingEntry = (this.state.journalEntries || []).find(
      (je) =>
        je.reference === `MALL-RENT-ACCRUAL-${month}` ||
        je.reference?.startsWith(`MALL-RENT-ACCRUAL-${month}`) ||
        je.description?.includes(`قيد استحقاق إيجارات المحلات لشهر (${month})`) ||
        je.description?.includes(`قيد استحقاق إيجارات المحلات - شهر (${month})`) ||
        je.description?.includes(`استحقاق إيجار المحلات لشهر ${month}`) ||
        je.description?.includes(`MALL-RENT-ACCRUAL-${month}`),
    );

    if (existingEntry) {
      return {
        success: false,
        alreadyGenerated: true,
        message: `تنبيه: تم توليد قيود استحقاق إيجار المحلات لشهر (${month}) مسبقاً! لا يمكن إعادة التوليد لنفس الشهر. (مرجع القيد: ${existingEntry.reference || existingEntry.id})`,
      };
    }

    // 2. Find active rented shops (excluding shops still in free fit-out grace period or already accrued)
    const monthEndCheckDate = `${month}-28`;
    const rentedShops = (this.state.mallShops || []).filter((s) => {
      if (s.status !== "rented" || Number(s.monthly_rent || 0) <= 0) return false;
      if (s.contract) {
        const graceDays = Math.max(0, Math.floor(Number(s.contract.grace_period_days) || 0));
        const rentStart =
          s.contract.rent_start_date || computeRentStartDate(s.contract.start_date, graceDays);
        if (
          graceDays > 0 &&
          (rentStart > monthEndCheckDate ||
            isDateInFreeGracePeriod(s.contract.start_date, graceDays, `${month}-01`))
        ) {
          return false;
        }
        if (
          Array.isArray(s.contract.accrued_rent_periods) &&
          s.contract.accrued_rent_periods.some((p) => p.period_key === month)
        ) {
          return false;
        }
      }
      return true;
    });

    if (rentedShops.length === 0) {
      return {
        success: false,
        alreadyGenerated: false,
        message: `لا توجد محلات مؤجرة مستحقة للإيجار لشهر (${month}) (تم استبعاد المحلات في فترة السماح المجانية أو المستحقة تلقائياً من المقدم).`,
      };
    }

    // Receivable account for Mall Tenants (ذمم مدينة - مستأجري المحلات)
    const receivableAcc =
      this.state.accounts?.find(
        (a) =>
          a.code === "120100" ||
          a.code === "103001" ||
          a.name_ar.includes("مستأجر") ||
          a.name_ar.includes("إيجار"),
      )?.code || "120100";

    if (!this.state.accounts.some((a) => a.code === receivableAcc)) {
      this.state.accounts.push({
        id: `acc-${Date.now()}-120100`,
        code: "120100",
        name_ar: "ذمم مدينة - مستأجري المحلات",
        type: "asset",
        category: "current_assets",
        balance: 0,
        initial_balance: 0,
        status: "active",
        system_binding: "none",
      });
    }

    const revenueAcc = "401000";

    // Group rented shops by currency
    const shopsByCurrency: Record<string, typeof rentedShops> = {};
    rentedShops.forEach((s) => {
      const curr = (s.contract?.currency || "USD").toUpperCase();
      if (!shopsByCurrency[curr]) shopsByCurrency[curr] = [];
      shopsByCurrency[curr].push(s);
    });

    const targetDate = `${month}-01`;
    const createdEntries: any[] = [];
    let totalGrandRent = 0;

    for (const [curr, shopList] of Object.entries(shopsByCurrency)) {
      const rate = this.getExchangeRate(curr);
      const lines: any[] = [];
      let currTotalRent = 0;

      shopList.forEach((s) => {
        const rentAmt = Number(s.monthly_rent || 0);
        currTotalRent += rentAmt;
        const shopStr = this.getShopDescriptionString(s.id);

        lines.push({
          account_code: receivableAcc,
          debit: rentAmt,
          credit: 0,
          currency: curr,
          rate,
          description: `استحقاق إيجار ${shopStr} عن شهر (${month})`,
        });

        lines.push({
          account_code: revenueAcc,
          debit: 0,
          credit: rentAmt,
          currency: curr,
          rate,
          description: `إثبات إيراد إيجار مستحق لـ ${shopStr} عن شهر (${month})`,
        });
      });

      totalGrandRent += currTotalRent;

      const entryDesc = `قيد استحقاق إيجارات المحلات لشهر (${month}) - عدد المحلات (${shopList.length})`;
      const ref = `MALL-RENT-ACCRUAL-${month}`;
      const customId = `JE-MALL-ACCRUAL-${month}-${curr}`;

      const entry = this.addJournalEntry(entryDesc, lines, ref, curr, targetDate, customId);
      if (entry) createdEntries.push(entry);
    }

    this.saveState();
    this.logAction(
      "ADMIN",
      "توليد قيد استحقاق الإيجارات",
      `تم توليد قيود استحقاق إيجار المحلات لشهر ${month} لعدد ${rentedShops.length} محل بنجاح`,
      "CREATE",
    );

    return {
      success: true,
      alreadyGenerated: false,
      message: `تم توليد قيود استحقاق الإيجار لشهر (${month}) بنجاح لعدد (${rentedShops.length}) محل بقيمة إجمالية $${totalGrandRent.toLocaleString()}`,
      count: rentedShops.length,
      totalRent: totalGrandRent,
      entries: createdEntries,
    };
  }

  // ==========================================
  // PARK TICKETS & POS MANAGEMENT METHODS
  // ==========================================

  getParkTicketItems(): ParkTicketItem[] {
    return this.state.parkTicketItems || DEFAULT_PARK_TICKET_ITEMS;
  }

  addParkTicketItem(item: Partial<ParkTicketItem>) {
    const newItem: ParkTicketItem = {
      id: "park-tkt-" + Date.now(),
      name_ar: item.name_ar || "تذكرة جديدة",
      name_en: item.name_en || "",
      type: item.type || "custom",
      price_usd: Number(item.price_usd) || 5,
      persons_count: Number(item.persons_count) || 1,
      is_active: item.is_active !== undefined ? item.is_active : true,
    };
    this.state.parkTicketItems = [
      ...(this.state.parkTicketItems || DEFAULT_PARK_TICKET_ITEMS),
      newItem,
    ];
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة نوع تذكرة",
      `تم إضافة تذكرة ${newItem.name_ar} بسعر $${newItem.price_usd}`,
      "CREATE",
    );
    return newItem;
  }

  updateParkTicketItem(id: string, updates: Partial<ParkTicketItem>) {
    this.state.parkTicketItems = (this.state.parkTicketItems || DEFAULT_PARK_TICKET_ITEMS).map(
      (t) => (t.id === id ? { ...t, ...updates, updated_at: new Date().toISOString() } : t),
    );
    this.saveState();
    this.logAction("ADMIN", "تحديث تذكرة", `تم تحديث بيانات التذكرة رقم ${id}`, "UPDATE");
  }

  deleteParkTicketItem(id: string) {
    const item = (this.state.parkTicketItems || DEFAULT_PARK_TICKET_ITEMS).find((t) => t.id === id);
    this.recordEntityDeletion("parkTicketItems", id);
    this.state.parkTicketItems = (this.state.parkTicketItems || DEFAULT_PARK_TICKET_ITEMS).filter(
      (t) => t.id !== id,
    );
    this.saveState();
    this.logAction("ADMIN", "حذف نوع تذكرة", `تم حذف التذكرة ${item?.name_ar || id}`, "DELETE");
  }

  private ensureCustomerParentHierarchy() {
    if (!this.state.accounts) this.state.accounts = [];
    const hasLevel1 = this.state.accounts.some((a) => a.code === "1");
    if (!hasLevel1) {
      this.state.accounts.push({
        id: "acc-1",
        code: "1",
        name_ar: "الأصول",
        type: "asset",
        category: "current_assets",
        balance: 0,
        status: "active",
      });
    }
    const hasLevel2 = this.state.accounts.some((a) => a.code === "13");
    if (!hasLevel2) {
      this.state.accounts.push({
        id: "acc-13",
        code: "13",
        name_ar: "الأصول المتداولة",
        type: "asset",
        category: "current_assets",
        parent_code: "1",
        balance: 0,
        status: "active",
      });
    }
    const hasLevel3 = this.state.accounts.some((a) => a.code === "13020");
    if (!hasLevel3) {
      this.state.accounts.push({
        id: "acc-13020",
        code: "13020",
        name_ar: "العملاء والمدينون التجاريون",
        type: "asset",
        category: "current_assets",
        parent_code: "13",
        balance: 0,
        status: "active",
      });
    }
  }

  getNextCustomerAccountCode(): string {
    this.ensureCustomerParentHierarchy();
    const existingCustomerCodes = (this.state.accounts || [])
      .filter(
        (a) =>
          (a.parent_code === "13020" || a.code.startsWith("13020")) &&
          a.code.length >= 6 &&
          /^\d+$/.test(a.code),
      )
      .map((a) => parseInt(a.code, 10))
      .filter((n) => !isNaN(n) && n >= 13020101 && n < 13029999);

    if (existingCustomerCodes.length === 0) {
      return "13020101";
    }
    return String(Math.max(...existingCustomerCodes) + 1);
  }

  getParkCustomers(): ParkCustomer[] {
    const list = this.state.parkCustomers || DEFAULT_PARK_CUSTOMERS;
    let mutated = false;
    this.ensureCustomerParentHierarchy();
    const updated = list.map((c, idx) => {
      const code = c.account_code || String(13020101 + idx);
      const existsInChart = (this.state.accounts || []).some((a) => a.code === code);
      if (!existsInChart) {
        this.state.accounts.push({
          id: "acc-cust-" + code,
          code,
          name_ar: `عميل - ${c.name_ar}`,
          type: "asset",
          category: "current_assets",
          parent_code: "13020",
          balance: 0,
          initial_balance: 0,
          status: "active",
          system_binding: "general",
        });
        mutated = true;
      }
      if (!c.account_code) {
        mutated = true;
        return { ...c, account_code: code };
      }
      return c;
    });
    if (mutated) {
      this.state.parkCustomers = updated;
    }
    return updated;
  }

  getParkTicketTransactions(): ParkTicketTransaction[] {
    return this.state.parkTicketTransactions || [];
  }

  getJournalEntries(): JournalEntry[] {
    return this.state.journalEntries || [];
  }

  canDeleteCustomer(id: string): {
    allowed: boolean;
    reason?: string;
    transactionCount: number;
  } {
    const customers = this.getParkCustomers();
    const cust = customers.find((c) => c.id === id);
    if (!cust) {
      return { allowed: false, reason: "العميل غير موجود", transactionCount: 0 };
    }
    const accCode = String(cust.account_code || "").trim();
    const linkedVouchers = (this.state.vouchers || []).filter(
      (v) =>
        !v.deleted &&
        (v.customer_id === id || (accCode && v.customer_account_code === accCode)),
    ).length;
    const linkedTickets = (this.state.parkTicketTransactions || []).filter(
      (tx) => tx.customer_id === id,
    ).length;
    const linkedJournals = accCode
      ? (this.state.journalEntries || []).filter((je) =>
          (je.lines || []).some((l) => l.account_code === accCode),
        ).length
      : 0;
    const linkedMallShops = (this.state.mallShops || []).filter(
      (shop) => shop.customer_id === id,
    ).length;
    const linkedAcc = accCode
      ? (this.state.accounts || []).find((a) => a.code === accCode)
      : undefined;
    const hasBalance = Math.abs(Number(linkedAcc?.balance || 0)) > 0.001;
    const txCount = linkedVouchers + linkedTickets + linkedJournals + linkedMallShops;

    if (txCount > 0 || hasBalance) {
      const parts: string[] = [];
      if (linkedVouchers > 0) parts.push(`${linkedVouchers} سند مالي`);
      if (linkedTickets > 0) parts.push(`${linkedTickets} فاتورة/تذكرة`);
      if (linkedJournals > 0) parts.push(`${linkedJournals} قيد يومية`);
      if (linkedMallShops > 0) parts.push(`${linkedMallShops} محل مرتبط`);
      if (hasBalance) parts.push(`رصيد قائم (${Number(linkedAcc?.balance || 0).toLocaleString()})`);
      return {
        allowed: false,
        transactionCount: txCount,
        reason: `لا يمكن حذف العميل "${cust.name_ar}" حفاظاً على سلامة الحركات التاريخية لوجود: ${parts.join("، ")}.`,
      };
    }
    return { allowed: true, transactionCount: 0 };
  }

  addParkCustomer(customer: Partial<ParkCustomer>) {
    this.ensureCustomerParentHierarchy();
    const cleanName = (customer.name_ar || "عميل جديد").trim();
    if (!cleanName) throw new Error("يرجى إدخال اسم العميل");
    const code =
      customer.account_code && /^\d+$/.test(customer.account_code.trim())
        ? customer.account_code.trim()
        : this.getNextCustomerAccountCode();
    const openingBal = Number(customer.opening_balance || 0);
    const curr = customer.currency || "USD";

    const existingAcc = (this.state.accounts || []).find((a) => a.code === code);
    if (!existingAcc) {
      this.state.accounts.push({
        id: "acc-cust-" + Date.now(),
        code,
        name_ar: `عميل - ${cleanName}`,
        name_en: `Customer - ${cleanName}`,
        type: "asset",
        level: 4,
        category: "current_assets",
        parent_code: "13020",
        balance: openingBal,
        initial_balance: openingBal,
        currency: curr,
        status: "active",
        system_binding: "general",
      });
    }

    const newCust: ParkCustomer = {
      id: "cust-park-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
      name_ar: cleanName,
      phone: customer.phone || "",
      email: customer.email || "",
      address: customer.address || "",
      company: customer.company || "",
      currency: curr,
      opening_balance: openingBal,
      notes: customer.notes || "",
      account_code: code,
    };
    this.state.parkCustomers = [...this.getParkCustomers(), newCust];
    this.recalculateAccountBalances();
    this.saveState();
    this.logAction(
      "ADMIN",
      "إضافة عميل جديد",
      `تم إضافة العميل ${newCust.name_ar} وربطه بالحساب المحاسبي الفرعي (المستوى 4) رقم #${code}`,
      "CREATE",
    );
    this.notify();
    return newCust;
  }

  addCustomer(
    name_ar: string,
    phone: string = "",
    company: string = "",
    customAccountCode?: string,
    extra?: { email?: string; address?: string; notes?: string; currency?: string; opening_balance?: number },
  ) {
    const customer = this.addParkCustomer({
      name_ar,
      phone,
      company,
      account_code: customAccountCode,
      email: extra?.email,
      address: extra?.address,
      notes: extra?.notes,
      currency: extra?.currency,
      opening_balance: extra?.opening_balance,
    });
    return {
      customer,
      account_code: customer.account_code || "13020101",
    };
  }

  updateCustomer(id: string, updates: Partial<ParkCustomer>) {
    return this.updateParkCustomer(id, updates);
  }

  updateParkCustomer(id: string, updates: Partial<ParkCustomer>) {
    let updatedCust: ParkCustomer | undefined;
    this.state.parkCustomers = this.getParkCustomers().map((c) => {
      if (c.id !== id) return c;
      const next = { ...c, ...updates, updated_at: new Date().toISOString() };
      updatedCust = next;
      if (next.account_code) {
        const acc = (this.state.accounts || []).find((a) => a.code === next.account_code);
        if (acc) {
          if (updates.name_ar) acc.name_ar = `عميل - ${updates.name_ar.trim()}`;
          if (updates.currency) acc.currency = updates.currency;
        }
      }
      return next;
    });
    this.saveState();
    if (updatedCust) {
      this.logAction("ADMIN", "تعديل بيانات عميل", `تم تعديل بيانات العميل: ${updatedCust.name_ar}`, "UPDATE");
    }
    this.notify();
    return updatedCust;
  }

  deleteCustomer(id: string, options?: { throwOnHistory?: boolean }) {
    return this.deleteParkCustomer(id, options);
  }

  deleteParkCustomer(id: string, options?: { throwOnHistory?: boolean }) {
    const check = this.canDeleteCustomer(id);
    if (!check.allowed) {
      if (options?.throwOnHistory) {
        throw new Error(check.reason || "لا يمكن حذف العميل لارتباطه بحركات تاريخية");
      }
      return { success: false, blocked: true, reason: check.reason };
    }
    const existing = this.getParkCustomers().find((c) => c.id === id);
    this.recordEntityDeletion("parkCustomers", id);
    this.state.parkCustomers = this.getParkCustomers().filter((c) => c.id !== id);
    this.saveState();
    if (existing) {
      this.logAction("ADMIN", "حذف عميل", `تم حذف العميل: ${existing.name_ar} (#${id})`, "DELETE");
    }
    this.notify();
    return { success: true, blocked: false };
  }

  ensureParkOperationalTreasuriesList(
    list?: any[],
    treasuriesOverride?: any[],
  ): ParkOperationalTreasury[] {
    const src = Array.isArray(list) ? list : [];
    const activeTreasuries = (treasuriesOverride ?? this.state?.treasuries ?? []).filter(
      (t: any) => t && !t.deleted,
    );
    const activeIds = new Set(activeTreasuries.map((t: any) => t.id));
    const hasTreasuryCatalog = activeTreasuries.length > 0;

    return DEFAULT_PARK_OPERATIONAL_TREASURIES.map((def) => {
      const existing = src.find(
        (x: any) =>
          x &&
          (x.id === def.id ||
            (def.currency === "USD" && x.id === "op-park-usd") ||
            (def.currency === "SSP" && x.id === "op-park-ssp") ||
            (x.payment_method === "cash" &&
              String(x.currency || "").toUpperCase() === def.currency)),
      );
      if (!existing) return { ...def };
      const rawLinkedId = String(existing.linked_real_treasury_id || "").trim();
      const isLinkedActive =
        Boolean(rawLinkedId) && (hasTreasuryCatalog ? activeIds.has(rawLinkedId) : rawLinkedId !== "tr-1");
      return {
        ...def,
        name_ar: def.name_ar,
        linked_real_treasury_id: isLinkedActive ? rawLinkedId : "",
        balance: Number(existing.balance || 0),
        updated_at: existing.updated_at,
      };
    });
  }

  getParkOperationalTreasuries(): ParkOperationalTreasury[] {
    const normalized = this.ensureParkOperationalTreasuriesList(
      this.state.parkOperationalTreasuries,
    );
    const cur = this.state.parkOperationalTreasuries;
    const isSame =
      Array.isArray(cur) &&
      cur.length === normalized.length &&
      normalized.every(
        (n, idx) =>
          cur[idx] &&
          cur[idx].id === n.id &&
          cur[idx].currency === n.currency &&
          cur[idx].name_ar === n.name_ar &&
          String(cur[idx].linked_real_treasury_id || "") === n.linked_real_treasury_id,
      );
    if (!isSame) {
      this.state.parkOperationalTreasuries = normalized;
    }
    return this.state.parkOperationalTreasuries!;
  }

  findBestActiveTreasuryForCurrency(
    currency: "USD" | "SSP",
    department?: "park" | "restaurant",
  ): Treasury | undefined {
    const activeTreasuries = this.getTreasuries();
    const isCompatible = (t: Treasury) =>
      t.currency === currency ||
      t.currency === "MULTI" ||
      (Array.isArray(t.containers) && t.containers.some((c) => c.currency === currency));

    const exact = activeTreasuries.filter((t) => t.currency === currency);
    const exactCash = exact.filter((t) => t.type === "cash");
    const exactMatchByDept = (list: Treasury[]) => {
      if (department === "restaurant") {
        return list.find(
          (t) =>
            Boolean((t as any).linked_to_restaurant) ||
            (t.name_ar || "").includes("المطعم") ||
            (t.name_ar || "").includes("مطعم") ||
            String(t.id).includes("rest"),
        );
      }
      if (department === "park") {
        return list.find(
          (t) =>
            (t.name_ar || "").includes("الحديقة") ||
            (t.name_ar || "").includes("تذاكر") ||
            String(t.id).includes("park"),
        );
      }
      return list.find((t) => (t.name_ar || "").includes("الحديقة") || String(t.id).includes("park"));
    };

    return (
      exactMatchByDept(exactCash) ||
      exactCash[0] ||
      exactMatchByDept(exact) ||
      exact[0] ||
      activeTreasuries.find((t) => t.type === "cash" && isCompatible(t)) ||
      activeTreasuries.find((t) => isCompatible(t))
    );
  }

  syncParkOperationalTreasuriesWithActiveSafes(options?: {
    autoMatch?: boolean;
    forceRematch?: boolean;
    save?: boolean;
  }): ParkOperationalTreasury[] {
    const autoMatch = options?.autoMatch ?? true;
    const forceRematch = options?.forceRematch ?? false;
    const shouldSave = options?.save ?? true;
    const activeTreasuries = this.getTreasuries();
    const normalized = this.ensureParkOperationalTreasuriesList(
      this.state.parkOperationalTreasuries,
    );
    const nowIso = new Date().toISOString();

    const updated = normalized.map((w) => {
      if (w.linked_real_treasury_id && !forceRematch) return w;
      if (!autoMatch && !forceRematch) return w;
      const match = this.findBestActiveTreasuryForCurrency(w.currency, "park");
      if (!match) return w;
      if (w.linked_real_treasury_id && forceRematch) {
        const curSafe = activeTreasuries.find((t) => t.id === w.linked_real_treasury_id);
        if (curSafe && curSafe.currency === w.currency && curSafe.type === "cash") {
          return w;
        }
      }
      return { ...w, linked_real_treasury_id: match.id, updated_at: nowIso };
    });

    this.state.parkOperationalTreasuries = updated;
    if (shouldSave) {
      this.saveState();
      this.logAction(
        "ADMIN",
        "مزامنة محافظ كاشير الحديقة",
        `تمت مزامنة محافظ كاشير الحديقة (${updated.map((w) => `${w.currency}:${w.linked_real_treasury_id || "غير مربوط"}`).join(" | ")})`,
        "UPDATE",
      );
      this.notify();
    }
    return updated;
  }

  areParkOperationalWalletsLinked(): {
    linked: boolean;
    missingCurrencies: Array<"USD" | "SSP">;
    missingWallets: ParkOperationalTreasury[];
  } {
    const wallets = this.getParkOperationalTreasuries();
    const validRealTreasuryIds = new Set(this.getTreasuries().map((t) => t.id));
    const missingWallets = wallets.filter(
      (w) => !w.linked_real_treasury_id || !validRealTreasuryIds.has(w.linked_real_treasury_id),
    );
    return {
      linked: missingWallets.length === 0,
      missingCurrencies: missingWallets.map((w) => w.currency),
      missingWallets,
    };
  }

  updateParkOperationalTreasuryLink(idOrCurrency: string, realTreasuryId: string) {
    const rawKey = String(idOrCurrency || "").trim();
    const normalizedId =
      rawKey === "op-park-usd" || rawKey.toUpperCase() === "USD"
        ? "opt-cash-usd"
        : rawKey === "op-park-ssp" || rawKey.toUpperCase() === "SSP"
          ? "opt-cash-ssp"
          : rawKey;
    const activeIds = new Set(this.getTreasuries().map((t) => t.id));
    const cleanTargetId = String(realTreasuryId || "").trim();
    const validTargetId = cleanTargetId && activeIds.has(cleanTargetId) ? cleanTargetId : "";
    const nowIso = new Date().toISOString();

    const list = this.getParkOperationalTreasuries();
    this.state.parkOperationalTreasuries = list.map((t) =>
      t.id === normalizedId || t.currency === rawKey.toUpperCase()
        ? { ...t, linked_real_treasury_id: validTargetId, updated_at: nowIso }
        : t,
    );
    this.saveState();
    this.logAction(
      "ADMIN",
      "ربط محفظة كاشير الحديقة",
      `تم ربط محفظة الحديقة (${normalizedId}) بالخزينة الحقيقية ${validTargetId || "غير محدد"}`,
      "UPDATE",
    );
    this.notify();
  }

  generateUniqueParkShiftNumber(): string {
    const todayStr = new Date().toISOString().split("T")[0].replace(/-/g, "");
    const shifts = this.state.parkShifts || [];
    let count =
      shifts.filter((s) => s.auto_shift_number?.includes(todayStr) || s.id?.includes(todayStr))
        .length + 1;
    let candidate = `PSH-${todayStr}-${count.toString().padStart(3, "0")}`;
    while (shifts.some((s) => s.auto_shift_number === candidate || s.id === candidate)) {
      count++;
      candidate = `PSH-${todayStr}-${count.toString().padStart(3, "0")}`;
    }
    return candidate;
  }

  getParkShifts(): ParkShift[] {
    return this.state.parkShifts || [];
  }

  getActiveParkShift(): ParkShift | null {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier) {
      if (
        this.state.parkActiveShift &&
        this.state.parkActiveShift.status === "open" &&
        this.doesShiftBelongToUser(this.state.parkActiveShift, identity)
      ) {
        const canonical = (this.state.parkShifts || []).find(
          (s) => s.id === this.state.parkActiveShift?.id,
        );
        if (canonical && canonical.status === "open") {
          this.state.parkActiveShift = canonical;
          return canonical;
        }
      }
      const myOpenShift = this.getCashierOpenParkShift();
      if (myOpenShift) {
        this.state.parkActiveShift = myOpenShift;
        return myOpenShift;
      }
      return null;
    }

    if (this.state.parkActiveShift && this.state.parkActiveShift.status === "open") {
      const canonical = (this.state.parkShifts || []).find(
        (s) => s.id === this.state.parkActiveShift?.id,
      );
      if (canonical && canonical.status === "open") {
        this.state.parkActiveShift = canonical;
        return canonical;
      }
      if (!canonical) {
        return this.state.parkActiveShift;
      }
    }
    const fallbackOpen = (this.state.parkShifts || []).find((s) => s.status === "open") || null;
    if (fallbackOpen) {
      this.state.parkActiveShift = fallbackOpen;
    }
    return fallbackOpen;
  }

  setActiveParkShift(shiftId: string): ParkShift {
    const shift = (this.state.parkShifts || []).find((s) => s.id === shiftId);
    if (!shift) throw new Error("الوردية غير موجودة!");
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier && !this.doesShiftBelongToUser(shift, identity)) {
      throw new Error("غير مصرح للكاشير بالدخول على وردية تخص مستخدم آخر!");
    }
    this.state.parkActiveShift = shift;
    this.saveState();
    shiftAuditService.logShiftAction({
      shift_id: shift.id,
      shift_type: "park",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number,
      action: "ACTIVATE",
      status_before: shift.status,
      status_after: shift.status,
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || shift.cashier_name,
      details: `تم تعيين وردية التذاكر كنشطة للجلسة: ${shift.shift_number}`,
    });
    this.notify();
    return shift;
  }

  getActiveParkShiftSspRate(shiftOverride?: ParkShift | null): number {
    const shift = shiftOverride ?? this.getActiveParkShift();
    if (shift) {
      if (Number(shift.ssp_exchange_rate) > 0) return Number(shift.ssp_exchange_rate);
      if (Number(shift.exchange_rate) > 1) return Number(shift.exchange_rate);
    }
    return Number(this.getExchangeRate("SSP") || 1);
  }

  private applyShiftOpeningFloatDeductions(params: {
    department: "park" | "restaurant";
    shift: ParkShift | RestaurantShift;
    openingUsd: number;
    openingSsp: number;
    sspRate: number;
  }) {
    const { department, shift, openingUsd, openingSsp, sspRate } = params;
    const nowIso = new Date().toISOString();
    const shiftDate = (shift.start_at || nowIso).split("T")[0];
    const deptLabel = department === "park" ? "الحديقة" : "المطعم";
    const wallets =
      department === "park"
        ? this.getParkOperationalTreasuries()
        : this.getRestaurantOperationalTreasuries();
    const activeTreasuries = this.getTreasuries();
    const legs: Array<{ currency: "USD" | "SSP"; amount: number }> = [
      { currency: "USD", amount: Math.max(0, Number(Number(openingUsd || 0).toFixed(2))) },
      { currency: "SSP", amount: Math.max(0, Math.round(Number(openingSsp || 0))) },
    ];
    const deductions: NonNullable<ParkShift["opening_deductions"]> = [];
    const createdRefs: string[] = [];

    for (const leg of legs) {
      if (leg.amount <= 0) continue;
      const opWallet = wallets.find((w: any) => w.currency === leg.currency);
      let realTr =
        (opWallet?.linked_real_treasury_id
          ? activeTreasuries.find((t) => t.id === opWallet.linked_real_treasury_id)
          : undefined) ||
        this.findBestActiveTreasuryForCurrency(leg.currency, department);

      if (opWallet && realTr && !opWallet.linked_real_treasury_id) {
        opWallet.linked_real_treasury_id = realTr.id;
        (opWallet as any).updated_at = nowIso;
        if ((shift as any).wallet_links && typeof (shift as any).wallet_links === "object") {
          (shift as any).wallet_links[leg.currency] = realTr.id;
        }
      }

      if (opWallet) {
        opWallet.balance =
          leg.currency === "SSP"
            ? Math.round(Number(opWallet.balance || 0) + leg.amount)
            : Number((Number(opWallet.balance || 0) + leg.amount).toFixed(2));
        (opWallet as any).updated_at = nowIso;
      }

      if (realTr) {
        const realCurr = String(realTr.currency || "USD").toUpperCase();
        const txCurr = realCurr === "MULTI" ? leg.currency : realCurr;
        const txAmount =
          realCurr === leg.currency || realCurr === "MULTI"
            ? leg.amount
            : realCurr === "SSP"
              ? Math.round(leg.amount * sspRate)
              : Number((leg.amount / sspRate).toFixed(2));

        const matchedCnt = Array.isArray(realTr.containers)
          ? realTr.containers.find(
              (c: any) => c.currency === leg.currency && String(c.id).includes("cash"),
            ) || realTr.containers.find((c: any) => c.currency === leg.currency)
          : undefined;

        const openRef = `OPEN-${department === "park" ? "PK" : "RST"}-${leg.currency}-${shift.auto_shift_number || shift.id}`;
        const note = `صرف رصيد افتتاح وردية ${deptLabel} (${shift.shift_number}) إلى ${opWallet?.name_ar || leg.currency} - الكاشير: ${shift.cashier_name}`;

        this.addTreasuryTransaction(
          realTr.id,
          "transfer_out",
          txAmount,
          txCurr,
          note,
          openRef,
          "cash",
          matchedCnt?.id,
          true,
          "110199",
        );
        const createdTx = this.state.treasuryTransactions?.[0];

        const jeCurr: "USD" | "SSP" =
          realCurr === "MULTI"
            ? "USD"
            : realCurr === "SSP"
              ? "SSP"
              : "USD";
        const jeAmt =
          jeCurr === leg.currency
            ? leg.amount
            : jeCurr === "USD"
              ? Number((leg.amount / sspRate).toFixed(2))
              : Math.round(leg.amount * sspRate);
        const jeRate = jeCurr === "SSP" ? sspRate : 1;
        const safeAccountCode =
          realTr.account_code || (leg.currency === "USD" ? "13010100" : "13010110");

        let postedRef = openRef;
        try {
          const je = this.addJournalEntry(
            note,
            [
              {
                account_code: "110199",
                debit: jeAmt,
                credit: 0,
                currency: jeCurr,
                rate: jeRate,
                description: `عهدة رصيد افتتاح وردية ${deptLabel} (${leg.currency}) - ${shift.shift_number}`,
              },
              {
                account_code: safeAccountCode,
                debit: 0,
                credit: jeAmt,
                currency: jeCurr,
                rate: jeRate,
                description: `خصم رصيد افتتاح وردية ${deptLabel} من ${realTr.name_ar}`,
              },
            ],
            openRef,
            jeCurr,
            shiftDate,
          );
          postedRef = je?.reference || openRef;
        } catch {
          // Non-fatal if closed period guard intervenes
        }

        createdRefs.push(postedRef);
        deductions.push({
          currency: leg.currency,
          amount: leg.amount,
          real_treasury_id: realTr.id,
          real_treasury_name: realTr.name_ar,
          real_treasury_account_code: safeAccountCode,
          real_treasury_currency: realCurr,
          op_wallet_id: opWallet?.id || "",
          treasury_tx_id: createdTx?.id,
          journal_ref: postedRef,
          journal_currency: jeCurr,
          journal_amount: jeAmt,
          rate: jeRate,
        });
      }
    }

    shift.opening_deductions = deductions;
    if (createdRefs.length > 0) {
      shift.generated_journal_refs = Array.from(
        new Set([...(shift.generated_journal_refs || []), ...createdRefs]),
      );
    }
    if (department === "park") {
      this.state.parkOperationalTreasuries = [...wallets] as ParkOperationalTreasury[];
    } else {
      this.state.restaurantOperationalTreasuries = [...wallets] as RestaurantOperationalTreasury[];
    }
  }

  private reverseShiftOpeningFloatDeductions(
    shift: ParkShift | RestaurantShift,
    department: "park" | "restaurant",
    reasonLabel = "إلغاء/حذف وردية مفتوحة",
  ) {
    const deductions = Array.isArray(shift.opening_deductions) ? shift.opening_deductions : [];
    if (deductions.length === 0) return;

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.split("T")[0];
    const wallets =
      department === "park"
        ? this.getParkOperationalTreasuries()
        : this.getRestaurantOperationalTreasuries();
    const activeTreasuries = this.getTreasuries();

    for (const ded of deductions) {
      const amt = Number(ded.amount || 0);
      if (amt <= 0) continue;

      const opWallet =
        wallets.find((w: any) => w.id === ded.op_wallet_id) ||
        wallets.find((w: any) => w.currency === ded.currency);
      if (opWallet) {
        const nextBal = Number(opWallet.balance || 0) - amt;
        opWallet.balance =
          ded.currency === "SSP"
            ? Math.max(0, Math.round(nextBal))
            : Math.max(0, Number(nextBal.toFixed(2)));
        (opWallet as any).updated_at = nowIso;
      }

      const realTr = activeTreasuries.find((t) => t.id === ded.real_treasury_id);
      if (realTr) {
        const realCurr = String(realTr.currency || ded.real_treasury_currency || ded.currency).toUpperCase();
        const sspRate = Math.max(1, Number(ded.rate || this.getExchangeRate("SSP") || 1));
        const txCurr = realCurr === "MULTI" ? ded.currency : realCurr;
        const txAmount =
          realCurr === ded.currency || realCurr === "MULTI"
            ? amt
            : realCurr === "SSP"
              ? Math.round(amt * sspRate)
              : Number((amt / sspRate).toFixed(2));
        const matchedCnt = Array.isArray(realTr.containers)
          ? realTr.containers.find(
              (c: any) => c.currency === ded.currency && String(c.id).includes("cash"),
            ) || realTr.containers.find((c: any) => c.currency === ded.currency)
          : undefined;

        const revRef = `REV-OPEN-${department === "park" ? "PK" : "RST"}-${ded.currency}-${shift.auto_shift_number || shift.id}`;
        const note = `استرجاع رصيد افتتاح (${reasonLabel}) لوردية (${shift.shift_number})`;

        this.addTreasuryTransaction(
          realTr.id,
          "transfer_in",
          txAmount,
          txCurr,
          note,
          revRef,
          "cash",
          matchedCnt?.id,
          true,
          "110199",
        );

        const jeCurr: "USD" | "SSP" = ded.journal_currency || (realCurr === "SSP" ? "SSP" : "USD");
        const jeAmt = Number(ded.journal_amount || amt);
        const jeRate = Number(ded.rate || (jeCurr === "SSP" ? sspRate : 1));
        const safeAccountCode = ded.real_treasury_account_code || realTr.account_code || "13010100";

        try {
          this.addJournalEntry(
            note,
            [
              {
                account_code: safeAccountCode,
                debit: jeAmt,
                credit: 0,
                currency: jeCurr,
                rate: jeRate,
                description: `إعادة رصيد افتتاح الوردية إلى ${realTr.name_ar}`,
              },
              {
                account_code: "110199",
                debit: 0,
                credit: jeAmt,
                currency: jeCurr,
                rate: jeRate,
                description: `إقفال عهدة رصيد افتتاح وردية (${shift.shift_number})`,
              },
            ],
            revRef,
            jeCurr,
            todayDate,
          );
        } catch {
          // Non-fatal
        }
      }
    }

    shift.opening_deductions = [];
    if (department === "park") {
      this.state.parkOperationalTreasuries = [...wallets] as ParkOperationalTreasury[];
    } else {
      this.state.restaurantOperationalTreasuries = [...wallets] as RestaurantOperationalTreasury[];
    }
  }

  startNewParkShift(payload: {
    shift_number?: string;
    auto_shift_number?: string;
    cashier_name?: string;
    cashier_id?: string;
    cashier_username?: string;
    cashier_type?: "hr" | "manual" | "account";
    currency?: "EGP" | "USD" | "SSP" | string;
    exchange_rate?: number;
    ssp_exchange_rate?: number;
    require_exchange_rate?: boolean;
    require_wallet_links?: boolean;
    wallet_links?: { USD?: string; SSP?: string };
    opening_balance?: number;
    opening_balance_usd?: number;
    opening_balance_ssp?: number;
    opening_notes?: string;
    notes?: string;
  }): ParkShift {
    const identity = this.resolveCurrentActorIdentity();
    const resolvedCashierId =
      payload.cashier_id || (identity.userId ? identity.userId : undefined);
    const resolvedCashierUsername =
      payload.cashier_username || (identity.username ? identity.username : undefined);
    const resolvedCashierName =
      (payload.cashier_name && payload.cashier_name.trim()) ||
      identity.fullName ||
      identity.username ||
      "أمين الصندوق";

    // Prevent duplicate active shifts for the same cashier in Garden (Park)
    const existingOpenForCashier = identity.isCashier
      ? this.getCashierOpenParkShift()
      : resolvedCashierId
        ? this.getCashierOpenParkShift(resolvedCashierId)
        : null;

    if (existingOpenForCashier) {
      throw new Error(
        "يوجد وردية حديقة مفتوحة بالفعل لهذا الكاشير. لا يمكن فتح أكثر من وردية نشطة في نفس القسم.",
      );
    }

    if (payload.wallet_links) {
      if (payload.wallet_links.USD !== undefined) {
        this.updateParkOperationalTreasuryLink("opt-cash-usd", payload.wallet_links.USD);
      }
      if (payload.wallet_links.SSP !== undefined) {
        this.updateParkOperationalTreasuryLink("opt-cash-ssp", payload.wallet_links.SSP);
      }
    } else {
      this.syncParkOperationalTreasuriesWithActiveSafes({ autoMatch: true, save: false });
    }

    const rawProvidedRate =
      payload.ssp_exchange_rate !== undefined && payload.ssp_exchange_rate !== null && String(payload.ssp_exchange_rate).trim() !== ""
        ? payload.ssp_exchange_rate
        : payload.exchange_rate !== undefined && payload.exchange_rate !== null && String(payload.exchange_rate).trim() !== ""
          ? payload.exchange_rate
          : undefined;
    if (
      rawProvidedRate !== undefined &&
      (!Number.isFinite(Number(rawProvidedRate)) || Number(rawProvidedRate) <= 0)
    ) {
      throw new Error("معامل الصرف يجب أن يكون رقماً صحيحاً أكبر من صفر.");
    }

    const autoNum = payload.auto_shift_number || this.generateUniqueParkShiftNumber();
    const finalShiftNum =
      payload.shift_number && payload.shift_number.trim()
        ? payload.shift_number.trim()
        : `وردية تذاكر #${(this.state.parkShifts?.length || 0) + 1} - ${new Date().toLocaleDateString("ar-EG")}`;

    const chosenCurrency = (payload.currency || "USD").toUpperCase();
    const fallbackMainSspRate = Math.max(1, Number(this.getExchangeRate("SSP") || 1));
    const chosenRate =
      rawProvidedRate !== undefined && Number(rawProvidedRate) > 0
        ? Number(rawProvidedRate)
        : fallbackMainSspRate;
    const resolvedSspRate =
      payload.ssp_exchange_rate !== undefined &&
      payload.ssp_exchange_rate !== null &&
      String(payload.ssp_exchange_rate).trim() !== "" &&
      Number(payload.ssp_exchange_rate) > 0
        ? Number(payload.ssp_exchange_rate)
        : rawProvidedRate !== undefined && Number(rawProvidedRate) > 0 && Number(rawProvidedRate) > 1
          ? Number(rawProvidedRate)
          : fallbackMainSspRate;

    const hasExplicitDualOpening =
      payload.opening_balance_usd !== undefined || payload.opening_balance_ssp !== undefined;
    const legacyOpening = Math.max(0, Number(payload.opening_balance || 0));
    const openingUsd = hasExplicitDualOpening
      ? Math.max(0, Number(Number(payload.opening_balance_usd || 0).toFixed(2)))
      : chosenCurrency === "SSP"
        ? 0
        : Number(legacyOpening.toFixed(2));
    const openingSsp = hasExplicitDualOpening
      ? Math.max(0, Math.round(Number(payload.opening_balance_ssp || 0)))
      : chosenCurrency === "SSP"
        ? Math.round(legacyOpening)
        : 0;
    const openingBalance = hasExplicitDualOpening
      ? Number((openingUsd + (resolvedSspRate > 0 ? openingSsp / resolvedSspRate : 0)).toFixed(2))
      : legacyOpening;
    const openingNotes = payload.opening_notes ?? payload.notes;

    const newShift: ParkShift = {
      id: "shift-park-" + Date.now(),
      auto_shift_number: autoNum,
      shift_number: finalShiftNum,
      start_at: new Date().toISOString(),
      status: "open",
      cashier_name: resolvedCashierName,
      cashier_id: resolvedCashierId,
      cashier_username: resolvedCashierUsername,
      cashier_type: payload.cashier_type || (identity.isCashier ? "account" : "hr"),
      currency: chosenCurrency,
      exchange_rate: chosenRate,
      ssp_exchange_rate: resolvedSspRate,
      opening_balance: openingBalance,
      opening_balance_usd: openingUsd,
      opening_balance_ssp: openingSsp,
      opening_notes: openingNotes,
      notes: payload.notes ?? openingNotes,
      generated_journal_refs: [],
    };

    this.state.parkActiveShift = newShift;
    this.state.parkShifts = [newShift, ...(this.state.parkShifts || [])];

    if (openingUsd > 0 || openingSsp > 0) {
      this.applyShiftOpeningFloatDeductions({
        department: "park",
        shift: newShift,
        openingUsd,
        openingSsp,
        sspRate: resolvedSspRate,
      });
    }

    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: newShift.id,
      shift_type: "park",
      shift_number: newShift.shift_number,
      auto_shift_number: newShift.auto_shift_number,
      action: "OPEN",
      status_before: null,
      status_after: "open",
      cashier_name: newShift.cashier_name,
      cashier_id: newShift.cashier_id,
      performed_by: this.state.currentUser || newShift.cashier_name,
      details: `تم افتتاح وردية تذاكر جديدة (${finalShiftNum} - رقم تلقائي: ${autoNum}) باسم: ${newShift.cashier_name} — معامل الصرف: $1 = ${resolvedSspRate} SSP${openingUsd > 0 || openingSsp > 0 ? ` — رصيد افتتاحي: ${openingUsd} USD | ${openingSsp.toLocaleString()} SSP` : ""}`,
      metadata: {
        notes: newShift.notes,
        opening_notes: newShift.opening_notes,
        opening_balance: newShift.opening_balance,
        opening_balance_usd: newShift.opening_balance_usd,
        opening_balance_ssp: newShift.opening_balance_ssp,
        currency: newShift.currency,
        exchange_rate: newShift.exchange_rate,
        ssp_exchange_rate: newShift.ssp_exchange_rate,
        cashier_id: newShift.cashier_id,
        cashier_username: newShift.cashier_username,
        cashier_type: newShift.cashier_type,
        start_at: newShift.start_at,
      },
    });

    this.logAction(
      "POS",
      "افتتاح وردية تذاكر",
      `تم فتح وردية جديدة (${finalShiftNum} - رقم تلقائي: ${autoNum}) باسم: ${newShift.cashier_name} — المعامل: $1 = ${resolvedSspRate} SSP`,
      "CREATE",
    );
    this.notify();
    return newShift;
  }

  updateParkShift(shiftId: string, updates: Partial<ParkShift>): ParkShift {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier || !identity.canCloseShifts) {
      throw new Error("غير مصرح للكاشير بتعديل الوردية أو معامل الصرف. هذه الصلاحية للمدير فقط.");
    }
    const shifts = this.state.parkShifts || [];
    const shift = shifts.find((s) => s.id === shiftId);
    if (!shift) throw new Error("الوردية غير موجودة!");

    const normalizedUpdates: Partial<ParkShift> = { ...updates };
    const updatedRateCandidate =
      normalizedUpdates.ssp_exchange_rate !== undefined
        ? normalizedUpdates.ssp_exchange_rate
        : normalizedUpdates.exchange_rate;
    const oldRate = this.getActiveParkShiftSspRate(shift);
    if (updatedRateCandidate !== undefined) {
      const numericRate = Number(updatedRateCandidate);
      if (!Number.isFinite(numericRate) || numericRate <= 0) {
        throw new Error("معامل الصرف يجب أن يكون رقماً صحيحاً أكبر من صفر.");
      }
      normalizedUpdates.exchange_rate = numericRate;
      normalizedUpdates.ssp_exchange_rate = numericRate;
    }

    const openingChanged =
      shift.status === "open" &&
      (normalizedUpdates.opening_balance_usd !== undefined ||
        normalizedUpdates.opening_balance_ssp !== undefined);
    const effectiveRate = Number(
      normalizedUpdates.ssp_exchange_rate || this.getActiveParkShiftSspRate(shift) || 1,
    );

    const oldName = shift.shift_number;
    Object.assign(shift, normalizedUpdates, { updated_at: new Date().toISOString() });

    if (openingChanged) {
      const nextUsd = Math.max(0, Number(Number(shift.opening_balance_usd || 0).toFixed(2)));
      const nextSsp = Math.max(0, Math.round(Number(shift.opening_balance_ssp || 0)));
      shift.opening_balance = Number(
        (nextUsd + (effectiveRate > 0 ? nextSsp / effectiveRate : 0)).toFixed(2),
      );
      this.reverseShiftOpeningFloatDeductions(shift, "park", "تعديل الرصيد الافتتاحي");
      if (nextUsd > 0 || nextSsp > 0) {
        this.applyShiftOpeningFloatDeductions({
          department: "park",
          shift,
          openingUsd: nextUsd,
          openingSsp: nextSsp,
          sspRate: effectiveRate,
        });
      }
    }

    // If active shift matches, update active shift as well
    if (this.state.parkActiveShift && this.state.parkActiveShift.id === shiftId) {
      Object.assign(this.state.parkActiveShift, shift);
    }

    // If shift number changed, sync open transactions
    if (normalizedUpdates.shift_number && normalizedUpdates.shift_number !== oldName) {
      (this.state.parkTicketTransactions || []).forEach((t) => {
        if (t.shift_id === shiftId) {
          t.shift_number = normalizedUpdates.shift_number!;
        }
      });
    }

    this.saveState();

    const rateChangedNote =
      updatedRateCandidate !== undefined && Number(updatedRateCandidate) !== oldRate
        ? ` — تم تعديل معامل الصرف من ${oldRate} إلى ${Number(updatedRateCandidate)} SSP`
        : "";

    shiftAuditService.logShiftAction({
      shift_id: shift.id,
      shift_type: "park",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number,
      action: "UPDATE",
      status_before: shift.status,
      status_after: shift.status,
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || shift.cashier_name,
      details: `تم تعديل بيانات وردية التذاكر (${shift.shift_number})${rateChangedNote}`,
      metadata: normalizedUpdates,
    });

    this.logAction(
      "POS",
      "تعديل بيانات وردية",
      `تم تعديل بيانات الوردية (${shift.shift_number})${rateChangedNote}`,
      "UPDATE",
    );
    this.notify();
    return shift;
  }

  updateParkTicketTransaction(
    txId: string,
    updates: Partial<ParkTicketTransaction>,
  ): ParkTicketTransaction {
    const txs = this.state.parkTicketTransactions || [];
    const tx = txs.find((t) => t.id === txId || t.tx_number === txId);
    if (!tx) throw new Error("معاملة التذاكر غير موجودة!");

    Object.assign(tx, updates, { updated_at: new Date().toISOString() });
    this.saveState();
    this.logAction(
      "POS",
      "تعديل معاملة تذاكر",
      `تم تعديل بيانات معاملة التذاكر (${tx.tx_number})`,
      "UPDATE",
    );
    this.notify();
    return tx;
  }

  deleteParkShift(shiftId: string): boolean {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier || !identity.canCloseShifts) {
      throw new Error("غير مصرح للكاشير بحذف الورديات.");
    }
    const shifts = this.state.parkShifts || [];
    const shift = shifts.find(
      (s) => s.id === shiftId || s.shift_number === shiftId || s.auto_shift_number === shiftId,
    );

    if (shift && shift.status === "open" && shift.opening_deductions?.length) {
      this.reverseShiftOpeningFloatDeductions(shift, "park", "حذف وردية مفتوحة");
    }

    this.recordEntityDeletion("parkShifts", shift?.id || shiftId);

    // Remove from array safely
    this.state.parkShifts = shifts.filter(
      (s) => s.id !== shiftId && s.shift_number !== shiftId && s.auto_shift_number !== shiftId,
    );

    if (
      this.state.parkActiveShift?.id === shiftId ||
      this.state.parkActiveShift?.shift_number === shiftId
    ) {
      this.state.parkActiveShift = null;
    }

    // Remove associated transactions that belong to this shift
    let removedTxsCount = 0;
    if (this.state.parkTicketTransactions) {
      const initialCount = this.state.parkTicketTransactions.length;
      this.state.parkTicketTransactions.forEach((tx) => {
        if ((tx.shift_id === shiftId || tx.shift_number === shiftId) && tx.id) {
          this.recordEntityDeletion("parkTicketTransactions", tx.id);
        }
      });
      this.state.parkTicketTransactions = this.state.parkTicketTransactions.filter(
        (tx) => tx.shift_id !== shiftId && tx.shift_number !== shiftId,
      );
      removedTxsCount = initialCount - this.state.parkTicketTransactions.length;
    }

    this.saveState();
    this.saveToIDB(this.state);

    shiftAuditService.logShiftAction({
      shift_id: shiftId,
      shift_type: "park",
      shift_number: shift ? shift.shift_number : shiftId,
      auto_shift_number: shift?.auto_shift_number || null,
      action: "DELETE",
      status_before: shift?.status || "unknown",
      status_after: "deleted",
      cashier_name: shift?.cashier_name || null,
      performed_by: this.state.currentUser || "مسؤول النظام",
      details: `تم حذف وردية التذاكر (${shift ? shift.shift_number : shiftId}) من النظام مع ${removedTxsCount} معاملة تابعة`,
      metadata: {
        removed_transactions_count: removedTxsCount,
      },
    });

    if (shift) {
      this.logAction(
        "POS",
        "حذف وردية تذاكر",
        `تم حذف الوردية (${shift.shift_number}) من النظام بالكامل`,
        "DELETE",
      );
    }
    this.notify();
    return true;
  }

  resetParkSalesData(): void {
    this.state.parkShifts = [];
    this.state.parkActiveShift = null;
    this.state.parkTicketTransactions = [];
    if (this.state.parkOperationalTreasuries) {
      this.state.parkOperationalTreasuries = this.state.parkOperationalTreasuries.map((t: any) => ({
        ...t,
        balance: 0,
      }));
    }
    if (this.state.journalEntries) {
      this.state.journalEntries = this.state.journalEntries.filter((je: any) => {
        const desc = String(je.description || "");
        const ref = String(je.reference || "");
        return (
          !desc.includes("تذاكر الحديقة") &&
          !desc.includes("إغلاق وردية تذاكر") &&
          !desc.includes("ترحيل خزينة تذاكر") &&
          !desc.includes("إقفال وردية") &&
          !ref.startsWith("PK-") &&
          !ref.startsWith("REF-PK-") &&
          !ref.startsWith("SH-")
        );
      });
    }
    this.state.park_sales_hard_zero_reset_v4_2026_09_03 = true;
    this.recalculateAccountBalances();
    this.saveState();
    this.saveToIDB(this.state);
    shiftAuditService.logShiftAction({
      shift_id: "all-park-reset",
      shift_type: "park",
      shift_number: "تصفير مبيعات التذاكر",
      action: "DELETE",
      details: "تم إجراء تصفير كامل لجميع ورديات ومعاملات مبيعات التذاكر",
    });
    this.notify();
  }

  resumeParkShift(shiftId: string): ParkShift {
    const shifts = this.state.parkShifts || [];
    const shift = shifts.find((s) => s.id === shiftId);
    if (!shift) throw new Error("الوردية غير موجودة!");
    if (shift.status !== "open") throw new Error("لا يمكن الدخول على وردية مغلقة!");
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier && !this.doesShiftBelongToUser(shift, identity)) {
      throw new Error("غير مصرح للكاشير بالدخول على وردية تخص مستخدم آخر!");
    }

    this.state.parkActiveShift = shift;
    this.saveState();
    shiftAuditService.logShiftAction({
      shift_id: shift.id,
      shift_type: "park",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number,
      action: "RESUME",
      status_before: shift.status,
      status_after: "open",
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || shift.cashier_name,
      details: `تم استئناف وردية التذاكر المفتوحة (${shift.shift_number}) كوردية نشطة للجلسة`,
    });
    this.notify();
    return shift;
  }

  getOrCreateActiveParkShift(): ParkShift {
    const active = this.getActiveParkShift();
    if (!active || active.status !== "open") {
      throw new Error("لا توجد وردية مفتوحة حالياً. يرجى فتح وردية أولاً من صفحة الورديات.");
    }
    return active;
  }

  processParkTicketSale(saleData: {
    items: ParkTicketCartItem[];
    currency: "USD" | "SSP" | "EGP";
    exchange_rate?: number;
    payment_method: "cash" | "visa" | "bank_transfer" | "credit";
    reference_number?: string;
    manual_tx_number?: string;
    customer_id?: string;
    transaction_date?: string;
    transaction_time?: string;
    notes?: string;
    discount_usd?: number;
    discount_type?: "percent" | "fixed";
    discount_value?: number;
    discount_currency?: "USD" | "SSP" | "EGP";
    employee_id?: string;
    employee_name?: string;
    employee_discount_usd?: number;
    employee_discount_item_id?: string;
    employee_discount_item_name?: string;
    cash_settlement?: PosCashSettlementResult;
  }) {
    if (!saleData.items || saleData.items.length === 0) {
      throw new Error("سلة التذاكر فارغة!");
    }

    const shift = this.getActiveParkShift();
    if (!shift || shift.status !== "open") {
      throw new Error("لا توجد وردية مفتوحة حالياً! يجب فتح وردية أولاً لتسجيل المبيعات.");
    }
    const subtotalUsd = saleData.items.reduce(
      (sum, item) => sum + item.price_usd * item.quantity,
      0,
    );
    const requestedDiscountUsd = Number(saleData.discount_usd || 0);
    const safeDiscountUsd = Number.isFinite(requestedDiscountUsd) ? requestedDiscountUsd : 0;
    const discountUsd = Number(
      Math.min(subtotalUsd, Math.max(0, safeDiscountUsd)).toFixed(2),
    );
    const netTotalUsd = Number(Math.max(0, subtotalUsd - discountUsd).toFixed(2));
    const settlement = saleData.cash_settlement;
    const rawCurr = settlement ? settlement.primaryCurrency : saleData.currency || "USD";
    const curr: "USD" | "SSP" = rawCurr === "SSP" ? "SSP" : "USD";
    const actorIdentity = this.resolveCurrentActorIdentity();
    const canOverrideOrderRate = !actorIdentity.isCashier && actorIdentity.canCloseShifts;
    const shiftSspRate = this.getActiveParkShiftSspRate(shift);
    const resolvedSspRate =
      canOverrideOrderRate && Number(settlement?.sspRate || saleData.exchange_rate) > 0
        ? Number(settlement?.sspRate || saleData.exchange_rate)
        : shiftSspRate;
    const rate = curr === "USD" ? (settlement ? resolvedSspRate : 1) : resolvedSspRate;

    const totalPaidInCurrency =
      curr === "SSP" ? Math.round(netTotalUsd * resolvedSspRate) : Number(netTotalUsd.toFixed(2));

    let customerName = "";
    if (saleData.payment_method === "credit") {
      if (!saleData.customer_id) {
        throw new Error("يجب اختيار العميل عند الدفع الآجل!");
      }
      const cust = (this.state.parkCustomers || DEFAULT_PARK_CUSTOMERS).find(
        (c) => c.id === saleData.customer_id,
      );
      customerName = cust ? cust.name_ar : "عميل آجل";
    }

    if (saleData.payment_method === "visa" && !saleData.reference_number?.trim()) {
      throw new Error("رقم تأكيد الفيزا مطلوب وإجباري!");
    }
    if (saleData.payment_method === "bank_transfer" && !saleData.reference_number?.trim()) {
      throw new Error("رقم التحويل البنكي مطلوب وإجباري!");
    }

    const now = new Date();
    const txDate = saleData.transaction_date || now.toISOString().split("T")[0];
    const txTime = saleData.transaction_time || now.toTimeString().slice(0, 5);

    // Sequential & Unique Receipt Numbering Logic: PRK-YYYYMMDD-0001
    const existingTxs = this.state.parkTicketTransactions || [];
    const datePrefix = txDate.replace(/-/g, "");
    let seq = existingTxs.length + 1;
    let candidateTxNum = `PRK-${datePrefix}-${seq.toString().padStart(4, "0")}`;
    while (existingTxs.some((t) => t.tx_number === candidateTxNum)) {
      seq++;
      candidateTxNum = `PRK-${datePrefix}-${seq.toString().padStart(4, "0")}`;
    }
    const txNum = candidateTxNum;

    const opTreasuries = this.getParkOperationalTreasuries();
    const usdCashOp = opTreasuries.find((t) => t.payment_method === "cash" && t.currency === "USD");
    const sspCashOp = opTreasuries.find((t) => t.payment_method === "cash" && t.currency === "SSP");
    const matchingOpTreasury =
      opTreasuries.find(
        (t) => t.payment_method === saleData.payment_method && t.currency === curr,
      ) ||
      usdCashOp ||
      opTreasuries[0];

    if (settlement && saleData.payment_method === "cash") {
      if (usdCashOp && settlement.netUsd !== 0) {
        usdCashOp.balance = Number(((usdCashOp.balance || 0) + settlement.netUsd).toFixed(2));
      }
      if (sspCashOp && settlement.netSsp !== 0) {
        sspCashOp.balance = Math.round((sspCashOp.balance || 0) + settlement.netSsp);
      }
    } else {
      matchingOpTreasury.balance = (matchingOpTreasury.balance || 0) + totalPaidInCurrency;
    }

    const itemNotesArray = saleData.items
      .filter((i) => i.note && i.note.trim())
      .map((i) => `${i.name_ar} [ملاحظة: ${i.note.trim()}]`);
    const combinedNotes = itemNotesArray
      .concat(saleData.notes ? [saleData.notes.trim()] : [])
      .concat(settlement?.summaryNoteAr ? [settlement.summaryNoteAr] : [])
      .filter(Boolean)
      .join(" | ");

    const methodArMap: Record<string, string> = {
      cash: "نقدي",
      visa: "فيزا / بطاقة",
      bank_transfer: "تحويل بنكي",
      credit: "آجل على الحساب",
    };

    // Requirement 2: Do NOT create journal entries immediately when sale is completed.
    // Journal entries are generated automatically only when "End Shift" is executed.
    const pendingJournalRef = "معلقة - إغلاق الوردية";

    const txRecord: ParkTicketTransaction = {
      id: "tx-park-" + Date.now(),
      tx_number: txNum,
      manual_tx_number:
        saleData.manual_tx_number?.trim() || saleData.reference_number?.trim() || txNum,
      shift_id: shift.id,
      shift_number: shift.shift_number,
      items: saleData.items,
      subtotal_usd: subtotalUsd,
      discount_usd: discountUsd,
      discount_type: saleData.discount_type,
      discount_value: Number(saleData.discount_value || 0),
      discount_currency: saleData.discount_currency,
      employee_id: saleData.employee_id || undefined,
      employee_name: saleData.employee_name?.trim() || undefined,
      employee_discount_usd:
        Number(saleData.employee_discount_usd || 0) > 0
          ? Number(Number(saleData.employee_discount_usd).toFixed(2))
          : undefined,
      employee_discount_item_id: saleData.employee_discount_item_id || undefined,
      employee_discount_item_name: saleData.employee_discount_item_name || undefined,
      total_usd: netTotalUsd,
      currency: curr,
      exchange_rate: rate, // Exact rate for this specific transaction!
      total_paid_in_currency: totalPaidInCurrency,
      payment_method: saleData.payment_method,
      reference_number: saleData.reference_number || saleData.manual_tx_number || "",
      customer_id: saleData.customer_id,
      customer_name: customerName,
      operational_treasury_id: matchingOpTreasury.id,
      linked_real_treasury_id: matchingOpTreasury.linked_real_treasury_id,
      status: "completed",
      transaction_date: txDate,
      transaction_time: txTime,
      system_timestamp: now.toISOString(),
      journal_entry_ref: pendingJournalRef,
      created_by: shift.cashier_name || this.state.currentUser || "أمين الصندوق",
      notes: combinedNotes,
      cash_settlement: settlement,
    };

    this.state.parkTicketTransactions = [txRecord, ...(this.state.parkTicketTransactions || [])];

    const gardenRevRecord: MallGardenRevenue = {
      id: "rev-park-" + Date.now(),
      year: parseInt(txDate.split("-")[0], 10),
      month: parseInt(txDate.split("-")[1], 10),
      category: "garden_ticket",
      description: `تذاكر دخول الحديقة - ${txNum} (${methodArMap[saleData.payment_method]}) - Rate (المعامل): ${resolvedSspRate}`,
      amount: netTotalUsd,
      date: txDate,
      receipt_number: txNum,
      notes: combinedNotes,
    };
    this.state.mallGardenRevenues = [gardenRevRecord, ...(this.state.mallGardenRevenues || [])];

    this.saveState();
    this.logAction(
      "POS",
      "اصدار تذاكر حديقة",
      `تم تسجيل عملية تذاكر (${txNum}) بمبلغ ${totalPaidInCurrency} ${curr} (سيتم توليد القيد عند إغلاق الوردية)`,
      "CREATE",
    );
    return { transaction: txRecord, journalEntry: null };
  }

  refundParkTicketTransaction(txId: string, refundReason: string) {
    const tx = (this.state.parkTicketTransactions || []).find(
      (t) => t.id === txId || t.tx_number === txId,
    );
    if (!tx) throw new Error("المعاملة غير موجودة!");
    if (tx.status === "refunded") throw new Error("المعاملة تمت استعادتها/إرجاعها من قبل!");
    if (!refundReason || !refundReason.trim()) throw new Error("يجب كتابة سبب الإرجاع!");

    const opTreasuries = this.getParkOperationalTreasuries();
    if (tx.cash_settlement && tx.payment_method === "cash") {
      const usdCashOp = opTreasuries.find((t) => t.payment_method === "cash" && t.currency === "USD");
      const sspCashOp = opTreasuries.find((t) => t.payment_method === "cash" && t.currency === "SSP");
      if (usdCashOp) {
        usdCashOp.balance = Number(((usdCashOp.balance || 0) - tx.cash_settlement.netUsd).toFixed(2));
      }
      if (sspCashOp) {
        sspCashOp.balance = Math.round((sspCashOp.balance || 0) - tx.cash_settlement.netSsp);
      }
    } else {
      const opTreasury = opTreasuries.find((t) => t.id === tx.operational_treasury_id);
      if (opTreasury) {
        opTreasury.balance = (opTreasury.balance || 0) - tx.total_paid_in_currency;
      }
    }

    const now = new Date();
    const refundTxNum = `TX-PARK-REFUND-${Date.now().toString().slice(-6)}`;

    tx.status = "refunded";
    tx.refund_reason = refundReason;
    tx.refund_tx_id = refundTxNum;
    tx.refund_journal_ref = "معلقة - إغلاق الوردية";
    tx.refund_at = now.toISOString();

    this.saveState();
    this.logAction(
      "POS",
      "إرجاع تذاكر حديقة",
      `تم إرجاع المعاملة (${tx.tx_number}) بسبب: ${refundReason} (سيتم توليد قيد الإرجاع عند إغلاق الوردية)`,
      "DELETE",
    );
    return { transaction: tx, refundJournalEntry: null };
  }

  canVoidParkTicketTransaction(txOrId: string | any): {
    allowed: boolean;
    reason?: string;
    shift?: ParkShift;
  } {
    const tx =
      typeof txOrId === "string"
        ? (this.state.parkTicketTransactions || []).find(
            (t) => t.id === txOrId || t.tx_number === txOrId,
          )
        : txOrId;
    if (!tx) {
      return { allowed: false, reason: "معاملة التذاكر غير موجودة!" };
    }
    const shifts = this.state.parkShifts || [];
    const shift =
      shifts.find(
        (s) =>
          s.id === tx.shift_id ||
          (tx.shift_number && s.shift_number === tx.shift_number) ||
          (tx.shift_id && s.auto_shift_number === tx.shift_id),
      ) ||
      (this.state.parkActiveShift &&
      (this.state.parkActiveShift.id === tx.shift_id ||
        this.state.parkActiveShift.shift_number === tx.shift_number)
        ? this.state.parkActiveShift
        : undefined);

    if (!shift || shift.status !== "open") {
      return {
        allowed: false,
        reason:
          "لا يمكن حذف الفاتورة / الإيصال (Void) إلا إذا كانت وردية الحديقة مفتوحة حالياً. للورديات المغلقة استخدم إجراء المرتجع.",
      };
    }
    return { allowed: true, shift };
  }

  voidParkTicketTransaction(txId: string, voidReason?: string) {
    const tx = (this.state.parkTicketTransactions || []).find(
      (t) => t.id === txId || t.tx_number === txId,
    );
    if (!tx) throw new Error("المعاملة غير موجودة!");

    const check = this.canVoidParkTicketTransaction(tx);
    if (!check.allowed || !check.shift) {
      throw new Error(
        check.reason ||
          "لا يمكن حذف الفاتورة / الإيصال (Void) إلا إذا كانت وردية الحديقة مفتوحة حالياً.",
      );
    }

    const reason = (voidReason && voidReason.trim()) || "حذف فاتورة تذاكر (Void) أثناء الوردية المفتوحة";
    const beforeSnapshot = JSON.parse(JSON.stringify(tx));
    const actor = this.state.currentUser || check.shift.cashier_name || "POS";

    // Reverse operational treasury balance if the ticket wasn't already refunded
    if (tx.status !== "refunded") {
      const opTreasuries = this.getParkOperationalTreasuries();
      if (tx.cash_settlement && tx.payment_method === "cash") {
        const usdCashOp = opTreasuries.find(
          (t) => t.payment_method === "cash" && t.currency === "USD",
        );
        const sspCashOp = opTreasuries.find(
          (t) => t.payment_method === "cash" && t.currency === "SSP",
        );
        if (usdCashOp) {
          usdCashOp.balance = Number(
            ((usdCashOp.balance || 0) - tx.cash_settlement.netUsd).toFixed(2),
          );
        }
        if (sspCashOp) {
          sspCashOp.balance = Math.round((sspCashOp.balance || 0) - tx.cash_settlement.netSsp);
        }
      } else {
        const opTreasury = opTreasuries.find((t) => t.id === tx.operational_treasury_id);
        if (opTreasury) {
          opTreasury.balance = Math.max(
            0,
            (opTreasury.balance || 0) - Number(tx.total_paid_in_currency || 0),
          );
        }
      }
    }

    // Delete the receipt from active parkTicketTransactions
    this.state.parkTicketTransactions = (this.state.parkTicketTransactions || []).filter(
      (t) => t.id !== tx.id && t.tx_number !== tx.tx_number,
    );

    // Delete linked garden revenue record if any
    if (Array.isArray(this.state.mallGardenRevenues)) {
      this.state.mallGardenRevenues = this.state.mallGardenRevenues.filter(
        (r) => r.receipt_number !== tx.tx_number,
      );
    }

    // Remove any individual journal entry if one was attached
    if (
      tx.journal_entry_ref &&
      !tx.journal_entry_ref.includes("معلقة") &&
      Array.isArray(this.state.journalEntries)
    ) {
      this.state.journalEntries = this.state.journalEntries.filter(
        (j) => j.reference !== tx.journal_entry_ref && j.id !== tx.journal_entry_ref,
      );
      this.recalculateAccountBalances();
    }

    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: check.shift.id,
      shift_type: "park",
      shift_number: check.shift.shift_number,
      auto_shift_number: check.shift.auto_shift_number,
      action: "DELETE",
      status_before: "open",
      status_after: "open",
      cashier_name: check.shift.cashier_name,
      cashier_id: check.shift.cashier_id,
      performed_by: actor,
      details: `حذف إيصال تذاكر حديقة (Void) رقم (${tx.tx_number}) بمبلغ ${tx.total_paid_in_currency} ${tx.currency} من الوردية المفتوحة (${check.shift.shift_number}) - السبب: ${reason}`,
      metadata: {
        voided_transaction: beforeSnapshot,
        reason,
      },
    });

    this.logAction(
      actor,
      "حذف فاتورة تذاكر حديقة (Void)",
      `تم حذف الإيصال/الفاتورة (${tx.tx_number}) نهائياً (Void) من وردية الحديقة المفتوحة (${check.shift.shift_number}) بمبلغ ${tx.total_paid_in_currency} ${tx.currency} مع بقاء الإجراء مسجلاً في سجل العمليات. السبب: ${reason}`,
      "VOID",
      beforeSnapshot,
      { voided: true, shift_id: check.shift.id, reason },
    );
    this.notify();
    return { voided: true, transaction: beforeSnapshot };
  }

  updateParkTicketTransactionDateTime(txId: string, newDate: string, newTime: string) {
    const txs = this.state.parkTicketTransactions || [];
    const tx = txs.find((t) => t.id === txId || t.tx_number === txId);
    if (!tx) throw new Error("المعاملة غير موجودة!");

    // Preserve tx_number and system_timestamp (immutable audit fields)
    tx.transaction_date = newDate;
    tx.transaction_time = newTime;

    // Synchronize linked journal entry date
    const je = (this.state.journalEntries || []).find(
      (j) => j.reference === tx.journal_entry_ref || j.id === tx.journal_entry_ref,
    );
    if (je) {
      je.entry_date = newDate;
    }

    // Synchronize linked garden revenue date
    const rev = (this.state.mallGardenRevenues || []).find(
      (r) => r.receipt_number === tx.tx_number,
    );
    if (rev) {
      rev.date = newDate;
      const parts = newDate.split("-");
      if (parts.length >= 2) {
        rev.year = parseInt(parts[0], 10);
        rev.month = parseInt(parts[1], 10);
      }
    }

    this.saveState();
    this.logAction(
      "POS",
      "تعديل تاريخ المعاملة",
      `تم تعديل تاريخ المعاملة (${tx.tx_number}) إلى ${newDate} ${newTime}`,
      "UPDATE",
    );
    return tx;
  }

  closeParkShift(
    shiftId?: string,
    settlement?: {
      expected_amount?: number;
      actual_received_amount?: number;
      reservation_id?: string;
      reservation_amount?: number;
    },
  ) {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier || !identity.canCloseShifts) {
      throw new Error("غير مصرح للكاشير بإغلاق الوردية. إغلاق الورديات متاح للمدير أو المشرف فقط.");
    }

    let targetShift: any = null;
    if (shiftId) {
      targetShift = (this.state.parkShifts || []).find(
        (s) => s.id === shiftId || s.shift_number === shiftId || s.auto_shift_number === shiftId,
      );
    }
    if (!targetShift) {
      targetShift = this.state.parkActiveShift;
    }
    if (!targetShift || targetShift.status !== "open") {
      targetShift = (this.state.parkShifts || []).find((s) => s.status === "open");
    }
    if (!targetShift) {
      throw new Error("لا توجد وردية مفتوحة لإغلاقها!");
    }
    const activeShift = targetShift;

    const now = new Date();
    const opTreasuries = this.getParkOperationalTreasuries();
    const destinationTransfers: Array<{
      op_treasury_id: string;
      op_treasury_name: string;
      real_treasury_id: string;
      real_treasury_name: string;
      currency: "USD" | "SSP";
      amount: number;
      journal_ref?: string;
    }> = [];

    const generatedJournalRefs: string[] = [];
    const opBalancesAtClose: Record<string, number> = {};

    const shiftDate = (activeShift.start_at || now.toISOString()).split("T")[0];
    const cashierName = activeShift.cashier_name || "كاشير الحديقة";
    const consolidatedRef = `SHIFT-PARK-${activeShift.auto_shift_number || activeShift.id}`;

    // Collect all shift transactions (do NOT create individual General Ledger entries per ticket)
    const shiftTransactions = (this.state.parkTicketTransactions || []).filter(
      (t) =>
        t.shift_id === activeShift.id ||
        t.shift_number === activeShift.shift_number ||
        !t.journal_entry_ref ||
        t.journal_entry_ref.includes("معلقة"),
    );

    const completedShiftUsd = shiftTransactions
      .filter((t) => t.status === "completed")
      .reduce((sum, t) => sum + Number(t.total_usd || 0), 0);
    const refundedShiftUsd = shiftTransactions
      .filter((t) => t.status === "refunded")
      .reduce((sum, t) => sum + Number(t.total_usd || 0), 0);
    const computedExpectedUsd = Math.max(0, Number((completedShiftUsd - refundedShiftUsd).toFixed(2)));
    const expectedShiftAmount =
      settlement?.expected_amount !== undefined && Number.isFinite(Number(settlement.expected_amount))
        ? Math.max(0, Number(Number(settlement.expected_amount).toFixed(2)))
        : computedExpectedUsd;

    let appliedReservationUsd = 0;
    let settledReservationRecord: FinancialReservation | null = null;
    if (settlement?.reservation_id && Number(settlement.reservation_amount || 0) > 0) {
      const requestedResAmt = Number(Number(settlement.reservation_amount).toFixed(2));
      const resSettlement = this.settleReservationInShift({
        reservationId: settlement.reservation_id,
        department: "park",
        shiftId: activeShift.id,
        shiftNumber: activeShift.shift_number,
        amountUsd: requestedResAmt,
        journalRef: consolidatedRef,
        skipJournal: true,
      });
      appliedReservationUsd = resSettlement.settledUsd;
      settledReservationRecord = resSettlement.reservation;
    }

    const actualReceivedAmount =
      settlement?.actual_received_amount !== undefined &&
      Number.isFinite(Number(settlement.actual_received_amount))
        ? Math.max(0, Number(Number(settlement.actual_received_amount).toFixed(2)))
        : expectedShiftAmount;
    const grandTotalAmount = Number((actualReceivedAmount + appliedReservationUsd).toFixed(2));
    const cashVariance = Number((grandTotalAmount - expectedShiftAmount).toFixed(2));

    const netByAccountAndCurrency = new Map<
      string,
      {
        account_code: string;
        real_treasury_id?: string;
        currency: "USD" | "SSP";
        rate: number;
        netAmount: number;
        isCash: boolean;
      }
    >();

    const pushBucket = (
      account_code: string,
      real_treasury_id: string | undefined,
      currency: "USD" | "SSP",
      rate: number,
      netAmount: number,
      isCash: boolean,
    ) => {
      if (Math.abs(netAmount) < 0.001) return;
      const key = `${account_code}:${real_treasury_id || ""}:${currency}:${rate}:${isCash ? "cash" : "noncash"}`;
      const prev = netByAccountAndCurrency.get(key);
      if (prev) {
        prev.netAmount += netAmount;
      } else {
        netByAccountAndCurrency.set(key, {
          account_code,
          real_treasury_id,
          currency,
          rate,
          netAmount,
          isCash,
        });
      }
    };

    const usdCashOp = opTreasuries.find(
      (o) => o.payment_method === "cash" && o.currency === "USD",
    );
    const sspCashOp = opTreasuries.find(
      (o) => o.payment_method === "cash" && o.currency === "SSP",
    );

    shiftTransactions.forEach((tx) => {
      tx.journal_entry_ref = consolidatedRef;
      if (tx.status === "refunded") {
        tx.refund_journal_ref = consolidatedRef;
        return;
      }

      if (tx.payment_method === "cash" && tx.cash_settlement) {
        const usdRealTr =
          this.getTreasuries().find(
            (t) => t.id === (usdCashOp?.linked_real_treasury_id || tx.linked_real_treasury_id),
          ) || this.getTreasuries()[0];
        const sspRealTr =
          this.getTreasuries().find(
            (t) => t.id === (sspCashOp?.linked_real_treasury_id || tx.linked_real_treasury_id),
          ) || this.getTreasuries()[0];
        const settledSspRate = Math.max(
          1,
          Number(
            tx.cash_settlement.sspRate ||
              tx.exchange_rate ||
              activeShift.ssp_exchange_rate ||
              this.getExchangeRate("SSP") ||
              1,
          ),
        );
        const netUsd = Number(tx.cash_settlement.netUsd || 0);
        const netSsp = Number(tx.cash_settlement.netSsp || 0);
        if (Math.abs(netUsd) > 0.001) {
          pushBucket(usdRealTr?.account_code || "101000", usdRealTr?.id, "USD", 1, netUsd, true);
        }
        if (Math.abs(netSsp) > 0.001) {
          pushBucket(
            sspRealTr?.account_code || "101000",
            sspRealTr?.id,
            "SSP",
            settledSspRate,
            netSsp,
            true,
          );
        }
        return;
      }

      let debitAccountCode = "101000";
      if (tx.payment_method === "visa") debitAccountCode = "102000";
      else if (tx.payment_method === "bank_transfer") debitAccountCode = "103000";
      else if (tx.payment_method === "credit") debitAccountCode = "120100";

      const opTr = opTreasuries.find((o) => o.id === tx.operational_treasury_id);
      const realTr =
        this.getTreasuries().find(
          (t) => t.id === (opTr?.linked_real_treasury_id || tx.linked_real_treasury_id),
        ) || this.getTreasuries()[0];
      if (realTr?.account_code && tx.payment_method !== "credit") {
        debitAccountCode = realTr.account_code;
      }

      const curr = (tx.currency || "USD") as "USD" | "SSP";
      const rate =
        curr === "USD"
          ? 1
          : Number(tx.exchange_rate) > 0
            ? Number(tx.exchange_rate)
            : this.getExchangeRate(curr);
      const amt = Number(tx.total_paid_in_currency || 0);
      if (amt > 0) {
        pushBucket(
          debitAccountCode,
          tx.payment_method !== "credit" ? realTr?.id : undefined,
          curr,
          rate,
          amt,
          tx.payment_method === "cash",
        );
      }
    });

    // Compute how much cash sales should enter real treasuries alongside returning any deducted opening float.
    // CRITICAL: Applied reservation amount ALREADY entered the treasury when the reservation was created — NEVER deposit it again!
    const sspRate = Math.max(1, Number(activeShift.ssp_exchange_rate || this.getExchangeRate("SSP") || 1));
    const openingDeductions: NonNullable<ParkShift["opening_deductions"]> = Array.isArray(
      activeShift.opening_deductions,
    )
      ? activeShift.opening_deductions
      : [];
    const openingFloatByCurr: Record<string, number> = {};
    openingDeductions.forEach((d) => {
      openingFloatByCurr[d.currency] = (openingFloatByCurr[d.currency] || 0) + Number(d.amount || 0);
    });

    let totalCashSalesOpUsd = 0;
    let totalNonCashOpUsd = 0;
    opTreasuries.forEach((opTr) => {
      const amt = Number(opTr.balance || 0);
      if (amt <= 0) return;
      if (opTr.payment_method === "cash") {
        const floatForCurr = Math.min(amt, Number(openingFloatByCurr[opTr.currency] || 0));
        const salesPortion = Math.max(0, amt - floatForCurr);
        const usdVal = opTr.currency === "USD" ? salesPortion : salesPortion / sspRate;
        totalCashSalesOpUsd += usdVal;
      } else {
        const usdVal = opTr.currency === "USD" ? amt : amt / sspRate;
        totalNonCashOpUsd += usdVal;
      }
    });

    const hasExplicitSettlement = settlement?.actual_received_amount !== undefined;
    const cashAfterReservationUsd = Math.max(0, totalCashSalesOpUsd - appliedReservationUsd);
    const maxCashDepositUsd = hasExplicitSettlement
      ? Math.max(
          0,
          Math.min(
            cashAfterReservationUsd,
            Math.max(0, actualReceivedAmount - totalNonCashOpUsd),
          ),
        )
      : cashAfterReservationUsd;
    const cashDepositRatio =
      totalCashSalesOpUsd > 0 ? Math.max(0, Math.min(1, maxCashDepositUsd / totalCashSalesOpUsd)) : 0;

    const remainingFloatReturnByCurr: Record<string, number> = { ...openingFloatByCurr };
    const floatReturnJournalLines: any[] = [];

    // Transfer balances from operational treasuries to linked real treasuries
    opTreasuries.forEach((opTr) => {
      const amt = Number(opTr.balance || 0);
      opBalancesAtClose[opTr.id] = amt;

      if (amt > 0) {
        const realTr =
          this.getTreasuries().find((t) => t.id === opTr.linked_real_treasury_id) ||
          this.getTreasuries()[0];
        const realTrName = realTr ? realTr.name_ar : "الخزينة الرئيسية";
        const rate = opTr.currency === "SSP" ? sspRate : 1;

        let effectiveAmt = amt;
        let floatReturnedInOp = 0;
        if (opTr.payment_method === "cash") {
          const floatAvail = Number(remainingFloatReturnByCurr[opTr.currency] || 0);
          floatReturnedInOp = Math.min(amt, floatAvail);
          remainingFloatReturnByCurr[opTr.currency] = Math.max(0, floatAvail - floatReturnedInOp);
          const salesPortion = Math.max(0, amt - floatReturnedInOp);
          const rawEffective = floatReturnedInOp + salesPortion * cashDepositRatio;
          effectiveAmt =
            opTr.currency === "SSP"
              ? Math.round(rawEffective)
              : Number(rawEffective.toFixed(2));
        }

        const realCurr = String(realTr?.currency || "USD").toUpperCase();
        const deltaInRealBalance =
          realCurr === opTr.currency
            ? effectiveAmt
            : realCurr === "SSP"
              ? Math.round(effectiveAmt * rate)
              : Number((opTr.currency === "SSP" ? effectiveAmt / rate : effectiveAmt).toFixed(2));

        if (realTr && Math.abs(deltaInRealBalance) > 0.001) {
          realTr.balance = Number(((realTr.balance || 0) + deltaInRealBalance).toFixed(2));
          if (realTr.available_balance !== undefined) {
            realTr.available_balance = realTr.balance;
          }
          if (Array.isArray(realTr.containers)) {
            const matchedCnt =
              realTr.containers.find(
                (c: any) => c.currency === opTr.currency && String(c.id).includes("cash"),
              ) || realTr.containers.find((c: any) => c.currency === opTr.currency);
            if (matchedCnt) {
              matchedCnt.balance =
                opTr.currency === "SSP"
                  ? Math.round((matchedCnt.balance || 0) + effectiveAmt)
                  : Number(((matchedCnt.balance || 0) + effectiveAmt).toFixed(2));
            }
          }
          (realTr as any).updated_at = now.toISOString();

          this.state.treasuryTransactions.unshift({
            id: `tx-park-close-${opTr.currency.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            branch_id: this.state.currentBranchId,
            treasury_id: realTr.id,
            type: "transfer_in",
            amount: effectiveAmt,
            currency: opTr.currency,
            payment_method: opTr.payment_method || "cash",
            note: `ترحيل آلي من ${opTr.name_ar} عند إغلاق وردية (${activeShift.shift_number}) - الكاشير: ${cashierName}`,
            related_entity_id: consolidatedRef,
            created_at: now.toISOString(),
          });
        }

        if (floatReturnedInOp > 0 && realTr) {
          const matchedDed = openingDeductions.find((d) => d.currency === opTr.currency);
          const jeCurr: "USD" | "SSP" =
            matchedDed?.journal_currency || (realCurr === "SSP" ? "SSP" : "USD");
          const jeRate = Number(matchedDed?.rate || (jeCurr === "SSP" ? sspRate : 1));
          const returnedJeAmt =
            jeCurr === opTr.currency
              ? floatReturnedInOp
              : jeCurr === "USD"
                ? Number((floatReturnedInOp / sspRate).toFixed(2))
                : Math.round(floatReturnedInOp * sspRate);
          const safeCode =
            matchedDed?.real_treasury_account_code ||
            realTr.account_code ||
            (opTr.currency === "USD" ? "13010100" : "13010110");

          if (returnedJeAmt > 0) {
            floatReturnJournalLines.push(
              {
                account_code: safeCode,
                debit: returnedJeAmt,
                credit: 0,
                currency: jeCurr,
                rate: jeRate,
                description: `استرجاع رصيد افتتاح وردية الحديقة (${opTr.currency}) إلى ${realTrName}`,
              },
              {
                account_code: "110199",
                debit: 0,
                credit: returnedJeAmt,
                currency: jeCurr,
                rate: jeRate,
                description: `إقفال عهدة رصيد افتتاح وردية الحديقة (${activeShift.shift_number})`,
              },
            );
          }
        }

        if (effectiveAmt > 0) {
          destinationTransfers.push({
            op_treasury_id: opTr.id,
            op_treasury_name: opTr.name_ar,
            real_treasury_id: realTr?.id || opTr.linked_real_treasury_id,
            real_treasury_name: realTrName,
            currency: opTr.currency,
            amount: effectiveAmt,
            journal_ref: consolidatedRef,
          });
        }

        opTr.balance = 0;
      }
    });

    // Create ONE single consolidated journal entry in General Ledger for the closed Park shift
    const consolidatedLines: any[] = [...floatReturnJournalLines];
    let remainingReservationToOffsetUsd = appliedReservationUsd;
    let totalParkRevenueUsd = 0;

    for (const bucket of netByAccountAndCurrency.values()) {
      if (Math.abs(bucket.netAmount) < 0.001) continue;
      const realTrForBucket = bucket.real_treasury_id
        ? this.getTreasuries().find((t) => t.id === bucket.real_treasury_id)
        : undefined;
      const realCurr = realTrForBucket
        ? String(realTrForBucket.currency || bucket.currency).toUpperCase()
        : bucket.currency;
      const jeCurr: "USD" | "SSP" =
        realCurr === "MULTI" ? "USD" : realCurr === "SSP" ? "SSP" : "USD";
      const legRate = bucket.rate > 0 ? bucket.rate : sspRate;
      const jeRate = jeCurr === "SSP" ? legRate : 1;
      const toJeAmt = (amtInBucketCurr: number) =>
        jeCurr === bucket.currency
          ? jeCurr === "SSP"
            ? Math.round(amtInBucketCurr)
            : Number(amtInBucketCurr.toFixed(2))
          : jeCurr === "USD"
            ? Number((amtInBucketCurr / legRate).toFixed(2))
            : Math.round(amtInBucketCurr * legRate);

      if (bucket.netAmount > 0) {
        const bucketUsd = bucket.currency === "USD" ? bucket.netAmount : bucket.netAmount / legRate;
        totalParkRevenueUsd += bucketUsd;

        let cashDebitInBucketCurr = bucket.netAmount;
        if (bucket.isCash && remainingReservationToOffsetUsd > 0) {
          const offsetUsd = Math.min(bucketUsd, remainingReservationToOffsetUsd);
          const offsetInBucketCurrency =
            bucket.currency === "USD" ? offsetUsd : Number((offsetUsd * legRate).toFixed(2));
          cashDebitInBucketCurr = Math.max(
            0,
            Number((bucket.netAmount - offsetInBucketCurrency).toFixed(2)),
          );
          remainingReservationToOffsetUsd = Math.max(
            0,
            Number((remainingReservationToOffsetUsd - offsetUsd).toFixed(2)),
          );
        }

        const debitInJeCurr = toJeAmt(cashDebitInBucketCurr);
        if (debitInJeCurr > 0) {
          consolidatedLines.push({
            account_code: bucket.account_code,
            debit: debitInJeCurr,
            credit: 0,
            currency: jeCurr,
            rate: jeRate,
            description: `إيداع صافي مبيعات الحديقة - الكاشير: ${cashierName} - التاريخ: ${shiftDate}`,
          });
        }
      } else {
        const absAmtInBucketCurr = Math.abs(bucket.netAmount);
        const absUsd = bucket.currency === "USD" ? absAmtInBucketCurr : absAmtInBucketCurr / legRate;
        totalParkRevenueUsd -= absUsd;
        const creditInJeCurr = toJeAmt(absAmtInBucketCurr);
        if (creditInJeCurr > 0) {
          consolidatedLines.push({
            account_code: bucket.account_code,
            debit: 0,
            credit: creditInJeCurr,
            currency: jeCurr,
            rate: jeRate,
            description: `صرف باقي عملة (${bucket.currency}) في مبيعات الحديقة - الكاشير: ${cashierName}`,
          });
        }
      }
    }

    const totalRevenueCreditUsd = Number(Math.max(0, totalParkRevenueUsd).toFixed(2));
    if (totalRevenueCreditUsd > 0) {
      consolidatedLines.push({
        account_code: "401000",
        debit: 0,
        credit: totalRevenueCreditUsd,
        currency: "USD",
        rate: 1,
        description: `إيرادات مبيعات الحديقة - الكاشير: ${cashierName} - التاريخ: ${shiftDate}`,
      });
    }

    if (appliedReservationUsd > 0) {
      const resLiabilityCode = this.ensureReservationLiabilityAccount();
      consolidatedLines.push({
        account_code: resLiabilityCode,
        debit: appliedReservationUsd,
        credit: 0,
        currency: "USD",
        rate: 1,
        description: `تسوية حجز ${settledReservationRecord?.reservation_number || ""} (${settledReservationRecord?.customer_name || ""}) لتكملة وردية الحديقة (أُودع بالخزينة مسبقاً)`,
      });
      if (remainingReservationToOffsetUsd > 0.005) {
        consolidatedLines.push({
          account_code: "401000",
          debit: 0,
          credit: Number(remainingReservationToOffsetUsd.toFixed(2)),
          currency: "USD",
          rate: 1,
          description: `إيرادات حديقة مغطاة من رصيد الحجز ${settledReservationRecord?.reservation_number || ""}`,
        });
      }
    }

    if (consolidatedLines.length >= 2) {
      const shiftJE = this.addJournalEntry(
        `مبيعات وإقفال وردية الحديقة - التاريخ: ${shiftDate} - الكاشير: ${cashierName} (${activeShift.shift_number})`,
        consolidatedLines,
        consolidatedRef,
        activeShift.currency || "USD",
        shiftDate,
      );
      generatedJournalRefs.push(shiftJE.reference || shiftJE.id);
    }

    activeShift.status = "closed";
    activeShift.end_at = now.toISOString();
    activeShift.operational_treasury_balances_at_close = opBalancesAtClose;
    activeShift.destination_transfers = destinationTransfers;
    activeShift.generated_journal_refs = generatedJournalRefs;
    activeShift.expected_shift_amount = expectedShiftAmount;
    activeShift.actual_received_amount = actualReceivedAmount;
    activeShift.reservation_settlement_amount = appliedReservationUsd;
    activeShift.reservation_settlement_id = settledReservationRecord?.id;
    activeShift.reservation_settlement_ref = settledReservationRecord?.reservation_number;
    activeShift.reservation_settlement_customer = settledReservationRecord?.customer_name;
    activeShift.grand_total_amount = grandTotalAmount;
    activeShift.cash_variance = cashVariance;

    this.state.parkActiveShift = null;

    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: activeShift.id,
      shift_type: "park",
      shift_number: activeShift.shift_number,
      auto_shift_number: activeShift.auto_shift_number,
      action: "CLOSE",
      status_before: "open",
      status_after: "closed",
      cashier_name: activeShift.cashier_name,
      performed_by: this.state.currentUser || activeShift.cashier_name,
      details: `تم إغلاق وردية التذاكر (${activeShift.shift_number}) وترحيل قيد مبيعات الحديقة الموحد لدفتر الأستاذ`,
      metadata: {
        end_at: activeShift.end_at,
        transactions_count: shiftTransactions.length,
        generated_journal_refs: generatedJournalRefs,
        destination_transfers: destinationTransfers,
        operational_balances: opBalancesAtClose,
      },
    });

    this.notify();
    this.logAction(
      "POS",
      "إغلاق وردية تذاكر",
      `تم إغلاق الوردية (${activeShift.shift_number}) وترحيل قيد مبيعات الحديقة الموحد لدفتر الأستاذ بنجاح`,
      "UPDATE",
    );
    return activeShift;
  }

  // ==========================================
  // RESTAURANT SHIFT & REFUND MANAGEMENT
  // ==========================================

  generateUniqueRestaurantShiftNumber(): string {
    const todayStr = new Date().toISOString().split("T")[0].replace(/-/g, "");
    const shifts = this.state.restaurantShifts || [];
    let count =
      shifts.filter((s) => s.auto_shift_number?.includes(todayStr) || s.id?.includes(todayStr))
        .length + 1;
    let candidate = `RST-${todayStr}-${count.toString().padStart(3, "0")}`;
    while (shifts.some((s) => s.auto_shift_number === candidate || s.id === candidate)) {
      count++;
      candidate = `RST-${todayStr}-${count.toString().padStart(3, "0")}`;
    }
    return candidate;
  }

  getRestaurantShifts(): RestaurantShift[] {
    return this.state.restaurantShifts || [];
  }

  getActiveRestaurantShift(): RestaurantShift | null {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier) {
      if (
        this.state.restaurantActiveShift &&
        this.state.restaurantActiveShift.status === "open" &&
        this.doesShiftBelongToUser(this.state.restaurantActiveShift, identity)
      ) {
        const canonical = (this.state.restaurantShifts || []).find(
          (s) => s.id === this.state.restaurantActiveShift?.id,
        );
        if (canonical && canonical.status === "open") {
          this.state.restaurantActiveShift = canonical;
          return canonical;
        }
      }
      const myOpenShift = this.getCashierOpenRestaurantShift();
      if (myOpenShift) {
        this.state.restaurantActiveShift = myOpenShift;
        return myOpenShift;
      }
      return null;
    }

    if (this.state.restaurantActiveShift && this.state.restaurantActiveShift.status === "open") {
      const canonical = (this.state.restaurantShifts || []).find(
        (s) => s.id === this.state.restaurantActiveShift?.id,
      );
      if (canonical && canonical.status === "open") {
        this.state.restaurantActiveShift = canonical;
        return canonical;
      }
      if (!canonical) {
        return this.state.restaurantActiveShift;
      }
    }
    const fallbackOpen =
      (this.state.restaurantShifts || []).find((s) => s.status === "open") || null;
    if (fallbackOpen) {
      this.state.restaurantActiveShift = fallbackOpen;
    }
    return fallbackOpen;
  }

  setActiveRestaurantShift(shiftId: string): RestaurantShift {
    const shift = (this.state.restaurantShifts || []).find((s) => s.id === shiftId);
    if (!shift) throw new Error("وردية المطعم غير موجودة!");
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier && !this.doesShiftBelongToUser(shift, identity)) {
      throw new Error("غير مصرح للكاشير بالدخول على وردية تخص مستخدم آخر!");
    }
    this.state.restaurantActiveShift = shift;
    this.saveState();
    shiftAuditService.logShiftAction({
      shift_id: shift.id,
      shift_type: "restaurant",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number,
      action: "ACTIVATE",
      status_before: shift.status,
      status_after: shift.status,
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || shift.cashier_name,
      details: `تم تعيين وردية المطعم كنشطة للجلسة: ${shift.shift_number}`,
    });
    this.notify();
    return shift;
  }

  resumeRestaurantShift(shiftId: string): RestaurantShift {
    const shifts = this.state.restaurantShifts || [];
    const shift = shifts.find((s) => s.id === shiftId);
    if (!shift) throw new Error("وردية المطعم غير موجودة!");
    if (shift.status !== "open") throw new Error("لا يمكن الدخول على وردية مغلقة!");
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier && !this.doesShiftBelongToUser(shift, identity)) {
      throw new Error("غير مصرح للكاشير بالدخول على وردية تخص مستخدم آخر!");
    }

    this.state.restaurantActiveShift = shift;
    this.saveState();
    shiftAuditService.logShiftAction({
      shift_id: shift.id,
      shift_type: "restaurant",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number,
      action: "RESUME",
      status_before: shift.status,
      status_after: "open",
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || shift.cashier_name,
      details: `تم استئناف وردية المطعم المفتوحة (${shift.shift_number}) كوردية نشطة للجلسة`,
    });
    this.notify();
    return shift;
  }

  getActiveRestaurantShiftSspRate(shiftOverride?: RestaurantShift | null): number {
    const shift = shiftOverride ?? this.getActiveRestaurantShift();
    if (shift) {
      if (Number(shift.ssp_exchange_rate) > 0) return Number(shift.ssp_exchange_rate);
      if (Number(shift.exchange_rate) > 1) return Number(shift.exchange_rate);
    }
    return Number(this.getExchangeRate("SSP") || 1);
  }

  ensureRestaurantOperationalTreasuriesList(
    list?: any[],
    treasuriesOverride?: any[],
  ): RestaurantOperationalTreasury[] {
    const src = Array.isArray(list) ? list : [];
    const activeTreasuries = (treasuriesOverride ?? this.state?.treasuries ?? []).filter(
      (t: any) => t && !t.deleted,
    );
    const activeIds = new Set(activeTreasuries.map((t: any) => t.id));
    const hasTreasuryCatalog = activeTreasuries.length > 0;

    return DEFAULT_RESTAURANT_OPERATIONAL_TREASURIES.map((def) => {
      const existing = src.find(
        (x: any) => x && (x.id === def.id || String(x.currency || "").toUpperCase() === def.currency),
      );
      if (!existing) return { ...def };
      const rawLinkedId = String(existing.linked_real_treasury_id || "").trim();
      const isLinkedActive = Boolean(rawLinkedId) && (!hasTreasuryCatalog || activeIds.has(rawLinkedId));
      return {
        ...def,
        ...existing,
        linked_real_treasury_id: isLinkedActive ? rawLinkedId : "",
        balance: Number(existing.balance || 0),
      };
    });
  }

  getRestaurantOperationalTreasuries(): RestaurantOperationalTreasury[] {
    const normalized = this.ensureRestaurantOperationalTreasuriesList(
      this.state.restaurantOperationalTreasuries,
    );
    const cur = this.state.restaurantOperationalTreasuries;
    const isSame =
      Array.isArray(cur) &&
      cur.length === normalized.length &&
      normalized.every(
        (n, idx) =>
          cur[idx] &&
          cur[idx].id === n.id &&
          cur[idx].currency === n.currency &&
          cur[idx].name_ar === n.name_ar &&
          String(cur[idx].linked_real_treasury_id || "") === n.linked_real_treasury_id,
      );
    if (!isSame) {
      this.state.restaurantOperationalTreasuries = normalized;
    }
    return this.state.restaurantOperationalTreasuries!;
  }

  syncRestaurantOperationalTreasuriesWithActiveSafes(options?: {
    autoMatch?: boolean;
    forceRematch?: boolean;
    save?: boolean;
  }): RestaurantOperationalTreasury[] {
    const autoMatch = options?.autoMatch ?? true;
    const forceRematch = options?.forceRematch ?? false;
    const shouldSave = options?.save ?? true;
    const activeTreasuries = this.getTreasuries();
    const normalized = this.ensureRestaurantOperationalTreasuriesList(
      this.state.restaurantOperationalTreasuries,
    );
    const nowIso = new Date().toISOString();

    const updated = normalized.map((w) => {
      if (w.linked_real_treasury_id && !forceRematch) return w;
      if (!autoMatch && !forceRematch) return w;
      const match = this.findBestActiveTreasuryForCurrency(w.currency, "restaurant");
      if (!match) return w;
      if (w.linked_real_treasury_id && forceRematch) {
        const curSafe = activeTreasuries.find((t) => t.id === w.linked_real_treasury_id);
        if (curSafe && curSafe.currency === w.currency && curSafe.type === "cash") {
          return w;
        }
      }
      return { ...w, linked_real_treasury_id: match.id, updated_at: nowIso };
    });

    this.state.restaurantOperationalTreasuries = updated;
    if (shouldSave) {
      this.saveState();
      this.logAction(
        "ADMIN",
        "مزامنة محافظ كاشير المطعم",
        `تمت مزامنة محافظ كاشير المطعم (${updated.map((w) => `${w.currency}:${w.linked_real_treasury_id || "غير مربوط"}`).join(" | ")})`,
        "UPDATE",
      );
      this.notify();
    }
    return updated;
  }

  syncAllCashierOperationalWalletsWithActiveSafes(options?: {
    autoMatch?: boolean;
    forceRematch?: boolean;
    save?: boolean;
  }) {
    const autoMatch = options?.autoMatch ?? true;
    const forceRematch = options?.forceRematch ?? false;
    const shouldSave = options?.save ?? true;
    const park = this.syncParkOperationalTreasuriesWithActiveSafes({
      autoMatch,
      forceRematch,
      save: false,
    });
    const restaurant = this.syncRestaurantOperationalTreasuriesWithActiveSafes({
      autoMatch,
      forceRematch,
      save: false,
    });
    if (shouldSave) {
      this.saveState();
      this.notify();
    }
    return { park, restaurant };
  }

  updateRestaurantOperationalTreasuryLink(idOrCurrency: string, realTreasuryId: string) {
    const activeIds = new Set(this.getTreasuries().map((t) => t.id));
    const rawTarget = String(realTreasuryId || "").trim();
    const cleanTargetId = rawTarget && activeIds.has(rawTarget) ? rawTarget : "";
    const list = this.getRestaurantOperationalTreasuries();
    const nowIso = new Date().toISOString();
    this.state.restaurantOperationalTreasuries = list.map((w) =>
      w.id === idOrCurrency || w.currency === String(idOrCurrency || "").toUpperCase()
        ? { ...w, linked_real_treasury_id: cleanTargetId, updated_at: nowIso }
        : w,
    );
    this.saveState();
    this.logAction(
      "ADMIN",
      "ربط محفظة كاشير المطعم",
      `تم ربط محفظة المطعم (${idOrCurrency}) بالخزينة الحقيقية ${cleanTargetId || "غير محدد"}`,
      "UPDATE",
    );
    this.notify();
  }

  areRestaurantOperationalWalletsLinked(): {
    linked: boolean;
    missingCurrencies: Array<"USD" | "SSP">;
    missingWallets: RestaurantOperationalTreasury[];
  } {
    const wallets = this.getRestaurantOperationalTreasuries();
    const validRealTreasuryIds = new Set(
      (this.state.treasuries || []).filter((t) => !t.deleted).map((t) => t.id),
    );
    const missingWallets = wallets.filter(
      (w) => !w.linked_real_treasury_id || !validRealTreasuryIds.has(w.linked_real_treasury_id),
    );
    return {
      linked: missingWallets.length === 0,
      missingCurrencies: missingWallets.map((w) => w.currency),
      missingWallets,
    };
  }

  startNewRestaurantShift(payload: {
    shift_number?: string;
    auto_shift_number?: string;
    cashier_name?: string;
    cashier_id?: string;
    cashier_username?: string;
    cashier_type?: "hr" | "manual" | "account";
    currency?: "EGP" | "USD" | "SSP" | string;
    exchange_rate?: number;
    ssp_exchange_rate?: number;
    require_exchange_rate?: boolean;
    require_wallet_links?: boolean;
    wallet_links?: { USD?: string; SSP?: string };
    opening_balance?: number;
    opening_balance_usd?: number;
    opening_balance_ssp?: number;
    opening_notes?: string;
    notes?: string;
  }): RestaurantShift {
    const identity = this.resolveCurrentActorIdentity();
    const resolvedCashierId =
      payload.cashier_id || (identity.userId ? identity.userId : undefined);
    const resolvedCashierUsername =
      payload.cashier_username || (identity.username ? identity.username : undefined);
    const resolvedCashierName =
      (payload.cashier_name && payload.cashier_name.trim()) ||
      identity.fullName ||
      identity.username ||
      "كاشير المطعم";

    // Prevent duplicate active shifts for the same cashier in Restaurant
    const existingOpenForCashier = identity.isCashier
      ? this.getCashierOpenRestaurantShift()
      : resolvedCashierId
        ? this.getCashierOpenRestaurantShift(resolvedCashierId)
        : null;

    if (existingOpenForCashier) {
      throw new Error(
        "يوجد وردية مطعم مفتوحة بالفعل لهذا الكاشير. لا يمكن فتح أكثر من وردية نشطة في نفس القسم.",
      );
    }

    if (payload.wallet_links) {
      if (payload.wallet_links.USD !== undefined) {
        this.updateRestaurantOperationalTreasuryLink("USD", payload.wallet_links.USD);
      }
      if (payload.wallet_links.SSP !== undefined) {
        this.updateRestaurantOperationalTreasuryLink("SSP", payload.wallet_links.SSP);
      }
    } else if (!payload.require_wallet_links) {
      this.syncRestaurantOperationalTreasuriesWithActiveSafes({ autoMatch: true, save: false });
    }

    if (payload.require_wallet_links) {
      const linkStatus = this.areRestaurantOperationalWalletsLinked();
      if (!linkStatus.linked) {
        throw new Error(
          `يجب ربط كل محفظة عملة بالخزينة الخاصة بها قبل بدء الشفت (${linkStatus.missingCurrencies.join(" و ")}).`,
        );
      }
    }

    const rawProvidedRate =
      payload.ssp_exchange_rate !== undefined && payload.ssp_exchange_rate !== null && String(payload.ssp_exchange_rate).trim() !== ""
        ? payload.ssp_exchange_rate
        : payload.exchange_rate !== undefined && payload.exchange_rate !== null && String(payload.exchange_rate).trim() !== ""
          ? payload.exchange_rate
          : undefined;
    if (
      rawProvidedRate !== undefined &&
      (!Number.isFinite(Number(rawProvidedRate)) || Number(rawProvidedRate) <= 0)
    ) {
      throw new Error("معامل الصرف يجب أن يكون رقماً صحيحاً أكبر من صفر.");
    }

    const autoNum = payload.auto_shift_number || this.generateUniqueRestaurantShiftNumber();
    const finalShiftNum =
      payload.shift_number && payload.shift_number.trim()
        ? payload.shift_number.trim()
        : `وردية مطعم #${(this.state.restaurantShifts?.length || 0) + 1} - ${new Date().toLocaleDateString("ar-EG")}`;

    const chosenCurrency = (payload.currency || "USD").toUpperCase();
    const fallbackMainSspRate = Math.max(1, Number(this.getExchangeRate("SSP") || 1));
    const chosenRate =
      rawProvidedRate !== undefined && Number(rawProvidedRate) > 0
        ? Number(rawProvidedRate)
        : fallbackMainSspRate;
    const resolvedSspRate =
      payload.ssp_exchange_rate !== undefined &&
      payload.ssp_exchange_rate !== null &&
      String(payload.ssp_exchange_rate).trim() !== "" &&
      Number(payload.ssp_exchange_rate) > 0
        ? Number(payload.ssp_exchange_rate)
        : rawProvidedRate !== undefined && Number(rawProvidedRate) > 0 && Number(rawProvidedRate) > 1
          ? Number(rawProvidedRate)
          : fallbackMainSspRate;

    const hasExplicitDualOpening =
      payload.opening_balance_usd !== undefined || payload.opening_balance_ssp !== undefined;
    const legacyOpening = Math.max(0, Number(payload.opening_balance || 0));
    const openingUsd = hasExplicitDualOpening
      ? Math.max(0, Number(Number(payload.opening_balance_usd || 0).toFixed(2)))
      : chosenCurrency === "SSP"
        ? 0
        : Number(legacyOpening.toFixed(2));
    const openingSsp = hasExplicitDualOpening
      ? Math.max(0, Math.round(Number(payload.opening_balance_ssp || 0)))
      : chosenCurrency === "SSP"
        ? Math.round(legacyOpening)
        : 0;
    const openingBalance = hasExplicitDualOpening
      ? Number((openingUsd + (resolvedSspRate > 0 ? openingSsp / resolvedSspRate : 0)).toFixed(2))
      : legacyOpening;

    const openingNotes = payload.opening_notes ?? payload.notes;
    const currentWallets = this.getRestaurantOperationalTreasuries();
    const walletLinksSnapshot = currentWallets.reduce(
      (acc, w) => {
        if (w.linked_real_treasury_id) acc[w.currency] = w.linked_real_treasury_id;
        return acc;
      },
      {} as Record<string, string>,
    );

    const newShift: RestaurantShift = {
      id: "shift-rest-" + Date.now(),
      auto_shift_number: autoNum,
      shift_number: finalShiftNum,
      start_at: new Date().toISOString(),
      status: "open",
      cashier_name: resolvedCashierName,
      cashier_id: resolvedCashierId,
      cashier_username: resolvedCashierUsername,
      cashier_type: payload.cashier_type || (identity.isCashier ? "account" : "hr"),
      currency: chosenCurrency,
      exchange_rate: chosenRate,
      ssp_exchange_rate: resolvedSspRate,
      opening_balance: openingBalance,
      opening_balance_usd: openingUsd,
      opening_balance_ssp: openingSsp,
      opening_notes: openingNotes,
      notes: payload.notes ?? openingNotes,
      generated_journal_refs: [],
      wallet_links: walletLinksSnapshot,
      wallet_movements: {},
      orders_count: 0,
      total_sales: 0,
      total_tax: 0,
      total_discount: 0,
      total_service_fee: 0,
      total_delivery_fee: 0,
      total_refunds: 0,
      net_total: 0,
      payment_breakdown: { cash: 0, card: 0, wallet: 0 },
    };

    this.state.restaurantActiveShift = newShift;
    this.state.restaurantShifts = [newShift, ...(this.state.restaurantShifts || [])];

    if (openingUsd > 0 || openingSsp > 0) {
      this.applyShiftOpeningFloatDeductions({
        department: "restaurant",
        shift: newShift,
        openingUsd,
        openingSsp,
        sspRate: resolvedSspRate,
      });
    }

    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: newShift.id,
      shift_type: "restaurant",
      shift_number: newShift.shift_number,
      auto_shift_number: newShift.auto_shift_number,
      action: "OPEN",
      status_before: null,
      status_after: "open",
      cashier_name: newShift.cashier_name,
      cashier_id: newShift.cashier_id,
      performed_by: this.state.currentUser || newShift.cashier_name,
      details: `تم افتتاح وردية مطعم جديدة (${finalShiftNum} - رقم تلقائي: ${autoNum}) باسم: ${newShift.cashier_name} — معامل الصرف: $1 = ${resolvedSspRate} SSP${openingUsd > 0 || openingSsp > 0 ? ` — رصيد افتتاحي: ${openingUsd} USD | ${openingSsp.toLocaleString()} SSP` : ""}`,
      metadata: {
        start_at: newShift.start_at,
        opening_balance: newShift.opening_balance,
        opening_balance_usd: newShift.opening_balance_usd,
        opening_balance_ssp: newShift.opening_balance_ssp,
        opening_notes: newShift.opening_notes,
        notes: newShift.notes,
        currency: newShift.currency,
        exchange_rate: newShift.exchange_rate,
        ssp_exchange_rate: newShift.ssp_exchange_rate,
        wallet_links: newShift.wallet_links,
        cashier_id: newShift.cashier_id,
        cashier_username: newShift.cashier_username,
        cashier_type: newShift.cashier_type,
      },
    });

    this.logAction(
      "POS",
      "افتتاح وردية مطعم",
      `تم فتح وردية مطعم جديدة (${finalShiftNum} - رقم تلقائي: ${autoNum}) باسم: ${newShift.cashier_name} — المعامل: $1 = ${resolvedSspRate} SSP`,
      "CREATE",
    );
    this.notify();
    return newShift;
  }

  updateRestaurantShift(shiftId: string, updates: Partial<RestaurantShift>): RestaurantShift {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier || !identity.canCloseShifts) {
      throw new Error("غير مصرح للكاشير بتعديل الوردية أو معامل الصرف. هذه الصلاحية للمدير فقط.");
    }
    const shifts = this.state.restaurantShifts || [];
    const shift = shifts.find((s) => s.id === shiftId);
    if (!shift) throw new Error("الوردية غير موجودة!");

    const normalizedUpdates: Partial<RestaurantShift> = { ...updates };
    const updatedRateCandidate =
      normalizedUpdates.ssp_exchange_rate !== undefined
        ? normalizedUpdates.ssp_exchange_rate
        : normalizedUpdates.exchange_rate;
    const oldRate = this.getActiveRestaurantShiftSspRate(shift);
    if (updatedRateCandidate !== undefined) {
      const numericRate = Number(updatedRateCandidate);
      if (!Number.isFinite(numericRate) || numericRate <= 0) {
        throw new Error("معامل الصرف يجب أن يكون رقماً صحيحاً أكبر من صفر.");
      }
      normalizedUpdates.exchange_rate = numericRate;
      normalizedUpdates.ssp_exchange_rate = numericRate;
    }

    const openingChanged =
      shift.status === "open" &&
      (normalizedUpdates.opening_balance_usd !== undefined ||
        normalizedUpdates.opening_balance_ssp !== undefined);
    const effectiveRate = Number(
      normalizedUpdates.ssp_exchange_rate || this.getActiveRestaurantShiftSspRate(shift) || 1,
    );

    Object.assign(shift, normalizedUpdates);

    if (openingChanged) {
      const nextUsd = Math.max(0, Number(Number(shift.opening_balance_usd || 0).toFixed(2)));
      const nextSsp = Math.max(0, Math.round(Number(shift.opening_balance_ssp || 0)));
      shift.opening_balance = Number(
        (nextUsd + (effectiveRate > 0 ? nextSsp / effectiveRate : 0)).toFixed(2),
      );
      this.reverseShiftOpeningFloatDeductions(shift, "restaurant", "تعديل الرصيد الافتتاحي");
      if (nextUsd > 0 || nextSsp > 0) {
        this.applyShiftOpeningFloatDeductions({
          department: "restaurant",
          shift,
          openingUsd: nextUsd,
          openingSsp: nextSsp,
          sspRate: effectiveRate,
        });
      }
    }

    if (this.state.restaurantActiveShift && this.state.restaurantActiveShift.id === shiftId) {
      Object.assign(this.state.restaurantActiveShift, shift);
    }

    this.saveState();

    const rateChangedNote =
      updatedRateCandidate !== undefined && Number(updatedRateCandidate) !== oldRate
        ? ` — تم تعديل معامل الصرف من ${oldRate} إلى ${Number(updatedRateCandidate)} SSP`
        : "";

    shiftAuditService.logShiftAction({
      shift_id: shift.id,
      shift_type: "restaurant",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number,
      action: "UPDATE",
      status_before: shift.status,
      status_after: shift.status,
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || shift.cashier_name,
      details: `تم تعديل بيانات وردية المطعم (${shift.shift_number})${rateChangedNote}`,
      metadata: normalizedUpdates,
    });

    this.logAction(
      "POS",
      "تعديل بيانات وردية مطعم",
      `تم تعديل بيانات الوردية (${shift.shift_number})${rateChangedNote}`,
      "UPDATE",
    );
    this.notify();
    return shift;
  }

  deleteRestaurantShift(shiftId: string): boolean {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier || !identity.canCloseShifts) {
      throw new Error("غير مصرح للكاشير بحذف الورديات.");
    }
    const shifts = this.state.restaurantShifts || [];
    const shiftIdx = shifts.findIndex((s) => s.id === shiftId);
    if (shiftIdx === -1) throw new Error("الوردية غير موجودة!");
    const shift = shifts[shiftIdx];

    if (shift.status === "open" && shift.opening_deductions?.length) {
      this.reverseShiftOpeningFloatDeductions(shift, "restaurant", "حذف وردية مفتوحة");
    }

    shifts.splice(shiftIdx, 1);
    this.state.restaurantShifts = shifts;
    this.recordEntityDeletion("restaurantShifts", shiftId);

    if (this.state.restaurantActiveShift?.id === shiftId) {
      this.state.restaurantActiveShift = null;
    }

    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: shiftId,
      shift_type: "restaurant",
      shift_number: shift.shift_number,
      auto_shift_number: shift.auto_shift_number || null,
      action: "DELETE",
      status_before: shift.status,
      status_after: "deleted",
      cashier_name: shift.cashier_name,
      cashier_id: shift.cashier_id,
      performed_by: this.state.currentUser || "مسؤول النظام",
      details: `تم حذف وردية المطعم (${shift.shift_number}) من النظام بالكامل`,
    });

    this.logAction(
      "POS",
      "حذف وردية مطعم",
      `تم حذف وردية المطعم (${shift.shift_number}) من النظام`,
      "DELETE",
    );
    this.notify();
    return true;
  }

  getOrCreateActiveRestaurantShift(cashierName = "كاشير المطعم"): RestaurantShift {
    let active = this.getActiveRestaurantShift();
    if (!active || active.status !== "open") {
      const identity = this.resolveCurrentActorIdentity();
      const autoNum = this.generateUniqueRestaurantShiftNumber();
      active = {
        id: "shift-rest-" + Date.now(),
        auto_shift_number: autoNum,
        shift_number: `وردية مطعم #${(this.state.restaurantShifts?.length || 0) + 1} - ${new Date().toLocaleDateString("ar-EG")}`,
        start_at: new Date().toISOString(),
        status: "open",
        cashier_name: identity.fullName || cashierName,
        cashier_id: identity.userId || undefined,
        cashier_username: identity.username || undefined,
        cashier_type: identity.isCashier ? "account" : "hr",
        currency: "USD",
        exchange_rate: 1,
        opening_balance: 0,
        generated_journal_refs: [],
        orders_count: 0,
        total_sales: 0,
        total_tax: 0,
        total_discount: 0,
        total_service_fee: 0,
        total_delivery_fee: 0,
        total_refunds: 0,
        net_total: 0,
        payment_breakdown: { cash: 0, card: 0, wallet: 0 },
      };
      this.state.restaurantActiveShift = active;
      this.state.restaurantShifts = [active, ...(this.state.restaurantShifts || [])];
      this.saveState();

      shiftAuditService.logShiftAction({
        shift_id: active.id,
        shift_type: "restaurant",
        shift_number: active.shift_number,
        auto_shift_number: active.auto_shift_number,
        action: "AUTO_CREATE",
        status_before: null,
        status_after: "open",
        cashier_name: active.cashier_name,
        cashier_id: active.cashier_id,
        performed_by: this.state.currentUser || active.cashier_name,
        details: `تم إنشاء وردية مطعم تلقائية للجلسة (${active.shift_number})`,
        metadata: {
          start_at: active.start_at,
          auto_created: true,
          cashier_id: active.cashier_id,
          cashier_username: active.cashier_username,
        },
      });

      this.notify();
    }
    return active;
  }

  closeRestaurantShift(
    shiftId?: string,
    closingNotes?: string,
    settlement?: {
      expected_amount?: number;
      actual_received_amount?: number;
      reservation_id?: string;
      reservation_amount?: number;
    },
  ): RestaurantShift {
    const identity = this.resolveCurrentActorIdentity();
    if (identity.isCashier || !identity.canCloseShifts) {
      throw new Error("غير مصرح للكاشير بإغلاق الوردية. إغلاق الورديات متاح للمدير أو المشرف فقط.");
    }

    const activeShift = shiftId
      ? (this.state.restaurantShifts || []).find(
          (s) => s.id === shiftId || s.shift_number === shiftId || s.auto_shift_number === shiftId,
        )
      : this.state.restaurantActiveShift ||
        (this.state.restaurantShifts || []).find((s) => s.status === "open");

    if (!activeShift || activeShift.status !== "open") {
      throw new Error("لا توجد وردية مطعم مفتوحة لإغلاقها!");
    }

    const opWallets = this.getRestaurantOperationalTreasuries();
    const hasNonZeroWalletBalance = opWallets.some((w) => Math.abs(Number(w.balance || 0)) > 0.001);
    if (hasNonZeroWalletBalance) {
      const linkStatus = this.areRestaurantOperationalWalletsLinked();
      if (!linkStatus.linked) {
        const missingWithBalance = opWallets.filter(
          (w) =>
            Math.abs(Number(w.balance || 0)) > 0.001 &&
            linkStatus.missingCurrencies.includes(w.currency),
        );
        if (missingWithBalance.length > 0) {
          throw new Error(
            `يجب ربط محفظة ${missingWithBalance.map((w) => w.currency).join(" و ")} بالخزينة الخاصة بها قبل إغلاق الوردية وترحيل المبالغ.`,
          );
        }
      }
    }

    const now = new Date();
    const nowIso = now.toISOString();
    activeShift.status = "closed";
    activeShift.end_at = nowIso;
    if (closingNotes) activeShift.closing_notes = closingNotes;

    // Compile refunds for this shift
    const shiftRefunds = (this.state.restaurantRefundRecords || []).filter(
      (r) => r.shift_id === activeShift.id || r.shift_number === activeShift.shift_number,
    );
    const totalRefundAmt = shiftRefunds.reduce((sum, r) => sum + Number(r.refund_amount || 0), 0);
    activeShift.total_refunds = totalRefundAmt;
    activeShift.refunds_count = shiftRefunds.length;
    activeShift.net_total = Math.max(0, Number(activeShift.total_sales || 0) - totalRefundAmt);

    const netSales = Number(activeShift.net_total || 0);
    const shiftDate = (activeShift.start_at || nowIso).split("T")[0];
    const cashierName = activeShift.cashier_name || "كاشير المطعم";
    const shiftCurrency = (activeShift.currency || "USD").toUpperCase();
    const shiftSspRate = this.getActiveRestaurantShiftSspRate(activeShift);
    const shiftRate = shiftCurrency === "USD" ? 1 : shiftSspRate;
    const consolidatedRef = `SHIFT-REST-${activeShift.auto_shift_number || activeShift.id}`;

    const expectedShiftAmount =
      settlement?.expected_amount !== undefined && Number.isFinite(Number(settlement.expected_amount))
        ? Math.max(0, Number(Number(settlement.expected_amount).toFixed(2)))
        : netSales;

    let appliedReservationUsd = 0;
    let settledReservationRecord: FinancialReservation | null = null;
    if (settlement?.reservation_id && Number(settlement.reservation_amount || 0) > 0) {
      const requestedResAmt = Number(Number(settlement.reservation_amount).toFixed(2));
      const resSettlement = this.settleReservationInShift({
        reservationId: settlement.reservation_id,
        department: "restaurant",
        shiftId: activeShift.id,
        shiftNumber: activeShift.shift_number,
        amountUsd: requestedResAmt,
        journalRef: consolidatedRef,
        skipJournal: true,
      });
      appliedReservationUsd = resSettlement.settledUsd;
      settledReservationRecord = resSettlement.reservation;
    }

    const actualReceivedAmount =
      settlement?.actual_received_amount !== undefined &&
      Number.isFinite(Number(settlement.actual_received_amount))
        ? Math.max(0, Number(Number(settlement.actual_received_amount).toFixed(2)))
        : expectedShiftAmount;
    const grandTotalAmount = Number((actualReceivedAmount + appliedReservationUsd).toFixed(2));
    const cashVariance = Number((grandTotalAmount - expectedShiftAmount).toFixed(2));

    activeShift.expected_shift_amount = expectedShiftAmount;
    activeShift.actual_received_amount = actualReceivedAmount;
    activeShift.reservation_settlement_amount = appliedReservationUsd;
    activeShift.reservation_settlement_id = settledReservationRecord?.id;
    activeShift.reservation_settlement_ref = settledReservationRecord?.reservation_number;
    activeShift.reservation_settlement_customer = settledReservationRecord?.customer_name;
    activeShift.grand_total_amount = grandTotalAmount;
    activeShift.cash_variance = cashVariance;

    const linkedRestTreasury = (this.state.treasuries || []).find(
      (t) => t.linked_to_restaurant && !t.deleted,
    );

    const opBalancesAtClose: Record<string, number> = {};
    const destinationTransfers: NonNullable<RestaurantShift["destination_transfers"]> = [];
    const totalPositiveWalletUsd = opWallets.reduce((sum, w) => {
      const rawBal = Number(w.balance || 0);
      if (rawBal <= 0) return sum;
      return sum + (w.currency === "USD" ? rawBal : rawBal / shiftSspRate);
    }, 0);

    // Offset applied reservation amount against positive cash wallets if wallets hold the shift balance
    let remainingResOffsetUsd =
      hasNonZeroWalletBalance && appliedReservationUsd > 0
        ? Math.min(totalPositiveWalletUsd, appliedReservationUsd)
        : 0;

    // 1. Auto-transfer each Restaurant currency operational wallet to its explicitly linked real treasury safe
    const walletAccountingLegs: Array<{
      account_code: string;
      currency: "USD" | "SSP";
      rate: number;
      amount: number;
      realTreasuryName: string;
    }> = [];

    if (hasNonZeroWalletBalance) {
      opWallets.forEach((opWallet) => {
        const rawBal = Number(opWallet.balance || 0);
        opBalancesAtClose[opWallet.id] = rawBal;
        if (Math.abs(rawBal) <= 0.001) {
          opWallet.balance = 0;
          return;
        }

        const realTr =
          (this.state.treasuries || []).find(
            (t) => !t.deleted && t.id === opWallet.linked_real_treasury_id,
          ) ||
          linkedRestTreasury ||
          (this.state.treasuries || []).find((t) => !t.deleted);

        const rateForWallet = opWallet.currency === "SSP" ? shiftSspRate : 1;
        let effectiveAmt = rawBal;

        if (effectiveAmt > 0 && remainingResOffsetUsd > 0) {
          const walletUsd = opWallet.currency === "USD" ? effectiveAmt : effectiveAmt / rateForWallet;
          const offsetUsd = Math.min(walletUsd, remainingResOffsetUsd);
          const offsetInCurr =
            opWallet.currency === "USD" ? offsetUsd : Math.round(offsetUsd * rateForWallet);
          effectiveAmt = Math.max(0, Number((effectiveAmt - offsetInCurr).toFixed(2)));
          remainingResOffsetUsd = Math.max(0, Number((remainingResOffsetUsd - offsetUsd).toFixed(2)));
        }

        if (opWallet.currency === "SSP") {
          effectiveAmt = Math.round(effectiveAmt);
        } else {
          effectiveAmt = Number(effectiveAmt.toFixed(2));
        }

        if (realTr && Math.abs(effectiveAmt) > 0.001) {
          const realCurr = String(realTr.currency || "USD").toUpperCase();
          const deltaInRealBalance =
            realCurr === opWallet.currency
              ? effectiveAmt
              : realCurr === "SSP"
                ? Math.round(effectiveAmt * shiftSspRate)
                : Number((opWallet.currency === "SSP" ? effectiveAmt / shiftSspRate : effectiveAmt).toFixed(2));

          realTr.balance = Number(((realTr.balance || 0) + deltaInRealBalance).toFixed(2));
          if (realTr.available_balance !== undefined) {
            realTr.available_balance = realTr.balance;
          }
          if (Array.isArray(realTr.containers)) {
            const matchedCnt =
              realTr.containers.find(
                (c: any) => c.currency === opWallet.currency && String(c.id).includes("cash"),
              ) || realTr.containers.find((c: any) => c.currency === opWallet.currency);
            if (matchedCnt) {
              matchedCnt.balance =
                opWallet.currency === "SSP"
                  ? Math.round((matchedCnt.balance || 0) + effectiveAmt)
                  : Number(((matchedCnt.balance || 0) + effectiveAmt).toFixed(2));
            }
          }
          (realTr as any).updated_at = nowIso;

          const txType = effectiveAmt >= 0 ? "transfer_in" : "transfer_out";
          const txRecord = {
            id: `tx-rest-close-${opWallet.currency.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            branch_id: this.state.currentBranchId,
            treasury_id: realTr.id,
            type: txType,
            amount: Math.abs(effectiveAmt),
            currency: opWallet.currency,
            payment_method: "cash",
            note: `ترحيل آلي من ${opWallet.name_ar} عند إغلاق وردية (${activeShift.shift_number}) - الكاشير: ${cashierName}`,
            related_entity_id: consolidatedRef,
            created_at: nowIso,
          };
          this.state.treasuryTransactions.unshift(txRecord);

          destinationTransfers.push({
            op_treasury_id: opWallet.id,
            op_treasury_name: opWallet.name_ar,
            real_treasury_id: realTr.id,
            real_treasury_name: realTr.name_ar,
            currency: opWallet.currency,
            amount: effectiveAmt,
            journal_ref: consolidatedRef,
          });

          walletAccountingLegs.push({
            account_code: realTr.account_code || "101000",
            currency: opWallet.currency,
            rate: rateForWallet,
            amount: effectiveAmt,
            realTreasuryName: realTr.name_ar,
          });
        }

        opWallet.balance = 0;
        opWallet.updated_at = nowIso;
      });
      this.state.restaurantOperationalTreasuries = opWallets.map((w) => ({
        ...w,
        balance: 0,
        updated_at: nowIso,
      }));
    } else if (appliedReservationUsd > 0 && linkedRestTreasury) {
      // Legacy fallback: offset reservation if POS sales happened directly into real safe
      const shiftStartMs = new Date(activeShift.start_at || 0).getTime() - 60000;
      const shiftPosCashSalesSum = (this.state.treasuryTransactions || [])
        .filter(
          (tx) =>
            tx.treasury_id === linkedRestTreasury.id &&
            tx.type === "sales" &&
            new Date(tx.created_at || 0).getTime() >= shiftStartMs,
        )
        .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

      if (shiftPosCashSalesSum > 0) {
        const offsetAmount = Number(Math.min(shiftPosCashSalesSum, appliedReservationUsd).toFixed(2));
        if (offsetAmount > 0) {
          this.addTreasuryTransaction(
            linkedRestTreasury.id,
            "withdrawal",
            offsetAmount,
            linkedRestTreasury.currency === "MULTI" ? "USD" : linkedRestTreasury.currency || "USD",
            `تسوية مبلغ حجز ${settledReservationRecord?.reservation_number || ""} (${settledReservationRecord?.customer_name || ""}) عند إغلاق وردية المطعم - تم إيداعه بالخزينة مسبقاً عند إنشاء الحجز`,
            `${consolidatedRef}-RES-OFFSET`,
            "cash",
            undefined,
            true,
          );
        }
      }
    }

    activeShift.operational_treasury_balances_at_close = opBalancesAtClose;
    activeShift.destination_transfers = destinationTransfers;

    // 2. Post ONE consolidated balanced double-entry GL journal entry for the shift
    if (walletAccountingLegs.length > 0 || netSales > 0 || appliedReservationUsd > 0) {
      const existingConsolidated = (this.state.journalEntries || []).find(
        (je) => je.reference === consolidatedRef,
      );
      if (!existingConsolidated) {
        const lines: any[] = [];
        const resLiabilityCode = appliedReservationUsd > 0 ? this.ensureReservationLiabilityAccount() : "21050";

        if (walletAccountingLegs.length > 0) {
          const openingDeductions: NonNullable<RestaurantShift["opening_deductions"]> =
            Array.isArray(activeShift.opening_deductions) ? activeShift.opening_deductions : [];
          const remainingFloatByCurr: Record<string, number> = {};
          openingDeductions.forEach((d) => {
            remainingFloatByCurr[d.currency] =
              (remainingFloatByCurr[d.currency] || 0) + Number(d.amount || 0);
          });

          let totalNetBaseUsd = 0;
          walletAccountingLegs.forEach((leg) => {
            if (leg.amount > 0) {
              const matchedDed = openingDeductions.find((d) => d.currency === leg.currency);
              const floatAvail = Number(remainingFloatByCurr[leg.currency] || 0);
              const returnedFloatInLegCurr = Math.min(leg.amount, floatAvail);
              remainingFloatByCurr[leg.currency] = Math.max(0, floatAvail - returnedFloatInLegCurr);

              const realTrForLeg = (this.state.treasuries || []).find(
                (t) =>
                  !t.deleted &&
                  (t.id === matchedDed?.real_treasury_id || t.name_ar === leg.realTreasuryName),
              );
              const realCurr = String(realTrForLeg?.currency || leg.currency).toUpperCase();
              const jeCurr: "USD" | "SSP" =
                realCurr === "MULTI" ? "USD" : realCurr === "SSP" ? "SSP" : "USD";
              const jeRate = jeCurr === "SSP" ? leg.rate : 1;
              const toJeAmount = (amtInLegCurr: number) =>
                jeCurr === leg.currency
                  ? amtInLegCurr
                  : jeCurr === "USD"
                    ? Number((amtInLegCurr / leg.rate).toFixed(2))
                    : Math.round(amtInLegCurr * leg.rate);

              const debitInJeCurr = toJeAmount(leg.amount);
              const returnedFloatInJeCurr = toJeAmount(returnedFloatInLegCurr);

              if (debitInJeCurr > 0) {
                lines.push({
                  account_code: leg.account_code,
                  debit: debitInJeCurr,
                  credit: 0,
                  currency: jeCurr,
                  rate: jeRate,
                  description: `ترحيل رصيد ${leg.currency} من كاشير المطعم إلى ${leg.realTreasuryName} - الكاشير: ${cashierName}`,
                });
                const debitBase = jeCurr === "USD" ? debitInJeCurr : debitInJeCurr / jeRate;
                const floatBase =
                  returnedFloatInJeCurr > 0
                    ? jeCurr === "USD"
                      ? returnedFloatInJeCurr
                      : returnedFloatInJeCurr / jeRate
                    : 0;
                totalNetBaseUsd += Math.max(0, debitBase - floatBase);
              }

              if (returnedFloatInJeCurr > 0) {
                lines.push({
                  account_code: "110199",
                  debit: 0,
                  credit: returnedFloatInJeCurr,
                  currency: jeCurr,
                  rate: jeRate,
                  description: `إقفال واسترجاع رصيد افتتاح وردية المطعم (${leg.currency}) - ${activeShift.shift_number}`,
                });
              }
            } else if (leg.amount < 0) {
              const absAmt = Math.abs(leg.amount);
              lines.push({
                account_code: leg.account_code,
                debit: 0,
                credit: absAmt,
                currency: leg.currency,
                rate: leg.rate,
                description: `صرف باقي عملة (${leg.currency}) من ${leg.realTreasuryName} - الكاشير: ${cashierName}`,
              });
              totalNetBaseUsd -= leg.currency === "USD" ? absAmt : absAmt / leg.rate;
            }
          });

          if (appliedReservationUsd > 0) {
            lines.push({
              account_code: resLiabilityCode,
              debit: appliedReservationUsd,
              credit: 0,
              currency: "USD",
              rate: 1,
              description: `تسوية حجز ${settledReservationRecord?.reservation_number || ""} (${settledReservationRecord?.customer_name || ""}) في وردية المطعم (أُودع بالخزينة مسبقاً)`,
            });
            totalNetBaseUsd += appliedReservationUsd;
          }

          const creditRevenueUsd = Number(Math.max(0, totalNetBaseUsd).toFixed(2));
          if (creditRevenueUsd > 0) {
            lines.push({
              account_code: "401000",
              debit: 0,
              credit: creditRevenueUsd,
              currency: "USD",
              rate: 1,
              description: `إيرادات مبيعات المطعم - الكاشير: ${cashierName} - التاريخ: ${shiftDate} (${activeShift.shift_number})`,
            });
          }
        } else {
          // Legacy fallback (tests / manually edited shift totals without wallet movements)
          const pb = activeShift.payment_breakdown || { cash: 0, card: 0, wallet: 0 };
          const rawSum = (Number(pb.cash) || 0) + (Number(pb.card) || 0) + (Number(pb.wallet) || 0);
          const cashAcc = this.resolveTreasuryAccountCode(
            linkedRestTreasury || (this.state.treasuries || []).find((t) => !t.deleted),
            shiftCurrency,
          );

          if (rawSum > 0 && netSales > 0) {
            const ratio = netSales / rawSum;
            const rawNetCash = Number(((Number(pb.cash) || 0) * ratio).toFixed(2));
            const netCash = Math.max(0, Number((rawNetCash - appliedReservationUsd).toFixed(2)));
            const netCard = Number(((Number(pb.card) || 0) * ratio).toFixed(2));
            const netWallet = Number(Math.max(0, netSales - rawNetCash - netCard).toFixed(2));

            if (netCash > 0) {
              lines.push({
                account_code: cashAcc,
                debit: netCash,
                credit: 0,
                currency: shiftCurrency,
                rate: shiftRate,
                description: `مبيعات المطعم (نقدي) - الكاشير: ${cashierName} - التاريخ: ${shiftDate}`,
              });
            }
            if (netCard > 0) {
              lines.push({
                account_code: "102000",
                debit: netCard,
                credit: 0,
                currency: shiftCurrency,
                rate: shiftRate,
                description: `مبيعات المطعم (بطاقة) - الكاشير: ${cashierName} - التاريخ: ${shiftDate}`,
              });
            }
            if (netWallet > 0) {
              lines.push({
                account_code: "103000",
                debit: netWallet,
                credit: 0,
                currency: shiftCurrency,
                rate: shiftRate,
                description: `مبيعات المطعم (محفظة) - الكاشير: ${cashierName} - التاريخ: ${shiftDate}`,
              });
            }
          } else if (netSales > 0) {
            const netCashOnly = Math.max(0, Number((netSales - appliedReservationUsd).toFixed(2)));
            if (netCashOnly > 0) {
              lines.push({
                account_code: cashAcc,
                debit: netCashOnly,
                credit: 0,
                currency: shiftCurrency,
                rate: shiftRate,
                description: `صافي مبيعات المطعم - الكاشير: ${cashierName} - التاريخ: ${shiftDate}`,
              });
            }
          }

          if (appliedReservationUsd > 0) {
            lines.push({
              account_code: resLiabilityCode,
              debit: appliedReservationUsd,
              credit: 0,
              currency: shiftCurrency,
              rate: shiftRate,
              description: `تسوية حجز ${settledReservationRecord?.reservation_number || ""} (${settledReservationRecord?.customer_name || ""}) في وردية المطعم (أُودع بالخزينة مسبقاً)`,
            });
          }

          const totalDebits = lines.reduce((sum, l) => sum + Number(l.debit || 0), 0);
          if (totalDebits > 0) {
            lines.push({
              account_code: "401000",
              debit: 0,
              credit: Number(totalDebits.toFixed(2)),
              currency: shiftCurrency,
              rate: shiftRate,
              description: `إيرادات مبيعات المطعم - الكاشير: ${cashierName} - التاريخ: ${shiftDate} (${activeShift.shift_number})`,
            });
          }
        }

        if (lines.length >= 2) {
          try {
            const je = this.addJournalEntry(
              `مبيعات المطعم - التاريخ: ${shiftDate} - الكاشير: ${cashierName} (${activeShift.shift_number})`,
              lines,
              consolidatedRef,
              walletAccountingLegs.length > 0 ? "USD" : shiftCurrency,
              shiftDate,
            );
            activeShift.generated_journal_refs = [
              ...(activeShift.generated_journal_refs || []),
              je.reference || je.id,
            ];
          } catch (err) {
            console.warn("Could not post consolidated restaurant shift journal entry:", err);
          }
        }
      }
    }

    if (this.state.restaurantActiveShift?.id === activeShift.id) {
      this.state.restaurantActiveShift = null;
    }

    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: activeShift.id,
      shift_type: "restaurant",
      shift_number: activeShift.shift_number,
      auto_shift_number: activeShift.auto_shift_number,
      action: "CLOSE",
      status_before: "open",
      status_after: "closed",
      cashier_name: activeShift.cashier_name,
      cashier_id: activeShift.cashier_id,
      performed_by: this.state.currentUser || activeShift.cashier_name,
      details: `تم إغلاق وردية المطعم (${activeShift.shift_number}) وترحيل محافظ العملات للخزائن المرتبطة وقيد المبيعات الموحد لدفتر الأستاذ`,
      metadata: {
        end_at: activeShift.end_at,
        closing_notes: closingNotes,
        orders_count: activeShift.orders_count,
        total_sales: activeShift.total_sales,
        total_refunds: activeShift.total_refunds,
        net_total: activeShift.net_total,
        payment_breakdown: activeShift.payment_breakdown,
        destination_transfers: destinationTransfers,
        operational_balances: opBalancesAtClose,
      },
    });

    this.notify();
    this.logAction(
      "POS",
      "إغلاق وردية مطعم",
      `تم إغلاق وردية المطعم (${activeShift.shift_number}) وترحيل محافظ العملات وقيد مبيعات المطعم الموحد لدفتر الأستاذ`,
      "UPDATE",
    );
    return activeShift;
  }

  /**
   * Diagnostic and recovery tool: allows recovering or updating any shift state
   */
  recoverShiftState(
    shiftId: string,
    targetStatus: "open" | "closed",
    makeActive?: boolean,
  ): boolean {
    const isPark =
      shiftId.startsWith("shift-park-") ||
      (this.state.parkShifts || []).some((s) => s.id === shiftId);
    if (isPark) {
      const shift = (this.state.parkShifts || []).find((s) => s.id === shiftId);
      if (!shift) throw new Error("وردية التذاكر غير موجودة!");
      const prevStatus = shift.status;
      shift.status = targetStatus;
      if (targetStatus === "open") {
        shift.end_at = undefined;
        if (makeActive) {
          this.state.parkActiveShift = shift;
        }
      } else {
        shift.end_at = shift.end_at || new Date().toISOString();
        if (this.state.parkActiveShift?.id === shiftId) {
          this.state.parkActiveShift = null;
        }
      }
      this.saveState();
      this.saveToIDB(this.state);
      shiftAuditService.logShiftAction({
        shift_id: shift.id,
        shift_type: "park",
        shift_number: shift.shift_number,
        auto_shift_number: shift.auto_shift_number,
        action: "RECOVER_STATE",
        status_before: prevStatus,
        status_after: targetStatus,
        details: `إصلاح حالة الوردية يدوياً بواسطة المطور/المسؤول من "${prevStatus}" إلى "${targetStatus}"`,
        performed_by: this.state.currentUser || "مسؤول النظام",
      });
      this.notify();
      return true;
    } else {
      const shift = (this.state.restaurantShifts || []).find((s) => s.id === shiftId);
      if (!shift) throw new Error("وردية المطعم غير موجودة!");
      const prevStatus = shift.status;
      shift.status = targetStatus;
      if (targetStatus === "open") {
        shift.end_at = undefined;
        if (makeActive) {
          this.state.restaurantActiveShift = shift;
        }
      } else {
        shift.end_at = shift.end_at || new Date().toISOString();
        if (this.state.restaurantActiveShift?.id === shiftId) {
          this.state.restaurantActiveShift = null;
        }
      }
      this.saveState();
      shiftAuditService.logShiftAction({
        shift_id: shift.id,
        shift_type: "restaurant",
        shift_number: shift.shift_number,
        auto_shift_number: shift.auto_shift_number,
        action: "RECOVER_STATE",
        status_before: prevStatus,
        status_after: targetStatus,
        details: `إصلاح حالة وردية المطعم يدوياً من "${prevStatus}" إلى "${targetStatus}"`,
        performed_by: this.state.currentUser || "مسؤول النظام",
      });
      this.notify();
      return true;
    }
  }

  getRestaurantRefundRecords(shiftId?: string): RestaurantRefundRecord[] {
    const all = this.state.restaurantRefundRecords || [];
    if (!shiftId) return all;
    return all.filter((r) => r.shift_id === shiftId);
  }

  refundRestaurantOrder(payload: {
    order_number: number;
    refund_amount: number;
    refund_reason: string;
    payment_method?: "cash" | "card" | "wallet";
    currency?: string;
    treasury_id?: string;
    cashier_name?: string;
    items_summary?: string;
  }): RestaurantRefundRecord {
    const orderNum = Number(payload.order_number || 0);
    const refundAmt = Number(payload.refund_amount || 0);
    if (!Number.isFinite(refundAmt) || refundAmt <= 0) {
      throw new Error("يجب أن يكون مبلغ المرتجع أكبر من صفر.");
    }

    const journalRef = `REF-${orderNum}`;
    const orderSaleRef = `INV-${orderNum}`;

    if (!this.state.restaurantRefundRecords) {
      this.state.restaurantRefundRecords = [];
    }

    const existingRefundsForOrder = this.state.restaurantRefundRecords.filter(
      (r) => Number(r.order_number) === orderNum,
    );
    const alreadyRefundedAmount = existingRefundsForOrder.reduce(
      (sum, r) => sum + Number(r.refund_amount || 0),
      0,
    );

    const hasRefundTxInTreasury = (this.state.treasuryTransactions || []).some(
      (tx) => tx.type === "refund" && tx.related_entity_id === journalRef,
    );

    const originalSaleTx = (this.state.treasuryTransactions || []).find(
      (tx) =>
        tx.type === "sales" &&
        (tx.related_entity_id === orderSaleRef ||
          (typeof tx.note === "string" && tx.note.includes(`طلب رقم #${orderNum}`))),
    );

    if (originalSaleTx) {
      const maxRefundable = Number(originalSaleTx.amount || 0);
      if (alreadyRefundedAmount >= maxRefundable - 0.005) {
        throw new Error(`الطلب رقم #${orderNum} تم استرجاعه بالكامل مسبقاً ولا يمكن استرجاعه مرتين.`);
      }
      if (alreadyRefundedAmount + refundAmt > maxRefundable + 0.01) {
        throw new Error(
          `مبلغ المرتجع (${refundAmt}) يتجاوز الرصيد القابل للاسترداد للطلب #${orderNum} (${(maxRefundable - alreadyRefundedAmount).toFixed(2)}).`,
        );
      }
    } else if (existingRefundsForOrder.length > 0 || hasRefundTxInTreasury) {
      throw new Error(`الطلب رقم #${orderNum} تم استرجاعه مسبقاً ولا يمكن استرجاعه مرتين.`);
    }

    const currentShift = this.getActiveRestaurantShift() || this.getOrCreateActiveRestaurantShift();
    const origMovementPreview = currentShift.wallet_movements?.[orderSaleRef];
    const currency = payload.currency || origMovementPreview?.currency || "USD";
    const paymentMethod = payload.payment_method || "cash";
    const cashierName = payload.cashier_name || currentShift.cashier_name || "كاشير المطعم";

    const refundRecord: RestaurantRefundRecord = {
      id: "ref-" + Date.now(),
      order_number: payload.order_number,
      shift_id: currentShift.id,
      shift_number: currentShift.shift_number,
      refund_amount: refundAmt,
      refund_reason: payload.refund_reason || "استرداد قيمة الطلب",
      created_at: new Date().toISOString(),
      journal_ref: journalRef,
      cashier_name: cashierName,
      payment_method: paymentMethod,
      currency: currency,
      items_summary: payload.items_summary,
    };

    this.state.restaurantRefundRecords.unshift(refundRecord);

    if (currentShift.generated_journal_refs) {
      currentShift.generated_journal_refs.push(journalRef);
    } else {
      currentShift.generated_journal_refs = [journalRef];
    }

    // Deduct from operational wallet (if open shift uses wallets) OR linked real treasury (post-close / legacy)
    const currencyUpper = String(currency || "USD").toUpperCase();
    const origMovement = currentShift.wallet_movements?.[orderSaleRef];
    const usedOpenWallet =
      currentShift.status === "open" &&
      (!originalSaleTx || Boolean(origMovement && !origMovement.reversed));

    if (usedOpenWallet) {
      const opWallets = this.getRestaurantOperationalTreasuries();
      const targetWallet = opWallets.find((w) => w.currency === currencyUpper) || opWallets[0];
      if (targetWallet) {
        if (origMovement && !origMovement.reversed && Math.abs(refundAmt - Number(origMovement.amount || 0)) < 0.05) {
          const usdW = opWallets.find((w) => w.currency === "USD");
          const sspW = opWallets.find((w) => w.currency === "SSP");
          if (usdW) usdW.balance = Number(((usdW.balance || 0) - Number(origMovement.usd || 0)).toFixed(2));
          if (sspW) sspW.balance = Math.round((sspW.balance || 0) - Number(origMovement.ssp || 0));
          origMovement.reversed = true;
        } else {
          targetWallet.balance =
            targetWallet.currency === "SSP"
              ? Math.round((targetWallet.balance || 0) - refundAmt)
              : Number(((targetWallet.balance || 0) - refundAmt).toFixed(2));
        }
        targetWallet.updated_at = new Date().toISOString();
      }
    } else {
      const matchingWallet = this.getRestaurantOperationalTreasuries().find(
        (w) => w.currency === currencyUpper,
      );
      const targetTreasuryId =
        payload.treasury_id ||
        originalSaleTx?.treasury_id ||
        matchingWallet?.linked_real_treasury_id ||
        this.state.treasuries.find((t) => t.linked_to_restaurant && !t.deleted)?.id ||
        "tr-1";

      try {
        this.addTreasuryTransaction(
          targetTreasuryId,
          "refund",
          refundAmt,
          currency,
          `مرتجع مبيعات المطعم - طلب رقم #${payload.order_number} - سبب: ${payload.refund_reason}`,
          journalRef,
          paymentMethod,
          undefined,
          true,
        );
      } catch (err) {
        console.error("Error adding treasury transaction for refund:", err);
      }
    }

    // Update shift refund totals
    currentShift.total_refunds = (currentShift.total_refunds || 0) + refundAmt;
    currentShift.refunds_count = (currentShift.refunds_count || 0) + 1;
    currentShift.net_total = Math.max(
      0,
      (currentShift.total_sales || 0) - currentShift.total_refunds,
    );

    this.saveState();
    this.notify();
    this.logAction(
      "POS",
      "تسجيل حركة مرتجع",
      `تم تسجيل حركة مرتجع بقيمة ${refundAmt} ${currency} للطلب #${payload.order_number} وردية (${currentShift.shift_number})`,
      "CREATE",
    );

    return refundRecord;
  }

  recordRestaurantRefund(payload: {
    order_id?: string;
    order_number: number;
    amount: number;
    currency?: string;
    payment_method?: string;
    reason: string;
    treasury_id?: string;
    container_id?: string;
  }) {
    const pmRaw = String(payload.payment_method || "cash").toLowerCase();
    const pm: "cash" | "card" | "wallet" = pmRaw.includes("card")
      ? "card"
      : pmRaw.includes("wallet")
        ? "wallet"
        : "cash";
    return this.refundRestaurantOrder({
      order_number: Number(payload.order_number || 0),
      refund_amount: Number(payload.amount || 0),
      refund_reason: payload.reason || "مرتجع مبيعات المطعم",
      payment_method: pm,
      currency: payload.currency || "USD",
      treasury_id: payload.treasury_id,
    });
  }

  canVoidRestaurantOrder(orderOrShiftId: any): {
    allowed: boolean;
    reason?: string;
    shift?: RestaurantShift;
  } {
    const shifts = this.state.restaurantShifts || [];
    let matchedShift: RestaurantShift | undefined;

    if (typeof orderOrShiftId === "string") {
      matchedShift = shifts.find(
        (s) => s.id === orderOrShiftId || s.shift_number === orderOrShiftId,
      );
    } else if (orderOrShiftId && typeof orderOrShiftId === "object") {
      const ord = orderOrShiftId;
      const ordRef = ord.order_number ? `INV-${ord.order_number}` : "";
      if (ord.shift_id) {
        matchedShift = shifts.find((s) => s.id === ord.shift_id);
      }
      if (!matchedShift && ord.shift_number) {
        matchedShift = shifts.find((s) => s.shift_number === ord.shift_number);
      }
      if (!matchedShift && ordRef) {
        matchedShift = shifts.find(
          (s) =>
            Array.isArray(s.generated_journal_refs) && s.generated_journal_refs.includes(ordRef),
        );
      }
      if (!matchedShift && ord.created_at) {
        const orderTime = new Date(ord.created_at).getTime();
        matchedShift = shifts.find((s) => {
          const start = new Date(s.start_at).getTime() - 60000;
          const end = s.end_at ? new Date(s.end_at).getTime() + 60000 : Date.now() + 3600000;
          return orderTime >= start && orderTime <= end;
        });
      }
    }

    if (!matchedShift) {
      const active = this.getActiveRestaurantShift();
      if (active && active.status === "open") {
        matchedShift = active;
      }
    }

    if (!matchedShift || matchedShift.status !== "open") {
      return {
        allowed: false,
        reason:
          "لا يمكن حذف الفاتورة (Void) إلا إذا كانت وردية المطعم مفتوحة حالياً. للورديات المغلقة استخدم إجراء المرتجع.",
      };
    }

    return { allowed: true, shift: matchedShift };
  }

  voidRestaurantOrder(payload: {
    order_id?: string;
    order_number: number;
    amount?: number;
    currency?: string;
    payment_method?: string;
    reason?: string;
    shift_id?: string;
    shift_number?: string;
    created_at?: string;
    items?: any[];
    order_snapshot?: any;
  }) {
    const check = this.canVoidRestaurantOrder(payload);
    if (!check.allowed || !check.shift) {
      throw new Error(
        check.reason ||
          "لا يمكن حذف الفاتورة (Void) إلا إذا كانت وردية المطعم مفتوحة حالياً.",
      );
    }

    const targetShift = check.shift;
    const orderNum = Number(payload.order_number || 0);
    const orderRef = `INV-${orderNum}`;
    const reason =
      (payload.reason && payload.reason.trim()) ||
      "حذف فاتورة مطعم (Void) أثناء الوردية المفتوحة";
    const actor = this.state.currentUser || targetShift.cashier_name || "POS";

    // Find linked sales treasury transaction to reverse exact amount and currency
    const salesTx = (this.state.treasuryTransactions || []).find(
      (tx) =>
        tx.related_entity_id === orderRef ||
        (typeof tx.note === "string" && tx.note.includes(`طلب رقم #${orderNum}`)),
    );

    const voidAmt = Number(payload.amount ?? salesTx?.amount ?? 0);
    const voidCurrency = String(payload.currency || salesTx?.currency || targetShift.currency || "USD").toUpperCase();
    const pmRaw = String(payload.payment_method || salesTx?.payment_method || "cash").toLowerCase();

    // Remove the sales treasury transaction and adjust treasury + container balance
    if (salesTx) {
      const tr = (this.state.treasuries || []).find((t) => t.id === salesTx.treasury_id);
      if (tr) {
        const txCurr = String(salesTx.currency || tr.currency || "USD").toUpperCase();
        const trCurr = String(tr.currency || "USD").toUpperCase();
        const rate = txCurr !== trCurr ? this.getExchangeRate(txCurr) || 1 : 1;
        const deltaInTrCurr =
          txCurr === trCurr
            ? Number(salesTx.amount || 0)
            : trCurr === "USD"
              ? Number(salesTx.amount || 0) / rate
              : Number(salesTx.amount || 0) * rate;
        tr.balance = Math.max(0, Number(tr.balance || 0) - deltaInTrCurr);
        if ((tr as any).available_balance !== undefined) {
          (tr as any).available_balance = tr.balance;
        }
        if (Array.isArray(tr.containers)) {
          const cnt =
            tr.containers.find((c: any) => c.id === (salesTx as any).container_id) ||
            tr.containers.find(
              (c: any) =>
                c.currency === txCurr &&
                ((pmRaw.includes("card") && c.id.includes("card")) ||
                  (pmRaw.includes("wallet") && c.id.includes("wallet")) ||
                  (!pmRaw.includes("card") && !pmRaw.includes("wallet") && c.id.includes("cash"))),
            ) ||
            tr.containers.find((c: any) => c.currency === txCurr);
          if (cnt) {
            cnt.balance = Math.max(0, Number(cnt.balance || 0) - Number(salesTx.amount || 0));
          }
        }
      }
      this.state.treasuryTransactions = (this.state.treasuryTransactions || []).filter(
        (tx) =>
          tx.id !== salesTx.id &&
          tx.related_entity_id !== orderRef &&
          !(typeof tx.note === "string" && tx.note.includes(`طلب رقم #${orderNum}`)),
      );
    } else if (targetShift.wallet_movements?.[orderRef] && !targetShift.wallet_movements[orderRef].reversed) {
      const mov = targetShift.wallet_movements[orderRef];
      const opWallets = this.getRestaurantOperationalTreasuries();
      const usdW = opWallets.find((w) => w.currency === "USD");
      const sspW = opWallets.find((w) => w.currency === "SSP");
      if (usdW) usdW.balance = Number(((usdW.balance || 0) - Number(mov.usd || 0)).toFixed(2));
      if (sspW) sspW.balance = Math.round((sspW.balance || 0) - Number(mov.ssp || 0));
      mov.reversed = true;
    }

    // Update open restaurant shift totals
    if (Array.isArray(targetShift.generated_journal_refs)) {
      targetShift.generated_journal_refs = targetShift.generated_journal_refs.filter(
        (r) => r !== orderRef,
      );
    }
    targetShift.orders_count = Math.max(0, Number(targetShift.orders_count || 1) - 1);
    targetShift.total_sales = Math.max(0, Number(targetShift.total_sales || 0) - voidAmt);
    targetShift.net_total = Math.max(
      0,
      Number(targetShift.total_sales || 0) - Number(targetShift.total_refunds || 0),
    );
    if (targetShift.payment_breakdown) {
      if (pmRaw.includes("card")) {
        targetShift.payment_breakdown.card = Math.max(
          0,
          Number(targetShift.payment_breakdown.card || 0) - voidAmt,
        );
      } else if (pmRaw.includes("wallet")) {
        targetShift.payment_breakdown.wallet = Math.max(
          0,
          Number(targetShift.payment_breakdown.wallet || 0) - voidAmt,
        );
      } else {
        targetShift.payment_breakdown.cash = Math.max(
          0,
          Number(targetShift.payment_breakdown.cash || 0) - voidAmt,
        );
      }
    }

    // Remove from sales_invoices if present
    if (Array.isArray((this.state as any).sales_invoices)) {
      (this.state as any).sales_invoices = (this.state as any).sales_invoices.filter(
        (inv: any) => inv?.order_number !== orderNum && inv?.id !== payload.order_id,
      );
    }

    // Remove the receipt from pos_local_orders in localStorage
    let removedLocalOrder: any = null;
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const localOrders = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
        if (Array.isArray(localOrders)) {
          removedLocalOrder =
            localOrders.find(
              (o: any) =>
                (payload.order_id && o.id === payload.order_id) ||
                Number(o.order_number) === orderNum,
            ) || null;
          const remaining = localOrders.filter(
            (o: any) =>
              !(
                (payload.order_id && o.id === payload.order_id) ||
                Number(o.order_number) === orderNum
              ),
          );
          localStorage.setItem("pos_local_orders", JSON.stringify(remaining));
        }
      } catch {
        // ignore storage errors
      }
    }

    this.recalculateAccountBalances();
    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: targetShift.id,
      shift_type: "restaurant",
      shift_number: targetShift.shift_number,
      auto_shift_number: targetShift.auto_shift_number,
      action: "DELETE",
      status_before: "open",
      status_after: "open",
      cashier_name: targetShift.cashier_name,
      cashier_id: targetShift.cashier_id,
      performed_by: actor,
      details: `حذف فاتورة مطعم (Void) رقم #${orderNum} بمبلغ ${voidAmt} ${voidCurrency} من الوردية المفتوحة (${targetShift.shift_number}) - السبب: ${reason}`,
      metadata: {
        voided_order: removedLocalOrder || payload,
        reason,
      },
    });

    this.logAction(
      actor,
      "حذف فاتورة مطعم (Void)",
      `تم حذف الفاتورة والإيصال رقم #${orderNum} نهائياً (Void) من وردية المطعم المفتوحة (${targetShift.shift_number}) بمبلغ ${voidAmt} ${voidCurrency} مع بقاء الإجراء مسجلاً في سجل العمليات. السبب: ${reason}`,
      "VOID",
      removedLocalOrder || payload,
      { voided: true, shift_id: targetShift.id, reason },
    );

    this.notify();
    return { voided: true, order_number: orderNum, shift_id: targetShift.id };
  }

  canWaiveRestaurantOrder(orderOrShiftId: any): {
    allowed: boolean;
    reason?: string;
    shift?: RestaurantShift;
  } {
    if (orderOrShiftId && typeof orderOrShiftId === "object") {
      const ord = orderOrShiftId;
      if (ord.status === "cancelled" || ord.status === "refunded") {
        return {
          allowed: false,
          reason: "لا يمكن عمل ويف (إعفاء) لفاتورة تم إرجاعها أو إلغاؤها مسبقاً.",
        };
      }
      if (
        ord.is_waived === true ||
        ord.waived === true ||
        (typeof ord.notes === "string" && ord.notes.includes("[WAIVED]"))
      ) {
        return {
          allowed: false,
          reason: "تم عمل ويف (إعفاء) لهذه الفاتورة مسبقاً وقيمتها أصبحت صفراً.",
        };
      }
    }

    const shifts = this.state.restaurantShifts || [];
    let matchedShift: RestaurantShift | undefined;

    if (typeof orderOrShiftId === "string") {
      matchedShift = shifts.find(
        (s) => s.id === orderOrShiftId || s.shift_number === orderOrShiftId,
      );
    } else if (orderOrShiftId && typeof orderOrShiftId === "object") {
      const ord = orderOrShiftId;
      const ordRef = ord.order_number ? `INV-${ord.order_number}` : "";
      if (ord.shift_id) {
        matchedShift = shifts.find((s) => s.id === ord.shift_id);
      }
      if (!matchedShift && ord.shift_number) {
        matchedShift = shifts.find((s) => s.shift_number === ord.shift_number);
      }
      if (!matchedShift && ordRef) {
        matchedShift = shifts.find(
          (s) =>
            Array.isArray(s.generated_journal_refs) && s.generated_journal_refs.includes(ordRef),
        );
      }
      if (!matchedShift && ord.created_at) {
        const orderTime = new Date(ord.created_at).getTime();
        matchedShift = shifts.find((s) => {
          const start = new Date(s.start_at).getTime() - 60000;
          const end = s.end_at ? new Date(s.end_at).getTime() + 60000 : Date.now() + 3600000;
          return orderTime >= start && orderTime <= end;
        });
      }
    }

    // Only allow fallback to active open shift if the order has no conflicting shift/timestamp before open shift start
    if (!matchedShift) {
      const active = this.getActiveRestaurantShift();
      if (active && active.status === "open") {
        const ordCreatedAt =
          orderOrShiftId && typeof orderOrShiftId === "object"
            ? orderOrShiftId.created_at
            : undefined;
        if (
          !ordCreatedAt ||
          new Date(ordCreatedAt).getTime() >= new Date(active.start_at).getTime() - 60000
        ) {
          matchedShift = active;
        }
      }
    }

    if (!matchedShift || matchedShift.status !== "open") {
      return {
        allowed: false,
        reason:
          "لا يمكن عمل ويف (إعفاء) للفاتورة بعد إغلاق الوردية. يُسمح بالويف فقط خلال نفس الوردية المفتوحة.",
      };
    }

    return { allowed: true, shift: matchedShift };
  }

  /**
   * Waive (Comp / Zero-out) a restaurant invoice inside its currently OPEN shift ONLY.
   * Sets monetary value to 0.00 and reverses treasury/shift sales figures while keeping
   * all deducted inventory ingredients untouched.
   */
  waiveRestaurantOrder(payload: {
    order_id?: string;
    order_number: number;
    amount?: number;
    currency?: string;
    payment_method?: string;
    reason?: string;
    shift_id?: string;
    shift_number?: string;
    created_at?: string;
    order_snapshot?: any;
  }) {
    const check = this.canWaiveRestaurantOrder({
      ...(payload.order_snapshot || {}),
      id: payload.order_id || payload.order_snapshot?.id,
      order_number: payload.order_number,
      shift_id: payload.shift_id || payload.order_snapshot?.shift_id,
      shift_number: payload.shift_number || payload.order_snapshot?.shift_number,
      created_at: payload.created_at || payload.order_snapshot?.created_at,
    });
    if (!check.allowed || !check.shift) {
      throw new Error(
        check.reason ||
          "لا يمكن عمل ويف (إعفاء) للفاتورة بعد إغلاق الوردية. يُسمح بالويف فقط خلال نفس الوردية المفتوحة.",
      );
    }

    const targetShift = check.shift;
    const orderNum = Number(payload.order_number || 0);
    const orderRef = `INV-${orderNum}`;
    const reason =
      (payload.reason && payload.reason.trim()) ||
      "ضيافة / إعفاء فاتورة (Waive) أثناء الوردية المفتوحة";
    const actor = this.state.currentUser || targetShift.cashier_name || "POS";
    const nowIso = new Date().toISOString();

    // Find linked sales treasury transaction to reverse ONLY the monetary deposit
    const salesTx = (this.state.treasuryTransactions || []).find(
      (tx) =>
        tx.related_entity_id === orderRef ||
        (typeof tx.note === "string" && tx.note.includes(`طلب رقم #${orderNum}`)),
    );

    const waiveAmt = Math.max(0, Number(payload.amount ?? salesTx?.amount ?? 0));
    const waiveCurrency = String(
      payload.currency || salesTx?.currency || targetShift.currency || "USD",
    ).toUpperCase();
    const pmRaw = String(payload.payment_method || salesTx?.payment_method || "cash").toLowerCase();

    // Reverse the sales treasury transaction and adjust treasury + container balance
    if (salesTx) {
      const tr = (this.state.treasuries || []).find((t) => t.id === salesTx.treasury_id);
      if (tr) {
        const txCurr = String(salesTx.currency || tr.currency || "USD").toUpperCase();
        const trCurr = String(tr.currency || "USD").toUpperCase();
        const rate = txCurr !== trCurr ? this.getExchangeRate(txCurr) || 1 : 1;
        const deltaInTrCurr =
          txCurr === trCurr
            ? Number(salesTx.amount || 0)
            : trCurr === "USD"
              ? Number(salesTx.amount || 0) / rate
              : Number(salesTx.amount || 0) * rate;
        tr.balance = Math.max(0, Number(tr.balance || 0) - deltaInTrCurr);
        if ((tr as any).available_balance !== undefined) {
          (tr as any).available_balance = tr.balance;
        }
        if (Array.isArray(tr.containers)) {
          const cnt =
            tr.containers.find((c: any) => c.id === (salesTx as any).container_id) ||
            tr.containers.find(
              (c: any) =>
                c.currency === txCurr &&
                ((pmRaw.includes("card") && c.id.includes("card")) ||
                  (pmRaw.includes("wallet") && c.id.includes("wallet")) ||
                  (!pmRaw.includes("card") && !pmRaw.includes("wallet") && c.id.includes("cash"))),
            ) ||
            tr.containers.find((c: any) => c.currency === txCurr);
          if (cnt) {
            cnt.balance = Math.max(0, Number(cnt.balance || 0) - Number(salesTx.amount || 0));
          }
        }
      }
      this.state.treasuryTransactions = (this.state.treasuryTransactions || []).filter(
        (tx) =>
          tx.id !== salesTx.id &&
          tx.related_entity_id !== orderRef &&
          !(typeof tx.note === "string" && tx.note.includes(`طلب رقم #${orderNum}`)),
      );
    } else if (targetShift.wallet_movements?.[orderRef] && !targetShift.wallet_movements[orderRef].reversed) {
      const mov = targetShift.wallet_movements[orderRef];
      const opWallets = this.getRestaurantOperationalTreasuries();
      const usdW = opWallets.find((w) => w.currency === "USD");
      const sspW = opWallets.find((w) => w.currency === "SSP");
      if (usdW) usdW.balance = Number(((usdW.balance || 0) - Number(mov.usd || 0)).toFixed(2));
      if (sspW) sspW.balance = Math.round((sspW.balance || 0) - Number(mov.ssp || 0));
      mov.reversed = true;
    }

    // Update open restaurant shift monetary totals (order stays recorded with value 0.00; inventory untouched)
    targetShift.total_sales = Math.max(0, Number(targetShift.total_sales || 0) - waiveAmt);
    targetShift.net_total = Math.max(
      0,
      Number(targetShift.total_sales || 0) - Number(targetShift.total_refunds || 0),
    );
    targetShift.waived_orders_count = Number(targetShift.waived_orders_count || 0) + 1;
    targetShift.total_waived_amount = Number(
      (Number(targetShift.total_waived_amount || 0) + waiveAmt).toFixed(2),
    );
    if (targetShift.payment_breakdown) {
      if (pmRaw.includes("card")) {
        targetShift.payment_breakdown.card = Math.max(
          0,
          Number(targetShift.payment_breakdown.card || 0) - waiveAmt,
        );
      } else if (pmRaw.includes("wallet")) {
        targetShift.payment_breakdown.wallet = Math.max(
          0,
          Number(targetShift.payment_breakdown.wallet || 0) - waiveAmt,
        );
      } else {
        targetShift.payment_breakdown.cash = Math.max(
          0,
          Number(targetShift.payment_breakdown.cash || 0) - waiveAmt,
        );
      }
    }

    const existingNotesRaw = String(payload.order_snapshot?.notes || "").trim();
    const waiveNoteLine = `[WAIVED] ويف/إعفاء فاتورة (القيمة الأصلية: ${waiveAmt} ${waiveCurrency}) - السبب: ${reason} - بدون إرجاع المخزون`;
    const updatedNotes = existingNotesRaw
      ? `${existingNotesRaw} | ${waiveNoteLine}`
      : waiveNoteLine;

    // Update sales_invoices in store if present
    if (Array.isArray((this.state as any).sales_invoices)) {
      (this.state as any).sales_invoices = (this.state as any).sales_invoices.map((inv: any) =>
        inv?.order_number === orderNum || (payload.order_id && inv?.id === payload.order_id)
          ? {
              ...inv,
              total: 0,
              subtotal: 0,
              tax: 0,
              payment_amount: 0,
              is_waived: true,
              waived_original_amount: waiveAmt,
              waived_currency: waiveCurrency,
              waived_reason: reason,
              waived_at: nowIso,
              waived_by: actor,
              notes: updatedNotes,
            }
          : inv,
      );
    }

    // Update pos_local_orders in localStorage so invoice remains visible with 0.00 value
    let beforeOrderSnapshot: any = payload.order_snapshot || null;
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      try {
        const localOrders = JSON.parse(localStorage.getItem("pos_local_orders") || "[]");
        if (Array.isArray(localOrders)) {
          const updatedLocal = localOrders.map((o: any) => {
            const matched =
              (payload.order_id && o.id === payload.order_id) ||
              (orderNum > 0 && Number(o.order_number) === orderNum);
            if (!matched) return o;
            beforeOrderSnapshot = o;
            const localNotes = String(o.notes || "").trim();
            const mergedNotes = localNotes.includes("[WAIVED]")
              ? localNotes
              : localNotes
                ? `${localNotes} | ${waiveNoteLine}`
                : waiveNoteLine;
            return {
              ...o,
              total: 0,
              subtotal: 0,
              tax: 0,
              payment_amount: 0,
              is_waived: true,
              waived_original_amount: waiveAmt,
              waived_currency: waiveCurrency,
              waived_reason: reason,
              waived_at: nowIso,
              waived_by: actor,
              notes: mergedNotes,
            };
          });
          localStorage.setItem("pos_local_orders", JSON.stringify(updatedLocal));
        }
      } catch {
        // ignore storage errors
      }
    }

    this.recalculateAccountBalances();
    this.saveState();

    shiftAuditService.logShiftAction({
      shift_id: targetShift.id,
      shift_type: "restaurant",
      shift_number: targetShift.shift_number,
      auto_shift_number: targetShift.auto_shift_number,
      action: "UPDATE",
      status_before: "open",
      status_after: "open",
      cashier_name: targetShift.cashier_name,
      cashier_id: targetShift.cashier_id,
      performed_by: actor,
      details: `ويف / إعفاء فاتورة مطعم (Waive) رقم #${orderNum} وتصفير قيمتها من ${waiveAmt} ${waiveCurrency} إلى 0.00 أثناء الوردية المفتوحة (${targetShift.shift_number}) مع بقاء خصم المخزون كما هو - السبب: ${reason}`,
      metadata: {
        waived: true,
        order_id: payload.order_id,
        order_number: orderNum,
        original_amount: waiveAmt,
        currency: waiveCurrency,
        inventory_restored: false,
        reason,
      },
    });

    this.logAction(
      actor,
      "ويف / إعفاء فاتورة مطعم (Waive)",
      `تم تصفير القيمة المالية للفاتورة رقم #${orderNum} (Waive) من ${waiveAmt} ${waiveCurrency} إلى 0.00 خلال الوردية المفتوحة (${targetShift.shift_number}) مع بقاء المواد المسحوبة من المخزن كما هي. السبب: ${reason}`,
      "UPDATE",
      beforeOrderSnapshot || payload,
      {
        waived: true,
        new_total: 0,
        original_amount: waiveAmt,
        currency: waiveCurrency,
        inventory_restored: false,
        shift_id: targetShift.id,
        reason,
      },
    );

    this.notify();
    return {
      waived: true,
      order_number: orderNum,
      shift_id: targetShift.id,
      original_amount: waiveAmt,
      currency: waiveCurrency,
      updated_notes: updatedNotes,
    };
  }

  // ===========================================================================
  // Employee Custody (صرف وتسوية عهد الموظفين)
  // ===========================================================================

  ensureEmployeeCustodyAccounts() {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    const custodyCode = "15010900";
    const expenseCode = "31010165";
    let added = false;

    if (!this.state.accounts.some((a) => a.code === custodyCode)) {
      this.state.accounts.push({
        code: custodyCode,
        name_ar: "عهد الموظفين النقدية",
        name_en: "Employee Cash Custodies",
        type: "asset",
        balance: 0,
        parent_code: "15010",
        level: 4,
        status: "active",
        initial_balance: 0,
      });
      added = true;
    }

    if (!this.state.accounts.some((a) => a.code === expenseCode)) {
      this.state.accounts.push({
        code: expenseCode,
        name_ar: "مصروفات ومشتريات العهد",
        name_en: "Custody Purchases & Expenses",
        type: "expense",
        balance: 0,
        parent_code: "31010",
        level: 4,
        status: "active",
        initial_balance: 0,
      });
      added = true;
    }

    if (added) {
      this.saveState();
    }
    return { custodyCode, expenseCode };
  }

  getEmployeeCustodies() {
    if (!Array.isArray(this.state.employeeCustodies)) {
      this.state.employeeCustodies = [];
    }
    return [...this.state.employeeCustodies].sort((a, b) =>
      String(b.created_at || "").localeCompare(String(a.created_at || "")),
    );
  }

  createEmployeeCustody(payload: {
    voucher_id?: string;
    voucher_reference?: string;
    employee_id: string;
    employee_name: string;
    employee_phone?: string;
    treasury_id: string;
    treasury_name?: string;
    amount: number;
    currency: string;
    purpose: string;
    cost_center?: string;
    department?: "mall" | "park" | "restaurant" | "admin";
    custody_account_code?: string;
    notes?: string;
    attachments?: Array<{
      id?: string;
      name: string;
      mime_type: string;
      data_url: string;
      size?: number;
      uploaded_at?: string;
    }>;
  }) {
    if (!payload.employee_id || !String(payload.employee_name || "").trim()) {
      throw new Error("يجب اختيار الموظف مستلم العهدة أولاً.");
    }
    const amt = Number(payload.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error("مبلغ العهدة يجب أن يكون أكبر من الصفر.");
    }
    const { custodyCode, expenseCode } = this.ensureEmployeeCustodyAccounts();
    if (!Array.isArray(this.state.employeeCustodies)) {
      this.state.employeeCustodies = [];
    }

    const treasury = this.state.treasuries.find((t) => t.id === payload.treasury_id);
    const chosenCurrency = String(payload.currency || treasury?.currency || "EGP").toUpperCase();
    const nowIso = new Date().toISOString();
    const seq = this.state.employeeCustodies.length + 1;
    const custodyNumber = `CST-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;

    const normalizedAttachments = Array.isArray(payload.attachments)
      ? payload.attachments
          .filter((a) => a && a.data_url)
          .map((a, idx) => ({
            id: a.id || `catt-${Date.now()}-${idx}`,
            name: a.name || `مرفق-${idx + 1}`,
            mime_type: a.mime_type || "application/octet-stream",
            data_url: a.data_url,
            size: a.size,
            uploaded_at: a.uploaded_at || nowIso,
          }))
      : [];

    const record: any = {
      id: `cst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      custody_number: custodyNumber,
      voucher_id: payload.voucher_id,
      voucher_reference: payload.voucher_reference,
      employee_id: String(payload.employee_id),
      employee_name: String(payload.employee_name).trim(),
      employee_phone: payload.employee_phone,
      treasury_id: payload.treasury_id,
      treasury_name: payload.treasury_name || treasury?.name_ar || "الخزينة الرئيسية",
      amount: Number(amt.toFixed(2)),
      currency: chosenCurrency,
      purpose: String(payload.purpose || "صرف عهدة مشتريات وتشغيل").trim(),
      cost_center: payload.cost_center || "الإدارة (Administration)",
      department: payload.department || "admin",
      custody_account_code: payload.custody_account_code || custodyCode,
      expense_account_code: expenseCode,
      status: "open",
      purchase_lines: [],
      attachments: normalizedAttachments,
      total_purchases: 0,
      difference_amount: Number(amt.toFixed(2)),
      notes: payload.notes,
      created_at: nowIso,
      created_by: this.state.currentUser || "admin",
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };

    this.state.employeeCustodies.unshift(record);

    if (payload.voucher_id && Array.isArray(this.state.vouchers)) {
      const linkedVoucher = this.state.vouchers.find((v) => v.id === payload.voucher_id);
      if (linkedVoucher) {
        linkedVoucher.is_custody = true;
        linkedVoucher.custody_id = record.id;
      }
    }

    this.logAction(
      this.state.currentUser || "admin",
      "صرف عهدة موظف",
      `تم تسجيل عهدة رقم ${custodyNumber} للموظف ${record.employee_name} بمبلغ ${record.amount.toLocaleString("en-US")} ${record.currency} من ${record.treasury_name}`,
      "CREATE",
      null,
      record,
    );

    this.saveState();
    this.notify();
    return record;
  }

  updateEmployeeCustody(
    custodyId: string,
    patch: {
      purpose?: string;
      notes?: string;
      cost_center?: string;
      expense_account_code?: string;
      purchase_lines?: Array<{
        id?: string;
        line_number?: number;
        description: string;
        quantity: number;
        unit_price: number;
        total?: number;
        receipt_number?: string;
        purchase_date?: string;
        notes?: string;
        account_code?: string;
        line_type?: "expense" | "inventory";
        inventory_id?: string;
        warehouse_id?: string;
        unit?: string;
      }>;
      inventory_receipt_document_id?: string;
      inventory_receipt_reference?: string;
      inventory_received_at?: string;
      attachments?: Array<{
        id?: string;
        name: string;
        mime_type: string;
        data_url: string;
        size?: number;
        uploaded_at?: string;
      }>;
    },
  ) {
    if (!Array.isArray(this.state.employeeCustodies)) {
      throw new Error("لا توجد عهد مسجلة.");
    }
    const idx = this.state.employeeCustodies.findIndex((c) => c.id === custodyId);
    if (idx === -1) {
      throw new Error("تعذر العثور على العهدة المطلوبة.");
    }
    const current = this.state.employeeCustodies[idx];
    if (current.status === "settled") {
      throw new Error("لا يمكن تعديل عهدة تمت تسويتها وإغلاقها نهائياً.");
    }

    const nowIso = new Date().toISOString();

    const nextPurchaseLines =
      patch.purchase_lines !== undefined
        ? patch.purchase_lines
            .filter((line) => line && (String(line.description || "").trim() || Number(line.unit_price || 0) > 0))
            .map((line, i) => {
              const qty = Math.max(0, Number(line.quantity || 0));
              const unitPrice = Math.max(0, Number(line.unit_price || 0));
              const computedTotal = Number((qty * unitPrice).toFixed(2));
              return {
                id: line.id || `cpl-${Date.now()}-${i}`,
                line_number: i + 1,
                description: String(line.description || `بند مشتريات #${i + 1}`).trim(),
                quantity: qty,
                unit_price: unitPrice,
                total: computedTotal,
                receipt_number: line.receipt_number ? String(line.receipt_number).trim() : undefined,
                purchase_date: line.purchase_date || nowIso.slice(0, 10),
                notes: line.notes ? String(line.notes).trim() : undefined,
                account_code: line.account_code ? String(line.account_code).trim() : undefined,
                line_type: line.line_type === "inventory" ? "inventory" : "expense",
                inventory_id: line.inventory_id ? String(line.inventory_id).trim() : undefined,
                warehouse_id: line.warehouse_id ? String(line.warehouse_id).trim() : undefined,
                unit: line.unit ? String(line.unit).trim() : undefined,
              };
            })
        : current.purchase_lines || [];

    const nextAttachments =
      patch.attachments !== undefined
        ? patch.attachments
            .filter((a) => a && a.data_url)
            .map((a, i) => ({
              id: a.id || `catt-${Date.now()}-${i}`,
              name: a.name || `مستند-${i + 1}`,
              mime_type: a.mime_type || "application/octet-stream",
              data_url: a.data_url,
              size: a.size,
              uploaded_at: a.uploaded_at || nowIso,
            }))
        : current.attachments || [];

    const totalPurchases = Number(
      nextPurchaseLines.reduce((sum, l) => sum + Number(l.total || 0), 0).toFixed(2),
    );
    const differenceAmount = Number((Number(current.amount || 0) - totalPurchases).toFixed(2));

    const updated = {
      ...current,
      ...(patch.purpose !== undefined ? { purpose: String(patch.purpose).trim() || current.purpose } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.cost_center !== undefined ? { cost_center: patch.cost_center } : {}),
      ...(patch.expense_account_code !== undefined
        ? { expense_account_code: patch.expense_account_code }
        : {}),
      ...(patch.inventory_receipt_document_id !== undefined
        ? { inventory_receipt_document_id: patch.inventory_receipt_document_id }
        : {}),
      ...(patch.inventory_receipt_reference !== undefined
        ? { inventory_receipt_reference: patch.inventory_receipt_reference }
        : {}),
      ...(patch.inventory_received_at !== undefined
        ? { inventory_received_at: patch.inventory_received_at }
        : {}),
      purchase_lines: nextPurchaseLines,
      attachments: nextAttachments,
      total_purchases: totalPurchases,
      difference_amount: differenceAmount,
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };

    this.state.employeeCustodies[idx] = updated;

    this.logAction(
      this.state.currentUser || "admin",
      "تحديث مشتريات ومستندات العهدة",
      `تم تحديث العهدة رقم ${updated.custody_number} للموظف ${updated.employee_name} (${nextPurchaseLines.length} بنود مشتريات بإجمالي ${totalPurchases.toLocaleString("en-US")} ${updated.currency}، ${nextAttachments.length} مرفقات)`,
      "UPDATE",
      current,
      updated,
    );

    this.saveState();
    this.notify();
    return updated;
  }

  settleEmployeeCustody(
    custodyId: string,
    options?: {
      settlement_treasury_id?: string;
      settlement_notes?: string;
      expense_account_code?: string;
      settlement_date?: string;
      inventory_asset_account_code?: string;
    },
  ) {
    if (!Array.isArray(this.state.employeeCustodies)) {
      throw new Error("لا توجد عهد مسجلة.");
    }
    const idx = this.state.employeeCustodies.findIndex((c) => c.id === custodyId);
    if (idx === -1) {
      throw new Error("تعذر العثور على العهدة المطلوبة.");
    }
    const current = this.state.employeeCustodies[idx];
    if (current.status === "settled") {
      throw new Error("تمت تسوية هذه العهدة مسبقاً.");
    }

    const { custodyCode, expenseCode } = this.ensureEmployeeCustodyAccounts();
    const finalCustodyAcc = current.custody_account_code || custodyCode;
    const finalExpenseAcc = options?.expense_account_code || current.expense_account_code || expenseCode;
    const currency = String(current.currency || "EGP").toUpperCase();
    const rate = this.getExchangeRate(currency);

    const lines = Array.isArray(current.purchase_lines) ? current.purchase_lines : [];
    const totalPurchases = Number(
      lines.reduce((sum, l) => sum + Number(l.total || 0), 0).toFixed(2),
    );
    const custodyAmount = Number(Number(current.amount || 0).toFixed(2));
    const difference = Number((custodyAmount - totalPurchases).toFixed(2));

    const settlementAction: "return_to_treasury" | "pay_employee" | "exact_match" =
      difference > 0.005
        ? "return_to_treasury"
        : difference < -0.005
          ? "pay_employee"
          : "exact_match";

    const settlementTreasury =
      this.state.treasuries.find((t) => !t.deleted && t.id === options?.settlement_treasury_id) ||
      this.state.treasuries.find((t) => !t.deleted && t.id === current.treasury_id) ||
      this.state.treasuries.find((t) => !t.deleted && t.currency?.toUpperCase() === currency) ||
      this.state.treasuries.find((t) => !t.deleted);

    const treasuryAccCode = settlementTreasury
      ? this.resolveTreasuryAccountCode(settlementTreasury, currency)
      : currency === "USD"
        ? "13010100"
        : currency === "SSP"
          ? "13010110"
          : "13010130";

    const absDiff = Number(Math.abs(difference).toFixed(2));
    const nowIso = new Date().toISOString();
    const settlementDate = options?.settlement_date || nowIso.slice(0, 10);

    // 1. Move cash difference into/out of treasury automatically
    if (settlementTreasury && absDiff > 0.005) {
      if (settlementAction === "return_to_treasury") {
        this.addTreasuryTransaction(
          settlementTreasury.id,
          "deposit",
          absDiff,
          currency,
          `رد متبقي تسوية عهدة #${current.custody_number} - الموظف: ${current.employee_name}`,
          current.id,
          settlementTreasury.type || "cash",
          undefined,
          true,
        );
      } else if (settlementAction === "pay_employee") {
        this.addTreasuryTransaction(
          settlementTreasury.id,
          "withdrawal",
          absDiff,
          currency,
          `صرف فرق تسوية عهدة #${current.custody_number} للموظف: ${current.employee_name}`,
          current.id,
          settlementTreasury.type || "cash",
          undefined,
          true,
        );
      }
    }

    // 2. Post balanced Double-Entry Accounting Journal automatically in the background
    const jeLines: Array<{
      account_code: string;
      debit: number;
      credit: number;
      currency: string;
      rate: number;
      cost_center?: string;
      description: string;
    }> = [];

    if (totalPurchases > 0.005) {
      const activeExpenseAccounts = this.state.accounts || [];
      lines.forEach((line, index) => {
        const lineAmount = Number(Number(line.total || 0).toFixed(2));
        if (lineAmount <= 0.005) return;

        const isInventoryLine = line.line_type === "inventory";
        const lineAccountCode = String(
          isInventoryLine
            ? options?.inventory_asset_account_code || ""
            : line.account_code || finalExpenseAcc,
        ).trim();
        const lineAccount = activeExpenseAccounts.find((account) => account.code === lineAccountCode);
        const validAccountLevel =
          Number(lineAccount?.level) === 4 ||
          (!lineAccount?.level && String(lineAccount?.code || "").length >= 6);
        const validAccount =
          Boolean(lineAccount) &&
          lineAccount?.status === "active" &&
          validAccountLevel &&
          (isInventoryLine ? lineAccount?.type === "asset" : lineAccount?.type === "expense");
        if (!validAccount) {
          throw new Error(
            isInventoryLine
              ? "اختر حساب أصل نشطاً للمخزون من المستوى الرابع قبل تسوية العهدة."
              : `الحساب المحاسبي المحدد لبند العهدة رقم ${index + 1} غير موجود أو ليس حساب مصروفات نشطاً من المستوى الرابع.`,
          );
        }

        const receiptLabel = line.receipt_number ? ` | فاتورة: ${line.receipt_number}` : "";
        const stockLabel =
          isInventoryLine
            ? ` | صنف مخزني: ${line.description} | الكمية: ${Number(line.quantity || 0)} ${line.unit || "وحدة"}`
            : "";
        jeLines.push({
          account_code: lineAccountCode,
          debit: lineAmount,
          credit: 0,
          currency,
          rate,
          cost_center: current.cost_center || "الإدارة (Administration)",
          description: `${line.description || `مشتريات العهدة - بند ${index + 1}`} — عهدة #${current.custody_number} - ${current.employee_name}${receiptLabel}${stockLabel}`,
        });
      });
    }

    if (settlementAction === "return_to_treasury" && absDiff > 0.005) {
      jeLines.push({
        account_code: treasuryAccCode,
        debit: absDiff,
        credit: 0,
        currency,
        rate,
        description: `رد الفائض النقدي من العهدة #${current.custody_number} إلى ${settlementTreasury?.name_ar || "الخزينة"}`,
      });
    }

    jeLines.push({
      account_code: finalCustodyAcc,
      debit: 0,
      credit: custodyAmount,
      currency,
      rate,
      cost_center: current.cost_center || "الإدارة (Administration)",
      description: `إقفال وتسوية عهدة الموظف ${current.employee_name} #${current.custody_number}`,
    });

    if (settlementAction === "pay_employee" && absDiff > 0.005) {
      jeLines.push({
        account_code: treasuryAccCode,
        debit: 0,
        credit: absDiff,
        currency,
        rate,
        description: `صرف فرق العهدة #${current.custody_number} للموظف ${current.employee_name} من ${settlementTreasury?.name_ar || "الخزينة"}`,
      });
    }

    const journalEntry = this.addJournalEntry(
      `تسوية وإقفال عهدة موظف #${current.custody_number} - ${current.employee_name} (المنصرف: ${custodyAmount} | المشتريات: ${totalPurchases} | ${
        settlementAction === "return_to_treasury"
          ? `رد للخزينة: ${absDiff}`
          : settlementAction === "pay_employee"
            ? `صرف للموظف: ${absDiff}`
            : "متطابق"
      } ${currency})`,
      jeLines,
      `CST-SET-${current.custody_number.replace(/[^A-Z0-9-]/gi, "")}`,
      currency,
      settlementDate,
    );

    const settledRecord = {
      ...current,
      expense_account_code: finalExpenseAcc,
      total_purchases: totalPurchases,
      difference_amount: difference,
      settlement_action: settlementAction,
      settlement_treasury_id: settlementTreasury?.id || current.treasury_id,
      settlement_treasury_name: settlementTreasury?.name_ar || current.treasury_name,
      settlement_notes: options?.settlement_notes || current.settlement_notes,
      settlement_journal_id: journalEntry?.id,
      settlement_journal_reference: journalEntry?.reference,
      status: "settled" as const,
      settled_at: nowIso,
      settled_by: this.state.currentUser || "admin",
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };

    this.state.employeeCustodies[idx] = settledRecord;

    this.logAction(
      this.state.currentUser || "admin",
      "تسوية عهدة موظف",
      `تمت تسوية العهدة رقم ${settledRecord.custody_number} للموظف ${settledRecord.employee_name} (المبلغ: ${custodyAmount} | المشتريات: ${totalPurchases} ${currency} | القيد: ${journalEntry?.reference || "-"})`,
      "UPDATE",
      current,
      settledRecord,
    );

    this.saveState();
    this.notify();
    return settledRecord;
  }

  // ===========================================================================
  // Financial Reservations (الحجوزات الحالية وتصفيتها مع الورديات)
  // ===========================================================================

  ensureReservationLiabilityAccount(): string {
    if (!Array.isArray(this.state.accounts)) {
      this.state.accounts = [...DEFAULT_ACCOUNTS];
    }
    const liabilityCode = "21050";
    if (!this.state.accounts.some((a) => a.code === liabilityCode)) {
      this.state.accounts.push({
        id: "acc-res-21050",
        code: liabilityCode,
        name_ar: "تأمينات وحجوزات العملاء المقدمة",
        name_en: "Customer Advance Reservations",
        type: "liability",
        category: "current_liabilities",
        parent_code: "21000",
        level: 4,
        balance: 0,
        initial_balance: 0,
        currency: "USD",
        status: "active",
      });
      this.saveState();
    }
    return liabilityCode;
  }

  private ensureCustomerForReservation(
    customerName: string,
    customerPhone: string,
    currency: string,
  ): ParkCustomer {
    const cleanName = String(customerName || "").trim();
    const cleanPhone = String(customerPhone || "").trim();
    const customers = this.getParkCustomers();
    const matched = customers.find((c) => {
      if (cleanPhone && c.phone && c.phone.trim() === cleanPhone) return true;
      return c.name_ar.trim().toLowerCase() === cleanName.toLowerCase();
    });
    if (matched) {
      let updated = false;
      if (cleanPhone && !matched.phone) {
        matched.phone = cleanPhone;
        updated = true;
      }
      if (updated) {
        this.saveState();
      }
      return matched;
    }
    return this.addParkCustomer({
      name_ar: cleanName,
      phone: cleanPhone,
      currency,
      notes: "تم التسجيل تلقائياً من نظام الحجوزات المالية",
    });
  }

  private computeTreasuryPostingAmount(
    amountInCurrency: number,
    currency: string,
    exchangeRate: number,
    treasury: TreasuryAccount,
  ): { delta: number; txCurrency: string } {
    const resCurr = String(currency || "USD").toUpperCase();
    const trCurr = String(treasury.currency || "USD").toUpperCase();
    const rate = resCurr === "USD" ? 1 : Math.max(1, Number(exchangeRate || this.getExchangeRate(resCurr) || 1));
    const amountUsd = resCurr === "USD" ? amountInCurrency : amountInCurrency / rate;

    if (trCurr === resCurr) {
      return { delta: Number(amountInCurrency.toFixed(2)), txCurrency: resCurr };
    }
    if (trCurr === "USD" || trCurr === "MULTI") {
      return { delta: Number(amountUsd.toFixed(2)), txCurrency: "USD" };
    }
    const trRate = Math.max(1, Number(this.getExchangeRate(trCurr) || 1));
    return { delta: Number((amountUsd * trRate).toFixed(2)), txCurrency: trCurr };
  }

  getReservations(options?: { includeSettled?: boolean }): FinancialReservation[] {
    if (!Array.isArray(this.state.reservations)) {
      this.state.reservations = [];
    }
    const list = [...this.state.reservations].sort((a, b) =>
      String(b.created_at || "").localeCompare(String(a.created_at || "")),
    );
    if (options?.includeSettled) {
      return list;
    }
    return list.filter((r) => r.status !== "settled" && Number(r.remaining_amount || 0) > 0.009);
  }

  getActiveReservationsForDepartment(department: "park" | "restaurant"): FinancialReservation[] {
    const active = this.getReservations({ includeSettled: false });
    return active.sort((a, b) => {
      const aHasDept =
        department === "park"
          ? Number(a.park_tickets_amount || 0) > Number(a.park_settled_amount || 0)
          : Number(a.restaurant_amount || 0) > Number(a.restaurant_settled_amount || 0);
      const bHasDept =
        department === "park"
          ? Number(b.park_tickets_amount || 0) > Number(b.park_settled_amount || 0)
          : Number(b.restaurant_amount || 0) > Number(b.restaurant_settled_amount || 0);
      if (aHasDept !== bHasDept) return aHasDept ? -1 : 1;
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
  }

  createReservation(payload: {
    customer_name: string;
    customer_phone?: string;
    currency: "USD" | "SSP" | "EGP" | string;
    exchange_rate?: number;
    treasury_id: string;
    park_tickets_amount?: number;
    restaurant_amount?: number;
    total_amount?: number;
    start_datetime: string;
    end_datetime: string;
    statement?: string;
    issued_lang?: "ar" | "en";
    qr_pass_code?: string;
    welcome_lines?: string[];
    reservation_type?: "general" | "event";
    linked_voucher_id?: string;
    linked_voucher_ref?: string;
    linked_journal_ref?: string;
    skipFinancialPosting?: boolean;
  }): FinancialReservation {
    const cleanName = String(payload.customer_name || "").trim();
    const rawPhone = String(payload.customer_phone || "").trim();
    const skipPosting = Boolean(payload.skipFinancialPosting);
    const cleanPhone = rawPhone || (skipPosting ? "—" : "");
    if (!cleanName) throw new Error("يرجى إدخال اسم العميل.");
    if (!cleanPhone) throw new Error("يرجى إدخال رقم تليفون العميل.");

    const treasury = (this.state.treasuries || []).find(
      (t) => t.id === payload.treasury_id && !t.deleted,
    );
    if (!treasury) throw new Error("يرجى اختيار الخزينة المستلمة لمبلغ الحجز.");

    const currency = String(payload.currency || "USD").toUpperCase();
    const rate =
      currency === "USD"
        ? 1
        : Number(payload.exchange_rate) > 0
          ? Number(payload.exchange_rate)
          : Math.max(1, Number(this.getExchangeRate(currency) || 1));

    const parkAmt = Math.max(0, Number(Number(payload.park_tickets_amount || 0).toFixed(2)));
    const restAmt = Math.max(0, Number(Number(payload.restaurant_amount || 0).toFixed(2)));
    const sumAlloc = Number((parkAmt + restAmt).toFixed(2));
    const totalAmount =
      payload.total_amount !== undefined && Number(payload.total_amount) > 0
        ? Number(Number(payload.total_amount).toFixed(2))
        : sumAlloc;

    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      throw new Error("مبلغ الحجز يجب أن يكون أكبر من الصفر.");
    }
    if (sumAlloc > totalAmount + 0.01) {
      throw new Error("مجموع تذاكر الدخول والمطعم لا يمكن أن يتجاوز إجمالي مبلغ الحجز.");
    }

    const totalAmountUsd =
      currency === "USD" ? totalAmount : Number((totalAmount / rate).toFixed(2));

    // Auto-save customer into the Customers database
    const customer = this.ensureCustomerForReservation(cleanName, cleanPhone, currency);

    if (!Array.isArray(this.state.reservations)) {
      this.state.reservations = [];
    }

    const nowIso = new Date().toISOString();
    const seq = this.state.reservations.length + 1;
    const isEventReservation = payload.reservation_type === "event";
    const reservationNumber = `${isEventReservation ? "EVT" : "RES"}-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
    const statement = String(
      payload.statement || (isEventReservation ? "حجز إيفنت / حفلة" : "حجز مسبق (تذاكر حديقة / مطعم)"),
    ).trim();

    let createdTx: any = undefined;
    let treasuryDelta: number | undefined = undefined;
    let txCurrency: string | undefined = undefined;
    let postedJeRef: string | undefined = payload.linked_journal_ref;

    if (!skipPosting) {
      // Deposit reservation cash into the selected treasury ONCE right now
      const computed = this.computeTreasuryPostingAmount(totalAmount, currency, rate, treasury);
      treasuryDelta = computed.delta;
      txCurrency = computed.txCurrency;
      this.addTreasuryTransaction(
        treasury.id,
        "deposit",
        treasuryDelta,
        txCurrency,
        `استلام مبلغ حجز #${reservationNumber} - العميل: ${cleanName} (${cleanPhone}) - ${statement}`,
        reservationNumber,
        "cash",
        undefined,
        true,
      );
      createdTx = (this.state.treasuryTransactions || []).find(
        (tx) => tx.related_entity_id === reservationNumber && tx.treasury_id === treasury.id,
      );

      // Post balanced accounting Journal Entry: Debit Treasury / Credit Unearned Reservations Liability (21050)
      const liabilityCode = this.ensureReservationLiabilityAccount();
      const treasuryAccountCode = this.resolveTreasuryAccountCode(treasury, txCurrency);
      const jeRef = `JE-${reservationNumber}`;
      postedJeRef = jeRef;
      try {
        const je = this.addJournalEntry(
          `استلام حجز #${reservationNumber} - العميل: ${cleanName} - ${statement}`,
          [
            {
              account_code: treasuryAccountCode,
              debit: totalAmount,
              credit: 0,
              currency,
              rate,
              description: `إيداع مبلغ الحجز #${reservationNumber} في ${treasury.name_ar}`,
            },
            {
              account_code: liabilityCode,
              debit: 0,
              credit: totalAmount,
              currency,
              rate,
              description: `التزام حجز عميل #${reservationNumber} - ${cleanName} (حديقة: ${parkAmt} | مطعم: ${restAmt})`,
            },
          ],
          jeRef,
          currency,
          nowIso.split("T")[0],
        );
        postedJeRef = je?.reference || jeRef;
      } catch (err) {
        console.warn("Could not post reservation journal entry:", err);
      }
    }

    const record: FinancialReservation = {
      id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      reservation_number: reservationNumber,
      customer_id: customer.id,
      customer_name: cleanName,
      customer_phone: cleanPhone,
      currency,
      exchange_rate: rate,
      treasury_id: treasury.id,
      treasury_name: treasury.name_ar,
      park_tickets_amount: parkAmt,
      restaurant_amount: restAmt,
      total_amount: totalAmount,
      total_amount_usd: totalAmountUsd,
      park_settled_amount: 0,
      restaurant_settled_amount: 0,
      settled_amount: 0,
      remaining_amount: totalAmount,
      remaining_amount_usd: totalAmountUsd,
      start_datetime: payload.start_datetime || nowIso.slice(0, 16),
      end_datetime: payload.end_datetime || nowIso.slice(0, 16),
      statement,
      status: "active",
      issued_lang: payload.issued_lang === "en" ? "en" : "ar",
      qr_pass_code: payload.qr_pass_code?.trim() || undefined,
      welcome_lines: Array.isArray(payload.welcome_lines)
        ? payload.welcome_lines.map((l) => String(l || "").trim()).filter(Boolean).slice(0, 4)
        : undefined,
      gate_scan_count: 0,
      treasury_transaction_id: createdTx?.id,
      treasury_delta_posted: treasuryDelta,
      treasury_currency_posted: txCurrency,
      journal_entry_ref: postedJeRef,
      reservation_type: isEventReservation ? "event" : "general",
      linked_voucher_id: payload.linked_voucher_id,
      linked_voucher_ref: payload.linked_voucher_ref,
      settlements: [],
      created_at: nowIso,
      created_by: this.state.currentUser || "admin",
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };

    // Link back to originating voucher when created from a Park Event Receipt Voucher
    if (payload.linked_voucher_id && Array.isArray(this.state.vouchers)) {
      const linkedVch = this.state.vouchers.find((v) => v.id === payload.linked_voucher_id);
      if (linkedVch) {
        linkedVch.linked_reservation_id = record.id;
        linkedVch.linked_reservation_number = record.reservation_number;
      }
    }

    this.clearEntityDeletion("reservations", record.id);
    this.state.reservations.unshift(record);
    this.saveState();
    this.logAction(
      this.state.currentUser || "admin",
      isEventReservation ? "إنشاء حجز إيفنت / حفلة" : "إنشاء حجز مالي",
      `تم تسجيل ${isEventReservation ? "حجز إيفنت" : "حجز"} رقم ${reservationNumber} للعميل ${cleanName} بمبلغ ${totalAmount} ${currency}${payload.linked_voucher_ref ? ` (مرتبط بسند #${payload.linked_voucher_ref})` : ` وإيداعه في ${treasury.name_ar}`}`,
      "CREATE",
      null,
      record,
    );
    this.notify();
    return record;
  }

  updateReservation(
    reservationId: string,
    updates: {
      customer_name?: string;
      customer_phone?: string;
      currency?: "USD" | "SSP" | "EGP" | string;
      exchange_rate?: number;
      treasury_id?: string;
      park_tickets_amount?: number;
      restaurant_amount?: number;
      total_amount?: number;
      start_datetime?: string;
      end_datetime?: string;
      statement?: string;
      issued_lang?: "ar" | "en";
      qr_pass_code?: string;
      welcome_lines?: string[];
    },
  ): FinancialReservation {
    if (!Array.isArray(this.state.reservations)) {
      throw new Error("الحجز غير موجود.");
    }
    const idx = this.state.reservations.findIndex((r) => r.id === reservationId);
    if (idx === -1) throw new Error("الحجز غير موجود.");
    const current = this.state.reservations[idx];

    const cleanName = String(updates.customer_name ?? current.customer_name).trim();
    const cleanPhone = String(updates.customer_phone ?? current.customer_phone).trim();
    if (!cleanName) throw new Error("يرجى إدخال اسم العميل.");
    if (!cleanPhone) throw new Error("يرجى إدخال رقم تليفون العميل.");

    const nextCurrency = String(updates.currency ?? current.currency).toUpperCase();
    const nextRate =
      nextCurrency === "USD"
        ? 1
        : Number(updates.exchange_rate ?? current.exchange_rate) > 0
          ? Number(updates.exchange_rate ?? current.exchange_rate)
          : Math.max(1, Number(this.getExchangeRate(nextCurrency) || 1));

    const nextTreasuryId = updates.treasury_id ?? current.treasury_id;
    const nextTreasury = (this.state.treasuries || []).find(
      (t) => t.id === nextTreasuryId && !t.deleted,
    );
    if (!nextTreasury) throw new Error("الخزينة المحددة غير موجودة.");

    const nextParkAmt = Math.max(
      0,
      Number(Number(updates.park_tickets_amount ?? current.park_tickets_amount).toFixed(2)),
    );
    const nextRestAmt = Math.max(
      0,
      Number(Number(updates.restaurant_amount ?? current.restaurant_amount).toFixed(2)),
    );
    const nextTotalAmt =
      updates.total_amount !== undefined
        ? Number(Number(updates.total_amount).toFixed(2))
        : Math.max(current.total_amount, Number((nextParkAmt + nextRestAmt).toFixed(2)));

    if (!Number.isFinite(nextTotalAmt) || nextTotalAmt <= 0) {
      throw new Error("مبلغ الحجز يجب أن يكون أكبر من الصفر.");
    }
    if (nextParkAmt + nextRestAmt > nextTotalAmt + 0.01) {
      throw new Error("مجموع تذاكر الدخول والمطعم لا يمكن أن يتجاوز إجمالي مبلغ الحجز.");
    }
    if (nextTotalAmt + 0.005 < Number(current.settled_amount || 0)) {
      throw new Error("لا يمكن تقليل مبلغ الحجز عن المبلغ الذي تمت تصفيته بالفعل.");
    }

    const customer = this.ensureCustomerForReservation(cleanName, cleanPhone, nextCurrency);

    // Adjust treasury balances if treasury or amount changed
    const oldTreasury = (this.state.treasuries || []).find((t) => t.id === current.treasury_id);
    const oldDelta = Number(current.treasury_delta_posted ?? current.total_amount_usd ?? 0);
    const { delta: newDelta, txCurrency: newTxCurrency } = this.computeTreasuryPostingAmount(
      nextTotalAmt,
      nextCurrency,
      nextRate,
      nextTreasury,
    );

    const nowIso = new Date().toISOString();
    if (oldTreasury && oldTreasury.id !== nextTreasury.id) {
      if (oldDelta > 0) {
        this.addTreasuryTransaction(
          oldTreasury.id,
          "withdrawal",
          oldDelta,
          current.treasury_currency_posted || oldTreasury.currency,
          `تعديل خزينة الحجز #${current.reservation_number} (تحويل إلى ${nextTreasury.name_ar})`,
          `${current.reservation_number}-EDIT-OUT-${Date.now()}`,
          "cash",
          undefined,
          true,
        );
      }
      if (newDelta > 0) {
        this.addTreasuryTransaction(
          nextTreasury.id,
          "deposit",
          newDelta,
          newTxCurrency,
          `تعديل خزينة الحجز #${current.reservation_number} (محول من ${oldTreasury.name_ar})`,
          `${current.reservation_number}-EDIT-IN-${Date.now()}`,
          "cash",
          undefined,
          true,
        );
      }
    } else if (Math.abs(newDelta - oldDelta) > 0.005) {
      const diff = Number((newDelta - oldDelta).toFixed(2));
      this.addTreasuryTransaction(
        nextTreasury.id,
        diff > 0 ? "deposit" : "withdrawal",
        Math.abs(diff),
        newTxCurrency,
        `تعديل مبلغ الحجز #${current.reservation_number} للعميل ${cleanName}`,
        `${current.reservation_number}-EDIT-${Date.now()}`,
        "cash",
        undefined,
        true,
      );
    }

    const nextTotalUsd =
      nextCurrency === "USD" ? nextTotalAmt : Number((nextTotalAmt / nextRate).toFixed(2));
    const settledAmt = Number(current.settled_amount || 0);
    const remainingAmt = Math.max(0, Number((nextTotalAmt - settledAmt).toFixed(2)));
    const remainingUsd =
      nextCurrency === "USD" ? remainingAmt : Number((remainingAmt / nextRate).toFixed(2));
    const nextStatus: FinancialReservation["status"] =
      remainingAmt <= 0.01 ? "settled" : settledAmt > 0.005 ? "partially_settled" : "active";

    const updatedRecord: FinancialReservation = {
      ...current,
      customer_id: customer.id,
      customer_name: cleanName,
      customer_phone: cleanPhone,
      currency: nextCurrency,
      exchange_rate: nextRate,
      treasury_id: nextTreasury.id,
      treasury_name: nextTreasury.name_ar,
      park_tickets_amount: nextParkAmt,
      restaurant_amount: nextRestAmt,
      total_amount: nextTotalAmt,
      total_amount_usd: nextTotalUsd,
      remaining_amount: remainingAmt,
      remaining_amount_usd: remainingUsd,
      start_datetime: updates.start_datetime ?? current.start_datetime,
      end_datetime: updates.end_datetime ?? current.end_datetime,
      statement: String(updates.statement ?? current.statement).trim(),
      status: nextStatus,
      issued_lang: updates.issued_lang ?? current.issued_lang ?? "ar",
      qr_pass_code: updates.qr_pass_code !== undefined ? updates.qr_pass_code.trim() || undefined : current.qr_pass_code,
      welcome_lines:
        updates.welcome_lines !== undefined
          ? updates.welcome_lines.map((l) => String(l || "").trim()).filter(Boolean).slice(0, 4)
          : current.welcome_lines,
      treasury_delta_posted: newDelta,
      treasury_currency_posted: newTxCurrency,
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };

    this.state.reservations[idx] = updatedRecord;
    this.saveState();
    this.logAction(
      this.state.currentUser || "admin",
      "تعديل حجز مالي",
      `تم تعديل الحجز رقم ${updatedRecord.reservation_number} للعميل ${cleanName} ليصبح الإجمالي ${nextTotalAmt} ${nextCurrency}`,
      "UPDATE",
      current,
      updatedRecord,
    );
    this.notify();
    return updatedRecord;
  }

  ensureReservationQrPass(
    reservationId: string,
    options?: { welcome_lines?: string[]; issued_lang?: "ar" | "en"; regenerate?: boolean },
  ): FinancialReservation {
    if (!Array.isArray(this.state.reservations)) {
      throw new Error("الحجز غير موجود.");
    }
    const idx = this.state.reservations.findIndex((r) => r.id === reservationId);
    if (idx === -1) throw new Error("الحجز غير موجود.");
    const current = this.state.reservations[idx];
    const nowIso = new Date().toISOString();
    const nextCode =
      options?.regenerate || !current.qr_pass_code
        ? `DPJ-${String(current.reservation_number || "RES").replace(/[^A-Za-z0-9-]/g, "").toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
        : current.qr_pass_code;
    const nextRecord: FinancialReservation = {
      ...current,
      issued_lang: options?.issued_lang ?? current.issued_lang ?? "ar",
      qr_pass_code: nextCode,
      welcome_lines:
        options?.welcome_lines !== undefined
          ? options.welcome_lines.map((l) => String(l || "").trim()).filter(Boolean).slice(0, 4)
          : current.welcome_lines,
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };
    this.state.reservations[idx] = nextRecord;
    this.saveState();
    this.notify();
    return nextRecord;
  }

  getGateScanLogs(): GateScanLogEntry[] {
    if (!Array.isArray(this.state.gateScanLogs)) {
      this.state.gateScanLogs = [];
    }
    return [...this.state.gateScanLogs].sort((a, b) =>
      String(b.scanned_at || "").localeCompare(String(a.scanned_at || "")),
    );
  }

  recordGateScan(entry: Omit<GateScanLogEntry, "id" | "scanned_at"> & { id?: string; scanned_at?: string }): GateScanLogEntry {
    if (!Array.isArray(this.state.gateScanLogs)) {
      this.state.gateScanLogs = [];
    }
    const record: GateScanLogEntry = {
      id: entry.id || `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      scanned_at: entry.scanned_at || new Date().toISOString(),
      raw_code: String(entry.raw_code || ""),
      reservation_id: entry.reservation_id,
      reservation_number: entry.reservation_number,
      customer_name: entry.customer_name,
      issued_lang: entry.issued_lang === "en" ? "en" : "ar",
      accepted: Boolean(entry.accepted),
      reason_code: entry.reason_code,
      reason_message: String(entry.reason_message || ""),
      scanner_operator: entry.scanner_operator || this.state.currentUser || "security_gate",
    };
    this.state.gateScanLogs.unshift(record);
    if (this.state.gateScanLogs.length > 500) {
      this.state.gateScanLogs = this.state.gateScanLogs.slice(0, 500);
    }

    if (record.accepted && record.reservation_id && Array.isArray(this.state.reservations)) {
      const idx = this.state.reservations.findIndex((r) => r.id === record.reservation_id);
      if (idx !== -1) {
        this.state.reservations[idx] = {
          ...this.state.reservations[idx],
          gate_scan_count: Number(this.state.reservations[idx].gate_scan_count || 0) + 1,
          updated_at: new Date().toISOString(),
        };
      }
    }

    this.saveState();
    this.notify();
    return record;
  }

  clearGateScanLogs(): void {
    this.state.gateScanLogs = [];
    this.saveState();
    this.notify();
  }

  deleteReservation(reservationId: string): boolean {
    if (!Array.isArray(this.state.reservations)) return false;
    const idx = this.state.reservations.findIndex((r) => r.id === reservationId);
    if (idx === -1) return false;
    const target = this.state.reservations[idx];
    if (Number(target.settled_amount || 0) > 0.005) {
      throw new Error("لا يمكن حذف حجز تمت تصفيته كلياً أو جزئياً في إحدى الورديات.");
    }
    const tr = (this.state.treasuries || []).find((t) => t.id === target.treasury_id);
    const postedDelta = Number(target.treasury_delta_posted ?? target.total_amount_usd ?? 0);
    if (tr && postedDelta > 0) {
      this.addTreasuryTransaction(
        tr.id,
        "withdrawal",
        postedDelta,
        target.treasury_currency_posted || tr.currency,
        `إلغاء ورد مبلغ الحجز #${target.reservation_number} - العميل: ${target.customer_name}`,
        `${target.reservation_number}-CANCEL-${Date.now()}`,
        "cash",
        undefined,
        true,
      );
    }
    this.state.reservations.splice(idx, 1);
    this.recordEntityDeletion("reservations", target.id);
    this.saveState();
    this.logAction(
      this.state.currentUser || "admin",
      "حذف حجز مالي",
      `تم إلغاء وحذف الحجز رقم ${target.reservation_number} للعميل ${target.customer_name}`,
      "DELETE",
      target,
      null,
    );
    this.notify();
    return true;
  }

  settleReservationInShift(params: {
    reservationId: string;
    department: "park" | "restaurant";
    shiftId: string;
    shiftNumber: string;
    amountUsd: number;
    journalRef?: string;
    skipJournal?: boolean;
    notes?: string;
  }): { reservation: FinancialReservation; settledUsd: number } {
    if (!Array.isArray(this.state.reservations)) {
      throw new Error("الحجز المحدد غير موجود.");
    }
    const idx = this.state.reservations.findIndex((r) => r.id === params.reservationId);
    if (idx === -1) {
      throw new Error("الحجز المحدد غير موجود.");
    }
    const res = this.state.reservations[idx];
    if (res.status === "settled" || Number(res.remaining_amount_usd || 0) <= 0.009) {
      throw new Error("هذا الحجز تمت تصفيته بالكامل بالفعل.");
    }
    const requestedUsd = Number(Number(params.amountUsd || 0).toFixed(2));
    if (!Number.isFinite(requestedUsd) || requestedUsd <= 0) {
      throw new Error("مبلغ الحجز المخصوم يجب أن يكون أكبر من الصفر.");
    }

    const availableUsd = Number(res.remaining_amount_usd || 0);
    if (requestedUsd > availableUsd + 0.02) {
      throw new Error(
        `المبلغ المطلوب (${requestedUsd.toFixed(2)} USD) يتجاوز المتبقي من الحجز (${availableUsd.toFixed(2)} USD).`,
      );
    }
    const settledUsd = Number(Math.min(requestedUsd, availableUsd).toFixed(2));
    const resRate = res.currency === "USD" ? 1 : Math.max(1, Number(res.exchange_rate || 1));
    const settledInResCurrency =
      res.currency === "USD"
        ? settledUsd
        : Number(Math.min(res.remaining_amount, settledUsd * resRate).toFixed(2));

    const nowIso = new Date().toISOString();
    const nextSettledAmt = Number(((res.settled_amount || 0) + settledInResCurrency).toFixed(2));
    const nextRemainingAmt = Math.max(0, Number((res.total_amount - nextSettledAmt).toFixed(2)));
    const nextRemainingUsd =
      nextRemainingAmt <= 0.01
        ? 0
        : res.currency === "USD"
          ? nextRemainingAmt
          : Number((nextRemainingAmt / resRate).toFixed(2));
    const nextStatus: FinancialReservation["status"] =
      nextRemainingAmt <= 0.01 || nextRemainingUsd <= 0.01 ? "settled" : "partially_settled";

    const settlementRecord = {
      id: `resset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      department: params.department,
      shift_id: params.shiftId,
      shift_number: params.shiftNumber,
      amount_in_reservation_currency: settledInResCurrency,
      amount_usd: settledUsd,
      settled_at: nowIso,
      settled_by: this.state.currentUser || "admin",
      journal_ref: params.journalRef,
      notes: params.notes,
    };

    const updatedRes: FinancialReservation = {
      ...res,
      park_settled_amount:
        params.department === "park"
          ? Number(((res.park_settled_amount || 0) + settledInResCurrency).toFixed(2))
          : res.park_settled_amount || 0,
      restaurant_settled_amount:
        params.department === "restaurant"
          ? Number(((res.restaurant_settled_amount || 0) + settledInResCurrency).toFixed(2))
          : res.restaurant_settled_amount || 0,
      settled_amount: nextSettledAmt,
      remaining_amount: nextRemainingAmt <= 0.01 ? 0 : nextRemainingAmt,
      remaining_amount_usd: nextRemainingUsd,
      status: nextStatus,
      settlements: [...(res.settlements || []), settlementRecord],
      updated_at: nowIso,
      updated_by: this.state.currentUser || "admin",
    };

    this.state.reservations[idx] = updatedRes;

    if (!params.skipJournal) {
      const liabilityCode = this.ensureReservationLiabilityAccount();
      try {
        this.addJournalEntry(
          `تصفية مبلغ حجز #${res.reservation_number} (${res.customer_name}) في ${
            params.department === "park" ? "وردية الحديقة" : "وردية المطعم"
          } (${params.shiftNumber}) - دون تكرار الإيداع بالخزينة`,
          [
            {
              account_code: liabilityCode,
              debit: settledUsd,
              credit: 0,
              currency: "USD",
              rate: 1,
              description: `تخفيض التزام الحجز #${res.reservation_number}`,
            },
            {
              account_code: "401000",
              debit: 0,
              credit: settledUsd,
              currency: "USD",
              rate: 1,
              description: `تحقق إيراد من الحجز #${res.reservation_number}`,
            },
          ],
          params.journalRef || `RES-SET-${Date.now()}`,
          "USD",
          nowIso.split("T")[0],
        );
      } catch (err) {
        console.warn("Could not post reservation settlement journal entry:", err);
      }
    }

    this.saveState();
    return { reservation: updatedRes, settledUsd };
  }
}
export const erpStore = new ERPStore();
