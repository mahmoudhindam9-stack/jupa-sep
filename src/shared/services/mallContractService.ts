// Official South Sudan Commercial Shop Rent Agreement template & grace-period accrual engine
import {
  DEFAULT_LETTERHEAD_FOOTER_PATH,
  DEFAULT_PRINT_LETTERHEAD_PATH,
  resolveDefaultLetterheadUrl,
} from "@/shared/utils/printLetterhead";

export interface MallLessorDefaults {
  lessor_company_name: string;
  lessor_reg_no: string;
  lessor_rep_name: string;
  lessor_rep_nationality: string;
  lessor_rep_id: string;
  lessor_rep_capacity: string;
  mall_name: string;
  mall_address: string;
}

export interface MallAccruedRentPeriod {
  period_key: string; // YYYY-MM
  year: number;
  month: number;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  amount: number;
  deducted_from_advance: number;
  remaining_due: number;
  currency: string;
  journal_entry_id?: string;
  journal_reference?: string;
  payment_id?: string;
  created_at: string;
}

export interface OfficialMallContractPrintInput {
  agreement_date?: string;
  lessor_company_name?: string;
  lessor_reg_no?: string;
  lessor_rep_name?: string;
  lessor_rep_nationality?: string;
  lessor_rep_id?: string;
  lessor_rep_capacity?: string;
  mall_name?: string;
  mall_address?: string;

  tenant_name: string;
  tenant_reg_no?: string;
  id_number?: string;
  tenant_address?: string;
  tenant_rep_name?: string;
  authorized_representative?: string;
  tenant_rep_capacity?: string;
  phone?: string;

  shop_number?: string;
  custom_shop_name?: string;
  custom_activity?: string;
  floor?: string;
  indoor_area?: string;
  outdoor_area?: string;
  area?: string;

  start_date: string; // Handover / Contract start date
  grace_period_days?: number; // Free fit-out grace period in days
  rent_start_date?: string; // Computed start of paid rent
  end_date: string;
  lease_term?: string;

  monthly_rent: number;
  currency?: string;
  advance_months?: number;
  advance_payment?: number;
  deposit_amount?: number;
  terms?: string;
}

const LESSOR_DEFAULTS_STORAGE_KEY = "dream_park_mall_lessor_defaults_v1";

export const DEFAULT_MALL_LESSOR_DEFAULTS: MallLessorDefaults = {
  lessor_company_name: "(BICL) BAHGAT INVESTMENT CO. LTD",
  lessor_reg_no: "10090",
  lessor_rep_name: "Mr. Gamal Mohamed Ali Attaala",
  lessor_rep_nationality: "Egyptian",
  lessor_rep_id: "A43371534",
  lessor_rep_capacity: "General Manager",
  mall_name: "Juba Mall",
  mall_address: "Hai Jalaba, Juba, South Sudan",
};

export const EMPTY_MALL_LESSOR_DEFAULTS: MallLessorDefaults = DEFAULT_MALL_LESSOR_DEFAULTS;

const LEGACY_REPLACED_LESSOR_NAMES = new Set([
  "mr. ahmed hossam ibrahim",
  "ahmed hossam ibrahim",
]);
const LEGACY_REPLACED_LESSOR_IDS = new Set(["a36986589"]);

export function loadSavedMallLessorDefaults(): MallLessorDefaults {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return { ...DEFAULT_MALL_LESSOR_DEFAULTS };
    }
    const raw = window.localStorage.getItem(LESSOR_DEFAULTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_MALL_LESSOR_DEFAULTS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_MALL_LESSOR_DEFAULTS };
    }
    const merged: MallLessorDefaults = { ...DEFAULT_MALL_LESSOR_DEFAULTS };
    (Object.keys(DEFAULT_MALL_LESSOR_DEFAULTS) as Array<keyof MallLessorDefaults>).forEach((key) => {
      const val = (parsed as Record<string, unknown>)[key];
      if (typeof val !== "string" || val.trim().length === 0) return;
      const lower = val.trim().toLowerCase();
      if (key === "lessor_rep_name" && LEGACY_REPLACED_LESSOR_NAMES.has(lower)) return;
      if (key === "lessor_rep_id" && LEGACY_REPLACED_LESSOR_IDS.has(lower)) return;
      merged[key] = val;
    });
    return merged;
  } catch {
    return { ...DEFAULT_MALL_LESSOR_DEFAULTS };
  }
}

