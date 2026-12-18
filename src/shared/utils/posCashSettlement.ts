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

export type RegularDiscountType = "percent" | "fixed";
export type RegularDiscountCurrency = "USD" | "SSP";

export interface DiscountCartItemInput {
  key: string;
  name: string;
  unitPriceUsd: number;
  qty: number;
}

export interface CalculatePosDiscountParams {
  items: DiscountCartItemInput[];
  regularDiscountType: RegularDiscountType;
  regularDiscountValue: number;
  regularDiscountCurrency: RegularDiscountCurrency;
  sspRate: number;
  employee50Active?: boolean;
  employeeTargetLineKey?: string | null;
}

export interface CalculatePosDiscountResult {
  subtotalUsd: number;
  subtotalSsp: number;
  employeeDiscountUsd: number;
  employeeDiscountSsp: number;
  employeeTargetLineKey: string | null;
  employeeTargetItemName: string | null;
  regularDiscountUsd: number;
  regularDiscountSsp: number;
  totalDiscountUsd: number;
  totalDiscountSsp: number;
  netTotalUsd: number;
  netTotalSsp: number;
}

export function roundUsd2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculatePosDiscount(
  params: CalculatePosDiscountParams,
): CalculatePosDiscountResult {
  const sspRate = Number.isFinite(params.sspRate) && params.sspRate > 0 ? params.sspRate : 1;
  const items = Array.isArray(params.items) ? params.items : [];

  const subtotalUsd = roundUsd2(
    items.reduce((sum, item) => {
      const price = Number.isFinite(item.unitPriceUsd) ? Math.max(0, item.unitPriceUsd) : 0;
      const qty = Number.isFinite(item.qty) ? Math.max(0, item.qty) : 0;
      return sum + price * qty;
    }, 0),
  );
  const subtotalSsp = Math.round(subtotalUsd * sspRate);

  let employeeDiscountUsd = 0;
  let employeeTargetLineKey: string | null = null;
  let employeeTargetItemName: string | null = null;

  if (params.employee50Active && items.length > 0 && subtotalUsd > 0) {
    const validItems = items.filter((item) => item.qty > 0 && item.unitPriceUsd > 0);
    const chosen =
      (params.employeeTargetLineKey
        ? validItems.find((item) => item.key === params.employeeTargetLineKey)
        : undefined) || validItems[0];

    if (chosen) {
      employeeTargetLineKey = chosen.key;
      employeeTargetItemName = chosen.name;
      // 50% discount on ONE unit of the chosen item
      employeeDiscountUsd = roundUsd2(Math.min(subtotalUsd, chosen.unitPriceUsd * 0.5));
    }
  }

  const remainingAfterEmployeeUsd = roundUsd2(Math.max(0, subtotalUsd - employeeDiscountUsd));
  const rawRegularValue = Number.isFinite(params.regularDiscountValue)
    ? Math.max(0, params.regularDiscountValue)
    : 0;

  let requestedRegularUsd = 0;
  if (rawRegularValue > 0 && remainingAfterEmployeeUsd > 0) {
    if (params.regularDiscountType === "percent") {
      const pct = Math.min(100, rawRegularValue);
      requestedRegularUsd = roundUsd2((remainingAfterEmployeeUsd * pct) / 100);
    } else if (params.regularDiscountCurrency === "SSP") {
      requestedRegularUsd = roundUsd2(rawRegularValue / sspRate);
    } else {
      requestedRegularUsd = roundUsd2(rawRegularValue);
    }
  }

  const regularDiscountUsd = roundUsd2(
    Math.min(remainingAfterEmployeeUsd, Math.max(0, requestedRegularUsd)),
  );
  const totalDiscountUsd = roundUsd2(
    Math.min(subtotalUsd, employeeDiscountUsd + regularDiscountUsd),
  );
  const netTotalUsd = roundUsd2(Math.max(0, subtotalUsd - totalDiscountUsd));

  let netTotalSsp = Math.round(netTotalUsd * sspRate);
  if (
    params.regularDiscountType === "fixed" &&
    params.regularDiscountCurrency === "SSP" &&
    !params.employee50Active &&
    rawRegularValue > 0
  ) {
    const fixedSsp = Math.min(subtotalSsp, Math.round(rawRegularValue));
    netTotalSsp = Math.max(0, subtotalSsp - fixedSsp);
  }
  const totalDiscountSsp = Math.max(0, subtotalSsp - netTotalSsp);
  const employeeDiscountSsp =
    employeeDiscountUsd > 0
      ? Math.min(totalDiscountSsp, Math.round(employeeDiscountUsd * sspRate))
      : 0;
  const regularDiscountSsp = Math.max(0, totalDiscountSsp - employeeDiscountSsp);

  return {
    subtotalUsd,
    subtotalSsp,
    employeeDiscountUsd,
    employeeDiscountSsp,
    employeeTargetLineKey,
    employeeTargetItemName,
    regularDiscountUsd,
    regularDiscountSsp,
    totalDiscountUsd,
    totalDiscountSsp,
    netTotalUsd,
    netTotalSsp,
  };
}

