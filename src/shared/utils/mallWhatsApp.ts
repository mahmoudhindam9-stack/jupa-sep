import type { MallShop } from "@/shared/services/erpStore";

export type BulkWhatsAppTemplateId =
  | "upcoming_rent_reminder"
  | "rent_due_today"
  | "general_rental_notice"
  | "custom";

export interface BulkWhatsAppTemplate {
  id: BulkWhatsAppTemplateId;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  body: string;
}

export const BULK_WHATSAPP_TEMPLATES: BulkWhatsAppTemplate[] = [
  {
    id: "upcoming_rent_reminder",
    titleAr: "تذكير بقرب موعد الإيجار",
    titleEn: "Upcoming Rent Reminder",
    descriptionAr: "تذكير ودي قبل موعد استحقاق الإيجار الشهري",
    body: "Dear {tenant_name}, this is a friendly reminder that the rent payment for Shop #{shop_number} is approaching its due date. Please arrange payment on time. Thank you, Mall Management.",
  },
  {
    id: "rent_due_today",
    titleAr: "الإيجار مستحق اليوم",
    titleEn: "Rent Due Today",
    descriptionAr: "إشعار باستحقاق سداد الإيجار في تاريخ اليوم",
    body: "Dear {tenant_name}, this is a reminder that the rent payment for Shop #{shop_number} is due today. Kindly arrange payment at your earliest convenience. Thank you, Mall Management.",
  },
  {
    id: "general_rental_notice",
    titleAr: "إشعار إيجار عام",
    titleEn: "General Rental Notice",
    descriptionAr: "تذكير عام حول عقد الإيجار الساري والتواصل مع الإدارة",
    body: "Dear {tenant_name}, we would like to remind you about your active rental agreement for Shop #{shop_number}. Please contact Mall Management if you need any assistance. Thank you.",
  },
  {
    id: "custom",
    titleAr: "رسالة مخصصة",
    titleEn: "Custom Message",
    descriptionAr: "اكتب رسالتك الخاصة مع دعم المتغيرات {tenant_name} و {shop_number}",
    body: "Dear {tenant_name}, regarding Shop #{shop_number}, ",
  },
];

/**
 * Normalizes a tenant phone number for WhatsApp `wa.me` links.
 * Returns null if the number is missing, placeholder, or invalid.
 */
export function normalizeMallWhatsAppPhone(rawPhone: string | null | undefined): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const trimmed = rawPhone.trim();
  if (!trimmed || trimmed === "-" || trimmed === "—" || trimmed.toLowerCase() === "n/a") {
    return null;
  }

  // Normalize Eastern Arabic/Persian digits to ASCII digits first
  const asciiDigits = trimmed
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  let cleanPhone = asciiDigits.replace(/\D/g, "");
  if (!cleanPhone) return null;

  // Reject repeated dummy digits like 0000000000 or 1111111111 before prefix normalization
  if (/^(\d)\1+$/.test(cleanPhone)) {
    return null;
  }

  // Strip international 00 prefix if present
  if (cleanPhone.startsWith("00")) {
    cleanPhone = cleanPhone.slice(2);
  }

  // Strip accidental trunk zero immediately after common country codes (e.g., 2001000000161 -> 201000000161)
  const knownCodes = ["211", "249", "966", "971", "256", "254", "965", "974", "962", "20"];
  const matchedCode = knownCodes.find((code) => cleanPhone.startsWith(code));
  if (matchedCode) {
    const rest = cleanPhone.slice(matchedCode.length);
    if (rest.startsWith("0") && rest.length >= 8) {
      cleanPhone = `${matchedCode}${rest.replace(/^0+/, "")}`;
    }
  } else if (cleanPhone.startsWith("0")) {
    // Match existing Mall Management country code handling (+211 default for local leading 0)
    cleanPhone = "211" + cleanPhone.substring(1);
  }

  // E.164 valid length check (8 to 15 digits) and reject repeated dummy digits after normalization
  if (cleanPhone.length < 8 || cleanPhone.length > 15) {
    return null;
  }
  if (/^(\d)\1+$/.test(cleanPhone)) {
    return null;
  }

  return cleanPhone;
}

/**
 * Determines whether a shop has an active, currently valid rental contract.
 */
export function isActiveValidRentalContract(
  shop: MallShop,
  referenceDate: Date = new Date(),
): boolean {
  if (!shop || shop.status !== "rented") return false;
  const endDateStr = shop.contract?.end_date?.trim();
  if (endDateStr && /^\d{4}-\d{2}-\d{2}$/.test(endDateStr)) {
    const refIso = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, "0")}-${String(referenceDate.getDate()).padStart(2, "0")}`;
    if (endDateStr < refIso) {
      return false;
    }
  }
  return true;
}

export interface EligibleWhatsAppRecipient {
  shop: MallShop;
  cleanPhone: string;
  tenantName: string;
  shopNumber: string;
}

export interface ExcludedWhatsAppShop {
  shop: MallShop;
  reason: "expired_contract" | "invalid_phone";
}

export function selectBulkWhatsAppRecipients(
  shops: MallShop[],
  referenceDate: Date = new Date(),
): {
  eligible: EligibleWhatsAppRecipient[];
  excluded: ExcludedWhatsAppShop[];
  totalRentedShops: number;
} {
  const rentedShops = (shops || []).filter((s) => s.status === "rented");
  const eligible: EligibleWhatsAppRecipient[] = [];
  const excluded: ExcludedWhatsAppShop[] = [];

  for (const shop of rentedShops) {
    if (!isActiveValidRentalContract(shop, referenceDate)) {
      excluded.push({ shop, reason: "expired_contract" });
      continue;
    }
    const cleanPhone = normalizeMallWhatsAppPhone(shop.phone);
    if (!cleanPhone) {
      excluded.push({ shop, reason: "invalid_phone" });
      continue;
    }
    eligible.push({
      shop,
      cleanPhone,
      tenantName: (shop.tenant_name || "").trim() || "Valued Tenant",
      shopNumber: String(shop.shop_number || "").trim(),
    });
  }

  return {
    eligible,
    excluded,
    totalRentedShops: rentedShops.length,
  };
}

/**
 * Replaces `{tenant_name}` and `{shop_number}` placeholders for a given recipient.
 */
export function personalizeBulkWhatsAppMessage(
  templateBody: string,
  recipient: { tenantName?: string; shopNumber?: string },
): string {
  const tenantName = (recipient.tenantName || "").trim() || "Valued Tenant";
  const shopNumber = String(recipient.shopNumber || "").trim();
  return String(templateBody || "")
    .replace(/\{tenant_name\}/g, tenantName)
    .replace(/\{shop_number\}/g, shopNumber);
}

/**
 * Builds a properly encoded `wa.me` conversation URL.
 */
export function buildWhatsAppUrl(cleanPhone: string, message: string): string {
  const safePhone = cleanPhone.replace(/\D/g, "");
  return `https://wa.me/${safePhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Opens a WhatsApp conversation in a new tab using a safe anchor element.
 * Note: WhatsApp always requires the user to click Send inside WhatsApp.
 */
export function openWhatsAppConversation(cleanPhone: string, message: string): string {
  const url = buildWhatsAppUrl(cleanPhone, message);
  if (typeof document !== "undefined") {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.click();
  }
  return url;
}
