import { describe, expect, it } from "vitest";
import {
  buildVoucherWhatsAppMessage,
  combineCountryCodeAndLocalPhone,
  normalizeCountryCode,
  normalizeWhatsAppPhone,
  parsePhoneWithCountryCode,
  stripLeadingZerosFromLocalNumber,
} from "./phoneCountryCode";

describe("phoneCountryCode utilities", () => {
  describe("normalizeCountryCode", () => {
    it("normalizes +, bare digits, 00 prefix, and Arabic-Indic numerals into 00XX format", () => {
      expect(normalizeCountryCode("0020")).toBe("0020");
      expect(normalizeCountryCode("+20")).toBe("0020");
      expect(normalizeCountryCode("20")).toBe("0020");
      expect(normalizeCountryCode("٠٠٢٠")).toBe("0020");
      expect(normalizeCountryCode("+211")).toBe("00211");
      expect(normalizeCountryCode("00966")).toBe("00966");
      expect(normalizeCountryCode("")).toBe("");
    });
  });

  describe("stripLeadingZerosFromLocalNumber", () => {
    it("strips leading zeros, spaces, dashes, and converts Arabic-Indic digits", () => {
      expect(stripLeadingZerosFromLocalNumber("01000000161")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("1000000161")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("0010-0000-0161")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("٠١٠٠٠٠٠٠١٦١")).toBe("1000000161");
      expect(stripLeadingZerosFromLocalNumber("000")).toBe("");
    });
  });

  describe("combineCountryCodeAndLocalPhone", () => {
    it("combines country code 0020 and local number without leading zero", () => {
      expect(combineCountryCodeAndLocalPhone("0020", "01000000161")).toBe("00201000000161");
      expect(combineCountryCodeAndLocalPhone("0020", "1000000161")).toBe("00201000000161");
      expect(combineCountryCodeAndLocalPhone("+211", "0912345678")).toBe("00211912345678");
      expect(combineCountryCodeAndLocalPhone("0020", "")).toBe("");
    });
  });

  describe("parsePhoneWithCountryCode", () => {
    it("parses 0020, +20 with accidental trunk zero, local Egyptian, and +211 numbers", () => {
      expect(parsePhoneWithCountryCode("00201000000161")).toEqual({
        countryCode: "0020",
        localNumber: "1000000161",
      });
      expect(parsePhoneWithCountryCode("+2001000000161")).toEqual({
        countryCode: "0020",
        localNumber: "1000000161",
      });
      expect(parsePhoneWithCountryCode("01000000161")).toEqual({
        countryCode: "0020",
        localNumber: "1000000161",
      });
      expect(parsePhoneWithCountryCode("+211912345678")).toEqual({
        countryCode: "00211",
        localNumber: "912345678",
      });
      expect(parsePhoneWithCountryCode("-")).toEqual({
        countryCode: "0020",
        localNumber: "",
      });
    });
  });

  describe("normalizeWhatsAppPhone", () => {
    it("produces clean wa.me digits without leading 00 or trunk zero", () => {
      expect(normalizeWhatsAppPhone("00201000000161")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("002001000000161")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("+20 010-0000-0161")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("00211912345678")).toBe("211912345678");
      expect(normalizeWhatsAppPhone("01000000161", "20")).toBe("201000000161");
      expect(normalizeWhatsAppPhone("0000000000")).toBeNull();
      expect(normalizeWhatsAppPhone("-")).toBeNull();
    });
  });

  describe("buildVoucherWhatsAppMessage", () => {
    it("formats receipt voucher messages with remaining credit when present", () => {
      const msg = buildVoucherWhatsAppMessage({
        voucherType: "receipt",
        referenceNumber: "RCV-101",
        entityTitle: "إدارة المول",
        partyName: "أحمد علي",
        amount: 500,
        currency: "USD",
        invoiceTotal: 800,
        remainingCredit: 300,
        category: "تحصيل إيجار",
        treasuryName: "الخزينة الرئيسية",
        description: "دفعة شهر أبريل",
        date: "2026-04-15T10:00:00.000Z",
      });

      expect(msg).toContain("إشعار سند قبض");
      expect(msg).toContain("#RCV-101");
      expect(msg).toContain("أحمد علي");
      expect(msg).toContain("تم استلام مبلغ");
      expect(msg).toContain("المتبقي آجل");
      expect(msg).toContain("دفعة شهر أبريل");
    });

    it("formats payment voucher messages cleanly", () => {
      const msg = buildVoucherWhatsAppMessage({
        voucherType: "payment",
        referenceNumber: "PAY-202",
        partyName: "شركة النور للتوريدات",
        amount: 1200,
        currency: "USD",
        category: "دفعة مورد",
        description: "سداد فاتورة خامات",
        date: "2026-04-15T10:00:00.000Z",
      });

      expect(msg).toContain("إشعار سند صرف");
      expect(msg).toContain("#PAY-202");
      expect(msg).toContain("شركة النور للتوريدات");
      expect(msg).toContain("تم صرف مبلغ");
      expect(msg).not.toContain("المتبقي آجل");
    });
  });
});
