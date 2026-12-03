import { describe, expect, it } from "vitest";
import type { MallShop } from "@/shared/services/erpStore";
import {
  BULK_WHATSAPP_TEMPLATES,
  buildWhatsAppUrl,
  isActiveValidRentalContract,
  normalizeMallWhatsAppPhone,
  personalizeBulkWhatsAppMessage,
  selectBulkWhatsAppRecipients,
} from "./mallWhatsApp";

function makeShop(overrides: Partial<MallShop>): MallShop {
  return {
    id: overrides.id ?? "shop-1",
    shop_number: overrides.shop_number ?? "101",
    name_ar: overrides.name_ar ?? "محل 101",
    account_number: overrides.account_number ?? "120101",
    space_sqm: overrides.space_sqm ?? 45,
    status: overrides.status ?? "rented",
    tenant_name: overrides.tenant_name ?? "Ahmed Hassan",
    phone: overrides.phone ?? "+211912345678",
    monthly_rent: overrides.monthly_rent ?? 1000,
    ...overrides,
  };
}

describe("mallWhatsApp helpers", () => {
  it("normalizes international, local, and Eastern Arabic digits and rejects invalid numbers", () => {
    expect(normalizeMallWhatsAppPhone("+211 912-345-678")).toBe("211912345678");
    expect(normalizeMallWhatsAppPhone("0912345678")).toBe("211912345678");
    expect(normalizeMallWhatsAppPhone("00201001234567")).toBe("201001234567");
    expect(normalizeMallWhatsAppPhone("٠٩١٢٣٤٥٦٧٨")).toBe("211912345678");

    expect(normalizeMallWhatsAppPhone("")).toBeNull();
    expect(normalizeMallWhatsAppPhone("-")).toBeNull();
    expect(normalizeMallWhatsAppPhone("12345")).toBeNull();
    expect(normalizeMallWhatsAppPhone("0000000000")).toBeNull();
  });

  it("filters only active valid rented contracts with valid registered phone numbers", () => {
    const refDate = new Date("2026-06-15T12:00:00Z");
    const shops: MallShop[] = [
      makeShop({
        id: "1",
        shop_number: "A-01",
        status: "rented",
        tenant_name: "John Doe",
        phone: "+211920001122",
        contract: {
          start_date: "2026-01-01",
          end_date: "2026-12-31",
          deposit_amount: 500,
          language: "en",
          created_at: "2026-01-01T00:00:00.000Z",
        },
      }),
      makeShop({
        id: "2",
        shop_number: "A-02",
        status: "rented",
        tenant_name: "Expired Tenant",
        phone: "+211920001133",
        contract: {
          start_date: "2025-01-01",
          end_date: "2026-05-01",
          deposit_amount: 500,
          language: "en",
          created_at: "2025-01-01T00:00:00.000Z",
        },
      }),
      makeShop({
        id: "3",
        shop_number: "A-03",
        status: "rented",
        tenant_name: "No Phone Tenant",
        phone: "   ",
      }),
      makeShop({
        id: "4",
        shop_number: "A-04",
        status: "vacant",
        tenant_name: "Should Ignore",
        phone: "+211920001144",
      }),
      makeShop({
        id: "5",
        shop_number: "A-05",
        status: "maintenance",
        tenant_name: "Maintenance",
        phone: "+211920001155",
      }),
    ];

    expect(isActiveValidRentalContract(shops[0], refDate)).toBe(true);
    expect(isActiveValidRentalContract(shops[1], refDate)).toBe(false);
    expect(isActiveValidRentalContract(shops[3], refDate)).toBe(false);

    const { eligible, excluded, totalRentedShops } = selectBulkWhatsAppRecipients(shops, refDate);
    expect(totalRentedShops).toBe(3);
    expect(eligible).toHaveLength(1);
    expect(eligible[0].shopNumber).toBe("A-01");
    expect(eligible[0].cleanPhone).toBe("211920001122");
    expect(excluded).toHaveLength(2);
    expect(excluded.map((e) => e.reason)).toEqual(["expired_contract", "invalid_phone"]);
  });

  it("provides the exact three required English templates and personalizes placeholders accurately", () => {
    const upcoming = BULK_WHATSAPP_TEMPLATES.find((t) => t.id === "upcoming_rent_reminder");
    const dueToday = BULK_WHATSAPP_TEMPLATES.find((t) => t.id === "rent_due_today");
    const notice = BULK_WHATSAPP_TEMPLATES.find((t) => t.id === "general_rental_notice");

    expect(upcoming?.body).toBe(
      "Dear {tenant_name}, this is a friendly reminder that the rent payment for Shop #{shop_number} is approaching its due date. Please arrange payment on time. Thank you, Mall Management.",
    );
    expect(dueToday?.body).toBe(
      "Dear {tenant_name}, this is a reminder that the rent payment for Shop #{shop_number} is due today. Kindly arrange payment at your earliest convenience. Thank you, Mall Management.",
    );
    expect(notice?.body).toBe(
      "Dear {tenant_name}, we would like to remind you about your active rental agreement for Shop #{shop_number}. Please contact Mall Management if you need any assistance. Thank you.",
    );

    const rendered = personalizeBulkWhatsAppMessage(upcoming!.body, {
      tenantName: "Sara Ali",
      shopNumber: "B-12",
    });
    expect(rendered).toBe(
      "Dear Sara Ali, this is a friendly reminder that the rent payment for Shop #B-12 is approaching its due date. Please arrange payment on time. Thank you, Mall Management.",
    );

    const url = buildWhatsAppUrl("211920001122", rendered);
    expect(url.startsWith("https://wa.me/211920001122?text=")).toBe(true);
    expect(decodeURIComponent(url.split("?text=")[1])).toBe(rendered);
  });
});
