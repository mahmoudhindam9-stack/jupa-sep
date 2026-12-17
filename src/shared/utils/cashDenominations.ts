export const CASH_DENOMINATIONS = [1000, 500, 100, 50, 20, 10, 5, 1] as const;

export type CashDenominationValue = (typeof CASH_DENOMINATIONS)[number];

export const CASH_BUNDLE_SIZE = 100;

export type DenominationCounts = Record<string, number>;

export type TreasuryDenominationsByCurrency = Record<string, DenominationCounts>;

export interface DenominationRowSummary {
  denomination: CashDenominationValue;
  key: string;
  count: number;
  bundles: number;
  loose: number;
  subtotal: number;
}

export interface DenominationBreakdownSummary {
  rows: DenominationRowSummary[];
  nonZeroRows: DenominationRowSummary[];
  totalAmount: number;
  totalBills: number;
  totalBundles: number;
  totalLoose: number;
  bundleSize: number;
}

export function createEmptyDenominationCounts(): DenominationCounts {
  const counts: DenominationCounts = {};
  for (const denom of CASH_DENOMINATIONS) {
    counts[String(denom)] = 0;
  }
  return counts;
}

export function normalizeDenominationCounts(
  raw?: Record<string, any> | null,
): DenominationCounts {
  const normalized = createEmptyDenominationCounts();
  if (!raw || typeof raw !== "object") return normalized;

  for (const denom of CASH_DENOMINATIONS) {
    const key = String(denom);
    const val = Math.floor(Number(raw[key] ?? raw[denom as any] ?? 0));
    normalized[key] = Number.isFinite(val) && val > 0 ? val : 0;
  }
  return normalized;
}

export function hasAnyDenominations(raw?: Record<string, any> | null): boolean {
  if (!raw || typeof raw !== "object") return false;
  return CASH_DENOMINATIONS.some((d) => Math.floor(Number(raw[String(d)] ?? 0)) > 0);
}

export function sumDenominations(raw?: Record<string, any> | null): number {
  const counts = normalizeDenominationCounts(raw);
  let total = 0;
  for (const denom of CASH_DENOMINATIONS) {
    total += counts[String(denom)] * denom;
  }
  return total;
}

export function getDenominationBreakdown(
  raw?: Record<string, any> | null,
): DenominationBreakdownSummary {
  const counts = normalizeDenominationCounts(raw);
  let totalAmount = 0;
  let totalBills = 0;
  let totalBundles = 0;
  let totalLoose = 0;

  const rows: DenominationRowSummary[] = CASH_DENOMINATIONS.map((denom) => {
    const key = String(denom);
    const count = counts[key] || 0;
    const bundles = Math.floor(count / CASH_BUNDLE_SIZE);
    const loose = count % CASH_BUNDLE_SIZE;
    const subtotal = count * denom;

    totalAmount += subtotal;
    totalBills += count;
    totalBundles += bundles;
    totalLoose += loose;

    return {
      denomination: denom,
      key,
      count,
      bundles,
      loose,
      subtotal,
    };
  });

  return {
    rows,
    nonZeroRows: rows.filter((r) => r.count > 0),
    totalAmount,
    totalBills,
    totalBundles,
    totalLoose,
    bundleSize: CASH_BUNDLE_SIZE,
  };
}

export function addDenominationCounts(
  base?: Record<string, any> | null,
  delta?: Record<string, any> | null,
): DenominationCounts {
  const a = normalizeDenominationCounts(base);
  const b = normalizeDenominationCounts(delta);
  const next = createEmptyDenominationCounts();
  for (const denom of CASH_DENOMINATIONS) {
    const key = String(denom);
    next[key] = a[key] + b[key];
  }
  return next;
}

export function subtractDenominationCounts(
  base?: Record<string, any> | null,
  delta?: Record<string, any> | null,
): DenominationCounts {
  const a = normalizeDenominationCounts(base);
  const b = normalizeDenominationCounts(delta);
  const next = createEmptyDenominationCounts();
  for (const denom of CASH_DENOMINATIONS) {
    const key = String(denom);
    next[key] = Math.max(0, a[key] - b[key]);
  }
  return next;
}

/**
 * Greedily decomposes a whole-number amount into available denominations (or unlimited if pool not given).
 */
export function suggestDenominationsForAmount(
  amount: number,
  availablePool?: Record<string, any> | null,
): DenominationCounts {
  const result = createEmptyDenominationCounts();
  let remaining = Math.max(0, Math.round(Number(amount) || 0));
  if (remaining <= 0) return result;

  const pool = availablePool ? normalizeDenominationCounts(availablePool) : null;
  for (const denom of CASH_DENOMINATIONS) {
    if (remaining <= 0) break;
    const key = String(denom);
    const maxWanted = Math.floor(remaining / denom);
    if (maxWanted <= 0) continue;
    const take = pool ? Math.min(maxWanted, pool[key] || 0) : maxWanted;
    if (take > 0) {
      result[key] = take;
      remaining -= take * denom;
    }
  }
  return result;
}

export function formatDenominationsSummaryAr(raw?: Record<string, any> | null): string {
  const breakdown = getDenominationBreakdown(raw);
  if (breakdown.nonZeroRows.length === 0) return "";
  return breakdown.nonZeroRows
    .map((r) => `${r.denomination}×${r.count}`)
    .join(" · ");
}

export function calculateCashTargetVariance(
  countedAmount: number,
  targetAmount: number,
): {
  countedAmount: number;
  targetAmount: number;
  difference: number;
  status: "match" | "shortage" | "surplus";
  shortageAmount: number;
  surplusAmount: number;
} {
  const cleanCounted = Number((Number(countedAmount) || 0).toFixed(2));
  const cleanTarget = Number((Number(targetAmount) || 0).toFixed(2));
  const diff = Number((cleanCounted - cleanTarget).toFixed(2));
  if (Math.abs(diff) < 0.005) {
    return {
      countedAmount: cleanCounted,
      targetAmount: cleanTarget,
      difference: 0,
      status: "match",
      shortageAmount: 0,
      surplusAmount: 0,
    };
  }
  if (diff < 0) {
    return {
      countedAmount: cleanCounted,
      targetAmount: cleanTarget,
      difference: diff,
      status: "shortage",
      shortageAmount: Math.abs(diff),
      surplusAmount: 0,
    };
  }
  return {
    countedAmount: cleanCounted,
    targetAmount: cleanTarget,
    difference: diff,
    status: "surplus",
    shortageAmount: 0,
    surplusAmount: diff,
  };
}
