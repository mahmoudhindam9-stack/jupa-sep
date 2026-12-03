export interface CountryCodeOption {
  code: string; // Always stored with leading "00", e.g., "0020"
  dialDigits: string; // Digits without "00", e.g., "20"
  labelAr: string;
  labelEn: string;
  exampleLocal: string;
}

export const COUNTRY_CODE_OPTIONS: CountryCodeOption[] = [
  { code: "0020", dialDigits: "20", labelAr: "مصر", labelEn: "Egypt", exampleLocal: "1000000161" },
  {
    code: "00211",
    dialDigits: "211",
    labelAr: "جنوب السودان",
    labelEn: "South Sudan",
    exampleLocal: "912345678",
  },
  { code: "00249", dialDigits: "249", labelAr: "السودان", labelEn: "Sudan", exampleLocal: "912345678" },
  {
    code: "00966",
    dialDigits: "966",
    labelAr: "السعودية",
    labelEn: "Saudi Arabia",
    exampleLocal: "501234567",
  },
  { code: "00971", dialDigits: "971", labelAr: "الإمارات", labelEn: "UAE", exampleLocal: "501234567" },
  { code: "00965", dialDigits: "965", labelAr: "الكويت", labelEn: "Kuwait", exampleLocal: "50123456" },
  { code: "00974", dialDigits: "974", labelAr: "قطر", labelEn: "Qatar", exampleLocal: "50123456" },
  { code: "00962", dialDigits: "962", labelAr: "الأردن", labelEn: "Jordan", exampleLocal: "791234567" },
  { code: "00256", dialDigits: "256", labelAr: "أوغندا", labelEn: "Uganda", exampleLocal: "772123456" },
  { code: "00254", dialDigits: "254", labelAr: "كينيا", labelEn: "Kenya", exampleLocal: "712345678" },
  { code: "00251", dialDigits: "251", labelAr: "إثيوبيا", labelEn: "Ethiopia", exampleLocal: "911234567" },
  { code: "00961", dialDigits: "961", labelAr: "لبنان", labelEn: "Lebanon", exampleLocal: "71123456" },
  { code: "00964", dialDigits: "964", labelAr: "العراق", labelEn: "Iraq", exampleLocal: "7701234567" },
  { code: "00218", dialDigits: "218", labelAr: "ليبيا", labelEn: "Libya", exampleLocal: "911234567" },
  { code: "00212", dialDigits: "212", labelAr: "المغرب", labelEn: "Morocco", exampleLocal: "612345678" },
  { code: "00216", dialDigits: "216", labelAr: "تونس", labelEn: "Tunisia", exampleLocal: "20123456" },
  { code: "0090", dialDigits: "90", labelAr: "تركيا", labelEn: "Turkey", exampleLocal: "5321234567" },
  { code: "0044", dialDigits: "44", labelAr: "بريطانيا", labelEn: "UK", exampleLocal: "7700900123" },
  { code: "001", dialDigits: "1", labelAr: "أمريكا/كندا", labelEn: "USA/Canada", exampleLocal: "2025550123" },
];

export const DEFAULT_COUNTRY_CODE = "0020";

// Sorted longest dialDigits first so prefix matching never mistakes e.g. "211" for "21"
const KNOWN_DIAL_DIGITS_DESC = [...COUNTRY_CODE_OPTIONS]
  .map((c) => c.dialDigits)
  .sort((a, b) => b.length - a.length);

export function toAsciiDigits(input: string | null | undefined): string {
  if (!input) return "";
  return String(input)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes a country code input into the "00XX" format (e.g. "+20" -> "0020", "20" -> "0020", "0020" -> "0020").
 */
export function normalizeCountryCode(rawCode: string | null | undefined): string {
  const ascii = toAsciiDigits(rawCode).trim();
  if (!ascii) return "";
  const digits = ascii.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) {
    const body = digits.slice(2).replace(/^0+/, "");
    return body ? `00${body}` : "";
  }
  const stripped = digits.replace(/^0+/, "");
  return stripped ? `00${stripped}` : "";
}

