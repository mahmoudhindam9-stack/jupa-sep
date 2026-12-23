import {
  USD_TREASURY_2026_EXPECTED_CLOSING,
  USD_TREASURY_2026_EXPECTED_TOTAL_IN,
  USD_TREASURY_2026_EXPECTED_TOTAL_OUT,
  USD_TREASURY_2026_IMPORT_BATCH,
  USD_TREASURY_2026_IMPORT_ROWS,
  USD_TREASURY_2026_SHEET_HEADER_CELL,
} from "@/shared/data/usdTreasury2026Import";
import type { TreasuryAccount, TreasuryTransaction } from "@/shared/services/erpTypes";

export {
  USD_TREASURY_2026_EXPECTED_CLOSING,
  USD_TREASURY_2026_EXPECTED_TOTAL_IN,
  USD_TREASURY_2026_EXPECTED_TOTAL_OUT,
  USD_TREASURY_2026_IMPORT_BATCH,
  USD_TREASURY_2026_SHEET_HEADER_CELL,
};

export interface UsdTreasury2026ImportResult {
  applied: boolean;
  batch: string;
  treasuryId: string;
  treasuryName: string;
  insertedCount: number;
  skippedExistingCount: number;
  totalIn: number;
  totalOut: number;
  netBalanceDelta: number;
  sheetHeaderCell: number;
  closingBalanceMatchesRows: boolean;
}

/**
 * Resolves the active USD treasury from a list of treasuries.
 * Prefers `tr-oracle-13010100`, then account code `13010100`, then any active USD treasury,
 * then an active treasury whose Arabic name mentions "دولار".
 */
export function resolveActiveUsdTreasury(
  treasuries: TreasuryAccount[] = [],
  deletedTreasuryMap: Record<string, any> = {},
): TreasuryAccount | null {
  const active = (treasuries || []).filter(
    (t) => t && !t.deleted && !deletedTreasuryMap[String(t.id || "")],
  );
  if (active.length === 0) return null;

  return (
    active.find((t) => t.id === "tr-oracle-13010100") ||
    active.find((t) => String(t.account_code || "").trim() === "13010100") ||
    active.find((t) => String(t.currency || "").toUpperCase().trim() === "USD") ||
    active.find((t) => /دولار/i.test(String(t.name_ar || ""))) ||
    null
  );
}

/**
 * Builds deterministic, unlinked (no GL account code / no journal entries) TreasuryTransaction
 * records from the verified 2026 USD spreadsheet dataset.
 */
export function buildUsdTreasury2026Transactions(
  treasuryId: string,
  branchId = "branch-1",
): TreasuryTransaction[] {
  return USD_TREASURY_2026_IMPORT_ROWS.map((row, idx) => {
    const [sourceLine, isoDate, direction, amount, note, dateInferred] = row;
    const txType: TreasuryTransaction["type"] = direction === "in" ? "deposit" : "expense";
    const id = `tx-usd26-L${sourceLine}-${direction}`;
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
      currency: "USD",
      payment_method: "cash",
      note: `${note}${inferredSuffix}`,
      related_entity_id: `${USD_TREASURY_2026_IMPORT_BATCH}#L${sourceLine}`,
      date: timestamp,
      created_at: timestamp,
      unlinked_to_gl: true,
      is_historical_reference: true,
      affects_balance: false,
      import_batch: USD_TREASURY_2026_IMPORT_BATCH,
    };
  });
}

/**
 * Returns true if the state already contains the complete 2026 USD historical reference batch.
 */
export function hasUsdTreasury2026Import(state: {
  treasuryTransactions?: TreasuryTransaction[];
}): boolean {
  const txs = state?.treasuryTransactions || [];
  let count = 0;
  for (const tx of txs) {
    if (tx && tx.import_batch === USD_TREASURY_2026_IMPORT_BATCH) {
      count++;
    }
  }
  return count >= USD_TREASURY_2026_IMPORT_ROWS.length;
}

/**
 * Idempotently merges all 2026 USD movements into `state.treasuryTransactions`
 * strictly as read-only historical reference entries (`is_historical_reference: true`,
 * `affects_balance: false`) so they NEVER inflate live treasury balances or create GL entries.
 * Pre-existing rows from this batch are neutralized in place without deleting current-week data.
 */
export function mergeUsdTreasury2026IntoState(state: {
  treasuries?: TreasuryAccount[];
  treasuryTransactions?: TreasuryTransaction[];
  deletedEntities?: { treasuries?: Record<string, any> };
  currentBranchId?: string;
}): UsdTreasury2026ImportResult {
  const usdTreasury = resolveActiveUsdTreasury(
    state.treasuries || [],
    state.deletedEntities?.treasuries || {},
  );

  if (!usdTreasury) {
    throw new Error("لم يتم العثور على خزينة الدولار (USD) النشطة.");
  }

  const branchId = usdTreasury.branch_id || state.currentBranchId || "branch-1";
  const incomingTxs = buildUsdTreasury2026Transactions(usdTreasury.id, branchId);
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
  let totalInMicro = 0n;
  let totalOutMicro = 0n;

  for (const tx of incomingTxs) {
    const micro = BigInt(Math.round(Number(tx.amount || 0) * 1e6));
    if (tx.type === "deposit") totalInMicro += micro;
    else totalOutMicro += micro;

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

  const totalIn = Number(totalInMicro) / 1e6;
  const totalOut = Number(totalOutMicro) / 1e6;
  const netBalanceDelta = Number(totalInMicro - totalOutMicro) / 1e6;
  const closingBalanceMatchesRows =
    Math.abs(totalIn - USD_TREASURY_2026_EXPECTED_TOTAL_IN) < 0.0001 &&
    Math.abs(totalOut - USD_TREASURY_2026_EXPECTED_TOTAL_OUT) < 0.0001 &&
    Math.abs(netBalanceDelta - USD_TREASURY_2026_EXPECTED_CLOSING) < 0.0001;

  return {
    applied: toInsert.length > 0 || neutralizedExistingCount > 0,
    batch: USD_TREASURY_2026_IMPORT_BATCH,
    treasuryId: usdTreasury.id,
    treasuryName: usdTreasury.name_ar,
    insertedCount: toInsert.length,
    skippedExistingCount,
    totalIn,
    totalOut,
    netBalanceDelta,
    sheetHeaderCell: USD_TREASURY_2026_SHEET_HEADER_CELL,
    closingBalanceMatchesRows,
  };
}
