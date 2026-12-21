export type TreasuryRateResolver = (currency: string) => number;

export interface TreasuryUsdBalanceSource {
  balance?: number | string | null;
  currency?: string | null;
  balance_usd?: number | string | null;
  currency_balances?: Record<string, number | string | null> | null;
  containers?: Array<{
    balance?: number | string | null;
    currency?: string | null;
  }> | null;
}

/**
 * Returns the ledger-computed USD equivalent of a treasury.
 *
 * Prefer balance_usd because it is calculated from the treasury's opening balance
 * and posted journal lines (including their recorded rates). Re-converting the
 * native balance with today's exchange rate can make the dashboard disagree with
 * the treasury ledger after rates change.
 */
export function getTreasuryUsdEquivalent(
  treasury: TreasuryUsdBalanceSource,
  resolveRate: TreasuryRateResolver,
): number {
  const storedUsd = treasury.balance_usd;
  if (storedUsd !== undefined && storedUsd !== null && Number.isFinite(Number(storedUsd))) {
    return Number(storedUsd);
  }

  const containers = Array.isArray(treasury.containers) ? treasury.containers : [];
  if (containers.length > 0) {
    return containers.reduce((total, container) => {
      const currency = String(container.currency || "USD").trim().toUpperCase() || "USD";
      const amount = Number(container.balance || 0);
      const rate = currency === "USD" ? 1 : Number(resolveRate(currency)) || 1;
      return total + amount / (rate > 0 ? rate : 1);
    }, 0);
  }

  const currencyBalances = treasury.currency_balances;
  if (currencyBalances && typeof currencyBalances === "object") {
    const entries = Object.entries(currencyBalances);
    if (entries.length > 0) {
      return entries.reduce((total, [rawCurrency, rawAmount]) => {
        const currency = String(rawCurrency || "USD").trim().toUpperCase() || "USD";
        const amount = Number(rawAmount || 0);
        const rate = currency === "USD" ? 1 : Number(resolveRate(currency)) || 1;
        return total + amount / (rate > 0 ? rate : 1);
      }, 0);
    }
  }

  const balance = Number(treasury.balance || 0);
  const currency = String(treasury.currency || "USD").trim().toUpperCase() || "USD";
  if (currency === "USD" || currency === "MULTI") return balance;
  const rate = Number(resolveRate(currency)) || 1;
  return balance / (rate > 0 ? rate : 1);
}