export function saveMallLessorDefaults(defaults: Partial<MallLessorDefaults>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const current = loadSavedMallLessorDefaults();
    const merged: MallLessorDefaults = {
      ...current,
      ...Object.fromEntries(
        Object.entries(defaults).filter(([, val]) => typeof val === "string"),
      ),
    };
    window.localStorage.setItem(LESSOR_DEFAULTS_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

// ============================================================================
// Persistent Mall Lease Contract Drafts (حفظ العقود كمسودة قبل التوقيع والمسح)
// ============================================================================

const MALL_CONTRACT_DRAFTS_STORAGE_KEY = "dream_park_mall_contract_drafts_v1";

export interface MallContractDraft {
  id: string;
  saved_at: string;
  shop_id: string;
  shop_number?: string;
  shop_name?: string;
  tenant_name: string;
  monthly_rent: number;
  currency: string;
  data: Record<string, any>;
}

/** A contract can be saved or edited once the shop and tenant are identified.
 * Scanned contract/ID attachments are optional and may be added later.
 */
export function canSaveMallContract(input: {
  shop_id?: string | null;
  tenant_name?: string | null;
}): boolean {
  return Boolean(String(input.shop_id || "").trim() && String(input.tenant_name || "").trim());
}

export function loadMallContractDrafts(): MallContractDraft[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(MALL_CONTRACT_DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMallContractDraft(
  draftInput: Omit<MallContractDraft, "id" | "saved_at"> & { id?: string },
): { draft: MallContractDraft; drafts: MallContractDraft[] } {
  const existing = loadMallContractDrafts();
  const id =
    draftInput.id || `mcdraft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const draft: MallContractDraft = {
    id,
    saved_at: new Date().toISOString(),
    shop_id: draftInput.shop_id || "",
    shop_number: draftInput.shop_number || "",
    shop_name: draftInput.shop_name || "",
    tenant_name: draftInput.tenant_name || "",
    monthly_rent: Number(draftInput.monthly_rent) || 0,
    currency: draftInput.currency || "USD",
    data: { ...(draftInput.data || {}) },
  };

  const withoutSame = existing.filter((d) => d.id !== id);
  const next = [draft, ...withoutSame].slice(0, 30);

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(MALL_CONTRACT_DRAFTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // If attached base64 images exceed localStorage quota, store draft data without heavy scans
      const compactDraft: MallContractDraft = {
        ...draft,
        data: { ...draft.data, contract_image: "", id_image: "" },
      };
      const compactNext = [compactDraft, ...withoutSame].slice(0, 30);
      try {
        window.localStorage.setItem(MALL_CONTRACT_DRAFTS_STORAGE_KEY, JSON.stringify(compactNext));
        return { draft: compactDraft, drafts: compactNext };
      } catch {
        // Ignore if storage is completely unavailable
      }
    }
  }

  return { draft, drafts: next };
}

export function deleteMallContractDraft(draftId: string): MallContractDraft[] {
  const existing = loadMallContractDrafts();
  const next = existing.filter((d) => d.id !== draftId);
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(MALL_CONTRACT_DRAFTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

// ============================================================================
// Date & Grace Period Accrual Calculations (Pure & Deterministic)
// ============================================================================

export function parseIsoDateUtc(isoDate: string): Date | null {
  if (!isoDate || typeof isoDate !== "string") return null;
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatUtcDateIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const base = parseIsoDateUtc(isoDate);
  if (!base) return isoDate;
  const safeDays = Math.max(0, Math.floor(Number(days) || 0));
  const next = new Date(base.getTime() + safeDays * 86_400_000);
  return formatUtcDateIso(next);
}

/**
 * Computes the date when paid rent starts accruing after the free fit-out grace period.
 * During [handoverDate, rentStartDate), NO rent is charged.
 */
export function computeRentStartDate(handoverDate: string, gracePeriodDays?: number): string {
  const safeGrace = Math.max(0, Math.floor(Number(gracePeriodDays) || 0));
  return addDaysToIsoDate(handoverDate, safeGrace);
}

export function addMonthsUtc(baseDate: Date, monthsToAdd: number): Date {
  const targetYear = baseDate.getUTCFullYear();
  const targetMonthIndex = baseDate.getUTCMonth() + monthsToAdd;
  const desiredDay = baseDate.getUTCDate();
  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthIndex + 1, 0),
  ).getUTCDate();
  return new Date(
    Date.UTC(targetYear, targetMonthIndex, Math.min(desiredDay, maxDayInTargetMonth)),
  );
}

export interface DueRentPeriodDescriptor {
  period_key: string; // YYYY-MM (billing month key)
  year: number;
  month: number; // 1..12
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
}

/**
 * Returns every monthly rental period that has become due on or before `asOfDate`.
 * - Strictly excludes all dates inside the free grace period (`asOfDate < rentStartDate`).
 * - Stops when the period start date passes `endDate` (if provided) or `asOfDate`.
 */
export function getDueMonthlyRentPeriods(
  rentStartDateIso: string,
  endDateIso?: string,
  asOfDateInput?: Date | string,
): DueRentPeriodDescriptor[] {
  const rentStart = parseIsoDateUtc(rentStartDateIso);
  if (!rentStart) return [];

  const asOfDate =
    typeof asOfDateInput === "string"
      ? parseIsoDateUtc(asOfDateInput)
      : asOfDateInput instanceof Date
        ? new Date(
            Date.UTC(
              asOfDateInput.getFullYear(),
              asOfDateInput.getMonth(),
              asOfDateInput.getDate(),
            ),
          )
        : (() => {
            const now = new Date();
            return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
          })();

  if (!asOfDate || asOfDate.getTime() < rentStart.getTime()) {
    return [];
  }

  const contractEnd = endDateIso ? parseIsoDateUtc(endDateIso) : null;
  const periods: DueRentPeriodDescriptor[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < 240; i++) {
    const periodStart = addMonthsUtc(rentStart, i);
    if (periodStart.getTime() > asOfDate.getTime()) break;
    if (contractEnd && periodStart.getTime() > contractEnd.getTime()) break;

    const nextPeriodStart = addMonthsUtc(rentStart, i + 1);
    const periodEnd = new Date(nextPeriodStart.getTime() - 86_400_000);
    const clampedEnd =
      contractEnd && periodEnd.getTime() > contractEnd.getTime() ? contractEnd : periodEnd;

    const year = periodStart.getUTCFullYear();
    const month = periodStart.getUTCMonth() + 1;
    const periodKey = `${year}-${String(month).padStart(2, "0")}`;

    if (!seenKeys.has(periodKey)) {
      seenKeys.add(periodKey);
      periods.push({
        period_key: periodKey,
        year,
        month,
        start_date: formatUtcDateIso(periodStart),
        end_date: formatUtcDateIso(clampedEnd),
      });
    }
  }

  return periods;
}

/**
 * Checks whether a given date (default today) falls strictly inside the free grace period.
 */
export function isDateInFreeGracePeriod(
  handoverDateIso: string,
  gracePeriodDays: number | undefined,
  checkDateInput?: Date | string,
): boolean {
  const safeGrace = Math.max(0, Math.floor(Number(gracePeriodDays) || 0));
  if (safeGrace <= 0) return false;
  const handover = parseIsoDateUtc(handoverDateIso);
  const rentStart = parseIsoDateUtc(computeRentStartDate(handoverDateIso, safeGrace));
  if (!handover || !rentStart) return false;

  const checkDate =
    typeof checkDateInput === "string"
      ? parseIsoDateUtc(checkDateInput)
      : checkDateInput instanceof Date
        ? new Date(
            Date.UTC(
              checkDateInput.getFullYear(),
              checkDateInput.getMonth(),
              checkDateInput.getDate(),
            ),
          )
        : (() => {
            const now = new Date();
            return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
          })();

  if (!checkDate) return false;
  return checkDate.getTime() >= handover.getTime() && checkDate.getTime() < rentStart.getTime();
}

// ============================================================================
// English Legal Formatting Helpers (Number-to-Words & Dates)
// ============================================================================

const ONES = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function convertBelowThousand(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} Hundred`);
    n %= 100;
  }
  if (n >= 20) {
    const tenWord = TENS[Math.floor(n / 10)];
    const rem = n % 10;
    parts.push(rem > 0 ? `${tenWord}-${ONES[rem]}` : tenWord);
  } else if (n > 0) {
    parts.push(ONES[n]);
  }
  return parts.join(" ");
}

export function numberToEnglishWords(rawNum: number): string {
  const num = Math.round(Math.abs(Number(rawNum) || 0));
  if (num === 0) return "Zero";

  const scales = ["", "Thousand", "Million", "Billion"];
  let remaining = num;
  let scaleIdx = 0;
  const chunks: string[] = [];

  while (remaining > 0 && scaleIdx < scales.length) {
    const chunk = remaining % 1000;
    if (chunk > 0) {
      const words = convertBelowThousand(chunk);
      chunks.unshift(scales[scaleIdx] ? `${words} ${scales[scaleIdx]}` : words);
    }
    remaining = Math.floor(remaining / 1000);
    scaleIdx++;
  }

  return chunks.join(" ");
}

export function formatCurrencyNameEn(currencyCode: string): string {
  const code = String(currencyCode || "USD").toUpperCase();
  if (code === "USD") return "United States Dollars";
  if (code === "SSP") return "South Sudanese Pounds";
  if (code === "EGP") return "Egyptian Pounds";
  if (code === "EUR") return "Euros";
  if (code === "SAR") return "Saudi Riyals";
  return code;
}

export function formatCurrencySymbolPrefix(currencyCode: string): string {
  const code = String(currencyCode || "USD").toUpperCase();
  if (code === "USD") return "USD$";
  return code;
}

const MONTH_NAMES_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const WEEKDAY_NAMES_EN = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function ordinalSuffix(day: number): string {
  if (day >= 11 && day <= 13) return `${day}<sup>th</sup>`;
  const mod = day % 10;
  if (mod === 1) return `${day}<sup>st</sup>`;
  if (mod === 2) return `${day}<sup>nd</sup>`;
  if (mod === 3) return `${day}<sup>rd</sup>`;
  return `${day}<sup>th</sup>`;
}

export function formatLegalDatePartsEn(isoDate?: string): {
  day: number;
  dayOrdinalHtml: string;
  monthName: string;
  monthUpper: string;
  year: number;
  weekday: string;
  slashDate: string;
} {
  const parsed = parseIsoDateUtc(isoDate || "") || new Date();
  const day = parsed.getUTCDate();
  const monthIdx = parsed.getUTCMonth();
  const year = parsed.getUTCFullYear();
  const weekday = WEEKDAY_NAMES_EN[parsed.getUTCDay()];
  const monthName = MONTH_NAMES_EN[monthIdx];
  const slashDate = `${String(day).padStart(2, "0")}/${String(monthIdx + 1).padStart(2, "0")}/${year}`;
  return {
    day,
    dayOrdinalHtml: ordinalSuffix(day),
    monthName,
    monthUpper: monthName.toUpperCase(),
    year,
    weekday,
    slashDate,
  };
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildDurationPhrase(startIso: string, endIso: string, customTerm?: string): string {
  if (customTerm && customTerm.trim()) {
    return customTerm.trim().toUpperCase();
  }
  const s = parseIsoDateUtc(startIso);
  const e = parseIsoDateUtc(endIso);
  if (!s || !e || e.getTime() <= s.getTime()) return "ONE YEAR ONLY";
  const totalDays = Math.round((e.getTime() - s.getTime()) / 86_400_000);
  const years = Math.round(totalDays / 365);
  if (years >= 1 && Math.abs(totalDays - years * 365) <= 20) {
    const word = numberToEnglishWords(years).toUpperCase();
    return `${word} ${years === 1 ? "YEAR" : "YEARS"} ONLY`;
  }
  const months = Math.max(1, Math.round(totalDays / 30));
  return `${numberToEnglishWords(months).toUpperCase()} (${months}) MONTHS ONLY`;
}

// ============================================================================
// Official 4-Page Framed South Sudan Shop Rent Agreement Print Generator
// ============================================================================

export function buildOfficialMallLeaseContractHtml(
  input: OfficialMallContractPrintInput,
  fallbackShopNumber: string = "---",
): string {
  const blank = "________________________";
  const shortBlank = "______________";

  const shopNumber = escapeHtml(input.shop_number || fallbackShopNumber || "---");
  const agreementDate = formatLegalDatePartsEn(input.agreement_date || input.start_date);

  const graceDays = Math.max(0, Math.floor(Number(input.grace_period_days) || 0));
  const effectiveRentStartIso =
    input.rent_start_date || computeRentStartDate(input.start_date, graceDays);

  const handoverParts = formatLegalDatePartsEn(input.start_date);
  const rentStartParts = formatLegalDatePartsEn(effectiveRentStartIso);
  const endParts = formatLegalDatePartsEn(input.end_date);

  const lessorCompany = escapeHtml(input.lessor_company_name?.trim() || blank);
  const lessorRegNo = escapeHtml(input.lessor_reg_no?.trim() || shortBlank);
  const lessorRepName = escapeHtml(input.lessor_rep_name?.trim() || blank);
  const lessorNationality = escapeHtml(input.lessor_rep_nationality?.trim() || "");
  const lessorRepId = escapeHtml(input.lessor_rep_id?.trim() || shortBlank);
  const lessorRepCapacity = escapeHtml(input.lessor_rep_capacity?.trim() || "General Manager");

  const mallName = escapeHtml(input.mall_name?.trim() || "Juba Mall");
  const mallAddress = escapeHtml(input.mall_address?.trim() || "Hai Jalaba, Juba");

  const tenantName = escapeHtml(input.tenant_name?.trim() || blank);
  const tenantRegNo = escapeHtml(
    (input.tenant_reg_no || input.id_number || "").trim() || shortBlank,
  );
  const tenantAddress = escapeHtml(
    input.tenant_address?.trim() || `Shop No. ${input.shop_number || fallbackShopNumber}, ${input.mall_name || "Juba Mall"}, Juba, South Sudan`,
  );
  const tenantRepName = escapeHtml(
    (input.tenant_rep_name || input.authorized_representative || input.tenant_name || "").trim() ||
      blank,
  );
  const tenantRepCapacity = escapeHtml(
    input.tenant_rep_capacity?.trim() || "authorized signatory of the Tenant",
  );

  const floorText = escapeHtml(input.floor?.trim() || "Ground Floor");
  const indoor = String(input.indoor_area || "").trim();
  const outdoor = String(input.outdoor_area || "").trim();
  const totalArea = String(input.area || "").trim();

  let areaPhrase = "";
  if (indoor && outdoor) {
    areaPhrase = `${shopNumber} indoor ${escapeHtml(indoor)} m² + outdoor ${escapeHtml(outdoor)} m²`;
  } else if (indoor) {
    areaPhrase = `${shopNumber} indoor ${escapeHtml(indoor)} m²`;
  } else if (totalArea) {
    areaPhrase = `${escapeHtml(totalArea)} sqm`;
  } else {
    areaPhrase = shortBlank;
  }

  const currency = String(input.currency || "USD").toUpperCase();
  const currencyPrefix = formatCurrencySymbolPrefix(currency);
  const currencyNameEn = formatCurrencyNameEn(currency);

  const monthlyRent = Math.max(0, Number(input.monthly_rent) || 0);
  const monthlyRentFormatted = monthlyRent.toLocaleString("en-US");
  const monthlyRentWords = `${numberToEnglishWords(monthlyRent)} ${currencyNameEn}`;

  const advancePayment = Math.max(0, Number(input.advance_payment) || 0);
  const computedAdvanceMonths =
    input.advance_months && Number(input.advance_months) > 0
      ? Number(input.advance_months)
      : monthlyRent > 0 && advancePayment > 0
        ? Math.round((advancePayment / monthlyRent) * 100) / 100
        : 0;
  const advanceFormatted = advancePayment.toLocaleString("en-US");
  const advanceWords = `${numberToEnglishWords(advancePayment)} ${currencyNameEn}`;
  const advanceMonthsWords =
    computedAdvanceMonths > 0
      ? `${numberToEnglishWords(Math.round(computedAdvanceMonths))} (${computedAdvanceMonths})`
      : "Zero (0)";

  const depositAmount = Math.max(0, Number(input.deposit_amount) || 0);
  const depositFormatted = depositAmount.toLocaleString("en-US");
  const depositWords = `${numberToEnglishWords(depositAmount)} ${currencyNameEn}`;

  const businessActivity = escapeHtml(input.custom_activity?.trim() || "Commercial Business");
  const durationPhrase = escapeHtml(
    buildDurationPhrase(effectiveRentStartIso, input.end_date, input.lease_term),
  );

  const extraTermsClean = (input.terms || "").trim();
  const hasCustomAddendum =
    extraTermsClean.length > 0 &&
    !extraTermsClean.startsWith("1. يسري هذا العقد") &&
    !extraTermsClean.startsWith("1. This contract is valid");

  const letterheadSrc = escapeHtml(resolveDefaultLetterheadUrl(DEFAULT_PRINT_LETTERHEAD_PATH));
  const footerSrc = escapeHtml(resolveDefaultLetterheadUrl(DEFAULT_LETTERHEAD_FOOTER_PATH));
  const letterheadPageImg =
    `<img class="erp-letterhead-page-img" src="${letterheadSrc}" alt="" aria-hidden="true" />` +
    `<img class="erp-letterhead-footer-img" src="${footerSrc}" alt="" aria-hidden="true" />`;

  return `<!DOCTYPE html>
<html lang="en" dir="ltr" data-erp-contract="true" data-erp-letterhead-applied="true" data-erp-color-mode="bw">
<head>
  <meta charset="utf-8" />
  <title>RENT AGREEMENT OF SHOP - ${shopNumber}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #e2e8f0;
      color: #000000;
      font-family: "Times New Roman", "Georgia", "Arial", serif;
      font-size: 12px;
      line-height: 1.42;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .contract-page {
      width: 210mm;
      height: 296mm;
      min-height: 296mm;
      max-height: 296mm;
      margin: 0 auto 8mm auto;
      padding: 41mm 16mm 33mm 16mm;
      background: #fffdf6;
      page-break-after: always;
      break-after: page;
      page-break-inside: avoid;
      break-inside: avoid;
      position: relative;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
    }
    .contract-page::before {
      content: "";
      position: absolute;
      top: 38mm;
      left: 11mm;
      right: 11mm;
      bottom: 30mm;
      border: 4px double #111111;
      outline: 1px solid #111111;
      outline-offset: -5px;
      pointer-events: none;
      z-index: 2;
    }
    .erp-letterhead-page-img {
      position: absolute;
      top: 0;
      left: 0;
      width: 100%;
      height: 268mm;
      object-fit: cover;
      object-position: top center;
      z-index: 0;
      pointer-events: none;
    }
    .erp-letterhead-footer-img {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 6mm;
      width: 100%;
      height: 22.5mm;
      object-fit: contain;
      object-position: center bottom;
      background: #fffdf6;
      z-index: 1;
      pointer-events: none;
    }
    .contract-page > *:not(.erp-letterhead-page-img):not(.erp-letterhead-footer-img) {
      position: relative;
      z-index: 3;
    }
    .contract-page:last-child {
      page-break-after: auto;
      break-after: auto;
      margin-bottom: 0;
    }
    .header-block {
      text-align: center;
      margin-top: 2mm;
      margin-bottom: 5mm;
    }
    .header-block h1,
    .header-block h2 {
      margin: 1px 0;
      font-family: "Arial", "Helvetica", sans-serif;
      font-weight: 800;
      text-decoration: underline;
      text-underline-offset: 3px;
      letter-spacing: 0.4px;
      color: #000000;
    }
    .header-block h1 {
      font-size: 15.5px;
    }
    .header-block h2 {
      font-size: 14px;
    }
    p {
      margin: 0 0 7px 0;
      text-align: justify;
    }
    .party-tag {
      text-align: right;
      font-family: "Arial", sans-serif;
      font-weight: 700;
      font-size: 11.5px;
      padding-right: 14mm;
      margin: 4px 0 6px 0;
    }
    .and-divider {
      text-align: center;
      font-family: "Arial", sans-serif;
      font-weight: 800;
      font-size: 12.5px;
      margin: 8px 0;
    }
    .whereas-p {
      margin-bottom: 7px;
      font-size: 11.8px;
    }
    .section-block {
      margin-bottom: 8px;
    }
    .section-title {
      font-family: "Arial", sans-serif;
      font-weight: 800;
      font-size: 12.5px;
      margin: 0 0 4px 0;
    }
    .section-title span.underline {
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .section-indent {
      padding-left: 14mm;
    }
    ol.legal-list {
      margin: 4px 0 6px 0;
      padding-left: 16mm;
    }
    ol.legal-list li {
      margin-bottom: 6px;
      text-align: justify;
    }
    ol.alpha-list {
      list-style-type: lower-alpha;
      margin: 4px 0 6px 0;
      padding-left: 16mm;
    }
    ol.alpha-list li {
      margin-bottom: 6px;
      text-align: justify;
    }
    .grace-note {
      background: #f8fafc;
      border-left: 3px solid #111111;
      padding: 6px 10px;
      margin: 6px 0 6px 16mm;
      font-size: 12.5px;
    }
    .sig-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      margin-top: 22px;
      font-family: "Arial", sans-serif;
      font-size: 12.5px;
    }
    .sig-col h4 {
      margin: 0 0 22px 0;
      font-size: 13px;
      font-weight: 800;
    }
    .sig-dots {
      border-bottom: 1.5px dotted #111111;
      width: 185px;
      margin: 6px 0 8px 0;
    }
    .sig-col p {
      margin: 3px 0;
      text-align: left;
    }
    .witnesses-title {
      text-align: center;
      font-weight: 800;
      font-size: 14.5px;
      text-decoration: underline;
      text-underline-offset: 3px;
      margin: 26px 0 18px 0;
    }
    .witness-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      font-size: 14px;
      line-height: 1.9;
    }
    .witness-line {
      border-bottom: 1px dotted #444;
      display: inline-block;
      min-width: 140px;
      margin-left: 8px;
    }
    /* Enlarged typography specifically for Page 1 & Page 4 while keeping middle pages intact */
    .contract-page-first {
      font-size: 14px;
      line-height: 1.5;
    }
    .contract-page-first .header-block {
      margin-top: 2mm;
      margin-bottom: 5.5mm;
    }
    .contract-page-first .header-block h1 {
      font-size: 18px;
    }
    .contract-page-first .header-block h2 {
      font-size: 16px;
    }
    .contract-page-first p {
      margin: 0 0 9px 0;
    }
    .contract-page-first .party-tag {
      font-size: 13.5px;
      margin: 5px 0 7px 0;
    }
    .contract-page-first .and-divider {
      font-size: 15px;
      margin: 9px 0;
    }
    .contract-page-first .whereas-p {
      font-size: 13.8px;
      margin-bottom: 8.5px;
    }
    .contract-page-last {
      font-size: 13.8px;
      line-height: 1.48;
    }
    .contract-page-last .section-block {
      margin-bottom: 10px;
    }
    .contract-page-last .section-title {
      font-size: 14.5px;
      margin: 0 0 5px 0;
    }
    .contract-page-last p {
      margin: 0 0 8px 0;
    }
    .contract-page-last .sig-grid {
      margin-top: 18px;
      gap: 24px;
      font-size: 13.5px;
    }
    .contract-page-last .sig-col h4 {
      font-size: 14px;
      margin: 0 0 18px 0;
    }
    .contract-page-last .sig-col p {
      margin: 3.5px 0;
    }
    .contract-page-last .witnesses-title {
      font-size: 15.5px;
      margin: 18px 0 12px 0;
    }
    .contract-page-last .witness-grid {
      font-size: 14.5px;
      line-height: 1.9;
    }
    /* ============ Premium Executive Color Theme (Royal Navy & Antique Gold) ============ */
    html[data-erp-color-mode="color"],
    html[data-erp-color-mode="color"] body {
      filter: none !important;
      color: #1e293b;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html[data-erp-color-mode="color"] .contract-page {
      background: #fffdf8;
      color: #1e293b;
    }
    html[data-erp-color-mode="color"] .contract-page::before {
      border: 4px double #0e2744;
      outline: 1.25px solid #b08d3c;
      outline-offset: -5.5px;
    }
    html[data-erp-color-mode="color"] .erp-letterhead-footer-img {
      background: #fffdf8;
    }
    html[data-erp-color-mode="color"] .header-block {
      background: linear-gradient(180deg, rgba(14, 39, 68, 0.05) 0%, rgba(176, 141, 60, 0.08) 100%);
      border-top: 2px solid #b08d3c;
      border-bottom: 2px solid #0e2744;
      padding: 8px 14px;
      border-radius: 3px;
    }
    html[data-erp-color-mode="color"] .header-block h1 {
      color: #0e2744;
      text-decoration-color: #b08d3c;
      letter-spacing: 0.7px;
    }
    html[data-erp-color-mode="color"] .header-block h2 {
      color: #8c6d1f;
      text-decoration-color: #0e2744;
    }
    html[data-erp-color-mode="color"] p strong,
    html[data-erp-color-mode="color"] li strong {
      color: #0a1f36;
    }
    html[data-erp-color-mode="color"] .party-tag {
      color: #8c6d1f;
      letter-spacing: 0.4px;
    }
    html[data-erp-color-mode="color"] .and-divider {
      color: #0e2744;
      letter-spacing: 2px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
    }
    html[data-erp-color-mode="color"] .and-divider::before,
    html[data-erp-color-mode="color"] .and-divider::after {
      content: "";
      flex: 0 1 65px;
      height: 1px;
      background: linear-gradient(90deg, transparent, #b08d3c, transparent);
    }
    html[data-erp-color-mode="color"] .section-title {
      color: #0e2744;
      border-bottom: 1px solid rgba(176, 141, 60, 0.45);
      padding-bottom: 2px;
    }
    html[data-erp-color-mode="color"] .section-title span.underline {
      text-decoration-color: #b08d3c;
    }
    html[data-erp-color-mode="color"] ol.legal-list li::marker,
    html[data-erp-color-mode="color"] ol.alpha-list li::marker {
      color: #0e2744;
      font-weight: 800;
    }
    html[data-erp-color-mode="color"] .grace-note {
      background: #fbf7ec;
      border: 1px solid #e2d5b3;
      border-left: 4px solid #b08d3c;
      color: #0f2942;
      border-radius: 3px;
    }
    html[data-erp-color-mode="color"] .sig-col {
      background: #faf7ef;
      border: 1px solid #dfd3b2;
      border-top: 3px solid #0e2744;
      border-radius: 4px;
      padding: 12px 14px;
    }
    html[data-erp-color-mode="color"] .sig-col h4 {
      color: #0e2744;
      border-bottom: 1px solid #b08d3c;
      padding-bottom: 5px;
      margin-bottom: 14px;
      letter-spacing: 0.5px;
    }
    html[data-erp-color-mode="color"] .sig-dots {
      border-bottom: 1.5px dotted #b08d3c;
    }
    html[data-erp-color-mode="color"] .witnesses-title {
      color: #0e2744;
      text-decoration-color: #b08d3c;
      letter-spacing: 0.8px;
    }
    html[data-erp-color-mode="color"] .witness-grid {
      color: #1e293b;
      background: #fcfaf3;
      border: 1px solid #e6dcc0;
      border-radius: 4px;
      padding: 10px 16px;
    }
    html[data-erp-color-mode="color"] .witness-line {
      border-bottom: 1px dotted #9a782c;
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
      }
      .contract-page {
        margin: 0 auto !important;
        width: 210mm !important;
        height: 296mm !important;
        min-height: 296mm !important;
        max-height: 296mm !important;
        box-shadow: none !important;
      }
      .erp-letterhead-footer-img {
        bottom: 6mm !important;
      }
      html[data-erp-color-mode="color"],
      html[data-erp-color-mode="color"] body {
        filter: none !important;
        background: #ffffff !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
    }
  </style>
</head>
<body>
  <!-- ======================== PAGE 1 ======================== -->
  <div class="contract-page contract-page-first">
    ${letterheadPageImg}
    <div class="header-block">
      <h1>THE REPUBLIC OF SOUTH SUDAN</h1>
      <h2>IN THE MATTER</h2>
      <h2>OF</h2>
      <h1>RENT AGREEMENT OF SHOP</h1>
    </div>

    <p>
      This Rent agreement is made this <strong>${agreementDate.day}</strong> day of
      <strong>${agreementDate.monthName}</strong> of the year, <strong>${agreementDate.year}</strong>
      on <strong>${agreementDate.weekday}</strong> between:
    </p>

    <p>
      <strong>${lessorCompany}</strong> as the General partner a limited liability company registered
      as such pursuant to the Companies Act 2003 of South Sudan vide a certificate of registration
      No. <strong>${lessorRegNo}</strong> duly represented herein by
      <strong>${lessorRepName}</strong> holder of
      ${lessorNationality ? `<strong>${lessorNationality}</strong> ` : ""}passport/ID no.
      <strong>${lessorRepId}</strong> in his/her capacity as
      <strong>${lessorRepCapacity}</strong>, and hereinafter referred to as;
    </p>

    <div class="party-tag">1<sup>st</sup> party</div>

    <p>
      &ldquo;The lessor&rdquo; which expression shall, unless the context otherwise expressly requires,
      include its successor(s) and assign(s) of the one Part.
    </p>

    <div class="and-divider">AND</div>

    <p>
      <strong>${tenantName}</strong>, a company/entity duly incorporated and operating under the laws
      of the Republic of South Sudan under Registration / ID NO.
      <strong>${tenantRegNo}</strong> having its registered address at
      <strong>${tenantAddress}</strong> and duly represented herein by
      <strong>${tenantRepName}</strong>, capacity as
      <strong>${tenantRepCapacity}</strong> signing for and on behalf of the Tenant and hereinafter
      referred to as
    </p>

    <div class="party-tag">2<sup>nd</sup> party</div>

    <p>
      (Which expression shall include the successors in title and assigns) on the other part,
    </p>

    <p class="whereas-p">
      <strong>WHEREAS</strong> the first party is the actual owner of the shop No
      (<strong>${shopNumber}</strong>) located at <strong>${mallName}</strong>
    </p>

    <p class="whereas-p">
      <strong>WHEREAS</strong> the 2<sup>nd</sup> party has expressed his/her desire to rent the shop
      as required by the first party in accordance with the terms and conditions therein
    </p>

    <p class="whereas-p">
      <strong>WHEREAS</strong> the 2<sup>nd</sup> party has further represented himself/herself that
      he/she is able and willing to rent the shop to the satisfaction of the 1<sup>st</sup> party.
    </p>

    <p class="whereas-p">
      <strong>WHEREAS</strong> the 2<sup>nd</sup> party has accepted the shop from the
      1<sup>st</sup> party, now therefore the two parties have, hereto agreed on the terms and
      conditions set forth in this agreement as hereunder as follows: -
    </p>
  </div>

  <!-- ======================== PAGE 2 ======================== -->
  <div class="contract-page">
    ${letterheadPageImg}
    <div class="section-block" style="margin-top: 6mm;">
      <div class="section-title">A. &nbsp;<span class="underline">PERIOD OF THE RENT:</span></div>
      <ol class="legal-list">
        <li>
          The <strong>RENT AGREEMENT</strong> shall be for <strong>${durationPhrase}</strong> with
          effect from <strong>${rentStartParts.dayOrdinalHtml}</strong> day of
          <strong>${rentStartParts.monthName} / ${rentStartParts.year}</strong> up to
          <strong>${endParts.dayOrdinalHtml} (${endParts.monthUpper})</strong> of the year
          <strong>${endParts.year} AD</strong>.
        </li>
        <li>
          This Rent Agreement shall not be renewed for further period, save as both parties&rsquo;
          desire to do so in writing.
        </li>
      </ol>
      ${
        graceDays > 0
          ? `<div class="grace-note">
              <strong>Free Fit-Out / Grace Period:</strong> The shop shall be handed over to the
              2<sup>nd</sup> Party on <strong>${handoverParts.dayOrdinalHtml} ${handoverParts.monthName} ${handoverParts.year}</strong>
              for preparation and fit-out with a rent-free grace period of
              <strong>${graceDays} (${escapeHtml(numberToEnglishWords(graceDays))}) days</strong>.
              No rent shall be charged during this grace period. Monthly rent accrual shall commence
              automatically on <strong>${rentStartParts.dayOrdinalHtml} ${rentStartParts.monthName} ${rentStartParts.year}</strong>
              and shall be deducted monthly from the advance payment paid hereunder.
            </div>`
          : ""
      }
    </div>

    <div class="section-block">
      <div class="section-title">B. &nbsp;<span class="underline">SUBJECT OF RENT AGREEMENT</span></div>
      <p class="section-indent">
        Shop no (<strong>${shopNumber}</strong>) situated on (<strong>${floorText}</strong>) of the
        <strong>${mallName}</strong> building, <strong>${mallAddress}</strong> comprising Approximate
        area (<strong>${areaPhrase}</strong>) as further described in a floor plan Attached as Annex.
      </p>
    </div>

    <div class="section-block">
      <div class="section-title">C. &nbsp;<span class="underline">MODE OF PAYMENT:</span></div>
      <ol class="legal-list">
        <li>
          <u>Both parties</u> have agreed on consideration of
          (<strong>${escapeHtml(monthlyRentWords)}</strong>),
          <strong>${currencyPrefix} ${monthlyRentFormatted}</strong> Per month.
        </li>
        <li>
          The second party will pay to the first party an advance payment of
          <strong>${escapeHtml(advanceMonthsWords)} Months</strong> which is
          <strong>${currencyPrefix} ${advanceFormatted}</strong>
          (<strong>${escapeHtml(advanceWords)}</strong>).
        </li>
        ${
          depositAmount > 0
            ? `<li>
                The second party shall also pay a refundable security deposit of
                <strong>${currencyPrefix} ${depositFormatted}</strong>
                (<strong>${escapeHtml(depositWords)}</strong>), refundable upon peaceful handover of
                the premises in good condition subject to settlement of all dues.
              </li>`
            : ""
        }
      </ol>
    </div>

    <div class="section-block">
      <div class="section-title">D. &nbsp;<span class="underline">PURPOSE OF THE RENT:</span></div>
      <ol class="legal-list">
        <li>
          The 2<sup>nd</sup> Party agrees to take over the shop and use it for his/her business
          activities (<strong>${businessActivity}</strong>).
        </li>
        <li>
          The 1<sup>st</sup> party shall not intervene in 2<sup>nd</sup> party&rsquo;s activities on
          the shop, during the tenancy period of this agreement, unless it is being used contrary to
          its purpose.
        </li>
      </ol>
    </div>

    <div class="section-block">
      <div class="section-title">E. &nbsp;<span class="underline">OBLIGATION OF THE SECOND PARTY:</span></div>
      <ol class="legal-list">
        <li>
          That subject to paying of rent and complying with the conditions of this Rent and, to
          peacefully and quietly holds and enjoys the shop for the term of the Rent without
          interruption by the Landlord or any other person claiming title under him.
        </li>
        <li>The second party has no right to sublet the shop to third party.</li>
        <li>
          The second party has no right to renovate and alter the shop without written consent from
          the 1<sup>st</sup> party.
        </li>
        <li>
          To pay the utilities bill, and any charges in relations to his/her commercial activities,
          including but not limited to Taxes collected by Juba City Council or Government whether
          at State Level or Government Level associated with commercial activities.
        </li>
        <li>
          The Second Party shall not erect signboard unless the size and design of the signboard is
          approved by the First Party.
        </li>
        <li>The Second Party is required to make good design to his/her shop.</li>
        <li>
          The second party to keep the shop and fixtures therein clean and in a good condition and to
          handover the property at the expiry or earlier determination of the tenancy in the same
          condition and repair as on entry, normal depreciation, fixing broken glasses, fair wear and
          tear expected.
        </li>
        <li>
          The Second Party is not allowed to trade or invest in any activities prohibited or regarded
          as illegal activities; otherwise the First Party shall have full right to prevent the Second
          Party from accessing the shop.
        </li>
      </ol>
    </div>
  </div>

  <!-- ======================== PAGE 3 ======================== -->
  <div class="contract-page">
    ${letterheadPageImg}
    <div class="section-block" style="margin-top: 4mm;">
      <ol class="legal-list" start="9">
        <li>
          The Second Party is not allowed to display his/her goods outside the designated shop unless
          approved by the Landlord.
        </li>
        <li>All staffs of the Second Party should appear in uniform or neatly and tidy.</li>
        <li>The second party is responsible to connect power and pay all cost.</li>
        <li>
          The second party is responsible for cleaning of his/her shop and repair any damage caused
          in the shop.
        </li>
        <li>
          If the tenant fails to pay the rent for two months, the landlord shall have the right to
          close the shop without going to court or meeting any concerned authority.
        </li>
      </ol>
    </div>

    <div class="section-block">
      <div class="section-title">F. &nbsp;<span class="underline">OBLIGATION OF THE FIRST PARTY</span></div>
      <ol class="legal-list" style="padding-left: 10mm;">
        <li>
          The tenant (second party) shall peacefully occupy the shop during this period without any
          disturbances by the landlord or any other person claiming under him.
        </li>
        <li>
          The landlord is renting that part of the shop free from any encumbrance or encumbrances and
          if any dispute arises thereafter it shall be the responsibility of the landlord to settle it.
        </li>
      </ol>
    </div>

    <div class="section-block">
      <div class="section-title">G. &nbsp;<span>PENALTIES:</span></div>
      <ol class="legal-list">
        <li>
          The parties have agreed that if the TENANT decides to terminate this agreement prematurely
          within the period covered by an advance payment, the LANDLORD shall NOT refund any advance
          payments.
        </li>
        <li>
          During the Rent period, if any issue is caused by the 2<sup>nd</sup> party unilaterally and
          affects the right of 1<sup>st</sup> party connected with the shop, the 2<sup>nd</sup> party
          must take responsibility and compensate the 1<sup>st</sup> party for all losses made.
        </li>
        <li>
          In the event the Tenant defaulted in fulfilling his/her obligation as stipulated under
          section A &amp; C of this Rent Agreement, the landlord shall have and reserve full right to
          close and restrict the Tenant from enjoying the shop until the Tenant fulfilled the
          obligations or provision contravened.
        </li>
        <li>
          In the event the Landlord restricts and closes the shop, the tenant SHALL NOT have right to
          sue the landlord for damages incurred as a result of restriction or closure.
        </li>
        <li>
          In the event the Tenant refused to rectify and abide by the provision of this Rent
          Agreement, the Landlord shall have full right to detain any valuable materials in lieu of
          unpaid arrears.
        </li>
        <li>
          In the event the Tenant abandoned the shop due to accumulated rent arrears, the Landlord
          shall have right to form neutral committees to verify and make inventory of Tenant&rsquo;s
          property in the shop. All verified property shall be transferred to store to enable the
          Landlord benefit and rent out the shop to potential Tenant.
        </li>
      </ol>
    </div>

    <div class="section-block">
      <div class="section-title">H. &nbsp;<span class="underline">NOTICES:</span></div>
      <ol class="alpha-list">
        <li>
          Any notice or other communication bill or statement provided for by this Rent shall be in
          writing and any notice communication bill or statement to the Tenant shall be sufficiently
          served if addressed to the Tenant and delivered to the premises or sent by registered post
          to the Tenant&rsquo;s last known address and any notice or communication to the Landlord
          shall be sufficiently served if delivered by communication bill or statement served by
          registered post shall be deemed to have been served within four (4) days following the day
          on which it is posted.
        </li>
        <li>
          In the event any party desires to take any action that may affect the rights of the other
          party, one-month prior notification shall be served first.
        </li>
      </ol>
    </div>

    <div class="section-block">
      <div class="section-title">I. &nbsp;<span class="underline">FORCE MAJEURE:</span></div>
      <p class="section-indent">
        No party shall be deemed to be in breach of this agreement or otherwise liable to the other
        party by reason of any delay or non-performance of any of its obligations hereunder to the
        extent that such delay or non-performance is due to force majeure of which it has notified the
        other party. If
      </p>
    </div>
  </div>

  <!-- ======================== PAGE 4 ======================== -->
  <div class="contract-page contract-page-last">
    ${letterheadPageImg}
    <div class="section-block" style="margin-top: 6mm;">
      <p class="section-indent">
        the force majeure in question prevails or continues for a period in excess of three months,
        the parties shall enter bona fide discussions with a view to alleviating its effects or
        agreeing upon such alternative arrangements as may be fair and reasonable.
      </p>
    </div>

    <div class="section-block" style="margin-top: 16px;">
      <div class="section-title">J. &nbsp;<span class="underline">AMENDMENT</span></div>
      <p class="section-indent">
        The parties hereto agree that this instrument contains the entire agreement between them and
        that this agreement shall not be modified, changed or amended in any way whatsoever except
        through a joint written consent reflecting their mutual and joint consent and intention
        thereto.
      </p>
    </div>

    <div class="section-block" style="margin-top: 16px;">
      <div class="section-title">K. &nbsp;<span class="underline">WARRANTIES AND FURTHER RESPONSIBILITY</span></div>
      <p class="section-indent">
        The Landlord further warrants that in case of any challenge to his/her title or authority to
        rent the shop he/she undertakes to refund all money paid to him/her for the remaining months
        not consumed by the Tenant.
      </p>
    </div>

    ${
      hasCustomAddendum
        ? `<div class="section-block" style="margin-top: 10px;">
            <div class="section-title">L. &nbsp;<span class="underline">ADDITIONAL SPECIAL TERMS</span></div>
            <p class="section-indent" style="white-space: pre-wrap;">${escapeHtml(extraTermsClean)}</p>
          </div>`
        : ""
    }

    <p style="margin-top: 18px;">
      The LANDLORD and TENANT have hereby accepted and consented to this Rent Agreement, subject to
      the covenant agreements, conditions, restrictions, stipulations and provisions above set forth
      or referred to.
    </p>

    <div class="sig-grid">
      <div class="sig-col">
        <h4>1<sup>ST</sup> PARTY &ldquo;LANDLORD&rdquo;</h4>
        <p><strong>${lessorCompany}</strong></p>
        <div class="sig-dots"></div>
        <p><strong>REP BY:</strong> ${lessorRepName}</p>
        <p><strong>Passport / ID no.:</strong> ${lessorRepId}</p>
        <p><strong>Issue Date:</strong> ${agreementDate.slashDate}</p>
      </div>

      <div class="sig-col">
        <h4>2<sup>ND</sup> PARTY &ldquo;TENANT&rdquo;</h4>
        <p><strong>${tenantName}</strong></p>
        <div class="sig-dots"></div>
        <p><strong>REP BY:</strong> ${tenantRepName}</p>
        <p><strong>Company Reg / ID NO.:</strong> ${tenantRegNo}</p>
        <p><strong>Issue Date:</strong> ${agreementDate.slashDate}</p>
      </div>
    </div>

    <div class="witnesses-title">Witnesses</div>
    <div class="witness-grid">
      <div>
        <div>Name <span class="witness-line"></span></div>
        <div>Signature <span class="witness-line"></span></div>
        <div>Date <span class="witness-line"></span></div>
      </div>
      <div>
        <div>Name <span class="witness-line"></span></div>
        <div>Signature <span class="witness-line"></span></div>
        <div>Date <span class="witness-line"></span></div>
      </div>
    </div>
  </div>
</body>
</html>`;
}