/**
 * Strips non-digits and any leading trunk zeros from the local subscriber number.
 * Example: "01000000161" -> "1000000161"
 */
export function stripLeadingZerosFromLocalNumber(rawLocal: string | null | undefined): string {
  const ascii = toAsciiDigits(rawLocal);
  const digits = ascii.replace(/\D/g, "");
  return digits.replace(/^0+/, "");
}

/**
 * Splits a stored phone string into `{ countryCode, localNumber }`.
 * Handles "00201000000161", "+201000000161", "002001000000161", "201000000161", "01000000161", etc.
 */
export function parsePhoneWithCountryCode(
  fullPhone: string | null | undefined,
  fallbackCountryCode: string = DEFAULT_COUNTRY_CODE,
): { countryCode: string; localNumber: string } {
  const fallback = normalizeCountryCode(fallbackCountryCode) || DEFAULT_COUNTRY_CODE;
  const trimmed = toAsciiDigits(fullPhone).trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") {
    return { countryCode: fallback, localNumber: "" };
  }

  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return { countryCode: fallback, localNumber: "" };
  }

  // Case 1: Explicit international prefix ("00..." or "+...")
  if (hasPlus || digits.startsWith("00")) {
    const withoutPrefix = hasPlus ? digits.replace(/^0+/, "") : digits.slice(2).replace(/^0+/, "");
    if (!withoutPrefix) {
      return { countryCode: fallback, localNumber: "" };
    }
    const matchedDial = KNOWN_DIAL_DIGITS_DESC.find(
      (dial) => withoutPrefix.startsWith(dial) && withoutPrefix.length > dial.length,
    );
    if (matchedDial) {
      const rest = withoutPrefix.slice(matchedDial.length).replace(/^0+/, "");
      return {
        countryCode: `00${matchedDial}`,
        localNumber: rest,
      };
    }
    // Unknown country code: if explicit 00/+, take first 3 digits if long enough, else 2
    if (withoutPrefix.length > 9) {
      const dialLen = withoutPrefix.length >= 12 ? 3 : 2;
      return {
        countryCode: `00${withoutPrefix.slice(0, dialLen)}`,
        localNumber: withoutPrefix.slice(dialLen).replace(/^0+/, ""),
      };
    }
    return {
      countryCode: fallback,
      localNumber: withoutPrefix.replace(/^0+/, ""),
    };
  }

  // Case 2: Already starts with a known dial code (without 00/+) and has full length (e.g. 201000000161 or 211912345678)
  const matchedDialNoPrefix = KNOWN_DIAL_DIGITS_DESC.find((dial) => {
    if (!digits.startsWith(dial)) return false;
    const rest = digits.slice(dial.length);
    return rest.length >= 7 && rest.length <= 11;
  });
  if (matchedDialNoPrefix) {
    return {
      countryCode: `00${matchedDialNoPrefix}`,
      localNumber: digits.slice(matchedDialNoPrefix.length).replace(/^0+/, ""),
    };
  }

  // Case 3: Local number (e.g., "01000000161" -> Egypt 0020 + 1000000161; "0912345678" -> fallback + 912345678)
  if (/^01[0125]\d{8}$/.test(digits)) {
    return {
      countryCode: "0020",
      localNumber: digits.slice(1),
    };
  }

  return {
    countryCode: fallback,
    localNumber: digits.replace(/^0+/, ""),
  };
}

/**
 * Combines a normalized country code (e.g. "0020") and a local number (stripping leading 0s)
 * into a unified international phone string (e.g. "00201000000161").
 */
export function combineCountryCodeAndLocalPhone(
  countryCode: string | null | undefined,
  localNumber: string | null | undefined,
): string {
  const cleanLocal = stripLeadingZerosFromLocalNumber(localNumber);
  if (!cleanLocal) return "";
  const cleanCode = normalizeCountryCode(countryCode) || DEFAULT_COUNTRY_CODE;
  return `${cleanCode}${cleanLocal}`;
}

