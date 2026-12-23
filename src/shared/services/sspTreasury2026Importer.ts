import {
  SSP_TREASURY_2026_EXPECTED_CLOSING,
  SSP_TREASURY_2026_EXPECTED_TOTAL_IN,
  SSP_TREASURY_2026_EXPECTED_TOTAL_OUT,
  SSP_TREASURY_2026_IMPORT_BATCH,
  SSP_TREASURY_2026_IMPORT_ROWS,
} from "@/shared/data/sspTreasury2026Import";
import type { TreasuryAccount, TreasuryTransaction } from "@/shared/services/erpTypes";

export {
  SSP_TREASURY_2026_EXPECTED_CLOSING,
  SSP_TREASURY_2026_EXPECTED_TOTAL_IN,
  SSP_TREASURY_2026_EXPECTED_TOTAL_OUT,
  SSP_TREASURY_2026_IMPORT_BATCH,
};

export interface SspTreasury2026ImportResult {
  applied: boolean;
  batch: string;
  treasuryId: string;
  treasuryName: string;
  insertedCount: number;
  skippedExistingCount: number;
  totalIn: number;
  totalOut: number;
  netBalanceDelta: number;
  closingBalanceMatchesSheet: boolean;
}

/**
 * Resolves the active SSP (Sudanese Pound) treasury from a list of treasuries.
 * Prefers `tr-oracle-13010110`, then any active SSP treasury, then an active treasury
 * whose Arabic name mentions "السوداني" / "سوداني".
 */
export function resolveActiveSspTreasury(
  treasuries: TreasuryAccount[] = [],
  deletedTreasuryMap: Record<string, any> = {},
): TreasuryAccount | null {
  const active = (treasuries || []).filter(
    (t) => t && !t.deleted && !deletedTreasuryMap[String(t.id || "")],
  );
  if (active.length === 0) return null;

  return (
    active.find((t) => t.id === "tr-oracle-13010110") ||
    active.find((t) => String(t.account_code || "").trim() === "13010110") ||
    active.find((t) => String(t.currency || "").toUpperCase().trim() === "SSP") ||
    active.find((t) => /سودان/i.test(String(t.name_ar || ""))) ||
    null
  );
}

/**
 * Builds deterministic, unlinked (no GL account code / no journal entries) TreasuryTransaction
 * records from the verified 2026 SSP spreadsheet dataset.
 */
export function buildSspTreasury2026Transactions(
  treasuryId: string,
  branchId = "branch-1",
): TreasuryTransaction[] {
  return SSP_TREASURY_2026_IMPORT_ROWS.map((row, idx) => {
    const [sourceLine, isoDate, direction, amount, note, sourceCategory, dateInferred] = row;
    const txType: TreasuryTransaction["type"] = direction === "in" ? "deposit" : "expense";
    const id = `tx-ssp26-L${sourceLine}-${direction}`;
    // Encode sequential ordering in timestamp seconds so same-day rows preserve spreadsheet order.
    const seqSeconds = idx % 86400;
    const hh = String(Math.floor(seqSeconds / 3600)).padStart(2, "0");
    const mm = String(Math.floor((seqSeconds % 3600) / 60)).padStart(2, "0");
    const ss = String(seqSeconds % 60).padStart(2, "0");
    const timestamp = `${isoDate}T${hh}:${mm}:${ss}`;
    const inferredSuffix = dateInferred === 1 ? " [تاريخ مقدّر من السياق]" : "";

    return {
      id,
      branch_id: branchId || "branch-1",
      treasury_id: treasuryId,
      type: txType,
      amount,
      currency: "SSP",
      payment_method: "cash",
      note: `${note}${inferredSuffix}`,
      related_entity_id: `${SSP_TREASURY_2026_IMPORT_BATCH}#L${sourceLine}`,
      date: timestamp,
      created_at: timestamp,
      unlinked_to_gl: true,
      is_historical_reference: true,
      affects_balance: false,
      source_category: sourceCategory || undefined,
      import_batch: SSP_TREASURY_2026_IMPORT_BATCH,
    };
  });
}

/**
 * Returns true if the state already contains the complete 2026 SSP historical reference batch.
 */
export function hasSspTreasury2026Import(state: {
  treasuryTransactions?: TreasuryTransaction[];
}): boolean {
  const txs = state?.treasuryTransactions || [];
  let count = 0;
  for (const tx of txs) {
    if (tx && tx.import_batch === SSP_TREASURY_2026_IMPORT_BATCH) {
      count++;
    }
  }
  return count >= SSP_TREASURY_2026_IMPORT_ROWS.length;
}

/**
 * Idempotently merges all 2026 SSP movements into `state.treasuryTransactions`
 * strictly as read-only historical reference entries (`is_historical_reference: true`,
 * `affects_balance: false`) so they NEVER inflate live treasury balances or create GL entries.
 * Pre-existing rows from this batch are neutralized in place without deleting current-week data.
 */
export function mergeSspTreasury2026IntoState(state: {
  treasuries?: TreasuryAccount[];
  treasuryTransactions?: TreasuryTransaction[];
  deletedEntities?: { treasuries?: Record<string, any> };
  currentBranchId?: string;
}): SspTreasury2026ImportResult {
  const sspTreasury = resolveActiveSspTreasury(
    state.treasuries || [],
    state.deletedEntities?.treasuries || {},
  );

  if (!sspTreasury) {
    throw new Error("لم يتم العثور على خزينة السوداني (SSP) النشطة.");
  }

  const branchId = sspTreasury.branch_id || state.currentBranchId || "branch-1";
  const incomingTxs = buildSspTreasury2026Transactions(sspTreasury.id, branchId);
  const existingTxs = Array.isArray(state.treasuryTransactions)
    ? state.treasuryTransactions
    : [];
  const existingById = new Map<string, TreasuryTransaction>();
  for (const tx of existingTxs) {
    if (tx?.id) existingById.set(String(tx.id), tx);
  }

  const toInsert: TreasuryTransaction[] = [];
  let skippedExistingCount = 0;
  let neutralizedExistingCount = 0;
  let totalIn = 0;
  let totalOut = 0;

  for (const tx of incomingTxs) {
    if (tx.type === "deposit") totalIn += Number(tx.amount || 0);
    else totalOut += Number(tx.amount || 0);

    const existing = existingById.get(tx.id);
    if (existing) {
      if (existing.is_historical_reference !== true || existing.affects_balance !== false) {
        existing.is_historical_reference = true;
        existing.affects_balance = false;
        neutralizedExistingCount++;
      }
      skippedExistingCount++;
    } else {
      toInsert.push(tx);
      existingById.set(tx.id, tx);
    }
  }

  if (toInsert.length > 0) {
    state.treasuryTransactions = [...existingTxs, ...toInsert];
  }

  const netBalanceDelta = totalIn - totalOut;
  const closingBalanceMatchesSheet =
    totalIn === SSP_TREASURY_2026_EXPECTED_TOTAL_IN &&
    totalOut === SSP_TREASURY_2026_EXPECTED_TOTAL_OUT &&
    netBalanceDelta === SSP_TREASURY_2026_EXPECTED_CLOSING;

  return {
    applied: toInsert.length > 0 || neutralizedExistingCount > 0,
    batch: SSP_TREASURY_2026_IMPORT_BATCH,
    treasuryId: sspTreasury.id,
    treasuryName: sspTreasury.name_ar,
    insertedCount: toInsert.length,
    skippedExistingCount,
    totalIn,
    totalOut,
    netBalanceDelta,
    closingBalanceMatchesSheet,
  };
}
