/**
 * Accounting Audit, Subledger Reconciliation, Verified Backup,
 * Gated Clean Start (2027-01-01), and Opening Balances Engine.
 *
 * SAFETY POLICY:
 * - All audit, reconciliation, and pre-reset reporting functions are strictly READ-ONLY.
 * - No destructive reset executes automatically or directly against Supabase.
 * - Clean start execution requires explicit admin approval, a reviewed audit report,
 *   a SHA-256 verified backup snapshot, and exact confirmation phrase matching.
 * - Always preserves users, permissions, HR/employees, settings, master data, recipes,
 *   menus, tables, QR configuration, and the most recently added supplier unchanged.
 */

import type { Account, JournalEntry, Supplier, TreasuryAccount } from "./erpTypes";

export const CLEAN_START_EFFECTIVE_DATE = "2027-01-01";
export const CLEAN_START_CONFIRMATION_PHRASE = "APPROVE CLEAN START 2027-01-01";
export const DEFAULT_OPENING_BALANCE_OFFSET_ACCOUNT = "301000";

export interface AccountAuditItem {
  code: string;
  name_ar: string;
  type: string;
  balance_usd: number;
  journalCount: number;
  treasuryLinks: number;
  supplierLinks: number;
  customerLinks: number;
  voucherLinks: number;
  status: string;
}

export interface DuplicateAccountGroup {
  normalizedKey: string;
  reason: "duplicate_name" | "duplicate_code";
  accounts: AccountAuditItem[];
  safeToConsolidateCodes: string[];
  protectedCodes: string[];
}

export interface ChartOfAccountsAuditReport {
  generatedAt: string;
  totalAccounts: number;
  zeroBalanceCount: number;
  duplicateGroups: DuplicateAccountGroup[];
  unusedZeroBalanceAccounts: AccountAuditItem[];
  misclassifiedAccounts: Array<{ code: string; name_ar: string; type: string; issue: string }>;
  unlinkedTreasuries: Array<{ id: string; name_ar: string; currency: string; balance: number }>;
  unbalancedJournals: Array<{ id: string; reference: string; date: string; debitUsd: number; creditUsd: number; diffUsd: number }>;
}

export interface PartyAuditEntry {
  id: string;
  name_ar: string;
  account_code: string;
  balance: number;
  currency: string;
  hasValidAccountLink: boolean;
  isDuplicateName: boolean;
  isPreservedNewest?: boolean;
}

export interface SupplierCustomerReconciliationReport {
  generatedAt: string;
  preservedNewestSupplier: PartyAuditEntry | null;
  suppliers: {
    totalActive: number;
    zeroBalanceCount: number;
    unlinkedCount: number;
    subledgerTotal: number;
    controlAccountCode: string;
    controlAccountBalanceUsd: number;
    varianceUsd: number;
    isReconciled: boolean;
    items: PartyAuditEntry[];
  };
  customers: {
    totalActive: number;
    zeroBalanceCount: number;
    unlinkedCount: number;
    subledgerTotal: number;
    controlAccountCode: string;
    controlAccountBalanceUsd: number;
    varianceUsd: number;
    isReconciled: boolean;
    items: PartyAuditEntry[];
  };
}

export interface PreResetAuditReport {
  generatedAt: string;
  effectiveDate: string;
  currentResetEpoch: number;
  nextResetEpoch: number;
  scheduledForRemovalCounts: {
    journalEntries: number;
    vouchers: number;
    treasuryTransactions: number;
    restaurantShifts: number;
    parkShifts: number;
    parkTicketTransactions: number;
    orders: number;
    salesInvoices: number;
    purchaseInvoices: number;
    purchaseOrders: number;
    employeeCustodies: number;
    reconciliations: number;
    mallPayments: number;
    mallGardenRevenues: number;
    mallGardenExpenses: number;
    reservations: number;
  };
  preservedCounts: {
    users: number;
    employees: number;
    accounts: number;
    treasuries: number;
    inventoryItems: number;
    menuRecipes: number;
    mallShops: number;
    parkGames: number;
    preservedNewestSupplierName: string | null;
    preservedNewestSupplierId: string | null;
  };
  blockers: string[];
  coaAudit: ChartOfAccountsAuditReport;
  partyAudit: SupplierCustomerReconciliationReport;
}