/**
 * Normalizes any phone number into clean E.164 digits for WhatsApp `wa.me/{digits}` (no leading 00 or +, no trunk 0 after country code).
 * Returns null if missing or invalid.
 */
export function normalizeWhatsAppPhone(
  rawPhone: string | null | undefined,
  defaultDialDigits: string = "20",
): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—" || trimmed.toLowerCase() === "n/a") {
    return null;
  }

  const ascii = toAsciiDigits(trimmed);
  let clean = ascii.replace(/\D/g, "");
  if (!clean) return null;

  // Reject repeated dummy digits like 0000000000
  if (/^(\d)\1+$/.test(clean)) return null;

  // Strip international 00 prefix
  if (clean.startsWith("00")) {
    clean = clean.slice(2);
  }

  // Strip accidental trunk zero immediately after a known country code (e.g. 2001000000161 -> 201000000161)
  const matchedKnownDial = KNOWN_DIAL_DIGITS_DESC.find((dial) => clean.startsWith(dial));
  if (matchedKnownDial) {
    const subscriber = clean.slice(matchedKnownDial.length);
    if (subscriber.startsWith("0") && subscriber.length >= 8) {
      clean = `${matchedKnownDial}${subscriber.replace(/^0+/, "")}`;
    }
  } else if (clean.startsWith("0")) {
    const safeDefault = defaultDialDigits.replace(/\D/g, "").replace(/^0+/, "") || "20";
    clean = `${safeDefault}${clean.replace(/^0+/, "")}`;
  }

  if (clean.length < 8 || clean.length > 15) return null;
  if (/^(\d)\1+$/.test(clean)) return null;

  return clean;
}

export interface VoucherWhatsAppMessageParams {
  voucherType: "receipt" | "payment";
  referenceNumber?: string;
  entityTitle?: string;
  partyName: string;
  amount: number;
  currency: string;
  invoiceTotal?: number;
  remainingCredit?: number;
  category?: string;
  treasuryName?: string;
  description?: string;
  date?: string;
}

/**
 * Formats a clear, professional WhatsApp confirmation message for a Receipt or Payment Voucher.
 */
export function buildVoucherWhatsAppMessage(params: VoucherWhatsAppMessageParams): string {
  const isReceipt = params.voucherType === "receipt";
  const title = isReceipt ? "إشعار سند قبض" : "إشعار سند صرف";
  const actionLine = isReceipt
    ? `تم استلام مبلغ: ${Number(params.amount || 0).toLocaleString()} ${params.currency}`
    : `تم صرف مبلغ: ${Number(params.amount || 0).toLocaleString()} ${params.currency}`;

  const dateText = params.date
    ? new Date(params.date).toLocaleDateString("ar-EG", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      })
    : new Date().toLocaleDateString("ar-EG", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });

  const lines: string[] = [
    `*${title}*${params.referenceNumber ? ` (#${params.referenceNumber})` : ""}`,
    params.entityTitle ? `الجهة: ${params.entityTitle}` : "",
    `الاسم: ${params.partyName || "العميل / المستفيد"}`,
    actionLine,
  ].filter(Boolean);

  if (params.remainingCredit && params.remainingCredit > 0) {
    lines.push(
      `إجمالي الفاتورة: ${Number(params.invoiceTotal || params.amount + params.remainingCredit).toLocaleString()} ${params.currency}`,
    );
    lines.push(
      `المتبقي آجل: ${Number(params.remainingCredit).toLocaleString()} ${params.currency}`,
    );
  }

  if (params.category) {
    lines.push(`البند: ${params.category}`);
  }
  if (params.treasuryName) {
    lines.push(`الخزينة: ${params.treasuryName}`);
  }
  if (params.description && params.description.trim()) {
    lines.push(`البيان: ${params.description.trim()}`);
  }
  lines.push(`التاريخ: ${dateText}`);
  lines.push("شكراً لتعاملكم معنا.");

  return lines.join("\n");
}
