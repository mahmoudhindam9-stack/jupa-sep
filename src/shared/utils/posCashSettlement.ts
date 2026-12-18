export type PosCashPaymentMode = "USD" | "SSP" | "SPLIT";
export type PosCashCurrency = "USD" | "SSP";

export interface PosCashSettlementInput {
  totalUsd: number;
  sspRate: number;
  mode: PosCashPaymentMode;
  tenderedUsd?: number;
  tenderedSsp?: number;
  changeCurrency: PosCashCurrency;
  /** Amount manually entered in changeCurrency; null/undefined keeps the full change in that currency. */
  changeAmount?: number | null;
}

export interface PosCashSettlementResult {
  mode: PosCashPaymentMode;
  sspRate: number;
  totalUsd: number;
  totalSsp: number;
  receivedUsd: number;
  receivedSsp: number;
  totalTenderedUsd: number;
  remainingUsd: number;
  remainingSsp: number;
  isSufficient: boolean;
  changeCurrency: PosCashCurrency;
  changeDueUsd: number;
  changeUsd: number;
  changeSsp: number;
  isChangeValid: boolean;
  changeExcessUsd: number;
  netUsd: number;
  netSsp: number;
  hasCrossCurrencyChange: boolean;
  isSplit: boolean;
  primaryCurrency: PosCashCurrency;
  summaryNoteAr: string;
  summaryNoteEn: string;
}

function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates the remaining complement in the other currency during a Split USD + SSP payment.
 */
export function computeSplitComplement(
  totalUsd: number,
  sspRate: number,
  knownCurrency: PosCashCurrency,
  knownAmount: number,
): number {
  const safeTotalUsd = Math.max(0, Number(totalUsd) || 0);
  const safeRate = Math.max(1, Number(sspRate) || 1);
  const safeKnown = Math.max(0, Number(knownAmount) || 0);

  if (knownCurrency === "USD") {
    const remainingUsd = Math.max(0, safeTotalUsd - safeKnown);
    return Math.round(remainingUsd * safeRate);
  }
  const coveredUsd = safeKnown / safeRate;
  return round2(Math.max(0, safeTotalUsd - coveredUsd));
}

/**
 * Computes exact multi-currency cash settlement for Restaurant POS and Garden Ticket POS:
 * - Single-currency USD cash (with optional change returned in SSP or USD)
 * - Single-currency SSP cash (with optional change returned in SSP or USD)
 * - Split USD + SSP cash payment (with optional change returned in SSP or USD)
 *
 * Uses the active session's SSP exchange rate (derived from the global top rate at shift open).
 */