export interface VerifiedBackupBundle {
  format: "jupa-sep-erp-backup-v1";
  createdAt: string;
  effectiveResetDate: string;
  checksumAlgorithm: "SHA-256" | "FNV1A-64";
  checksum: string;
  counts: Record<string, number>;
  payload: Record<string, any>;
}

export interface CleanStartApproval {
  adminConfirmed: boolean;
  auditReportReviewed: boolean;
  backupVerified: boolean;
  backupChecksum: string;
  confirmationPhrase: string;
  approvedBy: string;
  effectiveDate?: string;
}

export interface OpeningBalanceLineInput {
  entityType: "treasury" | "gl_account" | "supplier" | "customer";
  label: string;
  account_code: string;
  amount: number;
  side: "debit" | "credit";
  currency: string;
  exchange_rate: number;
}

function normalizeName(raw: string): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ");
}

function getLineUsd(amount: number, currency: string, rate: number): number {
  const curr = String(currency || "USD").toUpperCase().trim() || "USD";
  if (curr === "USD") return Number(amount || 0);
  const r = Number(rate || 1);
  return r > 0 ? Number(amount || 0) / r : Number(amount || 0);
}

function safeRate(currency: string, rawRate: unknown, exchangeRates?: Record<string, number>): number {
  const curr = String(currency || "USD").toUpperCase().trim() || "USD";
  if (curr === "USD") return 1;
  const r = Number(rawRate || 0);
  if (Number.isFinite(r) && r > 0 && r !== 1) return r;
  const fallback = Number(exchangeRates?.[curr] || 0);
  if (Number.isFinite(fallback) && fallback > 0) return fallback;
  if (curr === "EGP") return 50;
  if (curr === "SSP") return 100;
  return 1;
}

/**
 * Pure read-only Chart of Accounts & Journal integrity audit.
 */