export const EMPLOYEE_DAILY_DISCOUNT_STORAGE_KEY = "restocash_employee_daily_item_discounts_v1";

export interface EmployeeDailyDiscountRecord {
  employeeKey: string;
  employeeName: string;
  date: string;
  receiptNumber: string;
  itemName: string;
  discountUsd: number;
  source: "restaurant" | "park";
  createdAt: string;
}

export function getTodayLocalIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function normalizeEmployeeDiscountKey(
  employeeId?: string | null,
  employeeName?: string | null,
): string {
  const idPart = String(employeeId || "").trim();
  if (idPart) return `id:${idPart}`;
  const namePart = String(employeeName || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
  return namePart ? `name:${namePart}` : "";
}

function readDailyDiscountRecords(): EmployeeDailyDiscountRecord[] {
  if (typeof window === "undefined" || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(EMPLOYEE_DAILY_DISCOUNT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function getEmployeeDailyDiscountUsage(params: {
  employeeId?: string | null;
  employeeName?: string | null;
  date?: string;
}): EmployeeDailyDiscountRecord | null {
  const dateStr = params.date || getTodayLocalIsoDate();
  const idKey = params.employeeId ? normalizeEmployeeDiscountKey(params.employeeId, null) : "";
  const nameKey = params.employeeName
    ? normalizeEmployeeDiscountKey(null, params.employeeName)
    : "";
  if (!idKey && !nameKey) return null;

  const normalizedName = String(params.employeeName || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

  const records = readDailyDiscountRecords();
  return (
    records.find((rec) => {
      if (rec.date !== dateStr) return false;
      if (idKey && rec.employeeKey === idKey) return true;
      if (nameKey && rec.employeeKey === nameKey) return true;
      if (
        normalizedName &&
        rec.employeeName.trim().replace(/\s+/g, " ").toLowerCase() === normalizedName
      ) {
        return true;
      }
      return false;
    }) || null
  );
}

export function recordEmployeeDailyDiscountUsage(params: {
  employeeId?: string | null;
  employeeName: string;
  date?: string;
  receiptNumber: string;
  itemName: string;
  discountUsd: number;
  source: "restaurant" | "park";
}): EmployeeDailyDiscountRecord | null {
  const employeeKey = normalizeEmployeeDiscountKey(params.employeeId, params.employeeName);
  if (!employeeKey) return null;
  const date = params.date || getTodayLocalIsoDate();
  const record: EmployeeDailyDiscountRecord = {
    employeeKey,
    employeeName: params.employeeName.trim(),
    date,
    receiptNumber: params.receiptNumber,
    itemName: params.itemName,
    discountUsd: roundUsd2(params.discountUsd),
    source: params.source,
    createdAt: new Date().toISOString(),
  };

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const existing = readDailyDiscountRecords().filter((r) => {
        return r.date >= getTodayLocalIsoDate(new Date(Date.now() - 14 * 86400000));
      });
      existing.push(record);
      window.localStorage.setItem(EMPLOYEE_DAILY_DISCOUNT_STORAGE_KEY, JSON.stringify(existing));
    } catch {
      // Ignore storage quota errors
    }
  }
  return record;
}