export function calculatePosCashSettlement(
  input: PosCashSettlementInput,
): PosCashSettlementResult {
  const totalUsd = round2(Math.max(0, Number(input.totalUsd) || 0));
  const sspRate = Math.max(1, Number(input.sspRate) || 1);
  const totalSsp = Math.round(totalUsd * sspRate);
  const mode: PosCashPaymentMode = input.mode || "USD";
  const changeCurrency: PosCashCurrency = input.changeCurrency === "USD" ? "USD" : "SSP";

  const receivedUsd =
    mode === "SSP" ? 0 : round2(Math.max(0, Number(input.tenderedUsd) || 0));
  const receivedSsp =
    mode === "USD" ? 0 : Math.round(Math.max(0, Number(input.tenderedSsp) || 0));

  const totalTenderedUsd = round2(receivedUsd + receivedSsp / sspRate);
  const rawDiffUsd = totalTenderedUsd - totalUsd;

  // Treat tiny sub-cent / rounding differences (< $0.005 or < 1 SSP) as exact settlement
  const toleranceUsd = Math.max(0.005, 0.5 / sspRate);
  const isSufficient = totalUsd === 0 || rawDiffUsd >= -toleranceUsd;

  const remainingUsd = isSufficient ? 0 : round2(Math.max(0, totalUsd - totalTenderedUsd));
  const remainingSsp = isSufficient
    ? 0
    : Math.max(0, Math.round((totalUsd - totalTenderedUsd) * sspRate));

  const overpaymentUsd = isSufficient && rawDiffUsd > toleranceUsd ? rawDiffUsd : 0;
  const changeDueUsd = round2(overpaymentUsd);
  const hasManualChangeAmount = input.changeAmount !== undefined && input.changeAmount !== null;
  const manualChangeAmount = Math.max(0, Number(input.changeAmount) || 0);
  let changeUsd = 0;
  let changeSsp = 0;
  let isChangeValid = true;
  let changeExcessUsd = 0;

  if (hasManualChangeAmount) {
    if (changeCurrency === "USD") {
      changeUsd = round2(manualChangeAmount);
      changeExcessUsd = round2(Math.max(0, changeUsd - changeDueUsd));
      isChangeValid = changeExcessUsd <= toleranceUsd;
      const remainingChangeUsd = Math.max(0, changeDueUsd - changeUsd);
      changeSsp = overpaymentUsd > 0 ? Math.round(remainingChangeUsd * sspRate) : 0;
    } else {
      changeSsp = Math.round(manualChangeAmount);
      const remainingChangeUsd = changeDueUsd - changeSsp / sspRate;
      changeExcessUsd = round2(Math.max(0, -remainingChangeUsd));
      isChangeValid = changeExcessUsd <= toleranceUsd;
      changeUsd = overpaymentUsd > 0 ? round2(Math.max(0, remainingChangeUsd)) : 0;
    }
  } else if (overpaymentUsd > 0) {
    // Backward-compatible default: return the complete amount in the preferred currency.
    changeUsd = changeCurrency === "USD" ? changeDueUsd : 0;
    changeSsp = changeCurrency === "SSP" ? Math.round(overpaymentUsd * sspRate) : 0;
  }

  const netUsd = round2(receivedUsd - changeUsd);
  const netSsp = Math.round(receivedSsp - changeSsp);

  const hasCrossCurrencyChange =
    (mode === "USD" && changeSsp > 0) ||
    (mode === "SSP" && changeUsd > 0) ||
    (changeUsd > 0 && changeSsp > 0);
  const isSplit = mode === "SPLIT" || (receivedUsd > 0 && receivedSsp > 0);
  const primaryCurrency: PosCashCurrency = mode === "SSP" ? "SSP" : "USD";

  // Build readable Arabic & English summary notes for invoice history & printed receipts
  const partsAr: string[] = [];
  const partsEn: string[] = [];

  if (isSplit) {
    partsAr.push(
      `دفع مقسم كاش: $${receivedUsd.toFixed(2)} USD + ${receivedSsp.toLocaleString("en-US")} SSP`,
    );
    partsEn.push(
      `Split Cash: $${receivedUsd.toFixed(2)} USD + ${receivedSsp.toLocaleString("en-US")} SSP`,
    );
  } else if (mode === "USD") {
    partsAr.push(`دفع كاش: $${receivedUsd.toFixed(2)} USD`);
    partsEn.push(`Cash Paid: $${receivedUsd.toFixed(2)} USD`);
  } else {
    partsAr.push(`دفع كاش: ${receivedSsp.toLocaleString("en-US")} SSP`);
    partsEn.push(`Cash Paid: ${receivedSsp.toLocaleString("en-US")} SSP`);
  }

  if (changeUsd > 0) {
    partsAr.push(`الباقي للعميل: $${changeUsd.toFixed(2)} USD`);
    partsEn.push(`Change Returned: $${changeUsd.toFixed(2)} USD`);
  }
  if (changeSsp > 0) {
    partsAr.push(`الباقي للعميل: ${changeSsp.toLocaleString("en-US")} SSP`);
    partsEn.push(`Change Returned: ${changeSsp.toLocaleString("en-US")} SSP`);
  }

  if (hasCrossCurrencyChange || isSplit) {
    const netSspLabel = `${netSsp >= 0 ? "+" : ""}${netSsp.toLocaleString("en-US")} SSP`;
    const netUsdLabel = `${netUsd >= 0 ? "+" : ""}$${netUsd.toFixed(2)} USD`;
    partsAr.push(`صافي الدرج: ${netUsdLabel} / ${netSspLabel}`);
    partsEn.push(`Net Drawer: ${netUsdLabel} / ${netSspLabel}`);
  }

  partsAr.push(`المعامل: 1$ = ${sspRate.toLocaleString("en-US")} SSP`);
  partsEn.push(`Rate: $1 = ${sspRate.toLocaleString("en-US")} SSP`);

  return {
    mode,
    sspRate,
    totalUsd,
    totalSsp,
    receivedUsd,
    receivedSsp,
    totalTenderedUsd,
    remainingUsd,
    remainingSsp,
    isSufficient,
    changeCurrency,
    changeDueUsd,
    changeUsd,
    changeSsp,
    isChangeValid,
    changeExcessUsd,
    netUsd,
    netSsp,
    hasCrossCurrencyChange,
    isSplit,
    primaryCurrency,
    summaryNoteAr: partsAr.join(" | "),
    summaryNoteEn: partsEn.join(" | "),
  };
}