export function auditChartOfAccounts(state: Record<string, any>): ChartOfAccountsAuditReport {
  const accounts: Account[] = Array.isArray(state?.accounts) ? state.accounts : [];
  const journals: JournalEntry[] = Array.isArray(state?.journalEntries) ? state.journalEntries : [];
  const vouchers: any[] = Array.isArray(state?.vouchers) ? state.vouchers : [];
  const treasuries: TreasuryAccount[] = Array.isArray(state?.treasuries) ? state.treasuries : [];
  const suppliers: Supplier[] = Array.isArray(state?.suppliers) ? state.suppliers : [];
  const customers: any[] = Array.isArray(state?.parkCustomers) ? state.parkCustomers : [];
  const rates = state?.exchangeRates || {};

  const journalCounts = new Map<string, number>();
  const unbalancedJournals: ChartOfAccountsAuditReport["unbalancedJournals"] = [];

  for (const je of journals) {
    const lines = Array.isArray(je?.lines) ? je.lines : [];
    let debitUsd = 0;
    let creditUsd = 0;
    for (const line of lines) {
      const code = String(line?.account_code || "").trim();
      if (code) journalCounts.set(code, (journalCounts.get(code) || 0) + 1);
      const curr = String(line?.currency || je?.currency || "USD").toUpperCase();
      const rate = safeRate(curr, line?.rate, rates);
      debitUsd += getLineUsd(Number(line?.debit || 0), curr, rate);
      creditUsd += getLineUsd(Number(line?.credit || 0), curr, rate);
    }
    const diffUsd = Number(Math.abs(debitUsd - creditUsd).toFixed(4));
    if (diffUsd > 0.05) {
      unbalancedJournals.push({
        id: String(je?.id || ""),
        reference: String(je?.reference || ""),
        date: String(je?.date || ""),
        debitUsd: Number(debitUsd.toFixed(2)),
        creditUsd: Number(creditUsd.toFixed(2)),
        diffUsd: Number(diffUsd.toFixed(2)),
      });
    }
  }

  const voucherCounts = new Map<string, number>();
  for (const v of vouchers) {
    if (v?.deleted) continue;
    for (const c of [v?.account_code, v?.supplier_account_code, v?.customer_account_code]) {
      const code = String(c || "").trim();
      if (code) voucherCounts.set(code, (voucherCounts.get(code) || 0) + 1);
    }
  }

  const treasuryCounts = new Map<string, number>();
  const unlinkedTreasuries: ChartOfAccountsAuditReport["unlinkedTreasuries"] = [];
  for (const t of treasuries) {
    if (t?.deleted) continue;
    const code = String(t?.account_code || "").trim();
    if (code) {
      treasuryCounts.set(code, (treasuryCounts.get(code) || 0) + 1);
    } else {
      unlinkedTreasuries.push({
        id: t.id,
        name_ar: t.name_ar,
        currency: t.currency,
        balance: Number(t.balance || 0),
      });
    }
  }

  const supplierCounts = new Map<string, number>();
  for (const s of suppliers) {
    if (s?.deleted) continue;
    const code = String(s?.account_code || "").trim();
    if (code) supplierCounts.set(code, (supplierCounts.get(code) || 0) + 1);
  }

  const customerCounts = new Map<string, number>();
  for (const c of customers) {
    const code = String(c?.account_code || "").trim();
    if (code) customerCounts.set(code, (customerCounts.get(code) || 0) + 1);
  }

  const auditItems: AccountAuditItem[] = accounts.map((acc) => {
    const code = String(acc?.code || "").trim();
    const balUsd = Number(acc?.balance_usd ?? acc?.balance ?? 0);
    return {
      code,
      name_ar: String(acc?.name_ar || ""),
      type: String(acc?.type || ""),
      balance_usd: Number(balUsd.toFixed(2)),
      journalCount: journalCounts.get(code) || 0,
      treasuryLinks: treasuryCounts.get(code) || 0,
      supplierLinks: supplierCounts.get(code) || 0,
      customerLinks: customerCounts.get(code) || 0,
      voucherLinks: voucherCounts.get(code) || 0,
      status: String(acc?.status || "active"),
    };
  });

  const isSafeUnused = (item: AccountAuditItem) =>
    Math.abs(item.balance_usd) < 0.001 &&
    item.journalCount === 0 &&
    item.treasuryLinks === 0 &&
    item.supplierLinks === 0 &&
    item.customerLinks === 0 &&
    item.voucherLinks === 0;

  const byName = new Map<string, AccountAuditItem[]>();
  const byCode = new Map<string, AccountAuditItem[]>();
  for (const item of auditItems) {
    const nk = normalizeName(item.name_ar);
    if (nk) {
      if (!byName.has(nk)) byName.set(nk, []);
      byName.get(nk)!.push(item);
    }
    if (item.code) {
      if (!byCode.has(item.code)) byCode.set(item.code, []);
      byCode.get(item.code)!.push(item);
    }
  }

  const duplicateGroups: DuplicateAccountGroup[] = [];
  for (const [code, group] of byCode.entries()) {
    if (group.length > 1) {
      duplicateGroups.push({
        normalizedKey: code,
        reason: "duplicate_code",
        accounts: group,
        safeToConsolidateCodes: group.filter(isSafeUnused).map((a) => a.code),
        protectedCodes: group.filter((a) => !isSafeUnused(a)).map((a) => a.code),
      });
    }
  }
  for (const [nk, group] of byName.entries()) {
    if (group.length > 1) {
      // Keep the most-referenced or first account protected; only unused zero-balance duplicates are candidates
      const sorted = [...group].sort(
        (a, b) =>
          (b.journalCount + b.treasuryLinks + b.supplierLinks + b.customerLinks + b.voucherLinks) -
            (a.journalCount + a.treasuryLinks + a.supplierLinks + a.customerLinks + a.voucherLinks) ||
          Math.abs(b.balance_usd) - Math.abs(a.balance_usd),
      );
      const primary = sorted[0];
      const candidates = sorted.slice(1).filter(isSafeUnused).map((a) => a.code);
      const protectedSet = sorted
        .filter((a) => a.code === primary.code || !isSafeUnused(a))
        .map((a) => a.code);
      duplicateGroups.push({
        normalizedKey: nk,
        reason: "duplicate_name",
        accounts: sorted,
        safeToConsolidateCodes: candidates,
        protectedCodes: protectedSet,
      });
    }
  }

  const misclassifiedAccounts: ChartOfAccountsAuditReport["misclassifiedAccounts"] = [];
  for (const item of auditItems) {
    const nm = normalizeName(item.name_ar);
    if ((nm.includes("خزينه") || nm.includes("صندوق") || nm.includes("بنك")) && item.type !== "asset") {
      misclassifiedAccounts.push({
        code: item.code,
        name_ar: item.name_ar,
        type: item.type,
        issue: "حساب نقدي/بنكي يجب أن يكون ضمن الأصول (asset)",
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    totalAccounts: auditItems.length,
    zeroBalanceCount: auditItems.filter((a) => Math.abs(a.balance_usd) < 0.001).length,
    duplicateGroups,
    unusedZeroBalanceAccounts: auditItems.filter(isSafeUnused),
    misclassifiedAccounts,
    unlinkedTreasuries,
    unbalancedJournals,
  };
}

/**
 * Identifies the most recently added active supplier so it is strictly preserved unchanged.
 */
export function findMostRecentlyAddedSupplier<T extends { id?: string; deleted?: boolean; created_at?: string; updated_at?: string }>(
  suppliers: T[] = [],
): T | null {
  const active = (suppliers || []).filter((s) => s && !s.deleted);
  if (active.length === 0) return null;

  const hasTimestamp = active.some((s) => Boolean(s.created_at || s.updated_at));
  if (!hasTimestamp) {
    return active[active.length - 1] || null;
  }

  let newest = active[0];
  let newestTs = new Date(newest.created_at || newest.updated_at || 0).getTime() || 0;
  for (let i = 1; i < active.length; i += 1) {
    const candidate = active[i];
    const ts = new Date(candidate.created_at || candidate.updated_at || 0).getTime() || 0;
    if (ts >= newestTs) {
      newest = candidate;
      newestTs = ts;
    }
  }
  return newest;
}

/**
 * Pure read-only Supplier (AP) & Customer (AR) subledger vs control-account reconciliation.
 */
export function auditSuppliersAndCustomers(
  state: Record<string, any>,
): SupplierCustomerReconciliationReport {
  const accounts: Account[] = Array.isArray(state?.accounts) ? state.accounts : [];
  const accountCodes = new Set(accounts.map((a) => String(a?.code || "").trim()));
  const activeSuppliers: Supplier[] = (Array.isArray(state?.suppliers) ? state.suppliers : []).filter(
    (s: Supplier) => s && !s.deleted,
  );
  const activeCustomers: any[] = Array.isArray(state?.parkCustomers) ? state.parkCustomers : [];

  const newestSup = findMostRecentlyAddedSupplier(activeSuppliers);
  const supNameCounts = new Map<string, number>();
  for (const s of activeSuppliers) {
    const k = normalizeName(s.name_ar);
    if (k) supNameCounts.set(k, (supNameCounts.get(k) || 0) + 1);
  }

  const custNameCounts = new Map<string, number>();
  for (const c of activeCustomers) {
    const k = normalizeName(c?.name_ar || c?.name || "");
    if (k) custNameCounts.set(k, (custNameCounts.get(k) || 0) + 1);
  }

  const supplierItems: PartyAuditEntry[] = activeSuppliers.map((s) => {
    const code = String(s.account_code || "").trim();
    return {
      id: String(s.id || ""),
      name_ar: String(s.name_ar || ""),
      account_code: code,
      balance: Number(s.balance || 0),
      currency: String(s.currency || "USD").toUpperCase(),
      hasValidAccountLink: Boolean(code && accountCodes.has(code)),
      isDuplicateName: (supNameCounts.get(normalizeName(s.name_ar)) || 0) > 1,
      isPreservedNewest: Boolean(newestSup && s.id === newestSup.id),
    };
  });

  const customerItems: PartyAuditEntry[] = activeCustomers.map((c) => {
    const code = String(c?.account_code || "").trim();
    const nm = String(c?.name_ar || c?.name || "");
    return {
      id: String(c?.id || ""),
      name_ar: nm,
      account_code: code,
      balance: Number(c?.balance || 0),
      currency: String(c?.currency || "USD").toUpperCase(),
      hasValidAccountLink: Boolean(code && accountCodes.has(code)),
      isDuplicateName: (custNameCounts.get(normalizeName(nm)) || 0) > 1,
    };
  });

  const findControlAccount = (prefixes: string[]): { code: string; balanceUsd: number } => {
    for (const prefix of prefixes) {
      const exact = accounts.find((a) => String(a.code) === prefix);
      if (exact) {
        return { code: exact.code, balanceUsd: Number(exact.balance_usd ?? exact.balance ?? 0) };
      }
    }
    const matched = accounts.filter((a) => prefixes.some((p) => String(a.code || "").startsWith(p)));
    if (matched.length === 0) return { code: prefixes[0], balanceUsd: 0 };
    const total = matched.reduce((sum, a) => sum + Number(a.balance_usd ?? a.balance ?? 0), 0);
    return { code: prefixes[0], balanceUsd: Number(total.toFixed(2)) };
  };

  const apControl = findControlAccount(["24010", "2401", "202000"]);
  const arControl = findControlAccount(["13020", "13030", "103000"]);

  const supplierSubledgerTotal = Number(
    supplierItems.reduce((sum, i) => sum + Number(i.balance || 0), 0).toFixed(2),
  );
  const customerSubledgerTotal = Number(
    customerItems.reduce((sum, i) => sum + Number(i.balance || 0), 0).toFixed(2),
  );

  const apVariance = Number((supplierSubledgerTotal - apControl.balanceUsd).toFixed(2));
  const arVariance = Number((customerSubledgerTotal - arControl.balanceUsd).toFixed(2));

  return {
    generatedAt: new Date().toISOString(),
    preservedNewestSupplier: supplierItems.find((s) => s.isPreservedNewest) || null,
    suppliers: {
      totalActive: supplierItems.length,
      zeroBalanceCount: supplierItems.filter((s) => Math.abs(s.balance) < 0.001).length,
      unlinkedCount: supplierItems.filter((s) => !s.hasValidAccountLink).length,
      subledgerTotal: supplierSubledgerTotal,
      controlAccountCode: apControl.code,
      controlAccountBalanceUsd: apControl.balanceUsd,
      varianceUsd: apVariance,
      isReconciled: Math.abs(apVariance) <= 0.05,
      items: supplierItems,
    },
    customers: {
      totalActive: customerItems.length,
      zeroBalanceCount: customerItems.filter((c) => Math.abs(c.balance) < 0.001).length,
      unlinkedCount: customerItems.filter((c) => !c.hasValidAccountLink).length,
      subledgerTotal: customerSubledgerTotal,
      controlAccountCode: arControl.code,
      controlAccountBalanceUsd: arControl.balanceUsd,
      varianceUsd: arVariance,
      isReconciled: Math.abs(arVariance) <= 0.05,
      items: customerItems,
    },
  };
}

/**
 * Generates a full pre-reset audit report without mutating any data.
 */
export function buildPreResetAuditReport(
  state: Record<string, any>,
  effectiveDate = CLEAN_START_EFFECTIVE_DATE,
): PreResetAuditReport {
  const coaAudit = auditChartOfAccounts(state);
  const partyAudit = auditSuppliersAndCustomers(state);
  const currentResetEpoch = Number(state?.productionResetEpoch || 0);
  const blockers: string[] = [];

  if (state?.restaurantActiveShift?.status === "open") {
    blockers.push("توجد وردية مطعم مفتوحة حالياً يجب إغلاقها قبل التصفير.");
  }
  if (state?.parkActiveShift?.status === "open") {
    blockers.push("توجد وردية حديقة مفتوحة حالياً يجب إغلاقها قبل التصفير.");
  }
  if (coaAudit.unbalancedJournals.length > 0) {
    blockers.push(`يوجد ${coaAudit.unbalancedJournals.length} قيد يومي غير متوازن يجب مراجعته.`);
  }

  return {
    generatedAt: new Date().toISOString(),
    effectiveDate,
    currentResetEpoch,
    nextResetEpoch: currentResetEpoch + 1,
    scheduledForRemovalCounts: {
      journalEntries: (state?.journalEntries || []).length,
      vouchers: (state?.vouchers || []).length,
      treasuryTransactions: (state?.treasuryTransactions || []).length,
      restaurantShifts: (state?.restaurantShifts || []).length,
      parkShifts: (state?.parkShifts || []).length,
      parkTicketTransactions: (state?.parkTicketTransactions || []).length,
      orders: (state?.orders || []).length,
      salesInvoices: (state?.salesInvoices || []).length + (state?.sales_invoices || []).length,
      purchaseInvoices: (state?.purchaseInvoices || []).length,
      purchaseOrders: (state?.purchaseOrders || []).length,
      employeeCustodies: (state?.employeeCustodies || []).length,
      reconciliations: (state?.reconciliations || []).length,
      mallPayments: (state?.mallPayments || []).length,
      mallGardenRevenues: (state?.mallGardenRevenues || []).length,
      mallGardenExpenses: (state?.mallGardenExpenses || []).length,
      reservations: (state?.reservations || []).length,
    },
    preservedCounts: {
      users: (state?.users || []).length,
      employees: (state?.employees || []).length,
      accounts: (state?.accounts || []).length,
      treasuries: (state?.treasuries || []).filter((t: any) => !t?.deleted).length,
      inventoryItems: (state?.inventoryItems || []).length,
      menuRecipes: (state?.menuRecipes || []).length,
      mallShops: (state?.mallShops || []).length,
      parkGames: (state?.parkGames || []).length,
      preservedNewestSupplierName: partyAudit.preservedNewestSupplier?.name_ar || null,
      preservedNewestSupplierId: partyAudit.preservedNewestSupplier?.id || null,
    },
    blockers,
    coaAudit,
    partyAudit,
  };
}

function fallbackFnv1a64Hex(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

async function computeChecksum(serializedPayload: string): Promise<{ algorithm: "SHA-256" | "FNV1A-64"; hex: string }> {
  try {
    if (typeof globalThis.crypto?.subtle?.digest === "function") {
      const encoded = new TextEncoder().encode(serializedPayload);
      const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
      const hex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      return { algorithm: "SHA-256", hex };
    }
  } catch {
    // fallback below
  }
  return { algorithm: "FNV1A-64", hex: fallbackFnv1a64Hex(serializedPayload) };
}

/**
 * Exports a verified full backup bundle with integrity checksum before any reset approval.
 */
export async function createVerifiedBackupSnapshot(
  state: Record<string, any>,
  effectiveResetDate = CLEAN_START_EFFECTIVE_DATE,
): Promise<VerifiedBackupBundle> {
  const clonedPayload = JSON.parse(JSON.stringify(state || {}));
  const serialized = JSON.stringify(clonedPayload);
  const { algorithm, hex } = await computeChecksum(serialized);

  return {
    format: "jupa-sep-erp-backup-v1",
    createdAt: new Date().toISOString(),
    effectiveResetDate,
    checksumAlgorithm: algorithm,
    checksum: hex,
    counts: {
      accounts: (clonedPayload.accounts || []).length,
      treasuries: (clonedPayload.treasuries || []).length,
      journalEntries: (clonedPayload.journalEntries || []).length,
      vouchers: (clonedPayload.vouchers || []).length,
      suppliers: (clonedPayload.suppliers || []).length,
      employees: (clonedPayload.employees || []).length,
      users: (clonedPayload.users || []).length,
    },
    payload: clonedPayload,
  };
}

export async function verifyBackupIntegrity(bundle: VerifiedBackupBundle): Promise<boolean> {
  if (!bundle || bundle.format !== "jupa-sep-erp-backup-v1" || !bundle.checksum || !bundle.payload) {
    return false;
  }
  const serialized = JSON.stringify(bundle.payload);
  const { algorithm, hex } = await computeChecksum(serialized);
  if (algorithm === bundle.checksumAlgorithm) {
    return hex === bundle.checksum;
  }
  return fallbackFnv1a64Hex(serialized) === bundle.checksum;
}

/**
 * Strictly gated Clean Start for 2027-01-01.
 * Operates purely on an isolated state object (caller must persist only after final admin approval).
 */
export function executeGatedCleanStart2027(
  sourceState: Record<string, any>,
  approval: CleanStartApproval,
): { nextState: Record<string, any>; report: PreResetAuditReport } {
  if (!approval?.adminConfirmed) {
    throw new Error("لا يمكن تنفيذ التصفير بدون تأكيد المدير المسؤول صراحةً.");
  }
  if (!approval.auditReportReviewed) {
    throw new Error("يجب مراجعة واعتماد تقرير التدقيق المسبق قبل التصفير.");
  }
  if (!approval.backupVerified || !String(approval.backupChecksum || "").trim()) {
    throw new Error("يجب إنشاء نسخة احتياطية كاملة والتحقق من بصمة السلامة (Checksum) قبل التصفير.");
  }
  if (approval.confirmationPhrase !== CLEAN_START_CONFIRMATION_PHRASE) {
    throw new Error(`عبارة التأكيد غير مطابقة. اكتب العبارة الدقيقة: ${CLEAN_START_CONFIRMATION_PHRASE}`);
  }

  const report = buildPreResetAuditReport(sourceState, approval.effectiveDate || CLEAN_START_EFFECTIVE_DATE);
  if (report.blockers.length > 0) {
    throw new Error(`توجد عوائق تمنع التصفير النظيف: ${report.blockers[0]}`);
  }

  const cloned = JSON.parse(JSON.stringify(sourceState || {}));
  const preservedNewestSupplier = findMostRecentlyAddedSupplier<any>(cloned.suppliers || []);
  const nextResetEpoch = Number(cloned.productionResetEpoch || 0) + 1;
  const effectiveDate = approval.effectiveDate || CLEAN_START_EFFECTIVE_DATE;

  // Reset account balances to zero while keeping the full Chart of Accounts structure intact
  const resetAccounts = (Array.isArray(cloned.accounts) ? cloned.accounts : []).map((acc: any) => ({
    ...acc,
    balance: 0,
    initial_balance: 0,
    balance_usd: 0,
    currency_balances: {},
  }));

  // Reset treasury definitions to zero awaiting explicit Jan 1, 2027 opening balances
  const resetTreasuries = (Array.isArray(cloned.treasuries) ? cloned.treasuries : []).map((tr: any) => ({
    ...tr,
    balance: 0,
    available_balance: 0,
    opening_balance: 0,
    balance_usd: 0,
    currency_balances: {},
    containers: Array.isArray(tr.containers)
      ? tr.containers.map((c: any) => ({ ...c, balance: 0, opening_balance: 0 }))
      : tr.containers,
  }));

  // Preserve ONLY the most recently added supplier completely unchanged
  const preservedSuppliers = preservedNewestSupplier ? [preservedNewestSupplier] : [];

  const nextState: Record<string, any> = {
    ...cloned,
    _updatedAt: Date.now(),
    productionResetEpoch: nextResetEpoch,
    cleanStartEffectiveDate: effectiveDate,
    cleanStartApprovedBy: approval.approvedBy || "admin",
    cleanStartBackupChecksum: approval.backupChecksum,
    // Cleared historical testing & operational transactions
    journalEntries: [],
    deletedJournalEntries: [],
    vouchers: [],
    treasuryTransactions: [],
    restaurantShifts: [],
    restaurantActiveShift: null,
    restaurantRefundRecords: [],
    parkShifts: [],
    parkActiveShift: null,
    parkTicketTransactions: [],
    orders: [],
    salesInvoices: [],
    sales_invoices: [],
    purchaseInvoices: [],
    purchaseOrders: [],
    employeeCustodies: [],
    reconciliations: [],
    mallPayments: [],
    mallGardenRevenues: [],
    mallGardenExpenses: [],
    reservations: [],
    gateScanLogs: [],
    // Strictly preserved master data, HR, users, settings, recipes, menus, tables, QR, newest supplier
    accounts: resetAccounts,
    treasuries: resetTreasuries,
    suppliers: preservedSuppliers,
    users: cloned.users || [],
    userPermissions: cloned.userPermissions || {},
    permissionTiers: cloned.permissionTiers || [],
    employees: cloned.employees || [],
    inventoryItems: cloned.inventoryItems || [],
    menuRecipes: cloned.menuRecipes || [],
    mallShops: cloned.mallShops || [],
    parkGames: cloned.parkGames || [],
    parkTicketItems: cloned.parkTicketItems || [],
  };

  return { nextState, report };
}

/**
 * Builds and validates a balanced double-entry Opening Balances journal entry (effective 2027-01-01).
 * Never fabricates values: rejects empty entries, invalid currencies/rates, or unbalanced totals.
 */
export function buildOpeningBalancesJournalEntry(params: {
  effectiveDate?: string;
  entries: OpeningBalanceLineInput[];
  offsetAccountCode?: string;
  approvedBy: string;
}): {
  date: string;
  reference: string;
  description: string;
  currency: "USD";
  totalDebitUsd: number;
  totalCreditUsd: number;
  offsetAmountUsd: number;
  lines: Array<{
    account_code: string;
    debit: number;
    credit: number;
    currency: string;
    rate: number;
    description: string;
  }>;
} {
  const effectiveDate = params.effectiveDate || CLEAN_START_EFFECTIVE_DATE;
  if (!Array.isArray(params.entries) || params.entries.length === 0) {
    throw new Error("أدخل رصيداً افتتاحياً واحداً على الأقل.");
  }

  const lines: Array<{
    account_code: string;
    debit: number;
    credit: number;
    currency: string;
    rate: number;
    description: string;
  }> = [];

  let totalDebitUsd = 0;
  let totalCreditUsd = 0;

  for (let i = 0; i < params.entries.length; i += 1) {
    const row = params.entries[i];
    const amt = Number(row.amount);
    const rate = Number(row.exchange_rate);
    const curr = String(row.currency || "USD").toUpperCase().trim();
    const accCode = String(row.account_code || "").trim();

    if (!accCode) throw new Error(`كود الحساب مطلوب في السطر رقم ${i + 1}.`);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error(`المبلغ في السطر رقم ${i + 1} يجب أن يكون أكبر من الصفر.`);
    }
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new Error(`سعر الصرف في السطر رقم ${i + 1} يجب أن يكون أكبر من الصفر.`);
    }
    if (curr === "USD" && Math.abs(rate - 1) > 0.0001) {
      throw new Error(`سعر الصرف للدولار (USD) في السطر رقم ${i + 1} يجب أن يساوي 1.`);
    }

    const usdVal = curr === "USD" ? amt : amt / rate;
    if (row.side === "debit") {
      totalDebitUsd += usdVal;
      lines.push({
        account_code: accCode,
        debit: Number(amt.toFixed(2)),
        credit: 0,
        currency: curr,
        rate,
        description: `رصيد افتتاحي (${effectiveDate}) - ${row.label}`,
      });
    } else {
      totalCreditUsd += usdVal;
      lines.push({
        account_code: accCode,
        debit: 0,
        credit: Number(amt.toFixed(2)),
        currency: curr,
        rate,
        description: `رصيد افتتاحي (${effectiveDate}) - ${row.label}`,
      });
    }
  }

  let offsetAmountUsd = 0;
  const diffUsd = Number((totalDebitUsd - totalCreditUsd).toFixed(2));
  if (Math.abs(diffUsd) > 0.01) {
    const offsetCode = String(params.offsetAccountCode || "").trim();
    if (!offsetCode) {
      throw new Error(
        `قيد الأرصدة الافتتاحية غير متوازن (الفرق ${Math.abs(diffUsd).toFixed(2)} USD). حدد حساب مقابل الأرصدة الافتتاحية (مثل 301000) لموازنة القيد صراحةً.`,
      );
    }
    offsetAmountUsd = Math.abs(diffUsd);
    if (diffUsd > 0) {
      lines.push({
        account_code: offsetCode,
        debit: 0,
        credit: offsetAmountUsd,
        currency: "USD",
        rate: 1,
        description: `مقابل الأرصدة الافتتاحية (${effectiveDate}) - اعتماد ${params.approvedBy}`,
      });
      totalCreditUsd += offsetAmountUsd;
    } else {
      lines.push({
        account_code: offsetCode,
        debit: offsetAmountUsd,
        credit: 0,
        currency: "USD",
        rate: 1,
        description: `مقابل الأرصدة الافتتاحية (${effectiveDate}) - اعتماد ${params.approvedBy}`,
      });
      totalDebitUsd += offsetAmountUsd;
    }
  }

  return {
    date: effectiveDate,
    reference: `OPEN-${effectiveDate.replace(/-/g, "")}`,
    description: `قيد الأرصدة الافتتاحية المعتمد بتاريخ ${effectiveDate} — ${params.approvedBy}`,
    currency: "USD",
    totalDebitUsd: Number(totalDebitUsd.toFixed(2)),
    totalCreditUsd: Number(totalCreditUsd.toFixed(2)),
    offsetAmountUsd,
    lines,
  };
}
